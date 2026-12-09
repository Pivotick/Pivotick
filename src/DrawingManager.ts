import type { Graph } from './Graph'
import { Drawing, arrowEndTarget, type DrawingKind, type DrawingOptions } from './Drawing'

/**
 * The graph's drawings: sections, arrows, shapes and strokes; the filter hides them by
 * kind. Every change made after loading is in `graph.history`, so it can be undone.
 *
 * Reached as `graph.drawingManager`; `graph.addDrawing` and its siblings are the doors.
 */
export class DrawingManager {

    private drawings = new Map<string, Drawing>()
    private hiddenKinds = new Set<DrawingKind>()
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
        drawing.visible = !this.hiddenKinds.has(drawing.kind)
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
        if (!drawing || !this.drawings.has(drawing.id)) return
        const erased = [drawing, ...this.erase(drawing)]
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
        if (!this.drawings.has(drawing.id)) return
        const before = this.committed.get(drawing.id) ?? null
        const after = drawing.toJSON()
        this.committed.set(drawing.id, after)
        if (JSON.stringify(before) !== JSON.stringify(after)) this.graph.history.recordDrawing('edit', [{ id: drawing.id, before, after }])
        drawing.markDirty()
        this.graph.drawingChange(drawing)
        this.graph.onChange()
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
                Object.assign(current, new Drawing(options, current.domID), { visible: this.isKindVisible(current.kind) })
                this.editDrawing(current)
            } else {
                this.addDrawing(new Drawing(options))
            }
        }
    }

    /** Draw it over the others of its layer. */
    public bringToFront(drawing: Drawing): void {
        if (!this.drawings.delete(drawing.id)) return
        this.drawings.set(drawing.id, drawing)
        this.editDrawing(drawing)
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

    /** Whether the filter shows this kind of drawing. */
    public isKindVisible(kind: DrawingKind): boolean {
        return !this.hiddenKinds.has(kind)
    }

    /** Show or hide every drawing of a kind, the ones drawn later included. */
    public setKindVisible(kind: DrawingKind, visible: boolean): void {
        if (visible === this.isKindVisible(kind)) return
        if (visible) this.hiddenKinds.delete(kind)
        else this.hiddenKinds.add(kind)
        for (const drawing of this.getDrawings()) {
            if (drawing.kind !== kind) continue
            drawing.visible = visible
            this.graph.drawingChange(drawing)
        }
        this.graph.onChange()
    }
}
