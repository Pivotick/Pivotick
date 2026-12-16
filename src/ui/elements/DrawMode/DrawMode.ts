import { arrowEndTarget, Drawing, type ArrowEnd, type DrawingKind, type DrawingOptions } from '../../../Drawing'
import { DRAW_MODE, drawingDrawerOf, type DrawingDrawer } from '../../../renderers/svg/DrawingDrawer'
import { outlinePath, simplify, smoothPath, type Point } from '../../../utils/DrawingGeometry'
import { UIComponent } from '../../UIComponent'
import type { UIManager } from '../../UIManager'
import { cursor, drawArrow, drawMode, drawPen, drawSection, drawShape, drawText, lassoTool } from '../../icons'
import { isPointInsidePolygon } from '../../../utils/GeometryHelper'
import { DrawPanel, type DrawStyle } from './DrawPanel'
import './drawMode.scss'

/** The tools of the mode. `pointer` selects and moves; the others each make one kind of drawing. */
export type DrawTool = 'pointer' | 'lasso' | 'arrow' | 'pen' | 'section' | 'shape' | 'text'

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
    /** The tool reflected last, so taking up a new one is told from a repaint. */
    private shownTool: DrawTool = 'pointer'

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
        this.panel = new DrawPanel(this.uiManager, () => this.drawer?.getSelection() ?? [], drawing => this.drawer?.edit(drawing))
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
                // The lasso shares Select's row, behind its arrow: it picks drawings only.
                { ...tool('pointer', cursor), variants: [tool('lasso', lassoTool)] },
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
        // A node or a note dragged over a section shows it; dropped there, it goes in and
        // the section lights up. A node is pinned there, as the pin action does.
        const manager = this.uiManager.graph.drawingManager
        const nodeSection = (node: { x?: number, y?: number }) => manager.sectionAt(node.x ?? 0, node.y ?? 0)
        const noteSection = (note: { x: number, y: number, width: number, height: number }) => manager.sectionAt(note.x + note.width / 2, note.y + note.height / 2)
        const over = (section?: { id: string }) => drawer.showTargets(section ? [{ drawing: section.id }] : [])
        const dropped = (section?: Parameters<DrawingDrawer['welcome']>[0]) => {
            drawer.showTargets([])
            if (section) drawer.welcome(section)
        }
        this.trackInteraction('dragging', (_event, node) => over(nodeSection(node)))
        this.trackInteraction('dragended', (_event, node) => {
            manager.drop({ node })
            const section = nodeSection(node)
            if (section) node.freeze()
            dropped(section)
        })
        let noteDragged = false
        this.trackInteraction('noteDragging', (_event, note) => {
            noteDragged = true
            over(noteSection(note))
        })
        this.trackInteraction('notePointerUp', (_event, note) => {
            if (!noteDragged) return
            noteDragged = false
            manager.drop({ note })
            dropped(noteSection(note))
        })
        this.track(drawer.subscribe({
            selectionChange: () => {
                this.panel?.refresh()
                if (this.tool() !== 'arrow' && !this.arrowSelected()) drawer.showTargets([])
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
        // With the Arrow tool, what a press would start from is outlined before the press,
        // its connection points with it. With an arrow selected, what its ends could be
        // fixed to shows the same way as the pointer passes over it.
        this.listen(surface, 'pointermove', event => {
            const pointer = event as PointerEvent
            if (this.store.getMode() !== DRAW_MODE || this.pendingArrow || pointer.buttons) return
            const drawing = this.tool() === 'arrow' || this.arrowSelected()
            if (!drawing) return
            const end = drawer.endAt(drawer.toGraph(pointer), drawer.getSelected()?.id)
            drawer.showTargets([end], this.tool() === 'arrow')
        })
        this.listen(surface, 'pointerleave', () => {
            if (!this.pendingArrow) drawer.showTargets([])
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
        const tools: Array<[string, DrawTool]> = [['a', 'arrow'], ['p', 'pen'], ['s', 'section'], ['r', 'shape'], ['t', 'text']]
        this.modeKeys = [
            keys.register({ key: 'Escape', shadows: true, description: 'Draw: cancel, then go back to Select', callback: () => this.escape() }),
            ...tools.map(([key, tool]) => keys.register({ key, shadows: true, description: `Draw: ${tool}`, callback: () => this.store.armTool(DRAW_MODE, tool) })),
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
        // A target outlined for the Arrow tool means nothing to another.
        if (tool !== 'arrow') this.drawer?.showTargets([])
        // Taking up a drawing tool starts something new: what was selected lets go, so
        // the panel styles the next drawing rather than the last one picked.
        if (tool !== this.shownTool && tool !== 'pointer' && tool !== 'lasso') {
            this.drawer?.select(null)
            this.uiManager.graph.renderer?.getGraphInteraction()?.unselectAll()
        }
        this.shownTool = tool
        this.panel?.setHint(this.hint())
    }

    private hint(): string {
        const tool = this.tool()
        if (tool === 'arrow') return this.i18n.t(this.pendingArrow ? 'draw.hint.arrow.pending' : 'draw.hint.arrow')
        if (tool === 'pen') return this.i18n.t('draw.hint.pen')
        if (tool === 'lasso') return this.i18n.t('draw.hint.lasso')
        if (tool === 'pointer') return this.i18n.t('draw.hint.pointer')
        return this.i18n.t('draw.hint.box')
    }

    /** Esc cancels a pending arrow first, then unselects, then puts the tool down. */
    private escape(): void {
        if (this.pendingArrow) return this.cancelArrow()
        if (this.drawer?.getSelection().length) return this.drawer.select(null)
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
        if (tool === 'lasso') this.lasso(event)
        else if (tool === 'pen') this.drawStroke(event)
        else if (tool === 'arrow') this.drawArrow(event)
        else this.drawBox(tool, event)
    }

    /** Follow the pointer until it is released, in graph units. */
    private follow(onMove: (p: Point, e: PointerEvent) => void, onUp: (p: Point, e: PointerEvent) => void): void {
        const drawer = this.drawer
        if (!drawer) return
        const listening = new AbortController()
        const { signal } = listening
        window.addEventListener('pointermove', e => onMove(drawer.toGraph(e), e), { signal })
        const up = (e: PointerEvent) => {
            listening.abort()
            drawer.setPreview(null)
            onUp(drawer.toGraph(e), e)
        }
        window.addEventListener('pointerup', up, { signal })
        window.addEventListener('pointercancel', up, { signal })
    }

    private style(): DrawStyle {
        return this.panel?.getStyle() ?? {}
    }

    /** Add a drawing with the panel's style, select it, and go back to Select: one drawing per pick of a tool. */
    private create(options: DrawingOptions): void {
        const drawing = this.uiManager.graph.addDrawing(new Drawing({ ...this.style(), ...options }))
        if (!drawing) return
        this.store.armTool(DRAW_MODE, 'pointer')
        this.drawer?.select(drawing)
        // A text is written straight away; a shape's text and a section's title wait for a
        // double-click, or for the title to be asked for in the panel.
        if (drawing.kind === 'shape' && drawing.shape === 'text') this.drawer?.edit(drawing)
    }

    /** Whether the one drawing selected is an arrow, whose ends can be moved. */
    private arrowSelected(): boolean {
        return this.drawer?.getSelected()?.kind === 'arrow'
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

    /**
     * The Draw mode's own lasso: what it circles, by the middle of each drawing, is
     * selected — drawings only, the graph's selection left as it is. With Shift it adds.
     */
    private lasso(event: PointerEvent): void {
        const drawer = this.drawer
        if (!drawer) return
        const points: Point[] = [drawer.toGraph(event)]
        const style = { color: 'var(--pvt-theme-primary)', lineWidth: 1.5, lineStyle: 'dashed' as const }
        this.follow(p => {
            points.push(p)
            drawer.setPreview(`M${points.map(q => `${q.x},${q.y}`).join('L')}Z`, style)
        }, (_p, e) => {
            if (points.length < 3) return drawer.select(null)
            drawer.selectWhere(p => isPointInsidePolygon(p.x, p.y, points), e.shiftKey || event.shiftKey)
        })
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
            // A click places the kind's own size, centred on the click. The text keeps the
            // size the panel says, however big the box is drawn.
            const b = dragged ? box(p) : { x: start.x - defaults.width / 2, y: start.y - defaults.height / 2, width: defaults.width, height: defaults.height }
            this.create({ kind, shape, ...b })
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
        drawer.showTargets([from, from])
        const preview = new AbortController()
        window.addEventListener('pointermove', e => {
            // The arrow as it will be made: its route, and its end where it would land.
            const to = drawer.endAt(drawer.toGraph(e))
            const target = arrowEndTarget(to)
            const start = arrowEndTarget(from)
            const same = target && start && target.type === start.type && target.id === start.id
            drawer.previewArrow(new Drawing({ kind: 'arrow', ...this.style(), from, to: same ? drawer.toGraph(e) : to }))
            drawer.showTargets([from, to])
        }, { signal: preview.signal })
        window.addEventListener('pointerup', e => {
            // Pressed on one thing and released on another: done. A click waits for the second.
            if (this.pendingArrow && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) > CLICK * 2) {
                this.finishArrow(drawer.endAt(drawer.toGraph(e)))
            }
        }, { once: true })
        this.stopArrowPreview = () => preview.abort()
    }

    private stopArrowPreview = () => {}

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
