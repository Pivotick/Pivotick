import type { Graph } from '../Graph'
import type { GraphBounds } from '../GraphRenderer'
import type { ExportFormat, ExportOptions } from '../interfaces/Export'
import { downloadBlob } from '../utils/download'
import { inlineStyles } from './inlineStyles'
import { embedFonts, embedImages } from './embedResources'

const SVG_NS = 'http://www.w3.org/2000/svg'

/**
 * What the canvas draws that is not the graph: interaction feedback and drawings on their
 * way out. The rest of the zoom layer — edges, nodes, labels, clusters, groups, notes — is
 * the picture.
 */
const NOT_THE_GRAPH = [
    '.shadow-edges',
    '.connection-handle-layer',
    '.pvt-lasso-overlay',
    '.pvt-detail-ghosts',
    '.pvt-forecast',
    // Counter-scaled to the zoom so it holds its size on screen: framed in graph units it
    // would come out at whatever size the zoom happened to give it.
    '.pvt-node-focus',
].join(', ')

const MIME: Record<ExportFormat, string> = {
    svg: 'image/svg+xml',
    png: 'image/png',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
}

const EXTENSION: Record<ExportFormat, string> = { svg: 'svg', png: 'png', jpeg: 'jpg', webp: 'webp' }

/** What a browser canvas holds at most: 16384px a side, and about 268 million pixels. */
const MAX_CANVAS_SIDE = 16384
const MAX_CANVAS_AREA = 268_000_000

/** A self-contained SVG document, and the size it should be drawn at. */
interface Snapshot {
    markup: string
    width: number
    height: number
    /** Pictures that could not be fetched, and so are missing from a raster. */
    unreachable: number
}

/**
 * Turn what the canvas draws into a file: a standalone SVG, or a PNG / JPEG / WebP of it.
 *
 * The export is built from the live drawing rather than redrawn from the data, so it is
 * exactly what the renderer made — every style, theme colour, label, badge, cluster, note
 * and HTML card, in the state they are in now. Styles are copied inline and pictures and
 * icon fonts embedded, so the file needs nothing from the page to look the same.
 *
 * Reached as `graph.exporter`. Needs the SVG renderer, the default.
 *
 * @example
 * ```js
 * await graph.exporter.download({ format: 'png', scale: 2 })
 * const svg = await graph.exporter.toSvg({ background: 'transparent' })
 * ```
 */
export class GraphExport {
    private readonly graph: Graph

    constructor(graph: Graph) {
        this.graph = graph
    }

    /** The export as SVG markup. */
    public async toSvg(options: ExportOptions = {}): Promise<string> {
        return (await this.snapshot({ ...options, format: 'svg' })).markup
    }

    /** The export as a file's contents, in `options.format`. */
    public async toBlob(options: ExportOptions = {}): Promise<Blob> {
        const format = options.format ?? 'png'
        const snapshot = await this.snapshot({ ...options, format })
        if (format === 'svg') return new Blob([snapshot.markup], { type: `${MIME.svg};charset=utf-8` })
        return this.rasterise(snapshot, format, options)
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

    private async snapshot(options: ExportOptions): Promise<Snapshot> {
        const svg = this.liveSvg()
        const zoomLayer = svg.querySelector<SVGGElement>('g.zoom-layer')
        if (!zoomLayer) throw new Error('Pivotick: there is no drawing to export yet.')

        // The zoom is the layer's own scale: one graph unit is this many screen pixels.
        const zoom = zoomLayer.transform.baseVal.consolidate()?.matrix.a ?? 1
        const scale = options.scale ?? 1
        const bounds = this.frame(zoomLayer, options, zoom)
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
        const styled = inlineStyles(zoomLayer, layer, element => element.matches(NOT_THE_GRAPH))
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

        const fonts = await embedFonts(styled.fontFamilies)
        const css = [...fonts, ...styled.rules]
        if (css.length) {
            const style = document.createElementNS(SVG_NS, 'style')
            style.textContent = css.join('\n')
            root.appendChild(style)
        }
        if (defs) root.appendChild(defs)
        root.appendChild(layer)

        const { unreachable } = await embedImages(root)
        const markup = new XMLSerializer().serializeToString(root)
        return { markup, width, height, unreachable }
    }

    private liveSvg(): SVGSVGElement {
        const svg = this.graph.renderer.getZoomGroup()?.closest('svg')
        if (!(svg instanceof SVGSVGElement)) {
            throw new Error('Pivotick: exporting an image needs the SVG renderer.')
        }
        return svg
    }

    /** The area to export, in graph coordinates. */
    private frame(zoomLayer: SVGGElement, options: ExportOptions, zoomK: number): GraphBounds {
        if (options.area === 'viewport') {
            const visible = this.graph.renderer.getVisibleBounds()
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
