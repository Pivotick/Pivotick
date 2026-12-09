import type { Edge, EdgeData } from '../Edge'
import type { Graph } from '../Graph'
import type { Node, NodeData } from '../Node'
import type { Note } from '../Note'
import type { Drawing, DrawingOptions } from '../Drawing'
import type { DeepPartial } from '../utils/utils'
import type { GraphUI, LegendToggleState } from './GraphUI'
import type { InterractionCallbacks } from './InterractionCallbacks'
import type { I18nOptions } from './I18n'
import type { LayoutOptions } from './LayoutOptions'
import type { PivotDefinition, PivotRimBadge, PivotRimBadgeVisibility } from './Pivot'
import type { PivotickPlugin } from './Plugin'
import type { EdgeFullStyle, GraphRendererOptions, NodeStyle } from './RendererOptions'
import type { SimulationOptions } from './SimulationOptions'

/**
 * @remarks
 * This interface should be used as the entry point when configuring the graph.
 * 
 * @category Main Options
 */
export interface GraphOptions {
    /**
     * Options for the rendering engine
     */
    render?: DeepPartial<GraphRendererOptions>
    /**
     * Options for the simultion engine
     */
    simulation?: DeepPartial<SimulationOptions>

    /**
    * Layout-specific configuration (e.g. tree, radial, etc.)
    */
    layout?: DeepPartial<LayoutOptions>

    /**
     * Callbacks to handle various graph events and render hooks.
     */
    callbacks?: InterractionCallbacks

    /**
     * Enable whether the graph is directed or not
     * @default true
     */
    isDirected?: boolean,

    /**
     * Options for the UI
     */
    UI?: DeepPartial<GraphUI>,

    /**
     * The language of the text the library writes itself: menus, panels, toasts,
     * tooltips. See {@link I18nOptions}.
     */
    i18n?: I18nOptions,

    /**
     * Plugins to install after the UI is built. Each is handed a
     * {@link PluginContext} and can add UI elements, keybindings and lifecycle
     * hooks. See {@link Graph.use} for imperative registration.
     */
    plugins?: PivotickPlugin[],

    /**
     * Pivots to register before anything is built, so the UI's first paint already
     * knows whether there are any. See {@link Graph.pivots} for the imperative door
     * and {@link PluginContext.addPivot} for the plugin one.
     */
    pivots?: PivotDefinition[],

    /**
     * Absolute ceiling on how many candidates one pivot `fetch` may stage. A provider
     * that returns more is refused, not truncated.
     * @default 10000
     */
    pivotCandidateCeiling?: number,

    /**
     * How many candidates a one-click pivot may land on the canvas without offering
     * triage first — a context-menu pivot row, or a rim badge with a single pivot to
     * offer. Only candidates that are *new* count: what dedup will skip does not, and
     * an edge between two nodes already on screen does.
     *
     * It decides nothing for a pivot that declared {@link PivotDefinition.autoIngest}
     * either way, and nothing at all for a run started from the Pivot panel — going
     * there to read the counts is never answered by having the results land instead.
     *
     * `0` sends every one-click run with something new in it to triage.
     * @default 50
     */
    pivotQuickIngestLimit?: number,

    /**
     * Every pivot landing arrives folded into landing groups, one per type
     * (`graph.simplify.groupLanding`): a one-click run, an `autoIngest` pivot, and
     * Review's main buttons. Review then offers *Ingest loose* for a landing drawn as
     * separate nodes. Ignored while `UI.simplify` is off.
     * @default false
     */
    pivotIngestGrouped?: boolean,

    /**
     * What the library puts on a node's rim for its pivots.
     *
     * - `'per-pivot'` — one badge per pivot that declared a potential for this node,
     *   each opening that pivot. What a handful of providers wants.
     * - `'summary'` — **one** badge for all of them, whatever the provider count. It
     *   shows the total declared through {@link Node.setPotential} with no pivot id,
     *   or, failing that, how many pivots apply to the node. Clicking it opens the
     *   Pivot panel on that node — unless exactly one pivot applies and it has nothing
     *   to narrow, which runs straight away.
     * - `'off'` — nothing. `NodeStyle.badges` still draws.
     *
     * A node has four rim corners and only two once it has children, so `'per-pivot'`
     * stops being readable somewhere around a dozen providers. `'summary'` is the
     * answer at a hundred.
     * @default 'per-pivot'
     */
    pivotRimBadge?: PivotRimBadge,

    /**
     * When the {@link pivotRimBadge} badges are drawn.
     *
     * - `'pivot-mode'` — only while the Pivot rail mode is open, where they help pick
     *   an origin. Clicking one there scopes the panel to that node and pivot.
     * - `'always'` — whatever the mode, so a badge is also a way into Pivot mode.
     * - `'never'` — not at all. The same as `pivotRimBadge: 'off'`.
     *
     * `graph.pivots.rimBadgeVisible` changes it later.
     * @default 'pivot-mode'
     */
    pivotRimBadgeVisible?: PivotRimBadgeVisibility,

    /**
     * Put a `pvt-node-unsaved` class on every node a pivot run created and has not
     * written back yet, so a stylesheet can mark them.
     *
     * A class rather than a badge: the rim rations four corners and only two on the
     * container nodes an enrichment produces, and a marker that pushes a declared
     * potential off the rim costs more than it says. Off by default — the count in
     * the Pivot panel is the surface that always tells the truth about this.
     * @default false
     */
    pivotMarkUnsaved?: boolean,

    /**
     * Whether the Pivot panel and the triage pane show what is unsaved with a Save that
     * writes all of it. Off, the consumer offers saving where it wants, through
     * `graph.pivots.save(...)`; the ledger and the save itself are unchanged.
     *
     * `graph.pivots.saveControls` changes it later.
     * @default true
     */
    pivotSaveControls?: boolean,

    /**
     * @private
     * Instance of a parent graph used in the context of collapsible nodes
     */
    parentGraph?: Graph

    /**
     * @private
     * For a nested graph: the real node of the open cluster whose children it draws
     */
    clusterOwner?: Node
}

/**
 * @category Main Options
 */
export interface GraphData {
    nodes: Node[],
    edges: Edge[],
    notes: Note[],
    drawings: Drawing[],
}

/**
 * A node as plain data — what a consumer hands the graph and what a pivot returns.
 * `expanded` defaults to `false`, so a flat result carries no boilerplate.
 */
export type RawNode = { id: string | number; data?: NodeData, style?: Partial<NodeStyle>, weight?: number, expanded?: boolean, domID?: string, children?: RawNode[], x?: number, y?: number, fx?: number, fy?: number }
export type RawEdge = { id?: string | number; from: string | number; to: string | number; data?: EdgeData, style?: Partial<EdgeFullStyle> }

export interface RelaxedGraphData {
    nodes: Array<Node | RawNode>
    edges: Array<Edge | RawEdge>
    notes?: Array<Note>
    /** Sections, arrows, shapes and strokes. Drawn only while `UI.draw.enabled` is on. */
    drawings?: Array<Drawing | DrawingOptions>
}


/**
 * @category Main Options
 */
export type GraphEvents = {
    /** The first layout has settled and the opening fit is under way; a view set now stays. */
    ready: () => void
    nodeAdd: (node: Node) => void
    nodeRemove: (node: Node) => void
    nodeChange: (node: Node, previousData: NodeData, nextData: NodeData) => void
    edgeAdd: (edge: Edge) => void
    edgeRemove: (edge: Edge) => void
    edgeChange: (edge: Edge, previousData: EdgeData, nextData: EdgeData) => void
    noteAdd: (note: Note) => void
    noteRemove: (note: Note) => void
    /** A note changed: its content, colour, visibility — or, on drop / resize, its geometry. */
    noteChange: (note: Note) => void
    drawingAdd: (drawing: Drawing) => void
    drawingRemove: (drawing: Drawing) => void
    /** A drawing changed: its geometry, its text, its look or its visibility. */
    drawingChange: (drawing: Drawing) => void
    dataBatchChanged: (changes: GraphDataChange[]) => void // Batch of data changes(transactions, imports, undo / redo)
    /** A legend entry was toggled: which categories are now hidden / shown. */
    legendToggle: (state: LegendToggleState) => void
}

export type GraphDataChange =
    | { type: 'node:add'; node: Node }
    | { type: 'node:remove'; node: Node }
    | {
        type: 'node:change';
        node: Node;
        previousData: NodeData;
        nextData: NodeData;
    }
    | { type: 'edge:add'; edge: Edge }
    | { type: 'edge:remove'; edge: Edge }
    | {
        type: 'edge:change';
        edge: Edge;
        previousData: EdgeData;
        nextData: EdgeData;
    }
    | { type: 'note:add'; note: Note }
    | { type: 'note:remove'; note: Note }
    | {
        type: 'note:change';
        note: Note;
        previousData: Note;
        nextData: Note;
    }
    | { type: 'drawing:add'; drawing: Drawing }
    | { type: 'drawing:remove'; drawing: Drawing }
    | { type: 'drawing:change'; drawing: Drawing }