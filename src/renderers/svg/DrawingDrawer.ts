import type { Graph } from '../../Graph'
import type { Node } from '../../Node'
import { arrowEndTarget, type ArrowAnchor, type ArrowEnd, type Drawing, type DrawingAlign, type DrawingFont, type DrawingLineStyle, type DrawingVerticalAlign } from '../../Drawing'
import type { NodeDrawer } from './NodeDrawer'
import { layerOf } from '../../DrawingManager'
import { createSvgElement as svg } from '../../utils/ElementCreation'
import { NoteContentRenderer } from '../../plugins/noteContentRenderers/NoteContentRenderer'
import { nodeReferenceTypeahead } from '../../plugins/noteContentRenderers/markdown/nodeReferenceTypeahead'
import {
    arrowHeads, borderOut, boxBorder, center, contains, curveControl, curvePath, elbowLine, elbowPoints, facingBorder, isSolidHead,
    outlinePath, polylinePath, routeMiddle, shapeBorder, sketchyPath, slideLeg, smoothPath, squareExit, strokeTips, textBox,
    type Box, type ElbowEnd, type Point,
} from '../../utils/DrawingGeometry'

const XHTML_NS = 'http://www.w3.org/1999/xhtml'
/** Corner handle of a box, in screen pixels: the zoom divides it back. */
const HANDLE = 12
const MIN_SIZE = 24
/** The rail mode drawings are made in. */
export const DRAW_MODE = 'draw'

/** How far an elbow arrow goes straight out of what it is attached to before it turns, in graph units. */
const LEAD = 18
/** How near, in screen pixels, an arrow end comes to a connection point before it takes it. */
const ANCHOR_SNAP = 12
/** How near, in screen pixels, a slid leg comes into line with its neighbours before it snaps there. */
const SNAP = 8

/** A stroke of this many points or fewer is drawn as straight lines, not smoothed. */
const STRAIGHT_STROKE = 4

/** The drawer of a graph, while `UI.draw` is on and the renderer is the SVG one. */
export function drawingDrawerOf(graph: Graph): DrawingDrawer | undefined {
    return (graph.renderer as { drawingDrawer?: DrawingDrawer } | undefined)?.drawingDrawer
}

/** Where an arrow is: its two ends, the route between them, and its middle for the label. */
interface ArrowGeometry {
    ends: [Point, Point]
    d: string
    /** The last segment at each end, for the heads: [from, tip]. */
    tips: { start: [Point, Point], end: [Point, Point] }
    middle: Point
    /** An elbow arrow's every point, its lead-outs kept: what its legs are slid by. */
    legs?: Point[]
}

/** What the drawer tells the Draw mode: a pick, and an edit the user asked for. */
export interface DrawingDrawerListener {
    /** The selection moved; `drawing` is it when exactly one drawing is selected. */
    selectionChange?: (drawing: Drawing | null) => void
    edit?: (drawing: Drawing) => void
}

function setAttrs<E extends Element>(el: E, attrs: Record<string, string | number>): E {
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value))
    return el
}

/** The faces a drawing's text is set in; `sans` is the graph's own. */
export const FONT_FAMILIES: Record<DrawingFont, string> = {
    sans: '',
    serif: 'Georgia, "Times New Roman", serif',
    mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    hand: '"Segoe Print", "Bradley Hand", "Comic Sans MS", "Chalkboard SE", cursive',
}

const JUSTIFY: Record<DrawingAlign, string> = { left: 'flex-start', center: 'center', right: 'flex-end' }
const ALIGN_ITEMS: Record<DrawingVerticalAlign, string> = { top: 'flex-start', middle: 'center', bottom: 'flex-end' }

/** A soft shadow, under what asks for one. */
const SHADOW = 'drop-shadow(0 3px 6px rgba(15, 23, 42, 0.28))'

/** The dash and the gap of a line drawn `style`, `width` thick; none for a solid one. */
function dashes(style: DrawingLineStyle, width: number): [number, number] | null {
    if (style === 'dashed') return [width * 3, width * 2.5]
    // A dash too short to see, its round caps making the dot.
    if (style === 'dotted') return [0.1, width * 2.2]
    return null
}

/** How a drawing's line is painted: its colour, width and dashes. */
function lineStyle(el: SVGElement, { color, lineWidth, lineStyle: style = 'solid' }: { color: string, lineWidth: number, lineStyle?: DrawingLineStyle }): void {
    el.style.stroke = color
    el.style.strokeWidth = `${lineWidth}px`
    const dash = dashes(style, lineWidth)
    if (dash) el.style.strokeDasharray = dash.join(' ')
    if (style === 'dotted') el.style.strokeLinecap = 'round'
}

/**
 * The colour a drawing's text takes: its own, else the theme's in a shape — the shape is
 * filled, its line colour may not read on it — and its line's colour anywhere else.
 */
function textColour(drawing: Drawing): string {
    return drawing.textColor ?? (drawing.kind === 'shape' && drawing.shape !== 'text' ? '' : drawing.color)
}

/** Set a drawing's text as it asks: its face, its alignment, its colour. */
function textStyle(el: HTMLElement, drawing: Drawing, colour = textColour(drawing)): void {
    el.style.fontFamily = FONT_FAMILIES[drawing.font]
    el.style.textAlign = drawing.align
    el.style.color = colour
}

/**
 * Draws the graph's drawings in the zoom layer, so they pan and zoom with the graph and
 * go into an image export.
 *
 * Two layers: under the graph, the sections, shapes, strokes and arrow lines — an
 * annotation must not hide a node — and over it, the arrow labels and the selected
 * drawing's handles, which must stay reachable.
 *
 * While the graph is editable, a drawing is selected by a click, moved by a drag, and a box
 * resized by its corner; the selected arrow's ends drag onto a node, a note, another
 * drawing or empty space.
 */
export class DrawingDrawer {
    private readonly graph: Graph
    private readonly nodeDrawer: NodeDrawer
    private readonly back: SVGGElement
    private readonly over: SVGGElement
    private readonly front: SVGGElement
    /** What a Draw tool shows while its gesture is under way: a stroke, a box, an arrow. */
    private readonly preview: SVGGElement
    /** What an arrow end would attach to, outlined while one is drawn or dragged. */
    private readonly targets: SVGGElement
    /** The text being written on the canvas, over the drawing it belongs to. */
    private readonly editLayer: SVGGElement
    private editor: { drawing: Drawing, close: () => void, follow: () => void } | null = null
    private selectedIds: string[] = []
    /** What {@link showTargets} last drew, so the same is not drawn again. */
    private shownTargets = ''
    /** A drawing's text is Markdown, rendered as a note's content is, `[[node]]` references included. */
    private readonly markdown: NoteContentRenderer
    private listeners: DrawingDrawerListener[] = []
    private frame = 0
    /** The zoom the handles were last sized for. */
    private handleScale = 0

    public constructor(graph: Graph, nodeDrawer: NodeDrawer, zoomLayer: SVGGElement, frontBefore: SVGGElement) {
        this.graph = graph
        this.nodeDrawer = nodeDrawer
        this.markdown = new NoteContentRenderer(graph)
        this.back = svg('g', { class: 'pvt-drawings' })
        this.over = svg('g', { class: 'pvt-drawings pvt-drawings-over' })
        this.front = svg('g', { class: 'pvt-drawings-front' })
        this.preview = svg('g', { class: 'pvt-drawings-preview' })
        this.targets = svg('g', { class: 'pvt-drawings-targets' })
        zoomLayer.prepend(this.back)
        zoomLayer.insertBefore(this.over, frontBefore)
        zoomLayer.insertBefore(this.front, frontBefore)
        zoomLayer.insertBefore(this.preview, frontBefore)
        zoomLayer.insertBefore(this.targets, frontBefore)
        this.editLayer = svg('g', { class: 'pvt-drawings-editor' })
        zoomLayer.insertBefore(this.editLayer, frontBefore)
    }

    /** Whether drawings can be picked, moved and edited here. */
    private editable(): boolean {
        const ui = this.graph.UIManager
        return Boolean(ui?.isFeatureEnabled('draw')) && ['full', 'light'].includes(ui.getOptions().mode ?? 'full')
    }

    public subscribe(listener: DrawingDrawerListener): () => void {
        this.listeners.push(listener)
        return () => { this.listeners = this.listeners.filter(l => l !== listener) }
    }

    /** The selected drawing when exactly one is: what the Draw panel edits. */
    public getSelected(): Drawing | null {
        return this.selectedIds.length === 1 ? this.graph.drawingManager.getDrawing(this.selectedIds[0]) ?? null : null
    }

    /** Every selected drawing: one picked by hand, or all a lasso caught. */
    public getSelection(): Drawing[] {
        return this.selectedIds.flatMap(id => this.graph.drawingManager.getDrawing(id) ?? [])
    }

    /** Select a drawing, or nothing. */
    public select(drawing: Drawing | null): void {
        this.selectMany(drawing ? [drawing] : [])
    }

    public selectMany(drawings: Drawing[]): void {
        const ids = drawings.map(drawing => drawing.id)
        if (this.editor && !ids.includes(this.editor.drawing.id)) this.editor.close()
        if (ids.length === this.selectedIds.length && ids.every((id, i) => id === this.selectedIds[i])) return
        this.selectedIds = ids
        this.render()
        const selected = this.getSelected()
        this.listeners.forEach(l => l.selectionChange?.(selected))
    }

    /** Add a drawing to the selection, or take it out if it is in: a Shift+click. */
    public toggleSelected(drawing: Drawing): void {
        const selection = this.getSelection()
        this.selectMany(selection.includes(drawing) ? selection.filter(d => d !== drawing) : [...selection, drawing])
    }

    /**
     * Select the drawings the Draw lasso caught, by where each one's middle lies, as
     * nodes are caught by their centre. `add` keeps what was already selected.
     */
    public selectWhere(inside: (p: Point) => boolean, add = false): void {
        if (!this.editable()) return
        const kept = add ? this.getSelection() : []
        this.selectMany([...new Set([...kept, ...this.graph.drawingManager.getVisibleDrawings().filter(drawing => {
            const box = drawing.getBox()
            if (box) return inside(center(box))
            const geometry = this.arrowGeometry(drawing)
            return !!geometry && inside({ x: (geometry.ends[0].x + geometry.ends[1].x) / 2, y: (geometry.ends[0].y + geometry.ends[1].y) / 2 })
        })])])
    }

    /**
     * Show what a gesture would draw — a path in graph units, styled like a drawing — or
     * nothing with `null`.
     */
    public setPreview(d: string | null, style?: { color: string, lineWidth: number, lineStyle?: DrawingLineStyle }, at?: Point): void {
        if (d === null) {
            this.preview.replaceChildren()
            return
        }
        const path = svg('path', { class: 'pvt-drawing-line pvt-drawing-preview', d })
        // A path drawn at 0, 0 — a shape's outline — placed where it would land.
        if (at) path.setAttribute('transform', `translate(${at.x},${at.y})`)
        if (style) lineStyle(path, style)
        this.preview.replaceChildren(path)
    }

    /**
     * Show the arrow a gesture would make, as it would be drawn: its route, where its ends
     * would meet what they attach to, its heads.
     */
    public previewArrow(arrow: Drawing): void {
        const geometry = this.arrowGeometry(arrow)
        if (!geometry) return this.setPreview(null)
        this.setPreview(geometry.d, arrow)
        this.preview.append(this.heads(arrow, geometry.tips.start, geometry.tips.end))
    }

    /**
     * Outline what these arrow ends attach to, so it shows before the pointer is
     * released; free points are left out. The canvas cursor says whether the pointer is
     * over something to attach to. `[]` clears both.
     */
    public showTargets(ends: Array<ArrowEnd | null | undefined>, cursor = true): void {
        const scale = this.zoomScale()
        // The pointer moves far more often than what it is over changes: draw only a change.
        const shown = JSON.stringify([ends, scale, cursor])
        if (shown === this.shownTargets) return
        this.shownTargets = shown
        const pad = 5 / scale
        const marks = ends.flatMap(end => {
            const target = end ? this.targetBox(end) : null
            if (!end || !target) return []
            const { x, y, width, height } = target.box
            // An end on a connection point lights it; one anywhere else on the target
            // floats, and the whole outline says so.
            const at = 'at' in end ? end.at : undefined
            const ring = svg(target.node ? 'ellipse' : 'rect', target.node
                ? { class: 'pvt-drawing-target', cx: x + width / 2, cy: y + height / 2, rx: width / 2 + pad, ry: height / 2 + pad }
                : { class: 'pvt-drawing-target', x: x - pad, y: y - pad, width: width + pad * 2, height: height + pad * 2, rx: 6 / scale })
            ring.style.strokeWidth = `${2 / scale}px`
            ring.classList.toggle('is-floating', !at)
            const points = this.anchors(target).map(anchor => {
                const taken = !!at && Math.abs(at[0] - anchor.at[0]) < 0.002 && Math.abs(at[1] - anchor.at[1]) < 0.002
                const dot = svg('circle', { class: 'pvt-drawing-anchor', cx: anchor.point.x, cy: anchor.point.y, r: (taken ? 6 : 4) / scale })
                dot.classList.toggle('is-taken', taken)
                dot.style.strokeWidth = `${1.5 / scale}px`
                return dot
            })
            return [ring, ...points]
        })
        this.targets.replaceChildren(...marks)
        if (!cursor) return
        const last = ends[ends.length - 1]
        this.setCursor(ends.length ? (last && arrowEndTarget(last) ? 'attach' : null) : null)
    }

    /**
     * Where an end fixed at `at` is. On a shape, kept on the outline that way: the shape
     * may have changed since, and its box's side is not always its own.
     */
    private fixedPoint({ box, drawing }: { box: Box, drawing?: Drawing }, at: ArrowAnchor): Point {
        const p = { x: box.x + at[0] * box.width, y: box.y + at[1] * box.height }
        if (drawing?.kind !== 'shape' || drawing.shape === 'text') return p
        const c = center(box)
        return shapeBorder(drawing.shape, box, { x: c.x + (p.x - c.x) * 100, y: c.y + (p.y - c.y) * 100 })
    }

    /**
     * Where an arrow end can be fixed on a target: on its outline, the middle and the
     * quarters of each side of a box, eight points round a node, none on a pen stroke.
     */
    private anchors(target: { box: Box, node?: Node, drawing?: Drawing }): Array<{ at: ArrowAnchor, point: Point }> {
        const { box, node, drawing } = target
        // A hand-drawn line's box is mostly empty: an arrow only floats onto it.
        if (drawing?.kind === 'stroke') return []
        const c = center(box)
        const places: Array<[number, number]> = node
            ? [[0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5], [0, 0]]
            : [[0.25, 0], [0.5, 0], [0.75, 0], [1, 0.25], [1, 0.5], [1, 0.75], [0.75, 1], [0.5, 1], [0.25, 1], [0, 0.75], [0, 0.5], [0, 0.25]]
        return places.map(([u, v]) => {
            const onBox = { x: box.x + u * box.width, y: box.y + v * box.height }
            let point = onBox
            if (node) {
                // On the node's own rim, the way of that point of its box.
                const length = Math.hypot(onBox.x - c.x, onBox.y - c.y) || 1
                const [ux, uy] = [(onBox.x - c.x) / length, (onBox.y - c.y) / length]
                const reach = this.nodeDrawer.borderReach(node, ux, uy, 0)
                point = { x: c.x + ux * reach, y: c.y + uy * reach }
            } else if (drawing?.kind === 'shape' && drawing.shape !== 'text') {
                point = shapeBorder(drawing.shape, box, onBox)
            }
            const fraction = (n: number) => Math.round(n * 1000) / 1000
            return { at: [fraction((point.x - box.x) / (box.width || 1)), fraction((point.y - box.y) / (box.height || 1))], point }
        })
    }

    /** The section lighting up for a moment: something went in. */
    public welcome(section: Drawing): void {
        const flash = svg('rect', { class: 'pvt-drawing-welcome-section', x: section.x, y: section.y, width: section.width, height: section.height, rx: 16 })
        flash.style.strokeWidth = `${3 / this.zoomScale()}px`
        this.targets.append(flash)
        // Gone with its animation, whatever the target layer does in between.
        flash.addEventListener('animationend', () => flash.remove(), { once: true })
    }

    /**
     * Override the cursor over the whole graph while a gesture runs, since the pointer
     * leaves the element that started it: `attach` over a target, `grabbing` while an
     * end is carried, `move` while a drawing is. `null` gives the cursors back.
     */
    public setCursor(cursor: 'attach' | 'grabbing' | 'move' | null): void {
        const root = this.back.ownerSVGElement
        if (cursor) root?.setAttribute('data-draw-cursor', cursor)
        else root?.removeAttribute('data-draw-cursor')
    }

    /** Let go of what an arrow end is attached to: it stays where it is, as a free point. */
    public detach(arrow: Drawing, key: 'from' | 'to'): void {
        const geometry = this.arrowGeometry(arrow)
        if (!geometry) return
        const p = geometry.ends[key === 'from' ? 0 : 1]
        arrow[key] = { x: Math.round(p.x), y: Math.round(p.y) }
        this.graph.drawingManager.editDrawing(arrow)
    }

    /**
     * Write the drawing's text where it shows, as a double-click on it does: a field over
     * the text, in its size and colour, growing with its lines. Escape, Ctrl+Enter or a
     * click elsewhere ends it; every keystroke is the drawing's text at once.
     */
    public edit(drawing: Drawing): void {
        if (drawing.kind === 'stroke' || (drawing.kind === 'section' && !drawing.titled) || !this.editable()) return
        this.select(drawing)
        this.editor?.close()
        let area = this.textArea(drawing)
        if (!area) return
        const fo = svg('foreignObject', { x: area.x, y: area.y, width: area.width, height: area.height, class: 'pvt-drawing-editor' })
        const field = document.createElementNS(XHTML_NS, 'textarea') as HTMLTextAreaElement
        field.className = 'pvt-drawing-editor-field'
        field.value = drawing.text
        field.style.fontSize = `${drawing.textSize}px`
        textStyle(field, drawing)
        field.classList.toggle('is-plain', drawing.kind === 'shape' && drawing.shape === 'text')
        field.setAttribute('aria-label', this.graph.i18n.t('draw.panel.text'))
        fo.append(field)
        // `[[` offers the graph's nodes, as in a note. Made first, so its keys are seen first.
        const typeahead = nodeReferenceTypeahead(field, this.graph)
        // Lines are broken only where the writer breaks them. Text that runs past its room
        // pushes the box out, right and down, never in; an arrow's label just grows.
        field.wrap = 'off'
        const fit = (grow = true) => {
            if (!area) return
            field.style.height = '0'
            const height = field.scrollHeight
            const width = field.scrollWidth
            field.style.height = '100%'
            // A section's title has the whole section to fill before it pushes it out; a
            // shape's text, the room the shape gives it.
            const room = drawing.kind === 'section'
                ? { width: drawing.width - 28, height: drawing.height - 24 }
                : area
            const over = { x: Math.max(0, width - room.width), y: Math.max(0, height - room.height) }
            if (grow && drawing.isBox() && (over.x || over.y)) {
                drawing.width = Math.ceil(drawing.width + over.x)
                drawing.height = Math.ceil(drawing.height + over.y)
                area = this.textArea(drawing) ?? area
                this.render()
            }
            setAttrs(fo, { x: area.x, y: area.y, width: Math.max(area.width, width), height: Math.max(area.height, height) })
        }
        // Keep the canvas, the zoom and the shortcuts out of the typing.
        for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick', 'keydown', 'wheel']) {
            field.addEventListener(type, e => e.stopPropagation())
        }
        field.addEventListener('input', () => {
            drawing.text = field.value
            fit()
            this.fitText(drawing)
            this.graph.drawingManager.editDrawing(drawing)
        })
        field.addEventListener('keydown', event => {
            // A key the open reference list took is not the editor's.
            if (event.defaultPrevented) return
            if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) {
                event.preventDefault()
                close()
            }
        })
        const close = () => {
            if (this.editor?.drawing !== drawing) return
            this.editor = null
            typeahead.destroy()
            // Focus back to the graph, or its shortcuts — Ctrl+Z first — stop answering.
            const refocus = document.activeElement === field || document.activeElement === document.body
            fo.remove()
            if (refocus) this.back.ownerSVGElement?.closest<HTMLElement>('[tabindex]')?.focus({ preventScroll: true })
            this.render()
        }
        field.addEventListener('blur', close)
        // A drawing moved while its text is written takes the field with it.
        const follow = () => {
            const moved = this.textArea(drawing)
            if (!moved) return
            area = moved
            setAttrs(fo, { x: moved.x, y: moved.y })
        }
        this.editor = { drawing, close, follow }
        this.editLayer.replaceChildren(fo)
        this.render()
        // A text that already wraps in its box goes on wrapping there, as it is drawn: the
        // box was given its width. Opening it changes nothing; only writing can.
        if (drawing.kind === 'shape' && field.scrollWidth > area.width + 1) {
            field.wrap = 'soft'
            field.classList.add('is-wrapped')
        }
        fit(false)
        // The caret at the end of the text, ready to go on writing.
        field.focus({ preventScroll: true })
        field.setSelectionRange(field.value.length, field.value.length)
        this.listeners.forEach(l => l.edit?.(drawing))
    }

    /** Where a drawing's text is written, in graph units: its title band, its room, its label. */
    private textArea(drawing: Drawing): Box | null {
        const line = drawing.textSize * 1.5
        if (drawing.kind === 'section') return { x: drawing.x + 14, y: drawing.y + 12, width: Math.max(80, drawing.width - 28), height: line }
        if (drawing.kind === 'shape') {
            const { width: w, height: h } = drawing
            const caption = drawing.shape !== 'text' && !!drawing.image
            const room = caption ? { x: 0, y: h + 4, width: w, height: line } : textBox(drawing.shape, w, h)
            return { x: drawing.x + room.x, y: drawing.y + room.y, width: room.width, height: room.height }
        }
        const geometry = this.arrowGeometry(drawing)
        if (!geometry) return null
        const [dx, dy] = drawing.labelOffset ?? [0, 0]
        const width = 220
        return { x: geometry.middle.x + dx - width / 2, y: geometry.middle.y + dy - line / 2, width, height: line }
    }

    /** Whether this drawing's text is being written on the canvas, so it is not drawn twice. */
    private writing(drawing: Drawing): boolean {
        return this.editor?.drawing === drawing
    }

    /** Redraw everything: after the drawings changed. */
    public render(): void {
        const kept = this.selectedIds.filter(id => this.graph.drawingManager.getDrawing(id)?.visible)
        if (kept.length !== this.selectedIds.length) {
            this.selectedIds = kept
            const selected = this.getSelected()
            this.listeners.forEach(l => l.selectionChange?.(selected))
        }
        const drawings = this.graph.drawingManager.getVisibleDrawings()
        const editable = this.editable()
        // Sections first, the furthest back; then shapes and strokes in drawing order; arrows on top of them.
        const sorted = [...drawings].sort((a, b) => layerOf(a) - layerOf(b))
        // Behind the graph, or over it when brought all the way to the front.
        const bodies = (over: boolean) => sorted.filter(d => d.overGraph === over).map(d => this.drawBody(d, editable)).filter((g): g is SVGGElement => g !== null)
        this.back.replaceChildren(...bodies(false))
        this.over.replaceChildren(...bodies(true))
        drawings.forEach(d => d.clearDirty())
        this.editor?.follow()
        this.renderFront(editable)
    }

    /** Move the arrows to where their ends are now: on every tick, a node may have moved. */
    public tick(): void {
        if (this.frame) return
        this.frame = requestAnimationFrame(() => {
            this.frame = 0
            const arrows = this.graph.drawingManager.getVisibleDrawings().filter(d => d.kind === 'arrow' && d.isAttached())
            if (!arrows.length) return
            for (const arrow of arrows) {
                const g = (arrow.overGraph ? this.over : this.back).querySelector<SVGGElement>(`g[data-drawing="${arrow.domID}"]`)
                if (g) this.paintArrow(g, arrow, this.editable())
            }
            this.renderFront(this.editable())
        })
    }

    public destroy(): void {
        cancelAnimationFrame(this.frame)
        this.back.remove()
        this.over.remove()
        this.front.remove()
        this.preview.remove()
        this.targets.remove()
        this.editor?.close()
        this.editLayer.remove()
        this.setCursor(null)
        this.listeners = []
    }

    /* ---------- bodies ---------- */

    private drawBody(drawing: Drawing, editable: boolean): SVGGElement | null {
        const g = svg('g', { class: `pvt-drawing pvt-drawing-${drawing.kind}`, 'data-drawing': drawing.domID })
        g.classList.toggle('is-selected', this.selectedIds.includes(drawing.id))
        if (drawing.opacity !== 1) g.style.opacity = String(drawing.opacity)
        if (drawing.shadow) g.style.filter = SHADOW
        if (drawing.kind === 'arrow') {
            if (!this.paintArrow(g, drawing, editable)) return null
        } else if (drawing.kind === 'stroke') {
            this.paintStroke(g, drawing)
        } else {
            g.setAttribute('transform', `translate(${drawing.x},${drawing.y})`)
            if (drawing.kind === 'section') this.paintSection(g, drawing)
            else this.paintShape(g, drawing)
        }
        if (editable) this.bindBody(g, drawing)
        return g
    }

    private paintSection(g: SVGGElement, drawing: Drawing): void {
        const frame = svg('rect', { class: 'pvt-drawing-section-frame', width: drawing.width, height: drawing.height, rx: 16 })
        this.paintOutline(g, frame, drawing)
        if (!drawing.titled || !drawing.text || this.writing(drawing)) return
        // The title is Markdown, ruled off under its last line.
        const pad = 20
        const fo = svg('foreignObject', { class: 'pvt-drawing-text-box', x: pad, y: pad - 6, width: Math.max(0, drawing.width - pad * 2), height: Math.max(0, drawing.height - pad) })
        const title = this.markdownBox('pvt-drawing-section-title', drawing.text, drawing.textSize)
        textStyle(title, drawing)
        title.style.borderBottomColor = drawing.color
        fo.append(title)
        g.append(fo)
    }

    /**
     * A box's outline into `g`: its line, its fill laid as `fillStyle` says, and roughened
     * by hand when the drawing is sketchy. What the outline needs to be painted — a fill
     * pattern, a filter — goes in with it, so the drawing carries it into an export.
     */
    private paintOutline(g: SVGGElement, outline: SVGElement, drawing: Drawing): void {
        lineStyle(outline, drawing)
        outline.style.fill = drawing.fillStyle === 'solid' ? drawing.fill : `url(#${this.fillPattern(g, drawing)})`
        if (drawing.sketchy) outline.style.filter = `url(#${this.roughness(g, drawing)})`
        g.append(outline)
    }

    /** Lines or dots in the line's colour, over the fill: the pattern's id. */
    private fillPattern(g: SVGGElement, drawing: Drawing): string {
        const id = `${drawing.domID}-fill`
        const tile = 10
        const hatched = drawing.fillStyle === 'hatched'
        const pattern = svg('pattern', { id, patternUnits: 'userSpaceOnUse', width: tile, height: tile, ...(hatched ? { patternTransform: 'rotate(45)' } : {}) })
        if (drawing.fill !== 'none') {
            const ground = svg('rect', { width: tile, height: tile })
            ground.style.fill = drawing.fill
            pattern.append(ground)
        }
        const mark = hatched
            ? svg('line', { x1: tile / 2, y1: 0, x2: tile / 2, y2: tile })
            : svg('circle', { cx: tile / 2, cy: tile / 2, r: 1.4 })
        mark.style.stroke = hatched ? drawing.color : 'none'
        mark.style.strokeWidth = '1.5px'
        mark.style.fill = hatched ? 'none' : drawing.color
        mark.style.opacity = '0.5'
        pattern.append(mark)
        g.append(pattern)
        return id
    }

    /** A filter that wobbles a line as a hand would: the filter's id. Seeded by the drawing, so it keeps its wobble. */
    private roughness(g: SVGGElement, drawing: Drawing): string {
        const id = `${drawing.domID}-rough`
        let seed = 0
        for (const c of drawing.id) seed = (seed * 31 + c.charCodeAt(0)) % 1000
        const filter = svg('filter', { id, x: '-5%', y: '-5%', width: '110%', height: '110%' })
        filter.append(
            svg('feTurbulence', { type: 'fractalNoise', baseFrequency: 0.035, numOctaves: 2, seed }),
            svg('feDisplacementMap', { in: 'SourceGraphic', scale: 3 + drawing.lineWidth, xChannelSelector: 'R', yChannelSelector: 'G' }),
        )
        g.append(filter)
        return id
    }

    /** A box of rendered Markdown, in a drawing's text size. */
    private markdownBox(className: string, text: string, size: number): HTMLDivElement {
        const box = document.createElementNS(XHTML_NS, 'div') as HTMLDivElement
        box.className = `${className} pvt-markdown`
        box.style.fontSize = `${size}px`
        // A drawing's lines break where they were typed, as on the canvas while it is written.
        this.markdown.renderText(text, box, true)
        return box
    }

    private paintShape(g: SVGGElement, drawing: Drawing): void {
        const { width: w, height: h } = drawing
        // The whole box takes the pointer, even where the outline is thin or absent.
        g.append(svg('rect', { class: 'pvt-drawing-hit', width: w, height: h }))
        if (drawing.shape === 'text' && drawing.fill !== 'none') {
            // A text can sit on a ground of its own, to stand out from what is under it.
            const ground = svg('rect', { class: 'pvt-drawing-ground', width: w, height: h, rx: 4 })
            ground.style.fill = drawing.fill
            g.append(ground)
        }
        if (drawing.shape !== 'text') {
            const outline = svg('path', { class: 'pvt-drawing-outline', d: outlinePath(drawing.shape, w, h) })
            this.paintOutline(g, outline, drawing)
            if (drawing.image && drawing.imageFit === 'fill') {
                // The whole shape covered, cut to its outline, and the outline drawn again over it.
                const clip = svg('clipPath', { id: `${drawing.domID}-clip` })
                clip.append(svg('path', { d: outlinePath(drawing.shape, w, h) }))
                const picture = svg('image', { href: drawing.image, width: w, height: h, preserveAspectRatio: 'xMidYMid slice', 'clip-path': `url(#${drawing.domID}-clip)` })
                const rim = outline.cloneNode() as SVGPathElement
                rim.style.fill = 'none'
                rim.style.filter = outline.style.filter
                g.append(clip, picture, rim)
            } else if (drawing.image) {
                // A picture inside the shape, in the room its text would have had.
                g.append(this.picture(drawing, textBox(drawing.shape, w, h)))
            }
        }
        if (!drawing.text || this.writing(drawing)) return
        // Under a picture as a caption; inside any other shape, wrapped to its room.
        const caption = drawing.shape !== 'text' && !!drawing.image
        const box = caption ? { x: 0, y: h + 4, width: w, height: drawing.textSize * 3 } : textBox(drawing.shape, w, h)
        g.append(this.textBlock(drawing, box, caption))
    }

    /** A shape's text, laid in `box`. */
    private textBlock(drawing: Drawing, box: Box, caption: boolean): SVGForeignObjectElement {
        const fo = svg('foreignObject', { x: box.x, y: box.y, width: box.width, height: box.height, class: 'pvt-drawing-text-box' })
        const div = document.createElementNS(XHTML_NS, 'div') as HTMLDivElement
        div.className = 'pvt-drawing-text'
        textStyle(div, drawing)
        div.style.justifyContent = JUSTIFY[drawing.align]
        // A caption hangs from the picture's foot.
        div.style.alignItems = ALIGN_ITEMS[caption ? 'top' : drawing.valign]
        // One block inside, so the box centres the whole text however many paragraphs it has.
        div.append(this.markdownBox('pvt-drawing-text-body', drawing.text, drawing.textSize))
        fo.append(div)
        return fo
    }

    /**
     * Make a text's box tall enough for what it says, at its width: its text keeps its
     * size, so the box is what gives. Any other shape keeps its size, its text showing past it.
     */
    public fitText(drawing: Drawing): void {
        if (drawing.kind !== 'shape' || drawing.shape !== 'text' || !drawing.text) return
        const fo = this.textBlock(drawing, { x: 0, y: 0, width: drawing.width, height: drawing.height }, false)
        this.editLayer.append(fo)
        const needed = fo.querySelector<HTMLElement>('.pvt-drawing-text-body')?.offsetHeight ?? 0
        fo.remove()
        drawing.height = Math.max(drawing.height, Math.ceil(needed))
    }

    /** The shape's picture, scaled by `imageScale` about the middle of its room. */
    private picture(drawing: Drawing, room: Box): SVGImageElement {
        const s = drawing.imageScale
        const width = room.width * s
        const height = room.height * s
        return svg('image', {
            href: drawing.image ?? '',
            x: room.x + (room.width - width) / 2, y: room.y + (room.height - height) / 2, width, height,
            preserveAspectRatio: 'xMidYMid meet',
        })
    }

    private paintStroke(g: SVGGElement, drawing: Drawing): void {
        // A hand's many points are smoothed; a few placed on purpose stay straight lines.
        const d = drawing.points.length > STRAIGHT_STROKE ? smoothPath(drawing.points) : polylinePath(drawing.points.map(([x, y]) => ({ x, y })))
        const line = svg('path', { class: 'pvt-drawing-line', d })
        lineStyle(line, drawing)
        g.append(svg('path', { class: 'pvt-drawing-line-hit', d }), line)
        if (drawing.heads !== 'none' && drawing.points.length > 1) {
            const tips = strokeTips(drawing.points, 6 + drawing.lineWidth * 3)
            g.append(this.heads(drawing, tips.start, tips.end))
        }
    }

    /** The heads of an arrow or a stroke, at its two tips. */
    private heads(drawing: Drawing, start: [Point, Point], end: [Point, Point]): SVGPathElement {
        const heads = svg('path', { class: 'pvt-drawing-heads', d: arrowHeads(drawing.heads, start, end, 8 + drawing.lineWidth * 2.5, drawing.headShape) })
        heads.style.stroke = drawing.color
        heads.style.strokeWidth = `${drawing.lineWidth}px`
        heads.style.fill = isSolidHead(drawing.headShape) ? drawing.color : 'none'
        return heads
    }

    /** Draw an arrow into `g`. `false` when an end is gone. */
    private paintArrow(g: SVGGElement, drawing: Drawing, editable: boolean): boolean {
        const geometry = this.arrowGeometry(drawing)
        if (!geometry) {
            g.replaceChildren()
            return false
        }
        const line = svg('path', { class: 'pvt-drawing-line', d: geometry.d })
        lineStyle(line, drawing)
        if (drawing.animated) {
            // Dashes run from start to end, a whole dash and gap each turn; a solid line is dashed for it.
            const [dash, gap] = dashes(drawing.lineStyle, drawing.lineWidth) ?? [drawing.lineWidth * 4, drawing.lineWidth * 3]
            line.style.strokeDasharray = `${dash} ${gap}`
            line.style.setProperty('--pvt-flow-period', `${dash + gap}px`)
            line.classList.add('is-flowing')
        }
        const heads = this.heads(drawing, geometry.tips.start, geometry.tips.end)
        g.replaceChildren(...(editable ? [svg('path', { class: 'pvt-drawing-line-hit', d: geometry.d })] : []), line, heads)
        return true
    }

    /* ---------- the front: labels and handles ---------- */

    /**
     * The view zoomed or panned: what is sized in screen pixels, the selection's handles,
     * keeps its size. What an end could attach to is outlined again as the pointer moves.
     */
    public zoomed(): void {
        if (!this.getSelected() || this.zoomScale() === this.handleScale) return
        this.showTargets([], false)
        this.renderFront(this.editable())
    }

    private renderFront(editable: boolean): void {
        this.handleScale = this.zoomScale()
        const children: SVGElement[] = []
        for (const arrow of this.graph.drawingManager.getVisibleDrawings()) {
            if (arrow.kind !== 'arrow' || !arrow.text || this.writing(arrow)) continue
            const geometry = this.arrowGeometry(arrow)
            if (geometry) children.push(this.arrowLabel(arrow, geometry.middle, editable))
        }
        // While its text is written, the field is what is outlined: not the whole drawing too.
        const selected = editable ? this.getSelected() : null
        if (selected && !this.writing(selected)) children.push(...this.handles(selected))
        this.front.replaceChildren(...children)
    }

    private arrowLabel(arrow: Drawing, middle: Point, editable: boolean): SVGGElement {
        const [dx, dy] = arrow.labelOffset ?? [0, 0]
        const g = svg('g', { class: 'pvt-drawing-label', 'data-drawing': arrow.domID, transform: `translate(${middle.x + dx},${middle.y + dy})` })
        // Room enough around the middle; the label itself is centred in it and sized to its text.
        const width = 480
        const height = arrow.textSize * 1.4 * (arrow.text.split('\n').length + 2) + 12
        const fo = svg('foreignObject', { x: -width / 2, y: -height / 2, width, height })
        const label = this.markdownBox('pvt-drawing-label-body', arrow.text, arrow.textSize)
        textStyle(label, arrow)
        const frame = document.createElementNS(XHTML_NS, 'div') as HTMLDivElement
        frame.className = 'pvt-drawing-label-frame'
        frame.append(label)
        fo.append(frame)
        g.append(fo)
        if (editable) {
            this.drag(g, () => {
                this.select(arrow)
                const from = arrow.labelOffset ?? [0, 0]
                return {
                    move: (mx, my) => {
                        arrow.labelOffset = [Math.round(from[0] + mx), Math.round(from[1] + my)]
                        g.setAttribute('transform', `translate(${middle.x + arrow.labelOffset[0]},${middle.y + arrow.labelOffset[1]})`)
                    },
                    end: () => this.graph.drawingManager.editDrawing(arrow),
                }
            })
            g.addEventListener('dblclick', event => this.requestEdit(event, arrow))
        }
        return g
    }

    /** The selected drawing's handles: a box's corner, an arrow's two ends. */
    private handles(drawing: Drawing): SVGElement[] {
        const scale = this.zoomScale()
        // A pen stroke is framed, as a box is, so its reach shows; a line is thin to aim at,
        // so once selected the whole frame takes it, to move it.
        if (drawing.kind === 'stroke') {
            const box = drawing.getBox()
            if (!box) return []
            const frame = this.selectionFrame(box, scale)
            frame.classList.add('is-grip')
            this.bindBody(frame, drawing)
            return [frame]
        }
        if (drawing.isBox()) {
            const size = HANDLE / scale
            // The box itself, outlined: a text or a picture has no frame of its own.
            const frame = this.selectionFrame(drawing, scale)
            const handle = svg('rect', {
                class: 'pvt-drawing-handle pvt-drawing-resize',
                x: drawing.x + drawing.width - size / 2, y: drawing.y + drawing.height - size / 2, width: size, height: size, rx: size / 4,
            })
            this.drag(handle, () => {
                const from = { width: drawing.width, height: drawing.height }
                // A section cannot shrink past what it holds: read once, as the drag starts.
                const least = this.contentsExtent(drawing)
                // Only the box changes: its text keeps the size the panel gave it.
                return {
                    move: (dx, dy) => {
                        drawing.width = Math.round(Math.max(MIN_SIZE, least.width, from.width + dx))
                        drawing.height = Math.round(Math.max(MIN_SIZE, least.height, from.height + dy))
                        this.fitText(drawing)
                        this.render()
                    },
                    end: () => {
                        // Made bigger, it takes in what it now covers.
                        this.graph.drawingManager.capture(drawing)
                        this.graph.drawingManager.settle(drawing)
                    },
                }
            })
            return [frame, handle]
        }
        if (drawing.kind !== 'arrow') return []
        const geometry = this.arrowGeometry(drawing)
        if (!geometry) return []
        const ends = (['from', 'to'] as const).map((key, i) => {
            const p = geometry.ends[i]
            const handle = svg('circle', { class: 'pvt-drawing-handle pvt-drawing-end', cx: p.x, cy: p.y, r: 6 / scale })
            this.drag(handle, () => ({
                move: (_dx, _dy, event) => {
                    // While dragged, the end follows the pointer, and what it would land on shows.
                    const p = this.toGraph(event)
                    drawing[key] = p
                    this.render()
                    this.showTargets([this.endAt(p, drawing.id)])
                    if (this.back.ownerSVGElement?.dataset.drawCursor !== 'attach') this.setCursor('grabbing')
                },
                end: event => {
                    drawing[key] = this.endAt(this.toGraph(event), drawing.id)
                    this.showTargets([])
                    this.graph.drawingManager.settle(drawing)
                },
            }))
            return handle
        })
        return [...ends, ...(geometry.legs ? this.legHandles(drawing, geometry.legs, scale) : this.bendHandles(drawing, geometry.ends, scale))]
    }

    /** A dashed outline round a selected drawing's box, a little out from it. */
    private selectionFrame(box: Box, scale: number): SVGRectElement {
        const pad = 4 / scale
        const frame = svg('rect', {
            class: 'pvt-drawing-selection',
            x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2, rx: 4 / scale,
        })
        frame.style.strokeWidth = `${1.5 / scale}px`
        frame.style.strokeDasharray = `${5 / scale} ${3 / scale}`
        return frame
    }

    /**
     * How far right and down a section's contents reach from its corner, with a margin:
     * the size it cannot be made smaller than. Only what lies wholly inside counts: a
     * smaller section half out does not hold it open. Nothing for a shape, or an empty section.
     */
    private contentsExtent(section: Drawing): { width: number, height: number } {
        const manager = this.graph.drawingManager
        if (section.kind !== 'section') return { width: 0, height: 0 }
        const pad = 12
        const boxes = [
            ...manager.contentsOf(section).flatMap(d => d.getBox() ?? []),
            ...manager.nodesIn(section).map(node => this.nodeBox(node)),
            ...manager.notesIn(section),
        ]
        const within = (box: Box) => box.x >= section.x && box.y >= section.y
            && box.x + box.width <= section.x + section.width && box.y + box.height <= section.y + section.height
        return boxes.filter(within).reduce((least, box) => ({
            width: Math.max(least.width, box.x + box.width - section.x + pad),
            height: Math.max(least.height, box.y + box.height - section.y + pad),
        }), { width: 0, height: 0 })
    }

    /**
     * An arrow's bends, to drag or double-click away, and between each two points a
     * smaller one: dragged, it puts in a new bend there.
     */
    private bendHandles(arrow: Drawing, [a, b]: [Point, Point], scale: number): SVGElement[] {
        const points = [a, ...arrow.bends.map(([x, y]) => ({ x, y })), b]
        const bends = arrow.bends.map(([x, y], i) => {
            const handle = svg('circle', { class: 'pvt-drawing-handle pvt-drawing-bend', cx: x, cy: y, r: 5 / scale })
            this.drag(handle, () => this.bendDrag(arrow, i))
            handle.addEventListener('dblclick', () => {
                arrow.bends.splice(i, 1)
                this.graph.drawingManager.editDrawing(arrow)
            })
            return handle
        })
        const ghosts = points.slice(1).map((q, i) => {
            const p = points[i]
            const handle = svg('circle', { class: 'pvt-drawing-handle pvt-drawing-bend-new', cx: (p.x + q.x) / 2, cy: (p.y + q.y) / 2, r: 4 / scale })
            this.drag(handle, () => {
                arrow.bends.splice(i, 0, [Math.round((p.x + q.x) / 2), Math.round((p.y + q.y) / 2)])
                return this.bendDrag(arrow, i)
            })
            return handle
        })
        return [...ghosts, ...bends]
    }

    /** Carry bend `i` with the pointer, in whole graph units. */
    private bendDrag(arrow: Drawing, i: number): { move: (dx: number, dy: number, event: PointerEvent) => void, end: () => void } {
        return {
            move: (_dx, _dy, event) => {
                const p = this.toGraph(event)
                arrow.bends[i] = [p.x, p.y]
                this.render()
                this.setCursor('grabbing')
            },
            end: () => {
                this.setCursor(null)
                this.graph.drawingManager.editDrawing(arrow)
            },
        }
    }

    /**
     * An elbow arrow's grips: one in the middle of each leg between its lead-outs. A grip
     * slides its leg across — a level leg up and down, an upright one left and right —
     * and the turns follow; a double-click gives the arrow back its own route.
     */
    private legHandles(arrow: Drawing, points: Point[], scale: number): SVGElement[] {
        const title = this.graph.i18n.t('draw.elbow.leg.title')
        const grips: SVGElement[] = []
        for (let k = 1; k < points.length - 2; k++) {
            const [p, q] = [points[k], points[k + 1]]
            const length = Math.hypot(q.x - p.x, q.y - p.y)
            // A leg too short to take hold of at this zoom gets no grip.
            if (length * scale < 16) continue
            const flat = Math.abs(p.y - q.y) < 1
            const [long, short] = [14 / scale, 6 / scale]
            const grip = svg('rect', {
                class: `pvt-drawing-handle pvt-drawing-leg ${flat ? 'is-level' : 'is-upright'}`,
                x: (p.x + q.x) / 2 - (flat ? long : short) / 2, y: (p.y + q.y) / 2 - (flat ? short : long) / 2,
                width: flat ? long : short, height: flat ? short : long, rx: short / 2,
            })
            const tip = svg('title', {})
            tip.textContent = title
            grip.append(tip)
            this.drag(grip, () => {
                const from = points.map(point => ({ ...point }))
                const start = flat ? p.y : p.x
                // What the leg snaps to: where it would line up with the legs either side.
                const lines = [from[k - 1], from[k + 2]].filter(Boolean).map(point => flat ? point.y : point.x)
                return {
                    move: (dx, dy) => {
                        let to = start + (flat ? dy : dx)
                        const near = lines.find(line => Math.abs(line - to) * scale < SNAP)
                        if (near !== undefined) to = near
                        arrow.bends = slideLeg(from, k, to).map(({ x, y }) => [x, y])
                        this.render()
                    },
                    end: () => this.graph.drawingManager.editDrawing(arrow),
                }
            })
            grip.addEventListener('dblclick', event => {
                event.stopPropagation()
                arrow.bends = []
                this.graph.drawingManager.editDrawing(arrow)
            })
            grips.push(grip)
        }
        return grips
    }

    /* ---------- gestures ---------- */

    private bindBody(g: SVGElement, drawing: Drawing): void {
        this.drag(g, event => {
            // Shift adds it to the selection or takes it out, and moves nothing.
            if (event.shiftKey) {
                this.toggleSelected(drawing)
                return null
            }
            // Dragged from inside a selection, the whole selection moves.
            const moving = this.selectedIds.includes(drawing.id) ? this.getSelection() : [drawing]
            if (moving.length === 1) this.select(drawing)
            const manager = this.graph.drawingManager
            // A section carries what lies inside it, read once as the drag starts.
            const carried = [...new Set(moving.flatMap(d => [d, ...manager.contentsOf(d)]))]
            // And the nodes standing in it, pinned so the layout leaves them there.
            const nodes = [...new Set(moving.flatMap(d => manager.nodesIn(d)))]
            nodes.forEach(node => node.freeze())
            const notes = [...new Set(moving.flatMap(d => manager.notesIn(d)))]
            let moved: [number, number] = [0, 0]
            return {
                move: (dx, dy) => {
                    // A section on the move shows what it carries as selected with it, so it
                    // is plain what goes where: its drawings here, its nodes in the graph.
                    if (moved[0] === 0 && moved[1] === 0 && carried.length > moving.length) {
                        this.selectMany(carried)
                        if (nodes.length) this.graph.renderer.getGraphInteraction()?.selectNodes(nodes.map(node => ({ node, element: node.getGraphElement() })))
                    }
                    // In whole graph units, so the drawing's data stays readable.
                    const step: [number, number] = [Math.round(dx), Math.round(dy)]
                    carried.forEach(d => d.translate(step[0] - moved[0], step[1] - moved[1]))
                    for (const node of nodes) {
                        node.x = node.fx = (node.x ?? 0) + step[0] - moved[0]
                        node.y = node.fy = (node.y ?? 0) + step[1] - moved[1]
                    }
                    if (nodes.length) this.graph.nextTickFor(nodes)
                    for (const note of notes) {
                        note.setPosition(note.x + step[0] - moved[0], note.y + step[1] - moved[1])
                        this.graph.noteManager.editNote(note)
                    }
                    moved = step
                    this.render()
                    // The section a drawing would drop into. What a section carries just moves
                    // with it, and passing over things does not take them in: outlining it
                    // all would read as a selection.
                    const section = drawing.kind === 'section' || moving.length > 1 ? undefined : manager.landingSection(drawing)
                    this.showTargets(section ? [{ drawing: section.id }] : [])
                    this.setCursor('move')
                },
                end: () => {
                    this.showTargets([])
                    this.setCursor(null)
                    // Dropped, it goes in the section it lands in; what it carries stays its own.
                    if (moving.length > 1) manager.editDrawings(carried)
                    else manager.settle(drawing, carried)
                },
            }
        })
        g.addEventListener('dblclick', event => this.requestEdit(event, drawing))
        // A right-click opens the drawings' menu: for the selection if it holds this one.
        g.addEventListener('contextmenu', event => {
            const menu = this.graph.UIManager?.contextMenu
            if (!menu) return
            event.preventDefault()
            event.stopPropagation()
            if (!this.selectedIds.includes(drawing.id)) this.select(drawing)
            menu.openForDrawings(event, this.getSelection())
        })
    }

    private requestEdit(event: MouseEvent, drawing: Drawing): void {
        event.stopPropagation()
        this.edit(drawing)
    }

    /**
     * A pointer drag in graph units. `begin` runs on the press; `move` and `end` only once
     * the pointer has moved, so a click stays a click.
     */
    private drag(target: SVGElement, begin: (event: PointerEvent) => { move: (dx: number, dy: number, event: PointerEvent) => void, end: (event: PointerEvent) => void } | null): void {
        // Keep the zoom, the lasso and the canvas click from seeing a gesture on a drawing.
        for (const type of ['mousedown', 'touchstart', 'click', 'dblclick']) target.addEventListener(type, e => e.stopPropagation())
        target.addEventListener('pointerdown', (event: PointerEvent) => {
            if (event.button !== 0 || this.toolArmed()) return
            // A node reference in the text is a link, not a handle: its click selects the
            // node. Picking the drawing would redraw it under the pointer and lose the click.
            if ((event.target as Element).closest('.pvt-node-reference.resolved')) {
                event.stopPropagation()
                return
            }
            event.stopPropagation()
            event.preventDefault()
            const scale = this.zoomScale()
            const start = { x: event.clientX, y: event.clientY }
            const gesture = begin(event)
            if (!gesture) return
            let moved = false
            // On the window: the target is redrawn while it is dragged.
            const listening = new AbortController()
            const { signal } = listening
            window.addEventListener('pointermove', e => {
                const dx = (e.clientX - start.x) / scale
                const dy = (e.clientY - start.y) / scale
                moved ||= Math.abs(dx) + Math.abs(dy) > 0
                if (moved) gesture.move(dx, dy, e)
            }, { signal })
            const up = (e: PointerEvent) => {
                listening.abort()
                if (moved) gesture.end(e)
            }
            window.addEventListener('pointerup', up, { signal })
            window.addEventListener('pointercancel', up, { signal })
        })
    }

    /** Whether a Draw tool other than the pointer is armed: the canvas gesture is the tool's then. */
    private toolArmed(): boolean {
        const store = this.graph.UIManager?.modeStore
        if (!store || store.getMode() !== DRAW_MODE) return false
        const tool = store.getArmedTool(DRAW_MODE)
        return tool !== null && tool !== 'pointer'
    }

    private zoomScale(): number {
        return this.back.getScreenCTM()?.a || 1
    }

    /** A pointer event's position, in graph units. */
    public toGraph(event: { clientX: number, clientY: number }): Point {
        const ctm = this.back.getScreenCTM()
        if (!ctm) return { x: 0, y: 0 }
        const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse())
        return { x: Math.round(p.x), y: Math.round(p.y) }
    }

    /* ---------- where things are ---------- */

    /** A node's box, from its real border. */
    private nodeBox(node: Node): Box {
        const halfWidth = this.nodeDrawer.borderReach(node, 1, 0)
        const halfHeight = this.nodeDrawer.borderReach(node, 0, 1)
        return { x: (node.x ?? 0) - halfWidth, y: (node.y ?? 0) - halfHeight, width: halfWidth * 2, height: halfHeight * 2 }
    }

    /** The box an arrow end is attached to, `null` for a free point or a target that is gone. */
    private targetBox(end: ArrowEnd): { box: Box, node?: Node, drawing?: Drawing } | null {
        const target = arrowEndTarget(end)
        if (!target) return null
        if (target.type === 'node') {
            const node = this.graph.getMutableNode(target.id)
            return node?.onCanvas ? { box: this.nodeBox(node), node } : null
        }
        if (target.type === 'note') {
            const note = this.graph.getNote(target.id)
            return note?.visible ? { box: note } : null
        }
        const drawing = this.graph.drawingManager.getDrawing(target.id)
        const box = drawing?.visible ? drawing.getBox() : null
        return box && drawing ? { box, drawing } : null
    }

    /** Where an arrow is, or `null` when one of its ends is gone. */
    private arrowGeometry(arrow: Drawing): ArrowGeometry | null {
        if (!arrow.from || !arrow.to) return null
        const ends = [arrow.from, arrow.to].map(end => ({ end, target: this.targetBox(end) }))
        if (ends.some(({ end, target }) => !target && arrowEndTarget(end))) return null
        const bends = arrow.bends.map(([x, y]) => ({ x, y }))
        // An end aims at its nearest bend, if any, rather than at the other end.
        const reference = ends.map(({ end, target }) => target ? center(target.box) : end as Point)
        const aim = (i: number) => bends.length ? bends[i === 0 ? 0 : bends.length - 1] : reference[1 - i]
        if (arrow.route === 'elbow') return this.elbowGeometry(arrow, ends, bends, aim)
        // Free points, anchored ends and drawings first; then nodes aim at them.
        const points: Array<Point | null> = ends.map(({ end, target }, i) => {
            if (!target) return { x: (end as Point).x, y: (end as Point).y }
            if ('at' in end && end.at) return this.fixedPoint(target, end.at)
            if (target.drawing?.kind === 'shape') return shapeBorder(target.drawing.shape, target.box, aim(i))
            if (target.drawing?.kind === 'section') return facingBorder(target.box, aim(i))
            return null
        })
        ends.forEach(({ target }, i) => {
            if (points[i] || !target) return
            const toward = bends.length ? aim(i) : points[1 - i] ?? reference[1 - i]
            if (target.node) {
                const c = center(target.box)
                const length = Math.hypot(toward.x - c.x, toward.y - c.y) || 1
                const ux = (toward.x - c.x) / length
                const uy = (toward.y - c.y) / length
                const reach = this.nodeDrawer.borderReach(target.node, ux, uy, 4)
                points[i] = { x: c.x + ux * reach, y: c.y + uy * reach }
            } else {
                points[i] = boxBorder(target.box, toward)
            }
        })
        const [a, b] = points as [Point, Point]
        if (!bends.length && arrow.route === 'curved') {
            const control = curveControl(a, b)
            return {
                ends: [a, b],
                d: curvePath(a, control, b),
                tips: { start: [control, a], end: [control, b] },
                middle: { x: 0.25 * a.x + 0.5 * control.x + 0.25 * b.x, y: 0.25 * a.y + 0.5 * control.y + 0.25 * b.y },
            }
        }
        const route = [a, ...bends, b]
        return {
            ends: [a, b],
            d: arrow.sketchy ? sketchyPath(route, arrow.id) : polylinePath(route),
            tips: { start: [route[1], route[0]], end: [route[route.length - 2], route[route.length - 1]] },
            middle: routeMiddle(route),
        }
    }

    /**
     * An elbow arrow: level and upright legs only, as in draw.io. Each end leaves what it
     * is attached to square on and goes straight out a little before it turns; between,
     * the arrow takes the turns it was given by sliding its legs, or its own.
     */
    private elbowGeometry(arrow: Drawing, ends: Array<{ end: ArrowEnd, target: { box: Box, node?: Node, drawing?: Drawing } | null }>, bends: Point[], aim: (i: number) => Point): ArrowGeometry {
        const [a, b] = ends.map(({ end, target }, i): ElbowEnd => {
            const toward = aim(i)
            if (!target) {
                // A free end leaves along the way the arrow mostly goes.
                const p = end as Point
                const [dx, dy] = [toward.x - p.x, toward.y - p.y]
                const out = Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx) || 1, y: 0 } : { x: 0, y: Math.sign(dy) || 1 }
                return { point: { x: p.x, y: p.y }, out, lead: 0 }
            }
            const { box } = target
            if ('at' in end && end.at) {
                const point = this.fixedPoint(target, end.at)
                return { point, out: borderOut(box, point), lead: LEAD }
            }
            return { ...squareExit(box, toward, !!target.node), lead: LEAD }
        })
        const legs = elbowPoints(a, b, bends)
        const route = elbowLine(legs)
        return {
            ends: [route[0], route[route.length - 1]],
            d: arrow.sketchy ? sketchyPath(route, arrow.id) : polylinePath(route),
            tips: { start: [route[1], route[0]], end: [route[route.length - 2], route[route.length - 1]] },
            middle: routeMiddle(route),
            legs,
        }
    }

    /**
     * What an arrow end dropped at `p` attaches to: the topmost node, note or drawing
     * there — placed where it was dropped, on the border — or the point itself.
     * `exclude` is the arrow being drawn, which must not attach to itself.
     */
    public endAt(p: Point, exclude?: string): ArrowEnd {
        const end = this.targetAt(p, exclude)
        if (!end) return { x: p.x, y: p.y }
        // Near one of its connection points, the end is fixed there; anywhere else on
        // the target it floats, facing the other end.
        const target = this.targetBox(end)
        // Inside a target that is small on screen, the points must leave room to float.
        const inside = target && contains(target.box, p)
        const reach = Math.min(ANCHOR_SNAP / this.zoomScale(), inside ? Math.min(target.box.width, target.box.height) / 4 : Infinity)
        const near = target && this.anchors(target)
            .map(anchor => ({ ...anchor, distance: Math.hypot(anchor.point.x - p.x, anchor.point.y - p.y) }))
            .filter(anchor => anchor.distance <= reach)
            .sort((a, b) => a.distance - b.distance)[0]
        return near ? { ...end, at: near.at } : end
    }

    /** The topmost node, note or drawing at `p`, but `exclude`: an end on it, floating. */
    private targetAt(p: Point, exclude?: string): ArrowEnd | null {
        // What is right under the pointer first; then, as a connection point lies on the
        // outline, what it is just beside. A section is behind both.
        const end = this.elementAt(p, 0, exclude) ?? this.elementAt(p, ANCHOR_SNAP / this.zoomScale(), exclude)
        if (end) return end
        const section = this.graph.drawingManager.sectionAt(p.x, p.y)
        return section ? { drawing: section.id } : null
    }

    /** The topmost node, note, shape or stroke within `margin` of `p`. */
    private elementAt(p: Point, margin: number, exclude?: string): ArrowEnd | null {
        const nodes = this.graph.getCanvasNodes()
        for (let i = nodes.length - 1; i >= 0; i--) {
            if (contains(this.nodeBox(nodes[i]), p, margin)) return { node: nodes[i].id }
        }
        const notes = this.graph.noteManager.getVisibleNotes()
        for (let i = notes.length - 1; i >= 0; i--) {
            if (contains(notes[i], p, margin)) return { note: notes[i].id }
        }
        // Shapes and strokes over sections; the last drawn on top; the smallest section first.
        for (const d of this.graph.drawingManager.getVisibleDrawings().reverse()) {
            const box = d.kind === 'shape' || d.kind === 'stroke' ? d.getBox() : null
            if (box && d.id !== exclude && contains(box, p, margin)) return { drawing: d.id }
        }
        return null
    }

}
