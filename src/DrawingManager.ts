import type { Graph } from './Graph'
import { arrowEndTarget, type Drawing, type DrawingKind } from './Drawing'

/**
 * The graph's drawings: sections, arrows, shapes and strokes. Like the notes, they are
 * the graph's data and not its history; the filter hides them by kind.
 *
 * Reached as `graph.drawingManager`; `graph.addDrawing` and its siblings are the doors.
 */
export class DrawingManager {

    private drawings = new Map<string, Drawing>()
    private hiddenKinds = new Set<DrawingKind>()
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
        if (!noEmit) {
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
        this.drawings.delete(drawing.id)
        this.graph.drawingRemove(drawing)
        this.removeArrowsTo('drawing', drawing.id)
        this.graph.onChange()
    }

    /** Remove the arrows with an end on this node, note or drawing. */
    public removeArrowsTo(type: 'node' | 'note' | 'drawing', id: string): void {
        for (const arrow of this.getDrawings()) {
            if (arrow.kind !== 'arrow') continue
            const attached = [arrow.from, arrow.to].some(end => {
                const target = arrowEndTarget(end)
                return target?.type === type && target.id === id
            })
            if (attached) this.removeDrawing(arrow)
        }
    }

    /** Tell everyone `drawing` changed — its geometry, its text or its look. */
    public editDrawing(drawing: Drawing): void {
        if (!this.drawings.has(drawing.id)) return
        drawing.markDirty()
        this.graph.drawingChange(drawing)
        this.graph.onChange()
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
