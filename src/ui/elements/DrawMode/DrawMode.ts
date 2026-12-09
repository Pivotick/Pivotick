import { arrowEndTarget, Drawing, type ArrowEnd, type DrawingKind, type DrawingOptions } from '../../../Drawing'
import { DRAW_MODE, drawingDrawerOf, type DrawingDrawer } from '../../../renderers/svg/DrawingDrawer'
import { outlinePath, simplify, smoothPath, type Point } from '../../../utils/DrawingGeometry'
import { UIComponent } from '../../UIComponent'
import type { UIManager } from '../../UIManager'
import { cursor, drawArrow, drawMode, drawPen, drawSection, drawShape, drawText } from '../../icons'
import { DrawPanel, type DrawStyle } from './DrawPanel'
import './drawMode.scss'

/** The tools of the mode. `pointer` selects and moves; the others each make one kind of drawing. */
export type DrawTool = 'pointer' | 'arrow' | 'pen' | 'section' | 'shape' | 'text'

/** Below this many screen pixels a press is a click, not a drag. */
const CLICK = 6

/**
 * The Draw rail mode: where sections, arrows, shapes, text and hand-drawn strokes are made
 * and styled. Built only while `UI.draw.enabled` is on.
 *
 * While a tool other than Select is armed, a gesture on the canvas is the tool's: it is
 * caught on its way down, before the zoom pans or a node is dragged. A drawing is
 * selected, moved and resized in every mode, by the drawer itself; this mode adds the
 * keys that act on the selection and the panel that styles it.
 */
export class DrawMode extends UIComponent {
    private panel?: DrawPanel
    private dispose?: () => void
    /** The arrow being drawn by two clicks: its first end, waiting for the second. */
    private pendingArrow: { from: ArrowEnd, start: Point } | null = null
    /** Keys bound while the mode is active, or while a drawing is selected. */
    private modeKeys: Array<() => void> = []
    private selectionKeys: Array<() => void> = []

    constructor(uiManager: UIManager) {
        super(uiManager)
    }

    private get drawer(): DrawingDrawer | undefined {
        return drawingDrawerOf(this.uiManager.graph)
    }

    private get store() {
        return this.uiManager.modeStore
    }

    protected onAfterMount(): void {
        this.panel = new DrawPanel(this.uiManager, () => this.drawer?.getSelected() ?? null, drawing => this.drawer?.edit(drawing))
        const panel = this.panel
        const tool = (id: DrawTool, icon: string): { id: string, label: string, icon: string, kind: 'default', run: () => void } => ({
            id, icon, kind: 'default', label: this.i18n.t(`draw.tool.${id}`), run: () => this.cancelArrow(),
        })
        this.dispose = this.uiManager.addRailMode({
            id: DRAW_MODE,
            label: this.i18n.t('draw.mode.label'),
            icon: drawMode,
            shortcut: 'D',
            order: -5,
            panelWidth: 260,
            // The panel is where a drawing is styled: arming a tool must not hide it.
            keepPanelOpen: true,
            fixedFace: true,
            defaultTool: 'pointer',
            tools: [
                tool('pointer', cursor),
                tool('arrow', drawArrow),
                tool('pen', drawPen),
                tool('section', drawSection),
                tool('shape', drawShape),
                tool('text', drawText),
            ],
            render: () => panel.element(),
            onEnter: () => this.enter(),
            onExit: () => this.exit(),
        })
        this.track(this.store.subscribe(state => {
            if (state.mode === DRAW_MODE) this.reflectTool()
        }))
    }

    protected onGraphReady(): void {
        const drawer = this.drawer
        if (!drawer) return
        // A node dragged over a section shows it; dropped there, it stays: pinned, as the
        // pin action does, and the section lights up to say it went in.
        const sectionUnder = (node: { x?: number, y?: number }) => this.uiManager.graph.drawingManager.sectionAt(node.x ?? 0, node.y ?? 0)
        this.trackInteraction('dragging', (_event, node) => {
            const section = sectionUnder(node)
            drawer.showTargets(section ? [{ drawing: section.id }] : [])
        })
        this.trackInteraction('dragended', (_event, node) => {
            drawer.showTargets([])
            const section = sectionUnder(node)
            if (!section) return
            node.freeze()
            drawer.welcome(section)
        })
        this.track(drawer.subscribe({
            selectionChange: () => {
                this.panel?.refresh()
                this.bindSelectionKeys(drawer.getSelection().length > 0)
            },
            // Text is written on the canvas; the Draw mode comes up for the rest of the style.
            edit: () => {
                if (this.store.getMode() !== DRAW_MODE) this.store.setMode(DRAW_MODE)
            },
        }))
        // On the graph's own drawing surface, not the chrome laid over the canvas (the tool
        // panel, the navigation, a legend): before anything else sees it, a tool's gesture
        // is the tool's; after, a press no drawing took unselects.
        const surface = this.uiManager.graph.renderer.getZoomGroup()?.closest('svg')
        if (!surface) return
        this.listen(surface, 'pointerdown', event => this.onPointerDown(event as PointerEvent), true)
        this.listen(surface, 'pointerdown', event => {
            if ((event as PointerEvent).button === 0) drawer.select(null)
        })
        // With the Arrow tool, what a press would start from is outlined before the press.
        this.listen(surface, 'pointermove', event => {
            const pointer = event as PointerEvent
            if (this.store.getMode() !== DRAW_MODE || pointer.buttons) return
            const tool = this.tool()
            const p = drawer.toGraph(pointer)
            if (tool === 'arrow' && !this.pendingArrow) drawer.showTargets([drawer.endAt(p)])
            // With a box tool, what a click would place follows the pointer, ghosted.
            if (tool === 'section' || tool === 'shape' || tool === 'text') this.ghost(tool, p)
        })
        this.listen(surface, 'pointerleave', () => {
            if (!this.pendingArrow) drawer.showTargets([])
            if (this.isBoxTool()) drawer.setPreview(null)
        })
        // A drawing changed elsewhere — moved, deleted, filtered: the panel shows it as it is.
        const refresh = () => this.panel?.refresh()
        for (const event of ['drawingChange', 'drawingRemove'] as const) {
            this.uiManager.graph.on(event, refresh)
            this.track(() => this.uiManager.graph.off(event, refresh))
        }
    }

    protected onDestroy(): void {
        this.exit()
        this.dispose?.()
        this.dispose = undefined
        this.bindSelectionKeys(false)
    }

    /* ---------- the mode ---------- */

    private enter(): void {
        const keys = this.uiManager.keyManager
        const arm = (tool: DrawTool) => () => this.store.armTool(DRAW_MODE, tool)
        this.modeKeys = [
            keys.register({ key: 'Escape', shadows: true, description: 'Draw: cancel, then go back to Select', callback: () => this.escape() }),
            keys.register({ key: 'a', shadows: true, description: 'Draw: arrow', callback: arm('arrow') }),
            keys.register({ key: 'p', shadows: true, description: 'Draw: pen', callback: arm('pen') }),
            keys.register({ key: 's', shadows: true, description: 'Draw: section', callback: arm('section') }),
            keys.register({ key: 'r', shadows: true, description: 'Draw: shape', callback: arm('shape') }),
            keys.register({ key: 't', shadows: true, description: 'Draw: text', callback: arm('text') }),
        ]
        this.reflectTool()
        this.panel?.refresh()
    }

    private exit(): void {
        this.cancelArrow()
        this.modeKeys.forEach(dispose => dispose())
        this.modeKeys = []
        this.uiManager.layout?.canvas?.removeAttribute('data-draw-tool')
        this.drawer?.showTargets([])
    }

    private tool(): DrawTool {
        return (this.store.getArmedTool(DRAW_MODE) ?? 'pointer') as DrawTool
    }

    /** The canvas says which tool is armed, so the stylesheet can give it its cursor. */
    private reflectTool(): void {
        const tool = this.tool()
        const canvas = this.uiManager.layout?.canvas
        if (tool === 'pointer') canvas?.removeAttribute('data-draw-tool')
        else canvas?.setAttribute('data-draw-tool', tool)
        // A target outlined for the Arrow tool means nothing to another, nor a ghost to the rest.
        if (tool !== 'arrow') this.drawer?.showTargets([])
        if (!this.pendingArrow) this.drawer?.setPreview(null)
        this.panel?.setHint(this.hint())
    }

    private hint(): string {
        const tool = this.tool()
        if (tool === 'arrow') return this.i18n.t(this.pendingArrow ? 'draw.hint.arrow.pending' : 'draw.hint.arrow')
        if (tool === 'pen') return this.i18n.t('draw.hint.pen')
        if (tool === 'pointer') return this.i18n.t('draw.hint.pointer')
        return this.i18n.t('draw.hint.box')
    }

    /** Esc cancels a pending arrow first, then unselects, then puts the tool down. */
    private escape(): void {
        if (this.pendingArrow) return this.cancelArrow()
        if (this.drawer?.getSelected()) return this.drawer.select(null)
        if (this.tool() !== 'pointer') this.store.armTool(DRAW_MODE, 'pointer')
    }

    /**
     * Delete erases the selected drawings, in one step to undo — bound only while some
     * are selected, so it hides nodes the rest of the time.
     */
    private bindSelectionKeys(any: boolean): void {
        this.selectionKeys.forEach(dispose => dispose())
        this.selectionKeys = []
        if (!any) return
        const remove = () => {
            const selection = this.drawer?.getSelection() ?? []
            this.drawer?.select(null)
            this.uiManager.graph.drawingManager.removeDrawings(selection)
        }
        const keys = this.uiManager.keyManager
        this.selectionKeys = [
            keys.register({ key: 'Delete', shadows: true, description: 'Delete the selected drawings', callback: remove }),
            keys.register({ key: 'Backspace', shadows: true, description: 'Delete the selected drawings', callback: remove }),
        ]
    }

    /* ---------- gestures ---------- */

    private onPointerDown(event: PointerEvent): void {
        const tool = this.tool()
        if (this.store.getMode() !== DRAW_MODE || tool === 'pointer' || event.button !== 0) return
        // Stop the zoom, a node drag and the lasso; `preventDefault` also cancels the mouse events that follow.
        event.stopPropagation()
        event.preventDefault()
        if (tool === 'pen') this.drawStroke(event)
        else if (tool === 'arrow') this.drawArrow(event)
        else this.drawBox(tool, event)
    }

    /** Follow the pointer until it is released, in graph units. */
    private follow(onMove: (p: Point, e: PointerEvent) => void, onUp: (p: Point, e: PointerEvent) => void): void {
        const drawer = this.drawer
        if (!drawer) return
        const move = (e: PointerEvent) => onMove(drawer.toGraph(e), e)
        const up = (e: PointerEvent) => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
            window.removeEventListener('pointercancel', up)
            drawer.setPreview(null)
            onUp(drawer.toGraph(e), e)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
    }

    private style(): DrawStyle {
        return this.panel?.getStyle() ?? {}
    }

    /** Add a drawing with the panel's style and select it. The tool stays armed for the next one; Escape puts it down. */
    private create(options: DrawingOptions): void {
        const drawing = this.uiManager.graph.addDrawing(new Drawing({ ...this.style(), ...options }))
        if (!drawing) return
        this.drawer?.select(drawing)
        // A text is written straight away; a shape's text and a section's title wait for a
        // double-click, or for the title to be asked for in the panel.
        if (drawing.kind === 'shape' && drawing.shape === 'text') this.drawer?.edit(drawing)
    }

    private drawStroke(event: PointerEvent): void {
        const drawer = this.drawer
        if (!drawer) return
        const scale = drawer.toGraph({ clientX: 100, clientY: 0 }).x - drawer.toGraph({ clientX: 0, clientY: 0 }).x
        const first = drawer.toGraph(event)
        const points: Array<[number, number]> = [[first.x, first.y]]
        const style = { ...new Drawing({ kind: 'stroke', ...this.style() }) }
        this.follow(p => {
            const [lx, ly] = points[points.length - 1]
            if (Math.hypot(p.x - lx, p.y - ly) < scale / 50) return
            points.push([p.x, p.y])
            drawer.setPreview(smoothPath(points), style)
        }, () => {
            // Simplified to the pixel, at the zoom it was drawn at.
            const simple = simplify(points, scale / 80)
            if (simple.length >= 2) this.create({ kind: 'stroke', points: simple })
        })
    }

    private isBoxTool(): boolean {
        const tool = this.tool()
        return tool === 'section' || tool === 'shape' || tool === 'text'
    }

    /** The box a click at `p` would place, outlined and centred on the pointer. */
    private ghost(tool: 'section' | 'shape' | 'text', p: Point): void {
        const drawer = this.drawer
        if (!drawer) return
        const kind: DrawingKind = tool === 'section' ? 'section' : 'shape'
        const shape = tool === 'text' ? 'text' : this.style().shape ?? 'rounded'
        const defaults = new Drawing({ kind, shape, ...this.style() })
        const b = tool === 'text'
            ? textBox(p, null, defaults.textSize)
            : { x: p.x - defaults.width / 2, y: p.y - defaults.height / 2, width: defaults.width, height: defaults.height }
        const outline = tool === 'shape' ? outlinePath(shape, b.width, b.height) : `M0,0h${b.width}v${b.height}h${-b.width}Z`
        drawer.setPreview(outline, defaults, { x: b.x, y: b.y })
    }

    private drawBox(tool: 'section' | 'shape' | 'text', event: PointerEvent): void {
        const drawer = this.drawer
        if (!drawer) return
        const kind: DrawingKind = tool === 'section' ? 'section' : 'shape'
        const shape = tool === 'text' ? 'text' : this.style().shape ?? 'rounded'
        const defaults = new Drawing({ kind, shape, ...this.style() })
        const start = drawer.toGraph(event)
        const box = (p: Point) => ({ x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), width: Math.abs(p.x - start.x), height: Math.abs(p.y - start.y) })
        this.follow(p => {
            // The shape itself, at the size being drawn: not a zone to be filled later.
            const b = box(p)
            const outline = tool === 'shape' ? outlinePath(shape, b.width, b.height) : `M0,0h${b.width}v${b.height}h${-b.width}Z`
            drawer.setPreview(outline, defaults, { x: b.x, y: b.y })
        }, (p, e) => {
            const dragged = Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) > CLICK
            if (tool === 'text') return this.create({ kind, shape, fill: 'none', ...textBox(start, dragged ? box(p) : null, defaults.textSize) })
            // A click places the kind's own size, centred on the click. A box drawn by hand
            // takes a text size in keeping with its height, as a resize would give it.
            const b = dragged ? box(p) : { x: start.x - defaults.width / 2, y: start.y - defaults.height / 2, width: defaults.width, height: defaults.height }
            this.create({ kind, shape, ...b, textSize: scaledText(defaults.textSize, defaults.height, b.height) })
        })
    }

    /**
     * An arrow: press on one thing and release on another, or click one then the other.
     * Each end attaches to what is under it, or stays a free point.
     */
    private drawArrow(event: PointerEvent): void {
        const drawer = this.drawer
        if (!drawer) return
        const p = drawer.toGraph(event)
        if (this.pendingArrow) return this.finishArrow(drawer.endAt(p))
        const from = drawer.endAt(p)
        this.pendingArrow = { from, start: p }
        this.reflectTool()
        const style = { ...new Drawing({ kind: 'arrow', ...this.style() }) }
        drawer.showTargets([from, from])
        const move = (e: PointerEvent) => {
            const q = drawer.toGraph(e)
            drawer.setPreview(`M${p.x},${p.y}L${q.x},${q.y}`, style)
            drawer.showTargets([from, drawer.endAt(q)])
        }
        window.addEventListener('pointermove', move)
        const up = (e: PointerEvent) => {
            window.removeEventListener('pointerup', up)
            // Pressed on one thing and released on another: done. A click waits for the second.
            if (this.pendingArrow && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) > CLICK * 2) {
                this.finishArrow(drawer.endAt(drawer.toGraph(e)))
            }
        }
        window.addEventListener('pointerup', up)
        this.stopArrowPreview = () => window.removeEventListener('pointermove', move)
    }

    private stopArrowPreview: () => void = () => {}

    private finishArrow(to: ArrowEnd): void {
        const pending = this.pendingArrow
        this.cancelArrow()
        if (!pending) return
        const a = arrowEndTarget(pending.from)
        const b = arrowEndTarget(to)
        // The same thing twice, or a click in place on empty space: no arrow.
        if (a && b && a.type === b.type && a.id === b.id) return
        if (!a && !b && 'x' in to && Math.hypot(to.x - pending.start.x, to.y - pending.start.y) < 4) return
        this.create({ kind: 'arrow', from: pending.from, to })
    }

    private cancelArrow(): void {
        if (!this.pendingArrow) return
        this.pendingArrow = null
        this.stopArrowPreview()
        this.drawer?.setPreview(null)
        this.drawer?.showTargets([])
        this.reflectTool()
    }
}

/** How tall one line of text is, for its size: the field's line height and a little room. */
const LINE = 1.5

/**
 * A text's box: one drawn by hand is kept as drawn, written from its top-left corner in
 * the size chosen in the panel; a click makes a box one line tall for that size.
 */
function textBox(at: Point, drawn: { x: number, y: number, width: number, height: number } | null, size: number) {
    if (drawn) return { ...drawn, textSize: size }
    const height = Math.round(size * LINE)
    const width = Math.round(size * 10)
    return { x: at.x - width / 2, y: at.y - height / 2, width, height, textSize: size }
}

/** A text size within what the panel offers. */
function clampText(size: number): number {
    return Math.round(Math.min(120, Math.max(8, size)))
}

/** A text size grown or shrunk with its box's height, from the size it has at `from`. */
function scaledText(size: number, from: number, to: number): number {
    return clampText(size * to / (from || 1))
}
