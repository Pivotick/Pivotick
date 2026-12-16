import { holdCanvas } from '../editing/HookBusy'
import type { Graph } from '../Graph'
import type { GraphBounds, ViewportTarget } from '../GraphRenderer'
import type { ExportFormat, ExportOptions } from '../interfaces/Export'
import { GraphSvgRenderer } from '../renderers/svg/GraphSvgRenderer'
import { downloadBlob } from '../utils/download'
import { inlineStyles } from './inlineStyles'
import { embedFonts, embedImages } from './embedResources'

const SVG_NS = 'http://www.w3.org/2000/svg'

/**
 * What the canvas draws that is not the graph: interaction feedback and drawings on their
 * way out. The rest of the zoom layer — edges, nodes, labels, clusters, groups, notes, and
 * the drawings with their labels — is the picture.
 */
const NOT_THE_GRAPH = [
    '.shadow-edges',
    '.connection-handle-layer',
    '.pvt-lasso-overlay',
    '.pvt-detail-ghosts',
    '.pvt-forecast',
    // The drawing tools' feedback: a shape being drawn, what an end would attach to, the
    // text being written, and a selected drawing's frame and handles.
    '.pvt-drawings-preview',
    '.pvt-drawings-targets',
    '.pvt-drawings-editor',
    '.pvt-drawing-selection',
    '.pvt-drawing-handle',
    // Counter-scaled to the zoom so it holds its size on screen: framed in graph units it
    // would come out at whatever size the zoom happened to give it.
    '.pvt-node-focus',
].join(', ')

const MIME: Record<ExportFormat, string> = {
    svg: 'image/svg+xml',
    png: 'image/png',
    jpeg: 'image/jpeg',
}

const EXTENSION: Record<ExportFormat, string> = { svg: 'svg', png: 'png', jpeg: 'jpg' }

/**
 * Frames to wait before a capture: the detail pass runs on the frame after a zoom, and a
 * card it redraws measures itself on the frames after that.
 */
const SETTLE_FRAMES = 3

/** Screen pixels past the canvas edge within which a drawing still counts as on screen. */
const ON_SCREEN_MARGIN = 4

/**
 * Past this many elements, copying the styles holds the page for a tenth of a second or
 * more, so the busy cue goes up first. An HTML element counts as {@link HTML_WEIGHT}: it is
 * copied with every CSS property, an SVG one with the few that draw.
 */
const SLOW_CAPTURE = 2000
const HTML_WEIGHT = 3

/** What a browser canvas holds at most: 16384px a side, and about 268 million pixels. */
const MAX_CANVAS_SIDE = 16384
const MAX_CANVAS_AREA = 268_000_000

/** The drawing copied out of the page, before its fonts and pictures are embedded. */
interface Capture {
    root: SVGSVGElement
    width: number
    height: number
    fontFamilies: Set<string>
}

/** A self-contained SVG document, and the size it should be drawn at. */
interface Snapshot {
    markup: string
    width: number
    height: number
    /** Pictures that could not be fetched, and so are missing from a raster. */
    unreachable: number
}

/**
 * Turn what the canvas draws into a file: a standalone SVG, or a PNG / JPEG of it.
 *
 * The export is built from the live drawing rather than redrawn from the data, so it is
 * exactly what the renderer made — every style, theme colour, label, badge, cluster, note
 * and HTML card, in the state they are in now. Styles are copied inline and pictures and
 * icon fonts embedded, so the file needs nothing from the page to look the same.
 *
 * Reached as `graph.exporter`. Needs the SVG renderer, the default.
 *
 * Copying the styles holds the page, so a large export puts the busy cue up first, over a
 * veil that keeps pointer input off the canvas until the file is made. See
 * {@link GraphUI.BusyIndicatorOptions}.
 *
 * @example
 * ```js
 * await graph.exporter.download({ format: 'png', scale: 2 })
 * const svg = await graph.exporter.toSvg({ background: 'transparent' })
 * ```
 */
export class GraphExport {
    private readonly graph: Graph
    /** The export under way. One at a time: a whole-graph export moves the view and back. */
    private queue: Promise<unknown> = Promise.resolve()

    constructor(graph: Graph) {
        this.graph = graph
    }

    /** The export as SVG markup. */
    public async toSvg(options: ExportOptions = {}): Promise<string> {
        return this.exclusive({ ...options, format: 'svg' }, snapshot => snapshot.markup)
    }

    /** The export as a file's contents, in `options.format`. */
    public async toBlob(options: ExportOptions = {}): Promise<Blob> {
        const format = options.format ?? 'png'
        return this.exclusive({ ...options, format }, snapshot => format === 'svg'
            ? new Blob([snapshot.markup], { type: `${MIME.svg};charset=utf-8` })
            : this.rasterise(snapshot, format, options))
    }

    /**
     * The graph as data, as `new Pivotick(container, data)` or `graph.setData` take it
     * back: every node (a cluster's contents under it, with where it stands), edge, note
     * and drawing, filtered out or not. Styles keep only what JSON can hold.
     */
    public toData(): Record<'nodes' | 'edges' | 'notes' | 'drawings', unknown[]> {
        const graph = this.graph
        return {
            nodes: graph.getMutableNodes().filter(node => !node.isChild).map(node => node.toDict()),
            // A stand-in drawn for edges folded into a cluster is not data of its own.
            edges: graph.getMutableEdges().filter(edge => !edge.representedEdges).map(edge => edge.toDict()),
            notes: graph.noteManager.getNotes().map(note => note.toJSON()),
            drawings: graph.drawingManager.getDrawings().map(drawing => drawing.toJSON()),
        }
    }

    /** {@link toData} as JSON text. */
    public toJson(): string {
        return JSON.stringify(this.toData(), null, 2)
    }

    /** Save {@link toJson} through the browser's download; `false` when the page refused it. */
    public downloadJson(filename: string = this.graph.getAppID()): boolean {
        return downloadBlob(`${filename}.json`, new Blob([this.toJson()], { type: 'application/json;charset=utf-8' }))
    }

    /**
     * Save the export through the browser's download. Resolves `false` when the page does not
     * allow downloads — a sandboxed iframe can refuse them.
     */
    public async download(options: ExportOptions = {}): Promise<boolean> {
        const format = options.format ?? 'png'
        const blob = await this.toBlob({ ...options, format })
        const stem = options.filename ?? this.graph.getAppID()
        return downloadBlob(`${stem}.${EXTENSION[format]}`, blob)
    }

    /**
     * Put a PNG of the export on the clipboard, ready to paste in a document or a chat.
     * Resolves `false` where the browser offers no image clipboard or refuses it.
     */
    public async copyToClipboard(options: Omit<ExportOptions, 'format'> = {}): Promise<boolean> {
        if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false
        try {
            // The promise goes into the item itself: Safari only grants the clipboard while
            // the click that asked for it is still on the stack, not after an await.
            const png = this.toBlob({ ...options, format: 'png' })
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
            return true
        } catch (error) {
            console.warn('Pivotick: the image could not be copied to the clipboard.', error)
            return false
        }
    }

    /* ---------- building the SVG ---------- */

    /**
     * Run one export at a time, as a whole-graph one moves the view and back. A large one
     * puts the busy cue up first, over the canvas, until its file is made.
     */
    private exclusive<T>(options: ExportOptions, finish: (snapshot: Snapshot) => T | Promise<T>): Promise<T> {
        const run = this.queue.then(async () => {
            const release = this.isSlow(options) ? holdCanvas(this.graph, this.graph.i18n.t('busy.export')) : null
            try {
                return await finish(await this.takeSnapshot(options))
            } finally {
                release?.()
            }
        })
        this.queue = run.catch(() => undefined)
        return run
    }

    /** Whether copying the drawing will hold the page long enough to notice. */
    private isSlow(options: ExportOptions): boolean {
        const zoomLayer = this.graph.renderer.getZoomGroup()
        if (!zoomLayer) return false
        let weight = zoomLayer.getElementsByTagName('*').length
        for (const card of zoomLayer.getElementsByTagName('foreignObject')) {
            weight += (HTML_WEIGHT - 1) * card.getElementsByTagName('*').length
        }
        if (options.area === 'viewport') weight *= this.shareOnScreen()
        return weight > SLOW_CAPTURE
    }

    /** The share of the nodes the canvas shows: what a visible-area export copies. */
    private shareOnScreen(): number {
        const visible = this.graph.renderer.getVisibleBounds()
        const nodes = this.graph.getMutableNodes()
        if (!visible || !nodes.length) return 1
        const shown = nodes.filter(({ x, y }) => x !== undefined && y !== undefined
            && x >= visible.x && x <= visible.x + visible.width
            && y >= visible.y && y <= visible.y + visible.height)
        return shown.length / nodes.length
    }

    private async takeSnapshot(options: ExportOptions): Promise<Snapshot> {
        const renderer = this.svgRenderer()
        const zoomLayer = renderer.getZoomGroup()
        const svg = zoomLayer?.ownerSVGElement
        if (!zoomLayer || !svg) throw new Error('Pivotick: there is no drawing to export yet.')

        // The whole graph is the screenshot after a fit: its size, labels and detail tiers
        // are the fitted view's, whatever the zoom is now. The view comes back after.
        const fit = options.area === 'viewport' ? null : renderer.getFitViewport()
        const before = fit ? this.currentViewport(renderer) : null
        const moves = before !== null && fit !== null && !sameViewport(before, fit)
        if (moves) renderer.setViewport(fit)

        let capture: Capture
        try {
            await settle(zoomLayer)
            capture = this.capture(renderer, svg, zoomLayer, options)
        } finally {
            if (moves) renderer.setViewport(before)
        }

        const { root, width, height, fontFamilies } = capture
        const fonts = await embedFonts(fontFamilies)
        if (fonts.length) {
            const style = root.querySelector(':scope > style') ?? root.insertBefore(document.createElementNS(SVG_NS, 'style'), root.firstChild)
            style.textContent = [...fonts, style.textContent].join('\n')
        }
        const { unreachable } = await embedImages(root)
        const markup = new XMLSerializer().serializeToString(root)
        return { markup, width, height, unreachable }
    }

    /** Copy the drawing as it stands into a standalone `<svg>`, styles inlined. */
    private capture(renderer: GraphSvgRenderer, svg: SVGSVGElement, zoomLayer: SVGGElement, options: ExportOptions): Capture {
        // The zoom is the layer's own scale: one graph unit is this many screen pixels.
        const zoom = zoomLayer.transform.baseVal.consolidate()?.matrix.a ?? 1
        const scale = options.scale ?? 1
        const bounds = this.frame(renderer, zoomLayer, options, zoom)
        // The screen size of the framed area: what "scale 1 is what you see" means.
        const width = Math.max(1, Math.round(bounds.width * zoom * scale))
        const height = Math.max(1, Math.round(bounds.height * zoom * scale))

        const root = document.createElementNS(SVG_NS, 'svg')
        root.setAttribute('xmlns', SVG_NS)
        root.setAttribute('width', String(width))
        root.setAttribute('height', String(height))
        root.setAttribute('viewBox', `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`)

        // The layer is styled from the top with nothing to inherit, so it carries the
        // theme's font and colours itself rather than relying on the page around the canvas.
        const layer = zoomLayer.cloneNode(true) as SVGGElement
        const offCanvas = options.area === 'viewport' ? this.offCanvas(svg, zoomLayer) : () => false
        // A selected drawing's glow is the tools' feedback too. The styles are read live and
        // at once, so it is put out for the reading and nothing shows.
        const glowing = [...zoomLayer.querySelectorAll('.pvt-drawing.is-selected')]
        glowing.forEach(drawing => drawing.classList.remove('is-selected'))
        let styled: ReturnType<typeof inlineStyles>
        try {
            styled = inlineStyles(zoomLayer, layer, element => element.matches(NOT_THE_GRAPH) || offCanvas(element))
        } finally {
            glowing.forEach(drawing => drawing.classList.add('is-selected'))
        }
        // The view's pan and zoom are what the viewBox now says.
        layer.removeAttribute('transform')

        // The edge markers, which the edges point at by id.
        const liveDefs = svg.querySelector<SVGDefsElement>(':scope > defs')
        const defs = liveDefs?.cloneNode(true) as SVGDefsElement | undefined
        if (liveDefs && defs) inlineStyles(liveDefs, defs, () => false)

        const background = this.background(options)
        if (background) {
            // Past the frame on every side, which the viewport clips: drawn exactly on it,
            // the fractional edge would leave the outermost pixels half transparent.
            const bleed = Math.max(bounds.width, bounds.height)
            const rect = document.createElementNS(SVG_NS, 'rect')
            rect.setAttribute('x', String(bounds.x - bleed))
            rect.setAttribute('y', String(bounds.y - bleed))
            rect.setAttribute('width', String(bounds.width + 2 * bleed))
            rect.setAttribute('height', String(bounds.height + 2 * bleed))
            rect.setAttribute('fill', background)
            root.appendChild(rect)
        }

        if (styled.rules.length) {
            const style = document.createElementNS(SVG_NS, 'style')
            style.textContent = styled.rules.join('\n')
            root.appendChild(style)
        }
        if (defs) root.appendChild(defs)
        root.appendChild(layer)
        return { root, width, height, fontFamilies: styled.fontFamilies }
    }

    private svgRenderer(): GraphSvgRenderer {
        const renderer = this.graph.renderer
        if (!(renderer instanceof GraphSvgRenderer)) {
            throw new Error('Pivotick: exporting an image needs the SVG renderer.')
        }
        return renderer
    }

    /** Where the view is now, as {@link GraphSvgRenderer.setViewport} takes it back. */
    private currentViewport(renderer: GraphSvgRenderer): ViewportTarget | null {
        const visible = renderer.getVisibleBounds()
        if (!visible) return null
        return {
            x: visible.x + visible.width / 2,
            y: visible.y + visible.height / 2,
            scale: renderer.getZoomTransform().k,
        }
    }

    /**
     * For a visible-area export: whether `element`, one drawing of a layer (a node, an edge,
     * a note), is wholly off the canvas. Left out, the file holds what the picture shows and
     * nothing a reader could pan to.
     */
    private offCanvas(svg: SVGSVGElement, zoomLayer: SVGGElement): (element: Element) => boolean {
        const canvas = svg.getBoundingClientRect()
        return element => {
            if (element.parentNode?.parentNode !== zoomLayer) return false
            const box = element.getBoundingClientRect()
            return box.right < canvas.left - ON_SCREEN_MARGIN || box.left > canvas.right + ON_SCREEN_MARGIN
                || box.bottom < canvas.top - ON_SCREEN_MARGIN || box.top > canvas.bottom + ON_SCREEN_MARGIN
        }
    }

    /** The area to export, in graph coordinates. */
    private frame(renderer: GraphSvgRenderer, zoomLayer: SVGGElement, options: ExportOptions, zoomK: number): GraphBounds {
        if (options.area === 'viewport') {
            const visible = renderer.getVisibleBounds()
            if (visible) return visible
        }

        // Measured with the non-graph layers hidden, as the export will be: a stray shadow
        // edge must not widen the frame.
        const hidden = Array.from(zoomLayer.querySelectorAll<SVGGElement>(NOT_THE_GRAPH))
        hidden.forEach(element => element.setAttribute('display', 'none'))
        const box = zoomLayer.getBBox()
        hidden.forEach(element => element.removeAttribute('display'))

        const padding = (options.padding ?? 24) / zoomK
        return {
            x: box.x - padding,
            y: box.y - padding,
            width: box.width + 2 * padding,
            height: box.height + 2 * padding,
        }
    }

    /** The colour behind the graph, or `null` for none. */
    private background(options: ExportOptions): string | null {
        const wanted = options.background ?? 'canvas'
        const opaque = options.format === 'jpeg'
        if (wanted === 'transparent') return opaque ? '#ffffff' : null
        if (wanted !== 'canvas') return wanted

        const painted = getComputedStyle(this.graph.renderer.getCanvas()).backgroundColor
        const isTransparent = !painted || painted === 'transparent' || /rgba\(.*,\s*0\)$/.test(painted)
        if (!isTransparent) return painted
        return opaque ? '#ffffff' : null
    }

    /* ---------- rasterising ---------- */

    private async rasterise(snapshot: Snapshot, format: ExportFormat, options: ExportOptions): Promise<Blob> {
        const density = this.fitToCanvas(snapshot.width, snapshot.height, window.devicePixelRatio || 1)
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(snapshot.width * density)
        canvas.height = Math.round(snapshot.height * density)

        // A data: URL rather than a blob: one — Chrome refuses to read back a canvas that
        // drew an SVG with HTML in it from a blob: URL.
        const image = new Image()
        image.src = `data:${MIME.svg};charset=utf-8,${encodeURIComponent(snapshot.markup)}`
        await image.decode()

        const context = canvas.getContext('2d')
        if (!context) throw new Error('Pivotick: the browser gave no canvas to draw the export on.')
        context.drawImage(image, 0, 0, canvas.width, canvas.height)

        if (snapshot.unreachable > 0) {
            console.warn(`Pivotick: ${snapshot.unreachable} picture(s) could not be fetched and are missing from the export.`)
        }

        return new Promise<Blob>((resolve, reject) => {
            canvas.toBlob(
                blob => blob ? resolve(blob) : reject(new Error('Pivotick: the browser could not encode the export.')),
                MIME[format],
                options.quality ?? 0.92,
            )
        })
    }

    /** The pixel density to draw at: `wanted`, or less when the canvas could not hold it. */
    private fitToCanvas(width: number, height: number, wanted: number): number {
        const bySide = MAX_CANVAS_SIDE / Math.max(width, height)
        const byArea = Math.sqrt(MAX_CANVAS_AREA / (width * height))
        const allowed = Math.min(bySide, byArea)
        if (wanted <= allowed) return wanted
        console.warn('Pivotick: the export is larger than a browser canvas can hold; it was scaled down to fit.')
        return allowed
    }
}

function sameViewport(a: ViewportTarget, b: ViewportTarget): boolean {
    return Math.abs((a.scale ?? 1) - (b.scale ?? 1)) < 1e-6 && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5
}

/**
 * Wait for the drawing to catch up with the view, then jump every fade to its end: a
 * capture taken mid-fade would keep a label or a tier half transparent.
 */
async function settle(layer: SVGGElement): Promise<void> {
    for (let i = 0; i < SETTLE_FRAMES; i++) await nextFrame()
    for (const animation of layer.getAnimations({ subtree: true })) {
        // An endless animation has no end to jump to.
        if (animation.effect?.getComputedTiming().endTime === Infinity) continue
        animation.finish()
    }
}

function nextFrame(): Promise<void> {
    return new Promise(resolve => {
        // A hidden tab runs no frames: the timer keeps an export from code from waiting forever.
        const timer = setTimeout(resolve, 100)
        requestAnimationFrame(() => {
            clearTimeout(timer)
            resolve()
        })
    })
}
