import type { EdgeFullStyle, EdgeStyle, LabelStyle, PartialEdgeFullStyle } from './interfaces/RendererOptions'
import { Node } from './Node'
import { generateSafeDomId } from './utils/ElementCreation'
import { stripFunctions } from './utils/utils'
import {
    ledgerClone, ledgerDropSource, ledgerHasSource, ledgerRevokeRun, ledgerSources, ledgerVouch,
    type SourceLedger,
} from './Provenance'

export interface EdgeData {
    [key: string]: unknown;
}

/** Serialization-safe projection of an Edge for the simulation worker — endpoints reduced to ids, so no live Node/DOM refs leak into postMessage. */
export interface SimulationEdgeDTO {
    id: string
    from: { id: string }
    to: { id: string }
    data?: EdgeData
    style?: Partial<EdgeFullStyle>
    directed: boolean | null
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype
}

/** The entries every object has, with the same value; nested plain objects keep their shared part. */
function sharedEntries<T>(objects: T[]): T {
    const [first, ...rest] = objects
    const shared: Record<string, unknown> = {}
    if (!isPlainObject(first)) return shared as T
    for (const [key, value] of Object.entries(first)) {
        const others = rest.map(other => isPlainObject(other) ? other[key] : undefined)
        if (isPlainObject(value) && others.every(isPlainObject)) {
            const nested = sharedEntries<unknown>([value, ...others]) as Record<string, unknown>
            if (Object.keys(nested).length > 0) shared[key] = nested
        } else if (value !== undefined && others.every(other => other === value)) {
            shared[key] = value
        }
    }
    return shared as T
}

/**
 * Represents an edge (connection) between two nodes in a graph.
 */
export class Edge {
    public readonly id: string
    public from: Node
    public to: Node
    public readonly directed: boolean | null
    private data: EdgeData
    private style: Partial<EdgeFullStyle>

    visible: boolean
    /**
     * Whether this edge's layer is switched on. A veto over {@link visible}: every
     * other reason an edge is hidden (endpoints filtered out, a collapsed cluster,
     * a manual hide) is asserted through {@link show} / {@link hide}, and `show`
     * cannot bring an edge back while its layer is off.
     */
    layerVisible: boolean
    /**
     * What {@link visible} would be if every layer were on — i.e. visibility from
     * the endpoint, collapse and manual reasons alone. The simulation gates on this
     * rather than on `visible`, so switching a layer off never changes the layout.
     */
    visibleIgnoringLayer: boolean
    /**
     * For a stand-in: the real edges it speaks for. One stand-in can cover several relations
     * of several kinds; it is filtered out only once every one of them is. Undefined on a
     * real edge.
     */
    representedEdges?: Edge[]
    private _bundle = false
    private _original_object?: Edge

    private _dirty: boolean
    /**
     * Which sources vouch for this edge, and under which runs. Absent until a pivot
     * vouches for it — an edge with no ledger came from the seed data.
     */
    private _sources?: SourceLedger
    public readonly domID: string

    /**
     * Create a new Edge instance.
     * @param id - Unique identifier for the edge
     * @param from - Source node
     * @param to - Target node
     * @param data - Optional data payload for the edge
     * @param style - Optional style for the edge
     */
    constructor(id: string, from: Node, to: Node, data?: EdgeData, style?: Partial<EdgeFullStyle>, directed: boolean | null = null) {
        this.id = id
        this.domID = generateSafeDomId()
        this.from = from
        this.to = to
        this.directed = directed
        this.data = data ?? ({} as EdgeData)
        this.style = style ?? ({} as EdgeFullStyle)
        this.visible = true
        this.layerVisible = true
        this.visibleIgnoringLayer = true
        this._dirty = true

        this.from.registerEdgeOut(this as Edge)
        this.to.registerEdgeIn(this as Edge)
    }

    /**
     * @private
     * Point this edge at these endpoints and register it on them, as the constructor
     * does. For an edge re-entering a graph whose nodes are no longer the objects it
     * was built with.
     */
    bindEndpoints(from: Node, to: Node): void {
        if (this.from !== from) {
            this.from = from
            this.markDirty()
        }
        if (this.to !== to) {
            this.to = to
            this.markDirty()
        }
        from.registerEdgeOut(this as Edge)
        to.registerEdgeIn(this as Edge)
    }

    /** Required by d3-force */
    get source(): Node {
        return this.from
    }
    get target(): Node {
        return this.to
    }

    /**
     * Get the edge's data.
     */
    getData(): EdgeData {
        return this.data
    }

    /**
     * Update the edge's data.
     * @param newData - New data to set
     */
    setData(newData: EdgeData): void {
        this.data = newData
        this.markDirty()
    }

    /**
     * Merge partial data into the current edge data.
     * @param partialData - Partial data object to merge
     */
    updateData(partialData: Partial<EdgeData>): void {
        this.data = { ...this.data, ...partialData }
        this.markDirty()
    }

    /**
     * Get the edge's style.
     */
    getStyle(): Partial<EdgeFullStyle> {
        return this.style
    }

    /**
     * Get the edge's style.
     */
    getEdgeStyle(): Partial<EdgeStyle> {
        return ((this.style as Partial<EdgeFullStyle>)?.edge) ?? {}
    }

    /**
     * Get the edge's label style if available.
     */
    getLabelStyle(): Partial<LabelStyle> {
        return ((this.style as Partial<EdgeFullStyle>)?.label) ?? {}
    }

    /**
     * Update the edge's style.
     * @param newStyle - New style to set
     */
    setStyle(newStyle: EdgeFullStyle): void {
        this.style = newStyle
        this.markDirty()
    }

    /**
     * Merge partial style into the current edge style.
     * Useful for updating only parts of the style.
     * @param partialStyle - Partial style object to merge
     */
    updateStyle(partialStyle: PartialEdgeFullStyle): void {
        const cur = this.style as Partial<EdgeFullStyle>
        const inc = partialStyle as Partial<EdgeFullStyle>
        this.style = ({
            ...cur,
            ...inc,
            edge: { ...cur.edge, ...inc.edge },
            label: { ...cur.label, ...inc.label }
        }) as Partial<EdgeFullStyle>
        this.markDirty()
    }

    getGraphElement(): SVGGElement | null {
        if (!document) return null
        return document.getElementById(`edge-${this.domID}`) as SVGGElement | null
    }
    
    setFrom(node: Node): void {
        this.from = node
    }

    setTo(node: Node): void {
        this.to = node
    }

    /**
     * Convert edge to a simple JSON object representation.
     */
    toDict(): Record<string, unknown> {
        return {
            id: this.id,
            from: this.from.id,
            to: this.to.id,
            data: this.data,
            style: this.style,
        } as Record<string, unknown>
    }

    /**
     * Structured-cloneable payload for the simulation worker; endpoints reduced to ids, keeps
     * `directed`. The style is stripped of functions — see {@link Node.toSimulationDTO}.
     */
    toSimulationDTO(): SimulationEdgeDTO {
        return {
            id: this.id,
            from: { id: this.from.id },
            to: { id: this.to.id },
            data: this.data,
            style: stripFunctions(this.style),
            directed: this.directed,
        }
    }

    clone(): Edge {
        // Shallow copies of data and style
        const clonedData = { ...this.data } as EdgeData
        const clonedStyle = { ...this.style } as EdgeFullStyle

        const clone = new Edge(
            this.id,
            this.from.clone(),
            this.to.clone(),
            clonedData,
            clonedStyle,
            this.directed
        )

        clone.visible = this.visible
        clone.layerVisible = this.layerVisible
        clone.visibleIgnoringLayer = this.visibleIgnoringLayer
        if (this._sources) clone._sources = ledgerClone(this._sources)

        return clone
    }


    markDirty() {
        this._dirty = true
    }

    clearDirty() {
        this._dirty = false
    }

    isDirty(): boolean {
        return this._dirty
    }

    toggleVisibility(visible: boolean): void {
        if (visible) {
            this.show()
        } else {
            this.hide()
        }
        this.markDirty()
    }

    show(): void {
        this.visibleIgnoringLayer = true
        this.visible = this.layerVisible
    }

    hide(): void {
        this.visibleIgnoringLayer = false
        this.visible = false
    }

    /**
     * Switch this edge's layer on or off, re-deriving {@link visible} from the other
     * reasons it may already be hidden for. Returns whether anything changed.
     */
    setLayerVisible(layerVisible: boolean): boolean {
        if (this.layerVisible === layerVisible) return false
        this.layerVisible = layerVisible
        const nextVisible = layerVisible && this.visibleIgnoringLayer
        if (this.visible !== nextVisible) {
            this.visible = nextVisible
            this.markDirty()
        }
        return true
    }

    /**
     * Sets a reference to the original node from the main graph.
     * Used when this node is a clone in a subgraph to enable position syncing.
     * @private
     */
    setOriginalObject(obj: Edge) {
        this._original_object = obj
    }
    /**
     * Gets the reference to the original node from the main graph.
     * Returns undefined if this is not a subgraph clone.
     * @private
     */
    getOriginalObject(): Edge | undefined {
        return this._original_object
    }

    /**
     * True for a line drawn for real edges whose ends are hidden in closed clusters or
     * groups. It is the one drawn dotted.
     */
    get isSynthetic(): boolean {
        return this.representedEdges !== undefined && !this._bundle
    }

    /**
     * True for a line drawn for real edges that all end on its own two nodes, too many to
     * draw one by one. It is labelled with how many there are.
     */
    get isBundle(): boolean {
        return this._bundle
    }

    /**
     * @private
     * A stand-in between two dots on the canvas. Not registered on its endpoints: it is
     * drawing only, so it never counts in a node's degree or neighbours.
     */
    static standIn(id: string, from: Node, to: Node, bundle = false): Edge {
        const edge = new Edge(id, from, to)
        from.unregisterEdge(edge)
        to.unregisterEdge(edge)
        edge.representedEdges = []
        edge._bundle = bundle
        return edge
    }

    /**
     * @private
     * Point a stand-in at the real edges it now speaks for, redrawing it if they changed.
     * Standing for one edge it takes that edge's data and style, so it looks like it (the
     * stand-in class makes it dotted); standing for several it keeps what they all share,
     * a common label or colour, and drops the rest.
     */
    standFor(members: Edge[]): void {
        const only = members.length === 1 ? members[0] : undefined
        const recounted = this._bundle && this.representedEdges?.length !== members.length
        this.representedEdges = members
        const data = only ? only.data : sharedEntries(members.map(edge => edge.data))
        const style = only ? only.style : sharedEntries(members.map(edge => edge.style))
        if (!recounted && Edge.sameEntries(data, this.data) && Edge.sameEntries(style, this.style)) return
        this.data = data
        this.style = style
        this.markDirty()
    }

    /** The same object, or two plain objects with the same entries all the way down. */
    private static sameEntries(a: unknown, b: unknown): boolean {
        if (a === b) return true
        if (!isPlainObject(a) || !isPlainObject(b)) return false
        const keys = Object.keys(a)
        return keys.length === Object.keys(b).length
            && keys.every(key => key in b && Edge.sameEntries(a[key], b[key]))
    }

    // --- Provenance --------------------------------------------------------------------

    /**
     * The sources vouching for this edge — pivot ids, plus `'seed'` for data that was
     * here to begin with. Which pivot asserted a relationship is the load-bearing half
     * of provenance, so edges carry it exactly as nodes do.
     */
    getSources(): string[] {
        return ledgerSources(this._sources)
    }

    /** Whether `source` vouches for this edge. `'seed'` is true for un-pivoted data. */
    hasSource(source: string): boolean {
        return ledgerHasSource(this._sources, source)
    }

    /**
     * @private
     * Record that a pivot run vouches for this edge.
     */
    vouch(source: string, runId: string): void {
        if (!this._sources) this._sources = new Map()
        ledgerVouch(this._sources, source, runId)
    }

    /**
     * @private
     * Drop one run's vouching. Returns `true` when nothing vouches for this edge any
     * more — the caller's cue to remove it.
     */
    revokeRun(source: string, runId: string): boolean {
        return ledgerRevokeRun(this._sources, source, runId)
    }

    /**
     * @private
     * Drop a source's vouching entirely. Returns `true` when the edge is now
     * unvouched-for.
     */
    dropSource(source: string): boolean {
        return ledgerDropSource(this._sources, source)
    }

    /**
     * @private
     * A copy of the vouching, for a history preview to play against.
     */
    cloneLedger(): SourceLedger {
        return ledgerClone(this._sources)
    }

    /**
     * @private
     * Put back vouching a {@link cloneLedger} took, exactly — undoing a removal by
     * source hands the claim back in its old place, not appended.
     */
    restoreLedger(ledger: SourceLedger): void {
        this._sources = ledgerClone(ledger)
    }
}

/**
 * The id a raw edge goes by: its own when it declares one, `from-to` otherwise. Ingest
 * treats two edges with one key as the same edge, so anything re-adding a recorded edge
 * finds it; loading data and `addEdge` suffix a `from-to` that is already taken instead.
 *
 * @private
 */
export function rawEdgeKey(raw: { id?: string | number, from: string | number, to: string | number }): string {
    return raw.id?.toString() ?? `${raw.from}-${raw.to}`
}
