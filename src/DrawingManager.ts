import type { Graph } from './Graph'
import type { Node } from './Node'
import type { Note } from './Note'
import { Drawing, arrowEndTarget, type DrawingOptions } from './Drawing'

/**
 * The graph's drawings: sections, arrows, shapes and strokes; the filter hides them by
 * kind. Every change made after loading is in `graph.history`, so it can be undone.
 *
 * Reached as `graph.drawingManager`; `graph.addDrawing` and its siblings are the doors.
 */
export class DrawingManager {

    private drawings = new Map<string, Drawing>()
    /** Whether drawings are on show at all: the View menu's switch. */
    private shown = true
    /**
     * Each drawing as it last stood: the panel and the drags change a drawing in place
     * and then say so, so the before of an edit has to be kept here.
     */
    private committed = new Map<string, DrawingOptions>()
    private graph: Graph
    /** One warning per page for a refused drawing, not one per call. */
    private static warnedDisabled = false

    constructor(graph: Graph) {
        this.graph = graph
        graph.on('nodeRemove', node => this.removeArrowsTo('node', node.id))
        graph.on('noteRemove', note => this.removeArrowsTo('note', note.id))
    }

    /**
     * Register a drawing and draw it. Refused while `UI.draw.enabled` is not on: with the
     * feature off there is no layer to draw it in and no tool to remove it with.
     *
     * @returns whether the drawing was registered.
     */
    public addDrawing(drawing: Drawing, noEmit = false): boolean {
        if (!this.graph.UIManager?.isFeatureEnabled('draw')) {
            if (!DrawingManager.warnedDisabled) {
                DrawingManager.warnedDisabled = true
                console.warn('Drawings are disabled (UI.draw.enabled is not true); addDrawing() is a no-op.')
            }
            return false
        }
        drawing.visible = this.shown
        this.drawings.set(drawing.id, drawing)
        this.committed.set(drawing.id, drawing.toJSON())
        // Loading data is not an act to undo; everything else is.
        if (!noEmit) {
            this.graph.history.recordDrawing('draw', [{ id: drawing.id, before: null, after: drawing.toJSON() }])
            this.graph.drawingAdd(drawing)
            this.graph.onChange()
        }
        return true
    }

    /**
     * Remove a drawing, and the arrows attached to it: an arrow whose end is gone would
     * point at nothing.
     */
    public removeDrawing(drawingOrId: Drawing | string): void {
        const drawing = typeof drawingOrId === 'string' ? this.drawings.get(drawingOrId) : drawingOrId
        if (drawing) this.removeDrawings([drawing])
    }

    /** Remove several drawings, and the arrows attached to them, as one act. */
    public removeDrawings(drawings: Drawing[]): void {
        const erased = drawings.filter(drawing => this.drawings.has(drawing.id)).flatMap(drawing => [drawing, ...this.erase(drawing)])
        if (!erased.length) return
        this.graph.history.recordDrawing('erase', erased.map(d => ({ id: d.id, before: d.toJSON(), after: null })))
        this.graph.onChange()
    }

    /** Remove the arrows with an end on this node, note or drawing, as one act. */
    public removeArrowsTo(type: 'node' | 'note' | 'drawing', id: string): void {
        const erased = this.attachedArrows(type, id).flatMap(arrow => [arrow, ...this.erase(arrow)])
        if (!erased.length) return
        this.graph.history.recordDrawing('erase', erased.map(d => ({ id: d.id, before: d.toJSON(), after: null })))
        this.graph.onChange()
    }

    private attachedArrows(type: 'node' | 'note' | 'drawing', id: string): Drawing[] {
        return this.getDrawings().filter(arrow => arrow.kind === 'arrow' && [arrow.from, arrow.to].some(end => {
            const target = arrowEndTarget(end)
            return target?.type === type && target.id === id
        }))
    }

    /** Take a drawing off, and the arrows attached to it; what else went is returned. */
    private erase(drawing: Drawing): Drawing[] {
        if (!this.drawings.delete(drawing.id)) return []
        this.committed.delete(drawing.id)
        this.graph.drawingRemove(drawing)
        return this.attachedArrows('drawing', drawing.id).flatMap(arrow => [arrow, ...this.erase(arrow)])
    }

    /** Tell everyone `drawing` changed — its geometry, its text or its look. */
    public editDrawing(drawing: Drawing): void {
        this.editDrawings([drawing])
    }

    /** Tell everyone these drawings changed by one act — a section moved with what it holds. */
    public editDrawings(drawings: Drawing[]): void {
        const states = drawings.filter(drawing => this.drawings.has(drawing.id)).flatMap(drawing => {
            const before = this.committed.get(drawing.id) ?? null
            const after = drawing.toJSON()
            this.committed.set(drawing.id, after)
            drawing.markDirty()
            this.graph.drawingChange(drawing)
            return JSON.stringify(before) === JSON.stringify(after) ? [] : [{ id: drawing.id, before, after }]
        })
        this.graph.history.recordDrawing('edit', states)
        this.graph.onChange()
    }

    /**
     * What a section holds: the drawings lying wholly inside it, the arrows whose free
     * ends all lie inside it, and the smaller sections overlapping it, even partly, with
     * all they hold. Moving the section moves them with it.
     */
    public contentsOf(section: Drawing): Drawing[] {
        const held = new Set<Drawing>()
        const gather = (outer: Drawing) => {
            const box = outer.getBox()
            if (outer.kind !== 'section' || !box) return
            const inside = (x: number, y: number) => x >= box.x && y >= box.y && x <= box.x + box.width && y <= box.y + box.height
            for (const drawing of this.getVisibleDrawings()) {
                if (drawing === section || held.has(drawing)) continue
                let holds: boolean
                if (drawing.kind === 'arrow') {
                    const free = [drawing.from, drawing.to].filter((end): end is { x: number, y: number } => !!end && 'x' in end)
                    holds = free.length > 0 && free.every(end => inside(end.x, end.y))
                } else {
                    const other = drawing.getBox()
                    holds = !!other && (drawing.kind === 'section'
                        ? other.width * other.height < box.width * box.height
                            && other.x < box.x + box.width && other.y < box.y + box.height
                            && other.x + other.width > box.x && other.y + other.height > box.y
                        : inside(other.x, other.y) && inside(other.x + other.width, other.y + other.height))
                }
                if (!holds) continue
                held.add(drawing)
                if (drawing.kind === 'section') gather(drawing)
            }
        }
        gather(section)
        return [...held]
    }

    /** The nodes standing in a section, by their centre: moved with it, and pinned there. */
    public nodesIn(section: Drawing): Node[] {
        const box = section.getBox()
        if (section.kind !== 'section' || !box) return []
        return this.graph.getCanvasNodes().filter(node => {
            const x = node.x ?? 0
            const y = node.y ?? 0
            return x >= box.x && y >= box.y && x <= box.x + box.width && y <= box.y + box.height
        })
    }

    /**
     * The notes lying wholly inside a section: moved with it. A note pinned to a node
     * follows its node instead.
     */
    public notesIn(section: Drawing): Note[] {
        const box = section.getBox()
        if (section.kind !== 'section' || !box) return []
        return this.graph.noteManager.getVisibleNotes().filter(note => !note.getAttachedElement()
            && note.x >= box.x && note.y >= box.y && note.x + note.width <= box.x + box.width && note.y + note.height <= box.y + box.height)
    }

    /** The smallest section holding this point, if any. */
    public sectionAt(x: number, y: number): Drawing | undefined {
        return this.getVisibleDrawings()
            .filter(d => d.kind === 'section' && x >= d.x && y >= d.y && x <= d.x + d.width && y <= d.y + d.height)
            .sort((a, b) => a.width * a.height - b.width * b.height)[0]
    }

    /** The smallest section `drawing` lies wholly inside, if any: where it would be carried. */
    public sectionOf(drawing: Drawing): Drawing | undefined {
        return this.getVisibleDrawings()
            .filter(section => section.kind === 'section' && section !== drawing && this.contentsOf(section).includes(drawing))
            .sort((a, b) => a.width * a.height - b.width * b.height)[0]
    }

    /**
     * @private
     * Put drawings back as the history has them: changed in place, added again, or
     * taken away (`null`). Nothing here is recorded: it is the history moving.
     */
    public restore(states: Array<[string, DrawingOptions | null]>): void {
        for (const [id, options] of states) {
            const current = this.drawings.get(id)
            if (!options) {
                if (current && this.drawings.delete(id)) {
                    this.committed.delete(id)
                    this.graph.drawingRemove(current)
                }
                continue
            }
            if (current) {
                Object.assign(current, new Drawing(options, current.domID), { visible: this.shown })
                this.editDrawing(current)
            } else {
                this.addDrawing(new Drawing(options))
            }
        }
    }

    /** The drawings' ids in drawing order: the last is on top. */
    public getOrder(): string[] {
        return [...this.drawings.keys()]
    }

    /** Put the drawings in this order; any not named keep their place after those named. */
    public setOrder(ids: string[]): void {
        const named = ids.flatMap(id => this.drawings.get(id) ?? [])
        const rest = this.getDrawings().filter(drawing => !named.includes(drawing))
        this.drawings = new Map([...named, ...rest].map(drawing => [drawing.id, drawing]))
        // A redraw: nothing in a drawing changed, only what is over what.
        named.forEach(drawing => this.graph.drawingChange(drawing))
        this.graph.onChange()
    }

    /**
     * Bring drawings forward or send them back, one step or all the way. Only among
     * their own layer — sections, arrows, the rest — since the layers keep their order.
     */
    public reorder(drawings: Drawing[], where: 'forward' | 'backward' | 'front' | 'back'): void {
        const before = this.getOrder()
        const order = [...before]
        const layer = (id: string) => layerOf(this.drawings.get(id)!)
        const moving = new Set(drawings.map(drawing => drawing.id))
        // Stepping, the one nearest its goal goes first, so two neighbours do not swap back.
        const ids = order.filter(id => moving.has(id))
        if (where === 'forward' || where === 'back') ids.reverse()
        for (const id of ids) {
            const at = order.indexOf(id)
            order.splice(at, 1)
            const peers = order.map((other, i) => [other, i] as const).filter(([other]) => layer(other) === layer(id))
            let to = at
            if (where === 'front') to = (peers[peers.length - 1]?.[1] ?? at - 1) + 1
            else if (where === 'back') to = peers[0]?.[1] ?? at
            else if (where === 'forward') to = (peers.find(([, i]) => i >= at)?.[1] ?? at - 1) + 1
            else to = [...peers].reverse().find(([, i]) => i < at)?.[1] ?? at
            order.splice(to, 0, id)
        }
        this.setOrder(order)
        this.graph.history.recordDrawingOrder(before, order)
    }

    public getDrawing(id: string): Drawing | undefined {
        return this.drawings.get(id)
    }

    /** Every drawing, in drawing order: the last is on top. */
    public getDrawings(): Drawing[] {
        return Array.from(this.drawings.values())
    }

    public getVisibleDrawings(): Drawing[] {
        return this.getDrawings().filter(drawing => drawing.visible)
    }

    public hasDrawing(id: string): boolean {
        return this.drawings.has(id)
    }

    public count(): number {
        return this.drawings.size
    }

    public clear(): void {
        this.drawings.clear()
        this.committed.clear()
        this.graph.onChange()
    }

    /** Whether drawings are on show. */
    public isShown(): boolean {
        return this.shown
    }

    /** Show or hide every drawing, the ones drawn later included. Not an act to undo. */
    public setShown(shown: boolean): void {
        if (shown === this.shown) return
        this.shown = shown
        for (const drawing of this.getDrawings()) {
            drawing.visible = shown
            this.graph.drawingChange(drawing)
        }
        this.graph.onChange()
    }
}

/** The layer a drawing is drawn in: sections at the back, arrows at the front. */
function layerOf(drawing: Drawing): number {
    return drawing.kind === 'section' ? 0 : drawing.kind === 'arrow' ? 2 : 1
}
