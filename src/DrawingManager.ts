import type { Graph } from './Graph'
import type { Node } from './Node'
import type { Note } from './Note'
import { Drawing, arrowEndTarget, type DrawingOptions } from './Drawing'
import { contains } from './utils/DrawingGeometry'
import { randomUUID } from './utils/utils'

/**
 * The graph's drawings: sections, arrows, shapes and strokes. Every change made after
 * loading is in `graph.history`, so it can be undone.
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
        if (noEmit) return this.register(drawing)
        return this.addDrawings([drawing]).length > 0
    }

    /**
     * Register drawings and draw them, as one act to undo.
     *
     * @returns the drawings registered.
     */
    public addDrawings(drawings: Drawing[]): Drawing[] {
        const added = drawings.filter(drawing => this.register(drawing))
        if (!added.length) return added
        this.graph.history.recordDrawing('draw', added.map(drawing => ({ id: drawing.id, before: null, after: drawing.toJSON() })))
        added.forEach(drawing => this.graph.drawingAdd(drawing))
        this.graph.onChange()
        return added
    }

    /**
     * Copies of drawings, `offset` away, added as one act. An arrow between two drawings
     * copied together joins their copies; an end on anything else stays where it was.
     * A copied section holds the copies of the drawings it held, not the originals it
     * lands over.
     */
    public duplicate(drawings: Drawing[], offset: [number, number] = [24, 24]): Drawing[] {
        const ids = new Map(drawings.map(drawing => [drawing.id, randomUUID()]))
        const copies = drawings.map(drawing => {
            const json = drawing.toJSON()
            for (const key of ['from', 'to'] as const) {
                const end = json[key]
                if (end && 'drawing' in end && ids.has(end.drawing)) json[key] = { ...end, drawing: ids.get(end.drawing)! }
            }
            const holds = drawing.holds && {
                drawings: drawing.holds.drawings.flatMap(id => ids.get(id) ?? []),
                nodes: [],
                notes: [],
            }
            const copy = new Drawing({ ...json, id: ids.get(drawing.id), holds })
            copy.translate(...offset)
            return copy
        })
        // Sections first, so a copy is already held when it comes in.
        return this.addDrawings(copies.sort((a, b) => Number(b.kind === 'section') - Number(a.kind === 'section')))
    }

    /** Take a drawing in: refused while drawing is off. */
    private register(drawing: Drawing): boolean {
        if (!this.graph.UIManager?.isFeatureEnabled('draw')) {
            if (!DrawingManager.warnedDisabled) {
                DrawingManager.warnedDisabled = true
                console.warn('Drawings are disabled (UI.draw.enabled is not true); addDrawing() is a no-op.')
            }
            return false
        }
        drawing.visible = this.shown
        this.drawings.set(drawing.id, drawing)
        // A new section takes in what lies inside it; anything else goes in the section it
        // lands in, unless a section already holds it, as a copied section holds its copies.
        const held = [...this.drawings.values()].some(section => section.holds?.drawings.includes(drawing.id))
        if (drawing.kind === 'section' && !drawing.holds) this.capture(drawing)
        else if (drawing.kind !== 'section' && !held) this.place({ drawing }).forEach(section => this.committed.set(section.id, section.toJSON()))
        this.committed.set(drawing.id, drawing.toJSON())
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
        const erased = drawings.flatMap(drawing => this.drawings.has(drawing.id) ? [drawing, ...this.erase(drawing)] : [])
        if (!erased.length) return
        this.graph.history.recordDrawing('erase', erased.map(d => ({ id: d.id, before: d.toJSON(), after: null })))
        this.graph.onChange()
    }

    /** Remove the arrows with an end on this node, note or drawing, as one act. */
    public removeArrowsTo(type: 'node' | 'note' | 'drawing', id: string): void {
        this.removeDrawings(this.attachedArrows(type, id))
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
     * Record a drawing the user just moved or reshaped, with what it carried: it goes in
     * the section it now lies in, all as one act.
     */
    public settle(drawing: Drawing, carried: Drawing[] = [drawing]): void {
        this.editDrawings([...new Set([...carried, ...this.place({ drawing })])])
    }

    /** Record a node or a note just dropped: it goes in the section it now stands in. */
    public drop(item: { node: Node } | { note: Note }): void {
        const changed = this.place(item)
        if (changed.length) this.editDrawings(changed)
    }

    /**
     * What a section holds and carries when moved: the drawings in its {@link Drawing.holds},
     * and all that the sections among them hold.
     */
    public contentsOf(section: Drawing): Drawing[] {
        return this.holdings(section).drawings
    }

    /**
     * Let go of every node a section holds, unpinned for the layout to place: physics
     * asked for lays the whole graph out again, and a node left pinned in a section would
     * hold it out of shape. The sections keep their drawings and notes. Not an act to
     * undo: it goes with the layout, which is not in the history either.
     */
    public releaseNodes(): void {
        for (const section of this.getDrawings()) {
            if (section.kind !== 'section' || !section.holds?.nodes.length) continue
            section.holds.nodes.forEach(id => this.graph.getMutableNode(id)?.unfreeze())
            section.holds = { ...section.holds, nodes: [] }
            this.committed.set(section.id, section.toJSON())
            section.markDirty()
            this.graph.drawingChange(section)
        }
    }

    /** The nodes a section holds, its smaller sections' included: moved with it, and pinned there. */
    public nodesIn(section: Drawing): Node[] {
        return this.holdings(section).nodes
    }

    /** The notes a section holds, its smaller sections' included: moved with it. */
    public notesIn(section: Drawing): Note[] {
        return this.holdings(section).notes
    }

    /**
     * Take in what lies inside a section now, as it is drawn or resized: the drawings
     * wholly inside, the arrows whose free ends all are, the smaller sections overlapping
     * it even partly; the nodes by their centre; the notes wholly inside and pinned to
     * no node.
     */
    public capture(section: Drawing): void {
        if (section.kind !== 'section') return
        const inside = (x: number, y: number) => contains(section, { x, y })
        section.holds = {
            drawings: this.getDrawings().filter(drawing => drawing !== section && this.liesIn(drawing, section)).map(d => d.id),
            nodes: this.graph.getCanvasNodes().filter(node => inside(node.x ?? 0, node.y ?? 0)).map(node => node.id),
            notes: this.graph.noteManager.getVisibleNotes().filter(note => !note.getAttachedElement()
                && inside(note.x, note.y) && inside(note.x + note.width, note.y + note.height)).map(note => note.id),
        }
    }

    /**
     * Put something the user just moved or made in the smallest section it lies in, and
     * out of any other.
     *
     * @returns the sections whose holds changed.
     */
    public place(item: { drawing: Drawing } | { node: Node } | { note: Note }): Drawing[] {
        const [key, id, holder] = 'drawing' in item
            ? ['drawings', item.drawing.id, this.landingSection(item.drawing)] as const
            : 'node' in item
                ? ['nodes', item.node.id, this.sectionAt(item.node.x ?? 0, item.node.y ?? 0)] as const
                : ['notes', item.note.id, item.note.getAttachedElement()
                    ? undefined
                    : this.sectionAt(item.note.x + item.note.width / 2, item.note.y + item.note.height / 2)] as const
        const changed: Drawing[] = []
        for (const section of this.getDrawings()) {
            if (section.kind !== 'section' || !section.holds) continue
            const has = section.holds[key].includes(id)
            if (section === holder && !has) section.holds[key].push(id)
            else if (section !== holder && has) section.holds[key] = section.holds[key].filter(other => other !== id)
            else continue
            changed.push(section)
        }
        return changed
    }

    /** The smallest section holding this point, if any. */
    public sectionAt(x: number, y: number): Drawing | undefined {
        return this.smallest(section => contains(section, { x, y }))
    }

    /** The smallest section `drawing` lies in where it stands now, if any: where it would be put on a drop. */
    public landingSection(drawing: Drawing): Drawing | undefined {
        return this.smallest(section => section !== drawing && !this.contentsOf(drawing).includes(section) && this.liesIn(drawing, section))
    }

    /** What a section holds, gathered down through the sections it holds. */
    private holdings(section: Drawing): { drawings: Drawing[], nodes: Node[], notes: Note[] } {
        const drawings = new Set<Drawing>()
        const nodes = new Set<Node>()
        const notes = new Set<Note>()
        const gather = (holder: Drawing) => {
            if (holder.kind !== 'section' || !holder.holds) return
            holder.holds.nodes.forEach(id => { const node = this.graph.getCanvasNode(id); if (node) nodes.add(node) })
            holder.holds.notes.forEach(id => { const note = this.graph.noteManager.getNote(id); if (note?.visible) notes.add(note) })
            for (const id of holder.holds.drawings) {
                const drawing = this.drawings.get(id)
                if (!drawing || drawing === section || drawings.has(drawing) || !drawing.visible) continue
                drawings.add(drawing)
                gather(drawing)
            }
        }
        gather(section)
        return { drawings: [...drawings], nodes: [...nodes], notes: [...notes] }
    }

    /** Whether `drawing` lies in `section` by where it stands, as {@link capture} reads it. */
    private liesIn(drawing: Drawing, section: Drawing): boolean {
        if (section.kind !== 'section') return false
        const box = section
        const inside = (x: number, y: number) => contains(box, { x, y })
        if (drawing.kind === 'arrow') {
            const free = [drawing.from, drawing.to].filter((end): end is { x: number, y: number } => !!end && 'x' in end)
            return free.length > 0 && free.every(end => inside(end.x, end.y))
        }
        const other = drawing.getBox()
        if (!other) return false
        if (drawing.kind === 'section') {
            return other.width * other.height < box.width * box.height
                && other.x < box.x + box.width && other.y < box.y + box.height
                && other.x + other.width > box.x && other.y + other.height > box.y
        }
        return inside(other.x, other.y) && inside(other.x + other.width, other.y + other.height)
    }

    private smallest(test: (section: Drawing) => boolean): Drawing | undefined {
        return this.getVisibleDrawings()
            .filter(section => section.kind === 'section' && test(section))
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

    /**
     * Put the drawings in this order, any not named after those named; with `over`, draw
     * those it names over the graph and the rest behind it.
     */
    public setOrder(ids: string[], over?: string[]): void {
        if (over) this.drawings.forEach(drawing => drawing.overGraph = over.includes(drawing.id))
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
     * A section takes what it holds along. All the way to the front, they go over the
     * graph's nodes and edges; all the way back, behind them again.
     */
    public reorder(drawings: Drawing[], where: 'forward' | 'backward' | 'front' | 'back'): void {
        const before = this.getOrder()
        const overBefore = this.getDrawings().filter(drawing => drawing.overGraph).map(drawing => drawing.id)
        const order = [...before]
        const layer = (id: string) => layerOf(this.drawings.get(id)!)
        // A section takes what it holds along, each among its own layer.
        const moving = new Set(drawings.flatMap(drawing => [drawing, ...this.contentsOf(drawing)]).map(drawing => drawing.id))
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
        const over = where === 'front' ? [...new Set([...overBefore, ...moving])]
            : where === 'back' ? overBefore.filter(id => !moving.has(id)) : overBefore
        this.setOrder(order, over)
        this.graph.history.recordDrawingOrder(before, order, overBefore, over)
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
export function layerOf(drawing: Drawing): number {
    return drawing.kind === 'section' ? 0 : drawing.kind === 'arrow' ? 2 : 1
}
