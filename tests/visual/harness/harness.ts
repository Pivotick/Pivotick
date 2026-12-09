/**
 * Visual-test harness.
 *
 * Boots a Pivotick graph into `#app` with deterministic options and exposes a
 * small, serialisable control API on `window.__pivotick`. Tests drive the app
 * either through this API (for setup / non-visual triggers) or through real
 * Playwright pointer events against the elements it makes locatable.
 *
 * This file is internal test code, so it imports internal modules directly
 * (`../../../src/...`). Importing from `index` also pulls in the stylesheet.
 */
import { Pivotick, Node, Edge, ColorPaletteMapper, minimap } from '../../../src/index'
import { Note } from '../../../src/Note'
import { FOCUS_TIER_BADGES, LEGEND_BADGE_TEXT, ROUNDED_CARD_RADIUS, TIER_BADGES } from './sceneConstants'
import { TreeLayout } from '../../../src/plugins/layout/Tree'
import { EgoTreeLayout } from '../../../src/plugins/layout/EgoTree'
import { createInspectModal } from '../../../src/ui/elements/modals/InspectNodeModal/InspectNodeModal'
import { FormFactory } from '../../../src/utils/FormFactory'
import type {
    EdgeFacet, FilterFacet, FilterFacetOption, FilterFieldConfig, GraphFilters,
} from '../../../src/interfaces/GraphQueryEngine'
import type { GraphInteractionContext } from '../../../src/interfaces/GraphInteractions'
import type { GraphBounds } from '../../../src/GraphRenderer'
import type { EdgeStyle, NodeBadge } from '../../../src/interfaces/RendererOptions'
import type { TopBarAction, TopBarActionContext } from '../../../src/interfaces/GraphUI'
import { Minimap, type MinimapOptions } from '../../../src/plugins/minimap'
import type {
    ExtraPanel, ExtraPanelSelection, LegendEntry, LegendGroupOptions, LegendOptions, LegendPosition,
    LegendSection, LegendToggleState,
    PropertyEntry,
} from '../../../src/interfaces/GraphUI'
import type { PivotickPlugin } from '../../../src/interfaces/Plugin'
import { Flyout } from '../../../src/ui/elements/Flyout/Flyout'
import type { RailMode } from '../../../src/ui/ModeStore'
import type { UIManager } from '../../../src/ui/UIManager'
import type { RailModeDefinition, RailTool } from '../../../src/interfaces/GraphUI'
import type { RenderContext } from '../../../src/interfaces/AsyncContent'
import type { GraphDataChange, RawEdge, RawNode } from '../../../src/interfaces/GraphOptions'
import type { GraphView } from '../../../src/interfaces/Simplify'
import type {
    PivotDefinition, PivotMenuChoice, PivotNarrowing, PivotResult, PivotRimBadge, PivotRunOutcome,
    PivotSaveContext, PivotSaveOutcome, PivotSavePayload, PivotSummary,
} from '../../../src/interfaces/Pivot'
import { Edge as EdgeInstance, type Edge } from '../../../src/Edge'
import type {
    DeleteContext,
    DeleteDecision,
    IngestContext,
    IngestDecision,
    EdgeCreateContext,
    EdgeCreateDecision,
    InterractionCallbacks,
    NodeCreateContext,
    NodeCreateDecision,
} from '../../../src/interfaces/InterractionCallbacks'
import {
    buildAutoFixture, fixtures, HUB_PICKS,
    type AutoFixtureSpec, type BuiltFixture, type FixtureName, type RawNote,
} from './fixtures'
import { pseudoMessages, PSEUDO_CLOSE, PSEUDO_OPEN } from './pseudoLocale'
import { measureLayout, type MeasuredLayout } from '../../../src/AutoPhysics'
import type { PhysicsKnobs } from '../../../src/Simulation'

/** Named `onBeforeEdgeCreate` behaviours the harness can install (functions can't cross `page.evaluate`). */
export type EdgeHookBehavior =
    | 'accept'
    | 'accept-async'
    | 'veto'
    | 'veto-async'
    | 'veto-once'
    | 'accept-data'
    | 'accept-data-async'
    // Call `ctx.promptLabel({ mode })`, then accept with the entered label as
    // `data.label` (or veto if the user cancelled) — exercises the hook-driven prompt.
    | 'prompt-inline'
    | 'prompt-modal'
    // Call `ctx.promptData(...)` and accept with the collected payload (or veto on
    // cancel) — `-fields` uses a declarative FormFactory form, `-render` custom HTML.
    | 'prompt-data-fields'
    | 'prompt-data-render'
    // Mirrors the gallery card: drag → inline free-text label, click → modal dropdown.
    | 'prompt-by-origin'
    // Wait, collect a label through `ctx.promptData`, wait again, then accept — the
    // shape of a hook that fetches a vocabulary, asks, then saves.
    | 'slow-prompt-slow'
    // Wait, then throw.
    | 'reject-async'
    // Await a dialog of the host's own (a wait) through `ctx.prompting`, then accept.
    | 'own-dialog'

/** Named `isValidConnection` live-predicate behaviours. */
export type ValidConnBehavior = 'reject-all' | 'reject-target-b'

/** A group drawn in the neighbours panel's ego graph. */
export interface EgoGroup {
    label: string
    rule: string
    members: string[]
}

/**
 * A sidebar extra panel to build page-side (its `title` / `render` are functions,
 * so the panel itself can't cross `page.evaluate`).
 *
 * Every panel renders the selection it was called with plus its own render count
 * (`node a · renders=3`), so a test can read straight off the DOM whether — and
 * how often — the library re-invoked it.
 */
/** A plain glyph for harness-registered modes and their tools. */
const TEST_MODE_ICON = '<svg viewBox="0 0 24 24" width="20" height="20"><circle cx="12" cy="12" r="9" fill="currentColor"/></svg>'

/** The smallest real {@link Flyout}, so a `kind: 'flyout'` mode has a panel to mount. */
class TestRailFlyout extends Flyout {
    protected readonly mode: RailMode
    private readonly heading: string

    constructor(uiManager: UIManager, mode: RailMode, heading: string) {
        super(uiManager)
        this.mode = mode
        this.heading = heading
    }

    protected template(): string {
        return `<div class="pvt-test-flyout">${this.heading} flyout</div>`
    }

    protected wire(): void {}
}

/**
 * A rail mode for the harness to register. Plain data so a spec can pass it through
 * `page.evaluate`; the harness builds the real callbacks on this side.
 */
export interface RailModeSpec {
    id: string
    label?: string
    kind?: 'pointer' | 'flyout'
    shortcut?: string
    order?: number
    panelOpen?: boolean
    panelWidth?: number
    panelResizable?: boolean
    defaultTool?: string | null
    /** Tool rows to declare. `kind` defaults to `'action'`. */
    tools?: Array<{ id: string, label?: string, kind?: 'default' | 'toggle' | 'action' }>
    /** Declare `tools` as a function rather than an array (the re-derived form). */
    dynamicTools?: boolean
    /** Also supply `render()`, so the composition of rows + custom content is testable. */
    withRender?: boolean
}

export interface PanelSpec {
    /** Explicit id, so tests can address the panel. Auto-generated when omitted. */
    id?: string
    alwaysVisible?: boolean
    reactive?: boolean
    order?: number
    /**
     * Where {@link HarnessApi.loadWithPanels} registers it: `'options'` (default)
     * puts it in `UI.extraPanels`; `'early'` calls `addPanel` on the fresh graph,
     * before `graphReady` fires.
     */
    register?: 'options' | 'early'
    /** Add buttons wired to the panel handle's own `refresh()` / `remove()`. */
    selfDriven?: boolean
    /** Omit `title` entirely — the panel then has no header row. */
    noTitle?: boolean
    /**
     * Make `render` return a promise, settled by hand through
     * {@link HarnessApi.settleAsync} under the key `extraPanel.render:<id>`.
     */
    async?: boolean
}

/**
 * A consumer content hook the harness can install, synchronously or as a
 * promise it hands back but does not settle — that is the test's job, via
 * {@link HarnessApi.settleAsync} / {@link HarnessApi.failAsync}. Holding a
 * render open indefinitely is what makes the pending window, the staleness
 * drop and out-of-order commits observable.
 */
export type AsyncHook =
    | 'tooltip.render'
    | 'tooltip.renderNodeExtra'
    | 'tooltip.nodePropertiesMap'
    | 'propertiesPanel.render'
    | 'propertiesPanel.nodePropertiesMap'
    | 'neighborsPanel.render'
    | 'mainHeader.render'
    | 'extraPanel.render'

export interface AsyncContentSpec {
    /** Hooks installed as promises the test settles by hand. */
    hooks?: AsyncHook[]
    /** Hooks installed as ordinary synchronous ones — the regression baseline. */
    syncHooks?: AsyncHook[]
    /** Override `UI.asyncContent.placeholder` with this text. */
    placeholder?: string
    /** Override `UI.asyncContent.error` with this text. */
    error?: string
}

/** What a fallback-test `propertiesPanel.render` returns: its own element, `undefined` or `null`. */
export type PropertiesRenderReturn = 'custom' | 'undefined' | 'null'

/** A surface whose `render` the fallback tests stub. */
export type FallbackSurface = 'propertiesPanel' | 'mainHeader' | 'extraPanel'

/** Per selection kind, what the stubbed `render` returns. Omitted kinds return `undefined`. */
export interface PropertiesFallbackSpec {
    none?: PropertiesRenderReturn
    node?: PropertiesRenderReturn
    nodes?: PropertiesRenderReturn
    edge?: PropertiesRenderReturn
    edges?: PropertiesRenderReturn
    /** Hold each render open until {@link HarnessApi.settlePropertiesRender} settles it. */
    async?: boolean
}

/** One render the harness is holding open, and what the library gave it. */
interface HeldRender {
    resolve: (text: string) => void
    reject: (error: Error) => void
    /** Captured eagerly, the way a consumer forwarding it to `fetch` would. */
    signal: AbortSignal
    isStale: () => boolean
}

export interface ConnectConfig {
    edgeHook?: EdgeHookBehavior
    validConnection?: ValidConnBehavior
    /** Delay (ms) for the `*-async` behaviours, so a test can observe the pending window. */
    asyncDelayMs?: number
}

/** One history row, flattened to what crosses `page.evaluate`. */
export interface RecordedHistoryEntry {
    id: string
    kind: string
    label: string
    act?: string
    sealed: boolean
    persisted: boolean
    nodes: string[]
    edges: string[]
    ordinal?: number
}

/** What one `updateData` call is asked to do — see {@link HarnessApi.watchUpdateData}. */
export interface UpdateDataSpec {
    /** Existing node ids pushed back with refreshed data. */
    refresh?: string[]
    /** New node ids. */
    addNodes?: string[]
    /** New edges, as `[id, from, to]`. */
    addEdges?: Array<[string, string, string]>
}

/** What that call cost the renderer and what it announced. */
export interface UpdateDataReport {
    /** How many times the renderer redrew the graph. */
    renders: number
    /** Each `dataBatchChanged` that fired, as `type id` lines. */
    announcements: string[][]
    /** How many of the added edges are drawn afterwards. */
    drawnEdges: number
}

/** One edge as everything downstream of it sees it — see {@link HarnessApi.edgeBinding}. */
export interface RecordedEdgeBinding {
    /** Both endpoints are the very Node objects the graph holds under those ids. */
    bound: boolean
    /** Both endpoints count this edge among their own, so degree and neighbour lists see it. */
    counted: boolean
    /** Distance from each end of the drawn path to the centre of the node the graph holds. */
    fromGap: number
    toGap: number
}

/** Where a node sits, and whether the simulation is holding it there. */
export interface RecordedPlacement {
    x?: number
    y?: number
    pinned: boolean
}

/** What a span would do, flattened the same way. */
export interface RecordedHistoryPreview {
    entries: string[]
    skipped: string[]
    canvasOnly: string[]
    nodes: string[]
    edges: string[]
    effect: Record<string, number>
}

/** Named `onBeforeDelete` behaviours the harness can install. */
export type DeleteHookBehavior =
    | 'accept'
    | 'accept-async'
    | 'veto'
    | 'veto-async'
    /** Accept, but keep only the *first* requested node — the narrowing case. */
    | 'narrow-nodes'
    /** Accept the nodes while sparing every named edge (`edges: []`). */
    | 'spare-edges'
    /** Gate on `ctx.confirm()`, then accept — the library-provided confirm modal. */
    | 'confirm'
    /** Accept, reporting the delete as written through to a backend: the entry seals. */
    | 'accept-persisted'

/** Named `onBeforeNodeCreate` behaviours. */
export type NodeCreateHookBehavior =
    | 'accept'
    | 'accept-async'
    | 'veto'
    /** Accept, supplying the new node's id / data / style. */
    | 'accept-data'
    /** Collect the payload through `ctx.promptData({ fields })`, or veto on cancel. */
    | 'prompt-data'
    /** Accept, reporting the node as written through to a backend: the entry seals. */
    | 'accept-persisted'

/** Named `onBeforeEdgeEditCommit` / `onBeforeNodeEditCommit` behaviours. */
export type EdgeEditHookBehavior = 'accept' | 'accept-async' | 'veto' | 'veto-async'

export interface WritePathConfig {
    deleteHook?: DeleteHookBehavior
    nodeCreateHook?: NodeCreateHookBehavior
    edgeEditHook?: EdgeEditHookBehavior
    /** The node twin of {@link edgeEditHook} (`onBeforeNodeEditCommit`). */
    nodeEditHook?: EdgeEditHookBehavior
    /**
     * Install `onEdgeEdit`: the session's body becomes one custom input that writes
     * straight into `session.draft` — the "a custom body owns the draft" contract.
     * Also counts `onEdgeEditCancel` calls.
     */
    edgeEditBody?: boolean
    /** Delay (ms) for the `*-async` behaviours, so a test can observe the pending window. */
    asyncDelayMs?: number
}

/** Per-hook invocation counts, reset by `configureWritePath`. */
export interface WritePathCalls {
    delete: number
    nodeCreate: number
    edgeEditCommit: number
    edgeEditBody: number
    edgeEditCancel: number
    nodeEditCommit: number
}

/** The ids a `DeleteContext` carried — what the hook was actually told about. */
export interface RecordedDeleteContext {
    nodes: string[]
    edges: string[]
    notes: string[]
    cascadingEdges: string[]
    origin: string
}

/** A `DeleteOutcome`, flattened to ids so it can cross `page.evaluate`. */
export interface RecordedDeleteOutcome {
    accepted: boolean
    nodes: string[]
    edges: string[]
    notes: string[]
}

/** A `nodeChange` / `edgeChange` event, as the data bus reported it. */
export interface RecordedDataChange {
    id: string
    previous: Record<string, unknown>
    next: Record<string, unknown>
}

/** What a delete request names, by id. */
export interface DeleteRequestSpec {
    nodes?: string[]
    edges?: string[]
    notes?: string[]
    origin?: 'bulk-action' | 'context-menu'
}

/** An edge that actually entered the model, captured from the `edgeAdd` event. */
export interface RecordedEdge {
    id: string
    data: Record<string, unknown>
    directed: boolean | null
}

/**
 * Deterministic baseline options shared by every fixture:
 *  - `mode: 'light'`  → interactions enabled, minimal chrome
 *  - `theme: 'light'` → pin colours (otherwise follows prefers-color-scheme)
 *  - simulation off   → no physics, positions come straight from the fixture
 *  - zoom animation off → no transitions to wait on / diff against
 */
const BASE_OPTIONS = {
    isDirected: true,
    UI: {
        mode: 'light',
        theme: 'light',
        sidebar: { collapsed: true },
    },
    // `physics: 'manual'` pins the knobs for every baseline: the `Auto` preset is the
    // library default and re-tunes as the graph changes, which would make snapshots
    // depend on node count and canvas size. The auto spec opts back in explicitly.
    simulation: { enabled: false, useWorker: false, physics: 'manual' },
    render: { zoomAnimation: false },
}

/** Distinct values of a node-data key across the graph, flattening array values. */
function distinctValues(graph: Pivotick, key: string): FilterFacetOption[] {
    const values = new Set<string>()
    for (const node of graph.getMutableNodes()) {
        const value = node.getData()[key]
        if (Array.isArray(value)) value.forEach((entry) => values.add(String(entry)))
        else if (value !== null && value !== undefined) values.add(String(value))
    }
    return [...values].sort().map((value) => ({ label: value, value }))
}

/**
 * The facet declaration {@link HarnessApi.loadWithFacets} installs — one facet per
 * shape the feature has to cover, against the `facetShapes` fixture:
 *
 *  - `category` / `attr-type` — plain multiselects whose options follow the graph
 *  - `to_ids`        — a boolean (true / false / unset)
 *  - `value`         — a regex pattern
 *  - `tags`          — array-valued data, any-of membership
 *  - `tags_all`      — the same data with `matchMode: 'all'` (and-semantics)
 *  - `child_type`    — computed: reads the node's *children*, not its own data
 *  - `min_sightings` — a predicate; declared last but `order: -1` renders it first
 *
 * Note what is *absent*: `uuid`, `label`, `sightings`. A declared panel contains
 * exactly what was declared.
 */
/**
 * A legend to install page-side. `UI.legend` carries predicates (and possibly an
 * entries *function*), none of which survive `page.evaluate`, so a test describes
 * the legend it wants and the harness builds it.
 *
 * Every mode colours the graph the way an integrator would — a
 * {@link ColorPaletteMapper} over the legend's key — so the swatches the legend
 * samples are the colours actually painted.
 */
export interface LegendSpec {
    /**
     * `'derived'` (default) lets the library derive entries from `key`;
     * `'declared-array'` / `'declared-function'` hand it explicit entries as an
     * array / as a function of the live graph.
     */
    mode?: 'derived' | 'declared-array' | 'declared-function'
    /** The node-data key the legend keys on, and that drives the node colours. */
    key?: string
    /** Declare entries with neither a predicate nor a `key` — the "matches nothing" case. */
    omitKey?: boolean
    /** Declare neither `key` nor `entries`: the `render.nodeTypeAccessor` section. */
    auto?: boolean
    /** Explicit section identity, when the test needs to name a filter key. */
    id?: string
    title?: string
    position?: LegendPosition
    collapsed?: boolean
    collapsible?: boolean
    filterable?: boolean
    highlightOnHover?: boolean
    showCounts?: boolean
    maxVisibleEntries?: number
    /** Also declare `UI.filter.facets`, so a legend `key` naming one is adopted. */
    withFacets?: boolean
    /** Paint this node off-palette, so its category resolves to two colours. */
    conflictNodeId?: string
    /** Give the first declared entry a `badge` swatch ({@link LEGEND_BADGE_TEXT}, no colour of its own). */
    badgeFirst?: boolean
}

/**
 * A legend keyed on several dimensions at once — `UI.legend` in its stacked form.
 * Each section is an ordinary {@link LegendSpec}; the card carries the position.
 */
export interface LegendGroupSpec {
    sections: LegendSpec[]
    position?: LegendPosition
    /** The key the node *colours* follow. @default the first section's key */
    colorKey?: string
    /** Declare `render.nodeTypeAccessor` on this key, for an `auto` section to find. */
    accessor?: string
    /** Also declare `UI.filter.facets`, so a section key naming one is adopted. */
    withFacets?: boolean
}

/** One rendered legend section, read straight off the DOM. */
export interface LegendSectionSnapshot {
    /** The `data-section` attribute — the section's resolved id. */
    id: string
    title: string
    collapsed: boolean
    rows: LegendRow[]
}

/**
 * A graph that declares `render.nodeTypeAccessor` (or doesn't) so the *automatic*
 * legend has something — or nothing — to key on, and whose colours either do or
 * don't line up with that dimension.
 */
export interface AutoLegendSpec {
    /** Data key the declared accessor reads. `null` declares no accessor at all. */
    accessor?: string | null
    /** Paint every node the same colour, so no dimension can explain the colours. */
    constantColor?: boolean
    /** `UI.legend`: `true` forces a legend, `false` suppresses it, omitted = automatic. */
    legend?: boolean
}

/**
 * A graph whose relations come in kinds — `render.edgeTypeAccessor` +
 * `edgeStyleMap`, plus whichever of the two controls the test is about.
 *
 * Like {@link LegendSpec}, this exists because the real options carry *functions*
 * (the accessor, an entries function), none of which survive `page.evaluate` — so a
 * test describes what it wants and the harness builds it page-side.
 */
export interface EdgeLayerSpec {
    /** Declare `UI.filter.edgeFacets`, so the panel grows its Relationships section. @default true */
    facet?: boolean
    /** Declare a `scope: 'edge'` legend section. @default false */
    legend?: boolean
    /** Put a node-scoped section above the edge one — the mixed card. @default false */
    nodeSection?: boolean
    /** The edge facet's widget. @default 'multiselect' (a layer) */
    facetType?: 'multiselect' | 'numberRange' | 'regex'
    /** The edge-data key the facet and the legend section key on. @default 'kind' */
    key?: string
    /** Suppress `render.edgeStyleMap`, leaving every kind the default stroke. @default false */
    noStyleMap?: boolean
    /**
     * Give every edge its own `styleCb`, to prove it bypasses the style map — the
     * precedence nodes already document. A flag rather than an override because a
     * callback cannot cross `page.evaluate`.
     */
    styleCb?: boolean
}

/**
 * Which of the `render.default*Style.styleCb` callbacks to declare, and what else to
 * declare beside them, so a test can pin down where each one sits in the precedence
 * chain. A flag set rather than overrides because callbacks cannot cross
 * `page.evaluate`.
 */
/** The circle tier {@link PivotickHarness.loadCardsWithMinimap} puts under its cards. */
const MINIMAP_TIER_COLOR = '#dc2626'

/** How {@link PivotickHarness.loadWithTiers} builds its tiered node style. */
export interface TierSpec {
    /** Declare a `focusTier` card as well as the zoom tiers. @default true */
    focus?: boolean
    /** Declare the zoom `tiers` array. @default true */
    tiers?: boolean
    /** `render.focusTierTrigger`. Left unset, the library's `'both'` applies. */
    trigger?: 'both' | 'hover' | 'selection' | 'off'
    /** Override `layoutSize` instead of letting it derive from the widest tier. */
    layoutSize?: number
    /**
     * Put an `svgIcon` on the **base** style, which the chip tier draws an `html` card over.
     * An icon outranks a card, so this is what makes a tier replacing the base's drawing
     * observable.
     * @default false
     */
    baseIcon?: boolean
    /**
     * Let the chip tier also clear that icon with `svgIcon: null`, the rule configs were
     * written to before a tier's drawing replaced the base's.
     * @default false
     */
    tierClearsIcon?: boolean
    /** `focusTierYieldsAt`: the tier index from which the focus card steps aside. */
    yieldsAt?: number
    /** Give every node the {@link TIER_BADGES} badges. @default false */
    badges?: boolean
    /** Have `focusTier` declare {@link FOCUS_TIER_BADGES} of its own. @default false */
    focusBadges?: boolean
}

/** One badge on a focus card, measured on screen against the card it sits on. */
export interface FocusBadgeSnapshot {
    text: string
    position: string
    /** Badge centre, in CSS pixels from the card's centre. */
    cx: number
    cy: number
    /** The pill's on-screen height. */
    height: number
    /** Half the card's on-screen box. */
    cardHx: number
    cardHy: number
}

export interface StyleCbSpec {
    /** `render.defaultNodeStyle.styleCb` — paints every node {@link DEFAULT_CB_COLOR}. */
    node?: boolean
    /**
     * `render.defaultEdgeStyle.styleCb` — sets *both* a colour and a width, so a test
     * can watch a narrower declaration take the colour while the width still lands.
     */
    edge?: boolean
    /** `render.defaultLabelStyle.styleCb` — paints every edge label {@link DEFAULT_CB_COLOR}. */
    label?: boolean
    /** Also declare `edgeTypeAccessor` + `edgeStyleMap`, which names each kind more narrowly. */
    edgeStyleMap?: boolean
    /** Give every edge its own `styleCb` too — the one that wins outright. */
    edgeOwn?: boolean
    /**
     * Also declare `nodeTypeAccessor` + `nodeStyleMap`, naming *both* a colour and a stroke
     * colour — so a test can watch a node's own `styleCb` take the whole map out of the
     * chain rather than merely outrank it on the one channel it names.
     */
    nodeStyleMap?: boolean
    /** Give every node its own `styleCb` too: a colour, and nothing else. */
    nodeOwn?: boolean
}

/** One rendered relationship-layer row in the filter panel, read off the DOM. */
export interface EdgeLayerRow {
    /** The edge-data value this row toggles. */
    value: string
    label: string
    count: string | null
    /** Whether the layer is currently switched **off**. */
    hidden: boolean
}

/** One rim badge as it is actually drawn — where it sits, how big it is, how it is wired. */
export interface NodeBadgeSnapshot {
    position: string
    /** Badge centre, in the node group's own coordinates. */
    cx: number
    cy: number
    /** The pill's box; `radius` is its corner rounding, i.e. half its height. */
    width: number
    height: number
    radius: number
    text: string
    /** The painted fill, as the browser reports it — so a themed default reads back too. */
    fill: string
    title: string | null
    interactive: boolean
    overflow: boolean
}

/** How far a node's drawn shape reaches, and whether it curves away from its corners. */
export interface NodeRimBox {
    hx: number
    hy: number
    round: boolean
}

/** What a node actually drew — see {@link HarnessApi.nodeVisual}. */
/**
 * The paint the state rules left on a node's shape element. A selected node keeps its own
 * `fill` and gains a ring, so `stroke` alone does not say whether that ring is visible —
 * the width and the opacity are both part of the answer.
 */
export interface NodeShapePaint {
    /** The shape's resolved `fill`. Selection no longer touches it. */
    fill: string
    /** The ring's colour, `'none'` when nothing is drawn. */
    stroke: string
    /** The ring's width, in user units. Pulsed by the state animations. */
    strokeWidth: string
    /** The ring's opacity. Zero here is what used to hide the selection stroke entirely. */
    strokeOpacity: string
    /** The resolved `filter`, which carries the state glow. */
    filter: string
}

/**
 * What the canvas is emphasising, read off resolved opacity rather than class names —
 * the answer to "did the dimming actually land", which is the whole of the effect.
 */
export interface EmphasisSnapshot {
    /** Ids drawn at full strength. Everything, when nothing is emphasised. */
    lit: string[]
    /** Ids the canvas has receded behind the emphasis. */
    dimmed: string[]
}

/**
 * What the canvas is forecasting: the marks on the elements that are there, and the
 * outlines drawn for the ones that are not. Read off the DOM, so it answers what a
 * reader would see rather than what the forecast asked for.
 */
export interface ForecastSnapshot {
    /** Ids marked as leaving the graph. */
    removing: string[]
    /** Ids marked as about to be hidden. */
    hiding: string[]
    /** Ids ringed because the span touches them and keeps them. */
    touching: string[]
    /** One entry per outline: what would come back, and where. */
    arriving: Array<{ id: string, kind: 'node' | 'edge', x: number, y: number }>
}

export interface NodeVisual {
    /** Tag of the `.node` element, `null` when the node drew none at all. */
    shapeTag: string | null
    /** Its `fill` attribute. A shapeless node's hit box is `transparent`. */
    shapeFill: string | null
    /** Its box, when it has one in its attributes (`rect` only). */
    shapeBox: { width: number, height: number } | null
    /** Its corner radius. A card-only node mirrors the card's, so the ring is not a sharp box. */
    shapeRx: number | null
    /** The `foreignObject`'s measured box, `null` when the node has no card. */
    cardBox: { width: number, height: number } | null
    /** Whether the card sits in the shrink-to-fit shell the renderer owns. */
    cardShelled: boolean
    /** The collision radius the node ended up with. */
    radius: number
    /** Its rectangular border, when a card or frame gave it one. */
    borderBox: { width: number, height: number } | null
    /** The SVG label text, `null` when none was drawn. */
    label: string | null
    /** Its resolved `fill`. A label with no shape under it must not be drawn in node-text white. */
    labelFill: string | null
    /** Whether the label got the themed pill behind it. */
    labelPilled: boolean
}

/** One node in the {@link HarnessApi.loadCustomHtmlNodes} scene. */
export type CustomNodeSubject =
    /** `shape: 'none'` + a card whose root is `width: 100%` — the non-self-sizing case. */
    | 'stretchCard'
    /** `shape: 'none'` + a self-sizing card. */
    | 'shapelessCard'
    /** A card with its shape still drawn behind it. */
    | 'shapedCard'
    /** `shape: 'none'` and no content: an invisible node that is still there. */
    | 'shapelessEmpty'
    /** `shape: 'none'` + a card returned as a plain string. */
    | 'stringCard'
    /** `shape: 'none'` + a card *and* a label, which are separate channels. */
    | 'cardAndLabel'
    /** `shape: 'none'` + a card with rounded corners, which the ring has to follow. */
    | 'roundedCard'
    /** `shape: 'none'` + a centred `text` and nothing else: a bare label on the canvas. */
    | 'labelOnly'
    /** No card at all: its `nodeStyleMap` entry styles it as usual. */
    | 'plain'
    /** Its `html` callback returns nothing, so the style map styles it as usual. */
    | 'declined'

/** What {@link HarnessApi.loadBadges} should install alongside the fixture's own badges. */
export interface BadgeHarnessSpec {
    /** Declare `callbacks.onBadgeClick`, which makes every badge interactive. */
    globalHandler?: boolean
    /** Have a `badgeClick` bus listener call `cancel()`, which should suppress both handlers. */
    cancelBus?: boolean
    /**
     * Swap the fixture for two `renderNode` HTML cards wearing badges — the path where
     * the default node render never runs and the node's box is only known once measured.
     */
    customNodes?: boolean
    /**
     * Declare badges at three levels at once so precedence is observable: `nodeStyleMap`
     * gives every node a `MAP` badge, `circle` declares its own, and `square` declares
     * an empty array.
     */
    precedence?: boolean
}

/** The stroke a line swatch draws with, and whether it is dashed / arrow-headed. */
export interface EdgeSwatchSnapshot {
    stroke: string
    dashed: boolean
    marker: boolean
}

/** One rendered legend row, read straight off the DOM. */
export interface LegendRow {
    id: string
    label: string
    /** The rendered count, or `null` when `showCounts: false`. */
    count: string | null
    /** The swatch's CSS colour (`--pvt-legend-swatch-color`). */
    color: string
    hidden: boolean
    disabled: boolean
}

/** A legend row's badge swatch, as drawn. */
export interface LegendSwatchBadge {
    text: string
    /** The pill's painted fill, and its text's, as the browser reports them. */
    fill: string
    textFill: string
    /** The pill's on-screen box. */
    width: number
    height: number
}

/** The key a `LegendSpec` defaults to: four distinct values across `facetShapes`'s top level. */
const LEGEND_KEY = 'attr-type'

/** The values a `declared-array` legend lists, in declaration order. */
const DECLARED_LEGEND_VALUES = ['ip-src', 'domain', 'md5', 'object']

/** Fixed colours for declared entries, so a screenshot can't depend on assignment order. */
const LEGEND_COLORS = ['#7EA2FB', '#85CB33', '#FFB74D', '#BA68C8', '#4DD0E1']

/** The edge-data key `EdgeLayerSpec` defaults to — the dimension the fixtures carry. */
const EDGE_LAYER_KEY = 'kind'

/**
 * Per-kind edge styling, declared the way an integrator would. The legend is
 * descriptive, so these are exactly the strokes its line swatches must report back.
 */
const EDGE_STYLE_MAP: Record<string, Partial<EdgeStyle>> = {
    'object-reference': { strokeColor: '#428bca' },
    'correlation': { strokeColor: '#888888', dashed: true },
    'analyst-relationship': { strokeColor: '#f39a1f', dashed: true, markerEnd: 'arrow' },
    'tag': { strokeColor: '#85CB33' },
}

/** What `EdgeLayerSpec.styleCb` paints, so it can't be confused with any mapped kind. */
const STYLE_CB_COLOR = '#ff00ff'

/** What a `render.default*Style.styleCb` paints — distinct from every other source. */
/**
 * The three drawings {@link PivotickHarness.loadWithTiers} declares, at the sizes MISP's
 * Pivot Explorer designed them: a glyph, a labelled chip, and a card of metadata rows. The
 * footprint derives from the widest zoom tier (140), so the chip engages at exactly k = 1
 * and the dot at k = 32/140.
 */
/** A glyph distinct enough that a node drawing it instead of its card is unmistakable. */
const TIER_BASE_GLYPH = '<svg viewBox="0 0 24 24"><path d="M4 4 L20 20 M20 4 L4 20" '
    + 'stroke="currentColor" stroke-width="3" fill="none"/></svg>'

const TIER_DOT = { width: 32, height: 32 }
const TIER_CHIP = { width: 140, height: 44 }
const FOCUS_CARD = { width: 280, height: 150 }

const DEFAULT_CB_COLOR = '#00c2a8'
/** The width a default edge `styleCb` sets; nothing else in these fixtures sets one. */
const DEFAULT_CB_WIDTH = 7
/** What `nodeStyleMap` paints when {@link StyleCbSpec.nodeStyleMap} is set. */
const NODE_MAP_COLOR = '#b5651d'
const NODE_MAP_STROKE = '#2d1a00'
/** What a node's *own* `styleCb` paints when {@link StyleCbSpec.nodeOwn} is set. */
const NODE_CB_COLOR = '#ff00ff'

/** The off-palette colour `LegendSpec.conflictNodeId` is painted with. */
const LEGEND_CONFLICT_COLOR = '#FF0000'

const DECLARED_FACETS: FilterFacet[] = [
    {
        key: 'category', label: 'Category', type: 'multiselect',
        options: (graph) => distinctValues(graph as Pivotick, 'category'),
    },
    {
        key: 'attr-type', label: 'Type', type: 'multiselect',
        options: (graph) => distinctValues(graph as Pivotick, 'attr-type'),
    },
    { key: 'to_ids', label: 'IDS flag', type: 'boolean' },
    { key: 'value', label: 'Value', type: 'regex' },
    {
        key: 'tags', label: 'Tag', type: 'multiselect',
        options: (graph) => distinctValues(graph as Pivotick, 'tags'),
    },
    {
        key: 'tags_all', label: 'Has all tags', type: 'multiselect', matchMode: 'all',
        accessor: (node) => node.getData().tags,
        options: (graph) => distinctValues(graph as Pivotick, 'tags'),
    },
    {
        key: 'child_type', label: 'Contains attribute of type', type: 'multiselect',
        accessor: (node) => node.children.map((child) => child.getData()['attr-type']),
        options: () => [{ label: 'md5', value: 'md5' }, { label: 'filename', value: 'filename' }],
    },
    {
        key: 'min_sightings', label: 'Min sightings', type: 'text', order: -1,
        predicate: (node, value) => node.getData().to_ids === true
            && Number(node.getData().sightings) >= Number(value),
    },
]

/** What an async content hook renders once it settles — locatable, and self-describing. */
function asyncTestElement(text: string): HTMLElement {
    const element = document.createElement('div')
    element.className = 'pvt-test-async'
    element.textContent = text
    return element
}

/** The properties-map counterpart: one row carrying the same text. */
function asyncTestProperties(text: string): PropertyEntry[] {
    return [{ name: 'async', value: text }]
}

/** How a test-panel reports the selection it was rendered with. */
function describeSelection(selection: ExtraPanelSelection): string {
    if (selection === null) return 'nothing selected'
    if (Array.isArray(selection)) {
        return `${selection.length} ${selection[0] instanceof Node ? 'nodes' : 'edges'}`
    }
    return `${selection instanceof Node ? 'node' : 'edge'} ${selection.id}`
}

function panelButton(className: string, label: string, onClick: () => void): HTMLButtonElement {
    const button = document.createElement('button')
    button.className = className
    button.type = 'button'
    button.textContent = label
    button.addEventListener('click', onClick)
    return button
}

type PlainObject = Record<string, unknown>

/** Attributes a person perceives: read aloud, shown on hover, or written in an empty field. */
const PERCEIVED_ATTRIBUTES = ['title', 'aria-label', 'placeholder', 'alt']
const LATIN = /[A-Za-z]/
const UNREAD_ELEMENTS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'])

/**
 * `text` with the pseudo-locale's marked spans taken out, innermost first. A span cut
 * short by a truncation runs to the end, and one whose start is in another text node
 * runs from the start.
 */
function outsideMarks(text: string): string {
    const span = new RegExp(`${PSEUDO_OPEN}[^${PSEUDO_OPEN}${PSEUDO_CLOSE}]*${PSEUDO_CLOSE}`, 'g')
    let rest = text
    let previous
    do {
        previous = rest
        rest = rest.replace(span, '')
    } while (rest !== previous)
    rest = rest.slice(rest.lastIndexOf(PSEUDO_CLOSE) + 1)
    const open = rest.indexOf(PSEUDO_OPEN)
    return open === -1 ? rest : rest.slice(0, open)
}

/** An element as `tag.class`, under up to three ancestors or up to one with an id: enough to find it again. */
function describe(element: Element): string {
    const parts: string[] = []
    for (let at: Element | null = element; at && at !== document.body && parts.length < 4; at = at.parentElement) {
        const cls = at.classList[0]
        parts.unshift(at.id ? `${at.localName}#${at.id}` : cls ? `${at.localName}.${cls}` : at.localName)
        if (at.id) break
    }
    return parts.join(' > ')
}

/** See {@link HarnessApi.untranslatedText}. */
function findUntranslatedText(root: Element): UntranslatedText[] {
    const found: UntranslatedText[] = []
    const visit = (element: Element): void => {
        if (UNREAD_ELEMENTS.has(element.tagName)) return
        for (const attribute of PERCEIVED_ATTRIBUTES) {
            const value = element.getAttribute(attribute)
            if (value && LATIN.test(outsideMarks(value))) found.push({ text: `@${attribute}: ${value}`, where: describe(element) })
        }
        for (const child of element.childNodes) {
            if (child.nodeType === child.TEXT_NODE) {
                const text = child.textContent ?? ''
                if (LATIN.test(outsideMarks(text))) found.push({ text: text.trim(), where: describe(element) })
            } else if (child instanceof Element) {
                visit(child)
            }
        }
    }
    visit(root)
    return found
}

function isPlainObject(value: unknown): value is PlainObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Recursively merge `override` into a deep copy of `base` (arrays are replaced). */
/** The colours `loadSimplifyHost` gives each type through `UI.simplify.colorOf`. */
const HOST_TYPE_COLORS: Record<string, string> = { event: '#7c3aed', ip: '#0ea5e9', ttp: '#f97316', domain: '#10b981', host: '#475569', file: '#e11d48' }

function mergeOptions(base: PlainObject, override: PlainObject): PlainObject {
    const out: PlainObject = { ...base }
    for (const [key, value] of Object.entries(override)) {
        const current = out[key]
        if (isPlainObject(current) && isPlainObject(value)) {
            out[key] = mergeOptions(current, value)
        } else {
            out[key] = value
        }
    }
    return out
}

/** Which node shape an anchoring subject renders as. */
export type AnchorSubject =
    | 'circle' | 'square' | 'triangle' | 'hexagon'
    | 'customPath' | 'frameImage' | 'htmlCard' | 'htmlSmallCard' | 'renderNodeCard'

/** One end of one edge, as actually drawn — everything {@link HarnessApi.probeAnchors} knows. */
export interface AnchorProbe {
    edgeId: string
    /** The subject node this end belongs to. */
    subject: AnchorSubject
    /** Which end of the edge the subject sits at. */
    end: 'from' | 'to'
    /** How the router drew it: straight / curved / self-loop. */
    kind: 'straight' | 'curved' | 'selfLoop'
    /** Where the drawn path meets the subject. */
    anchor: { x: number; y: number }
    /** The subject's centre. */
    center: { x: number; y: number }
    /** Centre of the node at the other end (the subject itself for a self-loop). */
    other: { x: number; y: number }
    /** Bounding box of the drawn `.node` shape, if it has one. */
    shapeBox: { width: number; height: number } | null
    /** Box of the HTML card's foreignObject, if it has one. */
    cardBox: { width: number; height: number } | null
    /** What collision sees — must stay untouched by the anchoring work. */
    circleRadius: number
    /** The measured rectangular border, when the node has one. */
    borderBox: { halfWidth: number; halfHeight: number } | null
}

/**
 * Fake pivot providers, shaped so the walkthrough numbers
 * (2,143 / 210 / 12) fall out of the data rather than being asserted: the CORRELATION
 * facet counts sum exactly, and *URLs* alone is 210, so the cap genuinely lifts.
 */
export type PivotFixtureName =
    | 'correlation'
    | 'event-objects'
    | 'oversized'
    | 'search-archive'
    | 'blind'
    | 'union-children'
    | 'subset-only'
    | 'unknown-count'
    | 'known-zero'
    | 'enrich-object'

/** One provider call, as the log records it — how "zero calls" is demonstrated. */
export interface PivotCall {
    pivot: string
    call: 'summarize' | 'fetch'
    /** The origin the call was made with, so a bulk run can be seen to be one request. */
    nodes: string[]
    narrowing: PlainObject
    outcome: 'served' | 'cancelled' | 'failed'
}

/** What {@link HarnessApi.edgeSourcesEveryWay} reads. */
export interface RecordedEdgeSourceReads {
    mutable: string[]
    getEdges: string[]
    fromNode: string[]
    toNode: string[]
    afterCloneVouch: string[]
}

/** What `loadWithPivots` installs. */
export interface PivotFixtureSpec {
    /** Which fake pivots to register. Defaults to all of them. */
    pivots?: PivotFixtureName[]
    /** Latency for every provider call, in ms. @default 0 */
    latency?: number
    /** Existing node ids the CORRELATION provider re-uses, so dedup has something to skip. */
    collide?: string[]
    /** Read `data.type` as the node type, so a grouped landing splits by type. */
    typed?: boolean
    /** Edges between nodes already on canvas — the edge-only triage rows. */
    edgeOnly?: Array<[string, string]>
    /**
     * What BLIND returns instead of its three bare nodes: one node per entry, typed as it
     * says and linked from the origin. A one-click run small enough to land, with types
     * for a grouped landing to split by.
     */
    blindTypes?: string[]
    /** Reject the next provider call. */
    fail?: boolean
    /** Absolute candidate ceiling, when a test wants a reachable one. */
    ceiling?: number
    /** What ENRICH offers in the context menu instead of {@link ENRICH_CHOICES}; `[]` for a plain row. */
    enrichChoices?: PivotMenuChoice[]
    /**
     * The CORRELATION `type` facet's declared default. The provider then reads a missing
     * `type` as these types and `[]` as none.
     */
    typeDefault?: string[]
    /**
     * How many new candidates a one-click pivot lands without triage. A small number
     * here puts the threshold within reach of a fixture that returns three nodes,
     * instead of needing one that returns fifty-one.
     */
    quickLimit?: number
    /**
     * Register this many extra bare-run pivots, named `bulk-01`… — enough of them and
     * the panel earns its filter box, its tick boxes and its run tray. This is the
     * shape a per-enrichment-module backend actually produces: many pivots, none of
     * which can advertise a count.
     */
    bulk?: number
    /**
     * Flip these fixtures to `autoIngest`. The auto-ingest paths are the ones with no
     * pane to carry a failure or a refusal, so a test needs to be able to put any
     * provider on them.
     */
    autoIngest?: PivotFixtureName[]
    /**
     * Flip these fixtures off `autoIngest`, so a provider that normally lands straight
     * on the canvas stages instead. `event-objects` is the container fixture, and
     * a container is only visible in the pane if it gets there.
     */
    stage?: PivotFixtureName[]
    /**
     * What the `union-children` pivot returns: one container, already on canvas, plus
     * the children to merge into it. A nested entry carries grandchildren, so the
     * recursion has something to recurse into. `edges` join a node to a child, each
     * keyed `corr:<from>:<to>`, the way a correlation lands on a container's contents.
     */
    union?: {
        parent: string
        children: Array<string | { id: string; children: string[] }>
        edges?: Array<[string, string]>
    }
    /**
     * What every savable fixture's `save` does. `'none'` (the default) declares no
     * `save` at all, which is the *not savable* path: nothing is ever counted unsaved.
     */
    save?: SaveBehavior
    /** Flip these fixtures to `autoSave`, so their runs write with no gesture. */
    autoSave?: PivotFixtureName[]
}

/**
 * How a fixture's `save` answers. `'half'` writes every other node and no edges,
 * which is the shape a retry has to be able to pick up from; `'mint'` writes
 * everything under ids of the source system's own choosing, so the next fetch
 * returns them renamed. `'prompt'` asks for a relationship through `ctx.promptData`
 * first, and reports `{ cancelled: true }` when it gets `null`.
 */
export type SaveBehavior = 'none' | 'ok' | 'half' | 'throw' | 'mint' | 'prompt'

/** One `save` call, as the log records it. */
export interface SaveCall {
    pivot: string
    runId: string
    attempt: number
    nodes: string[]
    children: string[]
    edges: string[]
    origin: string[]
    vouchedNodes: string[]
}

/** `onBeforeIngest` behaviours, since a function can't cross `page.evaluate`. */
export type IngestHookBehavior = 'accept' | 'accept-async' | 'veto' | 'narrow-first' | 'narrow-none' | 'confirm'

/** A serialisable {@link PivotSaveReport}. */
export interface RecordedSaveReport {
    runs: number
    cancelled: number
    savedNodes: number
    savedEdges: number
    pendingNodes: number
    pendingEdges: number
    errors: string[]
}

/** A serialisable {@link PivotRunOutcome}. */
export interface RecordedRunOutcome {
    status: string
    runId: string
    nodes: string[]
    edges: string[]
    deduped: number
    suppressed: number
    refusal: { kind: string; count: number; limit: number } | null
    error: string | null
}

/** A serialisable candidate set — what the triage pane will render in M2. */
export interface RecordedCandidates {
    fetched: number
    deduped: number
    suppressed: number
    loading: boolean
    error: string | null
    refused: { kind: string; count: number; limit: number } | null
    rows: Array<{ id: string; deduped: boolean; state: string }>
    edgeRows: Array<{ id: string; state: string }>
    carried: number
}

/** Which graph's `<marker>` a marker reference lands on, resolved the way the browser does. */
export interface MarkerResolution {
    /** `own`: the graph that drew the path; `other graph`: a different one; `none`: nothing. */
    owner: 'own' | 'other graph' | 'none'
    /** The marker shape's `fill`, to tell two graphs' versions of one key apart. */
    fill: string | null
    /** The raw attribute, so a test can see it change between idle and selected. */
    reference: string | null
}

/** The second graph {@link HarnessApi.loadBesideAnotherGraph} mounts ahead of the one under test. */
export interface OtherGraphSpec {
    /** Put the other graph under a `display: none` ancestor, as a host's inactive tab does. */
    hidden?: boolean
    /** The arrow fill the graph under test configures. */
    arrowFill?: string
    /** The arrow fill the other graph configures under the same `arrow` key. */
    otherArrowFill?: string
    /** The graph under test's `i18n` options. */
    i18n?: PlainObject
    /** The other graph's `i18n` options. */
    otherI18n?: PlainObject
}

/** What {@link HarnessApi.loadTranslated}'s `translate` answers, and the `i18n` around it. */
export interface TranslatedSpec {
    /** The text `translate` returns per key; any other key gets `undefined`. */
    answers?: Record<string, string>
    /** Keys for which `translate` throws. */
    throwing?: string[]
    /** The rest of the `i18n` options: `locale`, `messages`. */
    i18n?: PlainObject
}

/** A piece of text {@link HarnessApi.untranslatedText} found outside the catalogue. */
export interface UntranslatedText {
    /** The text as found, or `@title: …` for an attribute. */
    text: string
    /** Where: the element's tag and first class, with up to three ancestors. */
    where: string
}

/** One call the host's `translate` received. */
export interface TranslateCall {
    key: string
    params: Record<string, string | number>
    fallback: string
}

export interface HarnessApi {
    /** Build a graph from a named fixture; resolves once it has finished rendering. */
    load(name: FixtureName, overrides?: PlainObject): Promise<void>
    /**
     * Build an unpinned graph of `spec.nodes` circles with the simulation running
     * and the `Auto` physics preset on — the one place in the suite where the layout
     * is produced by physics rather than by fixed coordinates.
     */
    loadAuto(spec: AutoFixtureSpec, overrides?: PlainObject): Promise<void>
    /**
     * Boot an auto fixture with a raw simulation config — including *no* `physics`
     * key, which is what auto's default-on rule is decided from.
     */
    loadAutoWithConfig(spec: AutoFixtureSpec, simulation?: PlainObject): Promise<void>
    /** Add `count` nodes of radius `radius`, chained onto the graph already loaded. */
    growAuto(count: number, radius: number): void
    /**
     * Boot unpinned nodes that carry their own `x`/`y` — a graph reopened as it was left —
     * with the simulation on, `simulation` merged over it and `overrides` over the rest.
     */
    loadPositioned(simulation?: PlainObject, overrides?: PlainObject): Promise<void>
    /** Boot the same nodes again, each given the `x`/`y` it has now: a stored graph reopened. */
    reopenAsLeft(simulation?: PlainObject, overrides?: PlainObject): Promise<void>
    /**
     * Boot the positioned ring with every node pinned on its spot (`fx`/`fy`) but the first
     * `free`: a saved layout reopened by a host that pins it.
     */
    loadPinned(simulation?: PlainObject, free?: number): Promise<void>
    /** Ticks the live simulation has run since the graph was built. */
    simulationTicks(): number
    /** Farthest any node now sits from the `x`/`y` it was loaded with, in px. */
    maxDriftFromGiven(): number

    // --- Top-bar actions --------------------------------------------------------------

    /**
     * Boot `basic` with host pills: `export` at the start, then at the end a hidden one,
     * `lock` (enabled while {@link setTopBarLocked} is off) and `save` ("Save as graph",
     * prompting for a name; once saved "Update graph", with a "Save as new graph…" row).
     */
    loadWithTopBarActions(overrides?: PlainObject): Promise<void>
    /** Every action and row run since the load, by id. */
    topBarCalls(): string[]
    /** What each `save` prompt resolved to, `null` for a cancel. */
    topBarPromptValues(): Array<Record<string, unknown> | null>
    /** Flip what `lock`'s `enabled` reads, without refreshing. */
    setTopBarLocked(locked: boolean): void
    refreshTopBar(): void
    /** The next `save` marks itself saved, then stays pending until {@link releaseTopBarSave}. */
    holdTopBarSave(): void
    releaseTopBarSave(): void
    /** Install a plugin adding a `plugin-action` pill; {@link disposePluginTopBarAction} runs its disposer. */
    addPluginTopBarAction(): void
    disposePluginTopBarAction(): void
    /** What auto chose, what the layout looks like, and what the camera made of it. */
    autoState(): AutoState

    // --- Pivots (M1: the pipeline, driven without a pane) ---------------------------

    /**
     * Boot a fixture with the fake pivot providers registered through the `pivots`
     * option — the door that lands before the UI is built.
     */
    loadWithPivots(name: FixtureName, spec?: PivotFixtureSpec, overrides?: PlainObject): Promise<void>
    /** Every provider call since the last load or reset, in order. */
    pivotCalls(): PivotCall[]
    resetPivotCalls(): void
    /** Make the next provider call reject, or stop doing so. */
    setPivotFail(fail: boolean): void
    /** `graph.pivots.for(nodes)` — which pivots apply to these ids (none = an empty origin). */
    pivotsFor(nodeIds?: string[]): string[]
    /** Register / unregister at runtime, to watch the registry drive the rail gate. */
    registerTestPivot(name: PivotFixtureName): void
    unregisterPivot(id: string): void
    pivotCount(): number
    /** `graph.pivots.summarize` — resolves `null` when the call was superseded. */
    pivotSummarize(id: string, nodeIds?: string[], narrowing?: PivotNarrowing): Promise<{ total: number | null; facets: Array<{ key: string; type: string; options: number }> } | null>
    /** Start a summarize without awaiting it, so the next one supersedes it. */
    startPivotSummarize(id: string, nodeIds?: string[], narrowing?: PivotNarrowing): void
    /** How the summarizes started with {@link startPivotSummarize} settled. */
    summarizeResults(): Array<{ id: string; total: number | null }>
    cachedPivotSummary(id: string, nodeIds?: string[], narrowing?: PivotNarrowing): number | null
    invalidatePivot(id?: string, nodeIds?: string[]): void
    cancelPivot(id?: string): void
    /** `graph.pivots.run` — the gate, then either staging or an auto-ingest. */
    runPivot(id: string, nodeIds?: string[], narrowing?: PivotNarrowing): Promise<RecordedRunOutcome>
    /** Start a run without awaiting it, so a test can watch the pane while it is in flight. */
    startPivotRun(id: string, nodeIds?: string[], narrowing?: PivotNarrowing): void
    /**
     * `UIManager.quickPivot` — the one-click run a context-menu pivot row makes, where
     * the size of the result decides between the canvas and triage. The door the menu
     * uses, so the arithmetic can be tested without the menu choreography.
     */
    runQuickPivot(id: string, nodeIds?: string[]): Promise<RecordedRunOutcome>
    /** The staged candidates for one pivot, or `null` when nothing is staged. */
    pivotCandidates(id: string): RecordedCandidates | null
    markPivotCandidates(id: string, ids: string[] | 'all'): void
    rejectPivotCandidates(id: string, ids: string[]): void
    rejectRemainingPivotCandidates(id: string): void
    rejectedPivotIds(id: string): string[]
    discardPivot(id: string): void
    ingestPivot(id: string): Promise<RecordedRunOutcome>
    /** Install an `onBeforeIngest` behaviour, and count its calls. */
    configureIngestHook(behavior: IngestHookBehavior): void
    ingestHookCalls(): number
    /** What the hook was handed, so "once, with the whole set" is observable. */
    ingestHookContexts(): Array<{ pivotId: string; origin: string[]; nodes: string[]; edges: string[]; trigger: string }>
    undoPivot(runId?: string): string | null
    redoPivot(): string | null
    pivotRunIds(): string[]
    // --- graph.history ---
    /** Every entry, newest first. */
    historyEntries(): RecordedHistoryEntry[]
    /** What has been undone and can be redone, newest first. */
    redoableEntryIds(): string[]
    /** Undo the span down through an entry; reports which entries actually reversed. */
    undoThrough(entryId?: string): string[]
    redoThrough(entryId?: string): string[]
    /** What a span would do, without doing any of it. */
    historyPreview(entryId: string, direction?: 'undo' | 'redo'): RecordedHistoryPreview
    /** Draw a node the way the Create tool does, so it records a `create` entry. */
    createNodeAt(x: number, y: number): Promise<string | null>
    clearHistory(): void
    excludedNodeIds(): string[]
    includeNode(id: string): void
    /** Whether an id is in the model at all — a *hidden* node is still there. */
    hasGraphNode(id: string): boolean
    /**
     * One edge as everything downstream of it sees it: whether it hangs off the very
     * Node objects the graph holds, whether those count it in their own degree, and
     * how far the drawn path's ends sit from their centres.
     */
    edgeBinding(edgeId: string): RecordedEdgeBinding | null
    /**
     * Push a changed copy of a node the graph already holds back through
     * `updateData` — a fresh `Node` under an id that is already taken, which is what
     * a consumer refreshing one node's data hands over.
     */
    updateExistingNode(id: string, data: Record<string, unknown>): void
    /**
     * The edge twin: an edge pushed back through `updateData` under an id the graph
     * already holds — same endpoints by default, or different ones to re-point it.
     */
    updateExistingEdge(edgeId: string, fromId?: string, toId?: string): void
    /** Run one `updateData` call, counting the renderer's redraws and recording what it announced. */
    watchUpdateData(spec: UpdateDataSpec): UpdateDataReport
    /** Which nodes an edge joins, by id. */
    edgeEnds(edgeId: string): { from: string; to: string } | null
    /** How many edges a node counts as its own — what a stale registration inflates. */
    nodeDegree(id: string): { out: number; in: number } | null
    /** Where a node sits, and whether it is pinned there. */
    nodePlacement(id: string): RecordedPlacement | null
    /** Put a node where you want it and redraw, so a test can watch what follows it. */
    moveNode(id: string, x: number, y: number): void
    /** Provenance. `'seed'` for anything no pivot vouches for. */
    nodeSources(nodeId: string): string[]
    edgeSources(edgeId: string): string[]
    /**
     * An edge's sources through every read: the graph's own edge, the `getEdges()`
     * clone and the node-scoped getters. `afterCloneVouch` is the graph's edge after a
     * `probe` vouch on the clone, which must not reach it.
     */
    edgeSourcesEveryWay(edgeId: string): RecordedEdgeSourceReads | null
    removeBySource(source: string): { nodes: string[]; edges: string[] }
    /** Declared potential — the data half of the rim badges. */
    setNodePotential(nodeId: string, pivotId: string, count: number): void
    nodePotentials(nodeId: string): Array<[string, number]>
    /** The total belonging to no pivot — what the `summary` rim badge prefers. */
    setNodeSummaryPotential(nodeId: string, count: number): void
    /** Switch what the rim draws, and repaint. */
    setPivotRimBadge(mode: PivotRimBadge): void
    /** How much of an origin one pivot took: the nodes it will actually be run with. */
    pivotOriginFor(id: string, nodeIds: string[]): string[]
    /** How many pivots apply to one node — what a `summary` badge counts. */
    pivotApplicableCount(nodeId: string): number

    /* --- saving --- */

    /** `graph.pivots.save` — a run id, a pivot id, `{ elements }`, or everything; `interactive` as a click would. */
    pivotSave(target?: string | { elements: string[] }, interactive?: boolean): Promise<RecordedSaveReport>
    /** Every `save` the fixtures have been asked to perform, in order. */
    saveCalls(): SaveCall[]
    /** What each `'prompt'` save's `promptData` resolved to, in order; `null` is a cancel. */
    savePromptValues(): Array<Record<string, unknown> | null>
    /** `graph.pivots.unsavedCount` — all of it, or one pivot's. */
    pivotUnsavedCount(pivotId?: string): { nodes: number; edges: number }
    /** The run ids `graph.pivots.unsaved()` still lists. */
    pivotUnsavedRuns(): string[]
    /** `graph.pivots.isSaved` / `isSavable` for one node. */
    pivotSavedState(nodeId: string): { saved: boolean; savable: boolean }
    /** `graph.pivots.canonicalId` for one node — the id the source system minted. */
    pivotCanonicalId(nodeId: string): string | null
    /** Change the save behaviour of the registered fixtures mid-test. */
    setSaveBehavior(behavior: SaveBehavior): void
    /** `graph.pivots.saveControls` — whether the panel and pane offer their own Save. */
    setSaveControls(shown: boolean): void

    /* --- saving --- */

    /** `graph.pivots.save` — a run id, a pivot id, `{ elements }`, or everything; `interactive` as a click would. */
    pivotSave(target?: string | { elements: string[] }, interactive?: boolean): Promise<RecordedSaveReport>
    /** Every `save` the fixtures have been asked to perform, in order. */
    saveCalls(): SaveCall[]
    /** What each `'prompt'` save's `promptData` resolved to, in order; `null` is a cancel. */
    savePromptValues(): Array<Record<string, unknown> | null>
    /** `graph.pivots.unsavedCount` — all of it, or one pivot's. */
    pivotUnsavedCount(pivotId?: string): { nodes: number; edges: number }
    /** The run ids `graph.pivots.unsaved()` still lists. */
    pivotUnsavedRuns(): string[]
    /** `graph.pivots.isSaved` / `isSavable` for one node. */
    pivotSavedState(nodeId: string): { saved: boolean; savable: boolean }
    /** `graph.pivots.canonicalId` for one node — the id the source system minted. */
    pivotCanonicalId(nodeId: string): string | null
    /** Change the save behaviour of the registered fixtures mid-test. */
    setSaveBehavior(behavior: SaveBehavior): void
    /** `graph.pivots.saveControls` — whether the panel and pane offer their own Save. */
    setSaveControls(shown: boolean): void
    /** Point the view at a graph-space position, so "the viewport centre" is not the origin. */
    pointViewAt(x: number, y: number): void
    /** How many child nodes a container holds — what a union or a nested result is judged on. */
    childCount(nodeId: string): number
    /** A container's child ids, in order — so a union can be told from a replace. */
    childIds(nodeId: string): string[]
    /** The container a node sits inside, or `null` for one of the graph's own. */
    nodeContainer(nodeId: string): string | null
    /** Whether a container is currently expanded. */
    isExpanded(nodeId: string): boolean
    /** How many nodes an expanded container's subgraph holds (-1 when it has none). */
    subgraphNodeCount(nodeId: string): number
    /** How many entries each `dataBatchChanged` since the last load carried. */
    batchSizes(): number[]
    resetBatchSizes(): void
    /** Start counting `dataBatchChanged` announcements (`loadWithPivots` does it itself). */
    watchBatches(): void
    /** Reheats since the last `loadAuto`, `loadPositioned`, `reopenAsLeft` or `resetReheatCount`. */
    reheatCount(): number
    resetReheatCount(): void
    /**
     * Is the engine still ticking this run?
     *
     * Reads the flag the tick loop itself stops on. The alternative — polling the
     * bounding box until two samples agree — reports a slow-moving mid-run frame as
     * settled, and the noise that introduces is larger than the effect a convergence
     * test is trying to measure.
     */
    simulationRunning(): boolean
    /**
     * The live d3 alpha — how much heat is left in the run.
     *
     * Read in the same `page.evaluate` as the call that reheats, this is how much heat
     * that caller asked for, exactly and with no timing in the way.
     */
    simulationAlpha(): number
    /**
     * Build a graph of custom `renderNode` HTML cards (fixed-size boxes) packed
     * tightly around the origin with no edges — for exercising library-fixes #8
     * (a custom node's measured size must feed its collision radius). A
     * `renderNode` is a function, so it can't be passed through `load`'s
     * serialisable overrides; this bakes it in on the page side.
     */
    loadCustomNodes(overrides?: PlainObject): Promise<void>
    /**
     * Load a simplify fixture with `data.type` as the node type and a colour per type —
     * both functions or keyed on one, so they are baked in on the page side.
     */
    loadSimplify(overrides?: PlainObject, fixture?: 'simplify' | 'simplifyClusters' | 'simplifyChains' | 'simplifyCore' | 'simplifyCommunities', look?: boolean | 'chip'): Promise<void>
    /**
     * The `simplify` fixture as a host that types its nodes by element (`a`) for styling and by
     * `a:<type>` for grouping, through `UI.simplify.typeOf`. `colorOf` colours by type through
     * `UI.simplify.colorOf`, `drawn` draws every node itself with no colour, and `ruleTypeOf`
     * gives each declared rule its own `typeOf`, `rule:<type>`.
     */
    loadSimplifyHost(overrides: PlainObject, host?: { colorOf?: boolean, drawn?: boolean, ruleTypeOf?: boolean }): Promise<void>
    /**
     * Load the unpinned hubs, and right after `new Graph()` give them a hand-made group of
     * {@link HUB_PICKS}, closed or open, as a host holding grouped data would.
     */
    loadHostGroups(group: 'none' | 'closed' | 'open', useWorker: boolean): Promise<void>
    /** The mean distance of these nodes from their centroid. */
    spreadOf(ids: string[]): number
    /**
     * Construct a graph with NO data so `init()` is skipped and the renderer's
     * `nodeSelection` is never assigned — the precondition for the canvas
     * visibility-observer null-deref. Invokes the
     * exact re-measure callback the `IntersectionObserver` fires and reports
     * whether `nodeSelection` was unset and whether the callback threw. Pre-fix
     * it throws `Cannot read properties of undefined (reading 'each')`.
     */
    /**
     * Build the edge-anchoring matrix: one subject per node shape, each carrying a
     * straight edge, a reciprocal (curved) pair and a self-loop, so a test can
     * check where every kind of edge meets every kind of node.
     *
     * `render.renderNode` applies to *every* node, so the card built that way
     * needs its own graph — pass `'renderNode'` for it and `'shapes'` for the rest.
     */
    loadAnchorMatrix(mode: 'shapes' | 'renderNode'): Promise<void>
    /** Every subject end of every edge in the matrix, as actually drawn. */
    probeAnchors(): AnchorProbe[]
    /**
     * Where the connector from an attached note lands on its node — the
     * note→node counterpart of {@link probeAnchors}.
     */
    probeNoteConnector(noteId: string): { anchor: { x: number; y: number }; center: { x: number; y: number } } | null
    /**
     * Zoom the canvas to `scale`, then add a node, and report the box its card was
     * measured at. A card is measured with `getBoundingClientRect`, which reports
     * *screen* pixels — so one first laid out while the graph is zoomed has to end
     * up at its own CSS size all the same.
     */
    addCardWhileZoomed(id: string, scale: number): Promise<{ cardBox: { width: number; height: number } | null; zoom: number }>
    /**
     * Add an `htmlCard`-styled node (a 180×60 card over a small square) to a graph
     * already on screen, and report what it ended up anchored as.
     */
    addHtmlCardAfterLoad(id: string): Promise<{ circleRadius: number; borderBox: { halfWidth: number; halfHeight: number } | null }>
    /**
     * Re-draw all edge positions `ticks` times and report how many node styles
     * that cost. Edge anchoring must read cached geometry, so this has to stay 0:
     * resolving a style per edge end per frame also drags user style callbacks
     * into the render loop.
     */
    countStyleResolvesPerTick(ticks: number): number
    probeUnrenderedVisibility(): { nodeSelectionUnset: boolean; remeasureThrew: boolean }
    /** Select a node by id (renders the selection visuals). */
    selectNode(id: string): void
    /** Select an edge by id. */
    selectEdge(id: string): void
    /**
     * Highlight a node the way a hovered table row, a note's `[[node]]` link or an
     * edge-creation target does — the state that shares a node's rim with selection.
     */
    highlightNode(id: string): void
    /** Highlight an edge the same way — the state that shares an edge's stroke with selection. */
    highlightEdge(id: string): void
    /** The paint the state rules left on an edge's `path`. */
    edgePaint(id: string): NodeShapePaint | null
    /** An edge's `marker-start` / `marker-end`, which swap to selected variants. */
    edgeMarkers(id: string): { start: string | null, end: string | null } | null
    /**
     * Load a fixture with a second graph mounted ahead of it in the document, the order in
     * which a marker id shared between graphs resolves to the wrong one.
     */
    loadBesideAnotherGraph(name: FixtureName, spec?: OtherGraphSpec): Promise<void>
    /** The marker an edge's end resolves to; `graph: 'other'` asks about the other graph's edge. */
    edgeEndMarker(id: string, graph?: 'tested' | 'other'): MarkerResolution | null
    /** The marker the edge-creation shadow edge's end resolves to. */
    shadowEdgeMarker(): MarkerResolution
    /** `<defs>` ids that more than one element on the page carries. */
    repeatedDefIds(): string[]
    /** The `lang` on each graph's root: the tested one, and the one {@link loadBesideAnotherGraph} mounted. */
    rootLangs(): { tested: string | null, other: string | null }
    /** Load a fixture whose `i18n.translate` answers from `spec.answers` and records every call. */
    loadTranslated(name: FixtureName, spec: TranslatedSpec): Promise<void>
    /** Every call `translate` received since {@link loadTranslated}. */
    translateCalls(): TranslateCall[]
    /**
     * Load the {@link fixtures.greek} scene in full mode under the pseudo-locale: the
     * library's text from {@link pseudoMessages}, the host's in Greek, `locale: 'el'` so
     * the `Intl` formats write Greek too. Two Greek pivots are registered.
     */
    loadPseudo(overrides?: PlainObject): Promise<void>
    /**
     * Every piece of text on the page, in text nodes and in the attributes a person
     * perceives, that still holds a Latin letter once the pseudo-locale's marked spans
     * are taken out. Under {@link loadPseudo} that is text that skipped the catalogue.
     */
    untranslatedText(): UntranslatedText[]
    /**
     * Select several nodes at once (multi-selection). Renders every node's
     * selection highlight and — with focus mode on — dims the nodes/edges adjacent
     * to none of them. This is the deterministic stand-in for shift+clicking nodes:
     * it drives the same `selectNodes` path the pointer gesture ends up calling.
     */
    multiSelect(ids: string[]): void
    /** Ids of the currently selected nodes — for verifying box / lasso selection. */
    selectedNodeIds(): string[]
    /**
     * Load the `badges` fixture with real badges installed page-side.
     *
     * `NodeBadge.onClick` and a `badges` function are functions, so they cannot travel
     * through `load`'s serialisable overrides — each node's `data.badges` descriptors are
     * turned into badges here instead. A descriptor with `click: true` gets an `onClick`.
     */
    loadBadges(spec?: BadgeHarnessSpec, overrides?: PlainObject): Promise<void>
    /** Every badge drawn on a node, in DOM order — geometry, paint and wiring. */
    nodeBadges(id: string): NodeBadgeSnapshot[]
    /**
     * How far the node's drawn shape reaches, and whether its outline curves away from
     * the corner — what a badge's placement has to be judged against.
     */
    nodeRimBox(id: string): NodeRimBox | null
    /** What a node actually drew: its shape element, its card, and the geometry both gave it. */
    nodeVisual(id: string): NodeVisual | null
    /**
     * The paint the browser resolved for a node's shape element, as the state rules left it.
     * The answer to "does the selected look actually reach this node" without depending on
     * the zoom a screenshot would be taken at.
     */
    nodeShapePaint(id: string): NodeShapePaint | null
    /**
     * Which elements the canvas is holding at full strength and which it has dimmed —
     * `graph.emphasiseElements`, and so a hovered legend entry. Read off computed
     * opacity, so it answers whether the emphasis is *visible*, not merely marked.
     */
    emphasis(scope?: 'node' | 'edge'): EmphasisSnapshot
    /**
     * `graph.showForecast` — what the canvas says a click would do: which drawn
     * elements are marked, and what outlines stand where nothing is drawn yet.
     */
    forecast(): ForecastSnapshot
    /**
     * A theme colour custom property, resolved to the `rgb(...)` form a computed `fill` or
     * `stroke` comes back in, so a test can name the colour it expects instead of
     * hard-coding the palette's hex.
     */
    themeColor(name: string): string
    /**
     * The custom-HTML-node scene: one pinned node per {@link CustomNodeSubject}, styled
     * through `nodeStyleMap` so the cards and the plain shapes come from one style chain.
     * `renderNode` opts in a global callback that cards `stretchCard` only and returns
     * nothing for the rest.
     */
    loadCustomHtmlNodes(spec?: { renderNode?: boolean }): Promise<void>
    /**
     * The shift applied to the whole badge group — zero until a cluster expands and the node
     * slides to the bubble's NW rim, taking its badges with it.
     */
    badgeGroupOffset(id: string): { x: number; y: number } | null
    /** Where the expand/collapse affordance sits, in the node group's coordinates. */
    nodeIconAnchor(id: string): { x: number; y: number } | null
    /** The radius an expanded cluster's bubble settles at — what its rim chrome is judged against. */
    clusterRimRadius(id: string): number | null
    /** Badge handlers that fired, in order, since the fixture loaded. */
    badgeClickLog(): string[]
    clearBadgeClickLog(): void
    /** Clear all selection. */
    deselectAll(): void
    /** Add a node with a fixed position and stable domID (`#node-<id>`). */
    addNode(id: string, x: number, y: number, label?: string, data?: PlainObject): void
    /** Create an edge directly through the editing layer. */
    connect(fromId: string, toId: string): void
    /** Enter click-to-connect mode. */
    startClickConnect(): void
    /** Pick a node as source/target while in click-to-connect mode. */
    pickConnectNode(id: string): void
    /** Whether a connection is armed (click-to-connect mode, or a gesture under way). */
    connectArmed(): boolean
    /**
     * Enter the node→edge connection mode (the toolbar's "Add Edge"): wires the
     * node pointer-down handler so a real *drag* from a node begins a connection
     * (pending-drag → dragging → shadow-edge preview), plus the node-click handler
     * for click-to-connect. Unlike {@link startClickConnect} — which starts a bare
     * click-connect session without the pointer-down hook — this is the full mode
     * the drag-to-connect gesture needs. Escape-to-cancel is already wired by the
     * toolbar the harness mounts in light mode.
     */
    startEdgeConnect(): void
    /**
     * Expand one or more clusters and **deterministically** lay out their
     * children. Pass a single id (`'group'`) to expand a top-level cluster, or a
     * path (`['group', 'c1']`) to expand a cluster and then a nested cluster
     * inside it. Resolves once every level has settled.
     *
     * A cluster's children are normally placed by a per-cluster force pass (in a
     * throw-away subgraph) — non-deterministic and timing-dependent. This freezes
     * that pass and re-pins the children onto a fixed ring inside the cluster
     * area, so the rendered cluster is a pure function of the fixture (the same
     * trick `pin`/`applyLayout` use for the top-level layout).
     */
    expand(path: string | string[]): Promise<void>
    /** Collapse a previously-expanded cluster by id. */
    collapse(id: string): Promise<void>
    /** Open the in-place node edit session (surfaces the edit-node modal). */
    openNodeEditor(id: string): void
    /**
     * Open the inspect-node modal for a node (Properties + JSON tabs). Calls the
     * same `createInspectModal` the `i` shortcut and the context-menu "Inspect
     * Properties" item use — only reachable in light/full mode (the modal
     * container is built there).
     */
    openInspect(id: string): void
    /** Add a note; returns its domID for `#note-<id>` lookups. */
    addNote(note: RawNote): string
    /**
     * Re-pin every node to the position its fixture declared, then redraw + re-fit.
     *
     * The initial layout pass clears `fx/fy` and settles nodes from their seed
     * positions (deterministic, but sim-driven), so a fixture's coordinates are
     * only a starting point — not a fixed layout. Call this after `load()` when a
     * test needs the exact layout it designed (e.g. side-by-side styling scenes).
     */
    pin(): void
    /**
     * Run `graph.exporter.toBlob(options)` and hand the file back as a `data:` URL, so a
     * test can decode it in the page or save it as a baseline.
     */
    exportImage(options?: PlainObject): Promise<string>
    /** Run `graph.exporter.toSvg(options)`: the standalone SVG markup. */
    exportSvg(options?: PlainObject): Promise<string>
    /** Run `graph.exporter.download(options)`. */
    exportDownload(options?: PlainObject): Promise<boolean>
    /** Move the view: `renderer.setViewport(target)`. */
    setViewport(target: PlainObject): void
    /**
     * Re-apply the **exact** positions of the currently-loaded tree / egoTree
     * layout and pin them (no-op for `force`).
     *
     * On `load`, a tree layout's positions are produced by a *force relaxation*
     * toward the computed tree targets — converged, but timing-dependent and so
     * brittle for pixel baselines (see the README). This re-runs the layout's
     * deterministic d3-hierarchy computation, writing the exact target positions
     * onto the nodes, then pins (`fx/fy`) and re-fits. The baseline becomes a
     * pure function of (graph, layout options) — independent of tick count.
     */
    applyLayout(): void
    /** Re-fit and centre all content (including notes) into the viewport. */
    fit(scale?: number): void
    /** Current element counts — handy for non-visual assertions. */
    counts(): { nodes: number; edges: number; notes: number }
    /** Every node's current `(x, y)` (graph coordinates) — for layout assertions. */
    nodePositions(): Record<string, { x: number; y: number }>
    /** Each drawing's box in graph units, by id: `null` for an arrow, which has none of its own. */
    drawingBoxes(): Record<string, { x: number; y: number; width: number; height: number } | null>
    /** Drive a plain renderer update, the way any library-internal redraw does. */
    rerender(): void
    /**
     * Load a fixture whose nodes declare zoom-driven detail tiers: a dot, a labelled chip
     * and (by default) a focus card. Every node gets the same tiers, so they all cross
     * their thresholds together — which is the case the hysteresis band exists for.
     */
    loadWithTiers(spec?: TierSpec, overrides?: PlainObject): Promise<void>
    /**
     * Zoom to an exact scale about the canvas centre, with no animation — a threshold is a
     * number, so the tests that straddle one need to land on a chosen `k`, not near it.
     */
    setZoomScale(scale: number, settleFade?: boolean): Promise<void>
    /** How many focus cards are on screen only because they are still fading out. */
    leavingFocusCards(): number
    /** What a node actually drew: its card, its icon, or both. */
    nodeDrawing(id: string): { card: boolean; icon: boolean }
    /**
     * Whether a node's label is currently drawn. Presence, never pixels: the suite's own
     * threshold cannot see a 9px glyph, which is exactly the size in question here.
     */
    nodeLabelVisible(id: string): boolean
    /** The same for an edge's label, whether the library drew the text or a caller's HTML. */
    edgeLabelVisible(id: string): boolean
    /** Every label on the canvas, node and edge alike, by element id. */
    labelsDrawn(): Record<string, boolean>
    /**
     * How far a drawn label's pill sits from where its text's box puts it, in graph units:
     * 0 when the pill wraps the text, `null` when the label has no pill.
     */
    labelPillOffset(id: string): number | null
    /**
     * The renderer's visible bounds scaled back to screen pixels, beside the canvas's own
     * size: the two agree while the bounds follow the canvas.
     */
    visibleRegionOnScreen(): { width: number; height: number; canvasWidth: number; canvasHeight: number } | null
    /** An edge label's size on screen, in CSS pixels — what a counter-scaled one holds. */
    edgeLabelScreenSize(id: string): { width: number; height: number } | null
    /** Select several edges at once, which is not the same as selecting one. */
    multiSelectEdges(ids: string[]): void
    /** Drop every selection, node and edge alike. */
    clearSelection(): void
    /** The extent a fit frames, in graph coordinates. */
    contentBounds(): { x: number; y: number; width: number; height: number } | null
    /** How many outgoing tier drawings are still fading. */
    detailGhostCount(): number
    settleDetailFade(maxFrames?: number): Promise<void>
    /** Current zoom scale. */
    zoomScale(): number
    /**
     * Which tier a node is drawn at, read off its `data-pvt-tier` attribute: the tier's
     * index, `'base'` for the floor style, or `null` when the node declares no tiers.
     */
    tierOf(id: string): string | null
    /** Every visible node's drawn tier, keyed by id — for asserting the canvas agrees with itself. */
    tiersDrawn(): Record<string, string | null>
    /**
     * How far an edge's endpoint sits from the rim of the node it points at, in graph units.
     * Near zero means the edge is anchored on what is currently drawn.
     */
    edgeGapAtNode(edgeId: string, nodeId: string): number | null
    /** The footprint half-width the layout is spacing a node by. */
    layoutSizeOf(id: string): number | undefined
    /** The collision radius the drawing last wrote — the drawn size, not the footprint. */
    drawnRadiusOf(id: string): number
    /** The focus drawing's box in CSS pixels, or `null` when the node is not showing one. */
    focusCardBox(id: string): { width: number; height: number } | null
    /** Whether a node is currently showing its focus drawing. */
    hasFocusCard(id: string): boolean
    /** The badges on a node's focus card, measured on screen against the card. */
    focusBadges(id: string): FocusBadgeSnapshot[]
    /** Whether a node's own badge group is drawn and visible. */
    nodeBadgesShown(id: string): boolean
    /**
     * Apply a single query filter on a node-data field. Non-matching nodes (and
     * their edges) are **removed** from the render, not dimmed. `value` follows the
     * library's {@link FilterFieldConfig} shape (a scalar/array + `matchMode`, or a
     * `{ min, max }` range for numeric fields).
     */
    setFilter(key: string, value: FilterFieldConfig): void
    /** Apply several filters at once (each keyed by node-data field). */
    setFilters(filters: GraphFilters): void
    /**
     * Load a fixture with the attribute-shaped `UI.filter.facets` declaration installed
     * (see {@link DECLARED_FACETS}). Facets carry `accessor`/`predicate`/`options`
     * functions, which can't cross `page.evaluate` — so they're built page-side here.
     */
    loadWithFacets(name: FixtureName, overrides?: PlainObject): Promise<void>
    /**
     * Load a fixture coloured by a palette mapper over the legend's key, with
     * `UI.legend` built from {@link LegendSpec}.
     */
    loadWithLegend(name: FixtureName, spec?: LegendSpec, overrides?: PlainObject): Promise<void>
    /**
     * Load a fixture with **no** `UI.legend` (unless the spec sets one), so the
     * automatic legend decides for itself whether to appear.
     */
    loadAutoLegend(name: FixtureName, spec?: AutoLegendSpec, overrides?: PlainObject): Promise<void>
    /** Replace the legend at runtime (`graph.setLegend`); `false` removes it. */
    setLegend(spec?: LegendSpec | boolean): void
    /**
     * Load a fixture whose `UI.legend` keys the graph on several dimensions at once
     * — the stacked form built from {@link LegendGroupSpec}.
     */
    loadWithLegendGroup(name: FixtureName, spec: LegendGroupSpec, overrides?: PlainObject): Promise<void>
    /** Replace the legend at runtime with a stacked one. */
    setLegendGroup(spec: LegendGroupSpec): void
    /** The rendered sections, top to bottom, each with its own rows. */
    legendSections(): LegendSectionSnapshot[]
    /** The rendered legend rows, in display order. */
    legendRows(): LegendRow[]
    /** The badge a legend row draws as its swatch, or `null` for a dot or a line. */
    legendSwatchBadge(id: string): LegendSwatchBadge | null
    /** The legend's header text, or `null` when there is no legend. */
    legendTitle(): string | null
    /**
     * The colour the renderer resolved for a node — what is actually painted, and
     * so what a derived legend's swatch must equal.
     */
    nodeColor(id: string): string
    /** The stroke colour the renderer resolved for a node. */
    nodeStrokeColor(id: string): string
    /** What a `nodeStyleMap` entry paints, for a test to assert against. */
    styleMapNodeColors(): { color: string; strokeColor: string }
    /** What a node's own `styleCb` paints. */
    ownCallbackNodeColor(): string
    /** Every `legendToggle` event since the graph was loaded, in order. */
    legendEvents(): LegendToggleState[]
    /**
     * Active filter keys, minus the always-present `manuallyHidden` — the answer to
     * "did the legend leave a phantom filter behind".
     */
    activeFilterKeys(): string[]
    /** One active filter as the engine holds it (`undefined` when there is none). */
    activeFilter(key: string): FilterFieldConfig | undefined
    /** `console.warn` messages recorded since the graph was loaded. */
    warnings(): string[]
    /** Load a fixture with the real `minimap()` plugin installed. */
    loadWithMinimap(name: FixtureName, options?: MinimapOptions, overrides?: PlainObject): Promise<void>
    /**
     * Load a fixture with a **plugin-registered** dock pane. Distinct from
     * `addTestDockTab`, which reaches `UIManager.addDockTab` directly: this goes through
     * `ctx.addDockTab` inside a plugin's `install`, which is the route that arrives after
     * the UI is already built.
     *
     * The pane records `nodeAdd` whether or not it is on screen, so it exercises the
     * activation hooks in the **opposite** direction from the table: the table stops
     * working while hidden and re-derives on return, this one cannot (an event is gone
     * once it has fired) so it keeps recording and only stops painting.
     */
    loadWithPluginPane(name: FixtureName, overrides?: PlainObject): Promise<void>
    /** Labels the plugin pane has recorded, in arrival order — painted or not. */
    pluginPaneRecorded(): string[]
    /** The dock's registered tab ids, in strip order. */
    dockTabIds(): string[]
    /** The tab the dock is currently showing. */
    activeDockTabId(): string | null
    /**
     * Register a bare dock tab through the public API, the way a consumer would.
     * Returns its id; `removeTestDockTab` disposes it.
     */
    addTestDockTab(id: string, label: string, order?: number, icon?: string): string
    removeTestDockTab(id: string): void

    /* ---------- rail modes ---------- */

    /**
     * Register a mode on the rail through `UIManager.addRailMode`, the way a consumer
     * would. Returns its id; {@link removeTestRailMode} calls the disposer.
     */
    addTestRailMode(spec: RailModeSpec): string
    /**
     * The same mode, but registered through `ctx.addRailMode` inside a plugin's
     * `install` — the route that arrives *after* the rail has already mounted, which is
     * the case the rail's registry subscription exists for.
     */
    addTestRailModeViaPlugin(spec: RailModeSpec): string
    /** Call the disposer `addRailMode` returned. Safe to call twice. */
    removeTestRailMode(id: string): void
    /** Registered mode ids, in display order (`UIManager.getRailModes`). */
    railModeIds(): string[]
    /** Mode ids whose `onExit` has fired, in order — proves the teardown contract. */
    railModeExits(): string[]
    /** Mode ids whose `onEnter` has fired, in order. */
    railModeEnters(): string[]
    /** `<modeId>:<toolId>` for each tool row actually run, in order. */
    railToolRuns(): string[]
    /** Text content of the body the dock is currently showing. */
    activeDockBodyText(): string
    /** Rebuild a registered tab's body through the public API. */
    refreshDockTab(id: string): void
    /**
     * Resize the graph's own container, the way an embedding page would — for the
     * minimap's `collapsed: 'auto'`, which follows the room the canvas has.
     */
    setContainerSize(width: number, height: number): void
    /** Whether the minimap is currently folded away to its toggle. */
    minimapCollapsed(): boolean | null
    /** The region the minimap reports as visible (what its rectangle draws), in graph coords. */
    minimapViewport(): GraphBounds | null
    /** How many times the minimap has rasterised its content bitmap. */
    minimapRebuilds(): number
    /** The fill and stroke the minimap resolves for one node's dot, `null` for none. */
    minimapDot(id: string): { color: string | null, stroke: string | null } | null
    /** Centre of the main view in graph coordinates — moves when the minimap drives it. */
    viewCenter(): { x: number, y: number } | null
    /**
     * Boot a graph of `count` pinned, edge-less nodes with the minimap installed — for
     * crossing its detail threshold. Adding them to an existing graph would cost one
     * full render each, so this builds the graph in one pass instead.
     */
    loadManyNodesWithMinimap(count: number, options?: MinimapOptions): Promise<void>
    /**
     * The `basic` fixture drawn as HTML cards, with the minimap installed. `transparent`
     * cards have no colour a dot could take; `tiered` ones sit on a red circle tier,
     * the smallest drawing Pivotick paints itself.
     */
    loadCardsWithMinimap(kind: 'transparent' | 'tiered'): Promise<void>
    /**
     * Boot a graph of `count` pinned, edge-less nodes with arbitrary overrides — for
     * crossing the data dock's row-windowing threshold. Each node carries a numeric
     * `seq` so a sort has unique keys and the order is deterministic.
     */
    loadManyNodes(count: number, overrides?: PlainObject): Promise<void>
    /**
     * Ids of the nodes currently visible. A filtered-out node is *removed* from the
     * render, so this is the exact answer to "what did that filter leave on screen".
     */
    visibleNodeIds(): string[]
    /** What the filter pill reports as hidden (`queryEngine.getHiddenNodeCount`). */
    hiddenNodeCount(): number
    /** How many nodes are hidden for having no visible relation — what the switch reports. */
    disconnectedNodeCount(): number
    /** Whether the unconnected-nodes rule is on (`queryEngine.isHideDisconnected`). */
    hideDisconnectedOn(): boolean
    /** Re-derive visibility from the current filters (`queryEngine.reapply`). */
    reapplyFilters(): void
    /**
     * Load a fixture whose relations come in kinds — `render.edgeTypeAccessor` plus
     * `edgeStyleMap`, and whichever of the edge facet / `scope: 'edge'` legend section
     * the test is about. Built from {@link EdgeLayerSpec}, page-side, because the real
     * options carry functions.
     */
    loadWithEdgeLayers(name: FixtureName, spec?: EdgeLayerSpec, overrides?: PlainObject): Promise<void>
    /**
     * Load a fixture declaring some combination of the `render.default*Style.styleCb`
     * callbacks (and optionally `edgeStyleMap` / a per-edge `styleCb` beside them), so a
     * test can pin down where each sits in the precedence chain. Built from
     * {@link StyleCbSpec} because callbacks cannot cross `page.evaluate`.
     */
    loadWithStyleCallbacks(name: FixtureName, spec?: StyleCbSpec, overrides?: PlainObject): Promise<void>
    /** The colour a `render.default*Style.styleCb` paints in that loader. */
    defaultCallbackColor(): string
    /** The stroke width a default edge `styleCb` sets in that loader. */
    defaultCallbackWidth(): number
    /** The stroke width the renderer resolved for an edge. */
    edgeStrokeWidth(id: string): number | null
    /** The inline `fill` of every rendered edge label. */
    edgeLabelFills(): string[]
    /** Ids of the edges currently drawn — a layer-hidden edge leaves the render. */
    visibleEdgeIds(): string[]
    /**
     * Ids of the edges the **link force** holds. A layer-hidden edge must still be in
     * here: that is what keeps the layout from drifting when a layer goes off.
     */
    simulationEdgeIds(): string[]
    /** What the filter pill reports as hidden by an edge layer. */
    hiddenEdgeCount(): number
    /** Set an edge filter through the public API (`queryEngine.setEdgeFilter`). */
    setEdgeFilter(key: string, value: FilterFieldConfig): void
    removeEdgeFilter(key: string): void
    /** The filter panel's Relationships rows, in display order. */
    edgeLayerRows(): EdgeLayerRow[]
    /** The stroke the renderer resolves for an edge — what a line swatch must report. */
    edgeStyleOf(id: string): EdgeSwatchSnapshot | null
    /** What the `index`-th rendered line swatch inside `container` actually draws. */
    edgeSwatchOf(container: string, index: number): EdgeSwatchSnapshot | null
    /** A CSS colour as the browser normalises it — what a swatch's stroke reads back as. */
    cssColor(value: string): string
    /**
     * The filter panel's generated fields, in display order — `key`, the rendered
     * label, and the widget type. Reads the live DOM, so it proves what the panel
     * actually built (declared vs auto-derived).
     */
    filterFields(): Array<{ key: string; label: string; type: string }>
    /** Visible node ids inside an expanded cluster's subgraph (facet propagation). */
    subgraphVisibleNodeIds(clusterId: string): string[]
    /**
     * Set a filter-panel control's raw value — the `<select>`/`<input>` the picker
     * widget drives — so a test can exercise the real read-back path without
     * fighting the custom picker UI. Fires `change` like the widget would, so the
     * form applies itself exactly as it does for a real pick.
     */
    setPanelValue(key: string, value: string): void
    /** The panel form read through `FormFactory` — the values the form applies. */
    panelValues(): Record<string, unknown>
    /** Clear every active query filter, restoring the full graph. */
    resetFilters(): void
    /** Manually hide a single node by id (`queryEngine.excludeNode`). */
    excludeNode(id: string): void
    /** Hide a node and its incident edges directly (`graph.hideNode`). */
    hideNode(id: string): void
    /** Re-show a previously hidden node (`graph.showNode`). */
    showNode(id: string): void
    /**
     * Open the Graph-Filters slide panel programmatically (same panel as the
     * `Shift+K` shortcut / filter button). The panel's form is generated from the
     * loaded graph's node-data fields. Returns once the panel has the `open` class.
     */
    openFilterPanel(): void
    /**
     * Turn on lasso-selection mode so a left-drag on the canvas draws a polygon
     * (`.pvt-lasso-overlay > polyline`) instead of panning. In the real app the
     * toolbar both enables the overlay *and* cancels canvas panning while it's
     * active; the harness doesn't mount the toolbar, so this does both.
     */
    enableLasso(): void
    /**
     * Install `onBeforeEdgeCreate` / `isValidConnection` callbacks by name (real
     * functions can't cross `page.evaluate`, so tests pass a serialisable config)
     * and start recording `edgeAdd` events + hook invocations. Call after `load`.
     */
    configureConnect(config?: ConnectConfig): void
    /**
     * Set (or clear with `null`) the static `editors.edgeEditor.labelPrompt` option
     * on the live graph — the hook-less path that auto-prompts for a label on every
     * interactive edge create. Read fresh at connect time, so it can be flipped here.
     */
    setEdgeLabelPrompt(mode: 'inline' | 'modal' | null): void
    /** Edges that entered the model since {@link configureConnect} (for veto / accept-with-data assertions). */
    edgeEvents(): RecordedEdge[]
    /** How many times each connect callback was invoked (proves the pending lock blocks re-entry). */
    hookCalls(): { edge: number; validConnection: number }
    /**
     * Start recording every time the graph's root gains or loses `data-pvt-busy`,
     * timed from the latest `onBeforeEdgeCreate` call.
     */
    watchBusy(): void
    /** What {@link watchBusy} recorded: `ms` after the hook was called, and the state it entered. */
    busyLog(): Array<{ ms: number; busy: boolean }>
    /** Set `UI.busyIndicator`. */
    setBusyIndicator(options: { enabled?: boolean; delay?: number; label?: string } | boolean): void
    /** The `{ origin, kind }` of every `onBeforeEdgeCreate` context seen (verifies note-link vs edge). */
    hookContexts(): Array<{ origin: string; kind: string }>
    /**
     * Drive a note→node link through the connect session (note-link mode, note as
     * source, node as target) so `onBeforeEdgeCreate` fires with kind `'note-link'`.
     */
    linkNote(noteId: string, nodeId: string): void
    /** The element a note is attached to, or null — for asserting a note-link was (not) made. */
    noteAttachment(noteId: string): { type: string; id: string } | null

    /* ---------- sidebar extra panels ---------- */

    /**
     * Load a fixture with sidebar panels built from {@link PanelSpec}s — declared
     * in `UI.extraPanels`, or (with `register: 'early'`) registered on the fresh
     * graph before `graphReady`.
     */
    loadWithPanels(name: FixtureName, panels: PanelSpec[], overrides?: PlainObject): Promise<void>
    /** Register a panel at runtime via `UIManager.addPanel`; returns its id. */
    addPanel(spec: PanelSpec): string
    /** Register a panel through a plugin's `install` (`ctx.addPanel`); returns its id. */
    addPanelViaPlugin(spec: PanelSpec): string
    /** Call the disposer `addPanel` returned. Safe to call twice (the no-op case). */
    disposePanel(id: string): void
    /** Remove a panel by id (`UIManager.removePanel`). */
    removePanel(id: string): void
    /** Force a re-render of one panel, or all of them (`UIManager.refreshPanel`). */
    refreshPanel(id?: string): void
    /** Registered panel ids, in display order (`UIManager.getPanels`). */
    panelIds(): string[]
    /** How many times a panel's `render` ran — proves reactive vs pinned. */
    panelRenderCount(id: string): number
    /**
     * Tear the UI down, then try to register a panel: the "refused during
     * teardown" case. Reports the panel count before, whether the late panel
     * entered the registry, and how much panel DOM survives.
     */
    probePanelAfterTeardown(spec: PanelSpec): { panelsBefore: number; registered: boolean; domPanelsAfter: number }

    /* ---------- empty-canvas state ---------- */

    /**
     * Load a fixture with a `UI.emptyState.render` that says whether it is the initial
     * render and holds a button counting its clicks. Every call is recorded.
     */
    loadEmptyState(name: FixtureName, overrides?: PlainObject): Promise<void>
    /** The `initial` flag of each `UI.emptyState.render` call since the last load. */
    emptyStateRenders(): boolean[]
    /** Clicks the empty-state button has received since the last load. */
    emptyStateClicks(): number
    /** Add a node and record it as a creation, so `graph.history.undo()` takes it back out. */
    addRecordedNode(id: string): void

    /* ---------- async content hooks ---------- */

    /** Load a fixture with the content hooks {@link AsyncContentSpec} describes. */
    loadAsyncContent(name: FixtureName, spec: AsyncContentSpec, overrides?: PlainObject): Promise<void>
    /** Keys of the renders currently held open, in the order they were requested. */
    pendingAsync(): string[]
    /** Settle a held render with content. Unknown keys are a no-op. */
    settleAsync(key: string, text?: string): void
    /** Reject a held render, exercising the error affordance. */
    failAsync(key: string, message?: string): void
    /** Did the library abort the signal it handed this render? */
    asyncAborted(key: string): boolean
    /** Does the library consider this render superseded? */
    asyncStale(key: string): boolean
    /** How many times a hook has been invoked — the sync path must not add calls. */
    asyncCallCount(hook: AsyncHook): number
    /** Tear the graph down, for the "in-flight work is abandoned" case. */
    destroyGraph(): void
    /** Load a fixture whose `propertiesPanel.render` returns what {@link PropertiesFallbackSpec} says. */
    loadPropertiesFallback(name: FixtureName, spec: PropertiesFallbackSpec, overrides?: PlainObject): Promise<void>
    /** The same stub on any {@link FallbackSurface}; an extra panel is mounted titled `Fallback`. */
    loadRenderFallback(surface: FallbackSurface, name: FixtureName, spec: PropertiesFallbackSpec, overrides?: PlainObject): Promise<void>
    /** Load `filterable` with `render.nodeTypeAccessor` reading `data.type`, so a `nodeStyleMap` override applies. */
    loadTypedFilterable(overrides?: PlainObject): Promise<void>
    /** A node's shape fill in the neighbours panel's ego graph, or null while it has none. */
    egoNodeFill(id: string): string | null
    /** A node's position in the ego graph, in graph units. */
    egoNodePosition(id: string): { x: number, y: number } | null
    /**
     * Load a neighbours-panel fixture typed by `data.type`, in full mode with the sidebar
     * open, so the panel's graph folds.
     */
    loadNeighborFold(name: 'neighborFold' | 'neighborCap' | 'neighbors', overrides?: PlainObject): Promise<void>
    /** The groups the ego graph draws: label, rule and member ids, sorted by label. */
    egoGroups(): EgoGroup[]
    /** The real nodes the ego graph draws, centre included, sorted. */
    egoDots(): string[]
    /** Where a node or group of the ego graph sits on screen, by id; groups by their label. */
    egoScreenPoint(idOrLabel: string): { x: number, y: number } | null
    /** Ids of the main graph's nodes currently emphasised, sorted. */
    emphasisedNodeIds(): string[]
    /** Load `multiTag` with a properties map giving each tag its own `Tag` entry. */
    loadMultiValuedTags(overrides?: PlainObject): Promise<void>
    /** Selections whose held render is still open, e.g. `'2 nodes'`. */
    pendingPropertiesRenders(): string[]
    /** Settle the held render for a selection with its configured return. */
    settlePropertiesRender(selection: string): void

    /* ---------- write-path lifecycle hooks ---------- */

    /**
     * Install `onBeforeDelete` / `onBeforeNodeCreate` / `onBeforeEdgeEditCommit` by
     * name (real functions can't cross `page.evaluate`) and start recording what the
     * hooks saw plus every removal / edge change that reached the data bus. Call after
     * `load`.
     */
    configureWritePath(config?: WritePathConfig): void
    /** How many times each write-path hook was invoked (proves the pending lock, and the no-hook path). */
    writePathCalls(): WritePathCalls
    /** The ids every `DeleteContext` carried — including the library-resolved cascade. */
    deleteContexts(): RecordedDeleteContext[]
    /** Ids that actually left the model, from `nodeRemove` / `edgeRemove` / `noteRemove`. */
    removedIds(): { nodes: string[]; edges: string[]; notes: string[] }
    /** `nodeChange` events seen since {@link configureWritePath}. */
    nodeChanges(): RecordedDataChange[]
    /** `edgeChange` events seen since {@link configureWritePath}. */
    edgeChanges(): RecordedDataChange[]
    /** An edge label's text and the viewport point it is drawn at (null when unlabelled). */
    edgeLabel(id: string): { text: string; x: number; y: number } | null
    /** Drive a user-initiated delete through `graph.editing.requestDelete`, by id. */
    requestDelete(spec: DeleteRequestSpec): Promise<RecordedDeleteOutcome>
    /** Two delete requests in one page task — the second lands while the first decides. */
    raceDeleteRequests(first: DeleteRequestSpec, second: DeleteRequestSpec): Promise<RecordedDeleteOutcome[]>
    /** A viewport point that lies on an edge's rendered path, for real pointer events. */
    edgePoint(id: string): { x: number; y: number } | null
    /** Remove a node the *programmatic* way (`graph.removeNode`) — must bypass the hook. */
    graphRemoveNode(id: string): void
    /** Remove an edge the *programmatic* way (`graph.removeEdge`) — must bypass the hook. */
    graphRemoveEdge(id: string): void
    /** Open an edge edit session (`graph.editing.openEdgeSession`), as the edge menu does. */
    openEdgeSession(id: string): void
    /** An edge's current data — for asserting a commit landed (or a veto left it alone). */
    edgeData(id: string): Record<string, unknown> | null
    /** A node's current data — for asserting what a create hook stamped on it. */
    nodeData(id: string): Record<string, unknown> | null
    /** Ids of the notes still in the model. */
    noteIds(): string[]
}


/**
 * The fake pivots `loadWithPivots` installs by default. `union-children` is left out:
 * it needs a container to merge into, so a test names it explicitly.
 */
/** ENRICH's menu choices: one run per attribute. `ip` offers 3 modules, over its cap of 2. */
const ENRICH_CHOICES: PivotMenuChoice[] = [
    { label: 'ip: 8.8.8.8', narrowing: { attribute: ['ip'] } },
    { label: 'domain: example.com', narrowing: { attribute: ['domain'] } },
]

/** A multiselect narrowing's values, or `undefined` when nothing is ticked. */
function asList(value: unknown): string[] | undefined {
    return Array.isArray(value) && value.length ? value.map(String) : undefined
}

const ALL_FAKE_PIVOTS: PivotFixtureName[] = [
    'correlation', 'event-objects', 'oversized', 'search-archive', 'blind',
]

/** The nodes `subset-only` accepts — everything in the basic fixture except `hub`. */
const SUBSET_ACCEPTS = ['a', 'b', 'c', 'd', 'e']

/**
 * The breakdown the fake correlation provider reports. The counts sum to exactly
 * 2,143 and *URLs* alone is 210, so the cap lifts because the arithmetic says so.
 */
const CORRELATION_TYPES = [
    { value: 'domain', label: 'Domains', count: 1800 },
    { value: 'url', label: 'URLs', count: 210 },
    { value: 'paste', label: 'Pastes', count: 95 },
    { value: 'ip', label: 'IPs', count: 38 },
]

/**
 * What a `seen` floor leaves of each type. The fixture numbers its rows by `seen`, so
 * asking for the ones first seen at or after N drops the first N of every type — which
 * is what gives the facet counts something to do while the range is being typed in.
 */
function correlationTypes(narrowing: PivotNarrowing): typeof CORRELATION_TYPES {
    const range = narrowing.seen as { min?: number } | undefined
    const floor = Number(range?.min ?? 0)
    if (!floor) return CORRELATION_TYPES
    return CORRELATION_TYPES.map((type) => ({ ...type, count: Math.max(type.count - floor, 0) }))
}

/**
 * Which types a narrowing chose. With a declared default, a missing `type` is that
 * default and `[]` is none; without one, choosing none is all of them.
 */
function chosenTypes(narrowing: PivotNarrowing, fallback?: string[]): typeof CORRELATION_TYPES {
    const types = correlationTypes(narrowing)
    const chosen = Array.isArray(narrowing.type) || !fallback ? narrowing.type : fallback
    if (!Array.isArray(chosen) || (chosen.length === 0 && !fallback)) return types
    const wanted = chosen.map(String)
    return types.filter((type) => wanted.includes(type.value))
}

function correlationTotal(narrowing: PivotNarrowing, fallback?: string[]): number {
    return chosenTypes(narrowing, fallback).reduce((sum, type) => sum + type.count, 0)
}

/** A run outcome, flattened for `page.evaluate`. */
function recordOutcome(outcome: PivotRunOutcome): RecordedRunOutcome {
    return {
        status: outcome.status,
        runId: outcome.runId,
        nodes: outcome.nodes.map((node) => node.id),
        edges: outcome.edges.map((edge) => edge.id),
        deduped: outcome.deduped,
        suppressed: outcome.suppressed,
        refusal: outcome.refusal ? { ...outcome.refusal } : null,
        error: outcome.error ? String((outcome.error as Error).message ?? outcome.error) : null,
    }
}

class Harness implements HarnessApi {
    public graph?: Pivotick
    /** The graph {@link loadBesideAnotherGraph} mounts beside the tested one, and its host. */
    private otherGraph?: Pivotick
    private otherHost?: HTMLElement
    private readonly container: HTMLElement
    /** Fixture-declared positions, captured before the graph mutates the nodes. */
    private intended = new Map<string, { x: number; y: number }>()
    /** Connect-callback observation state (reset by {@link configureConnect}). */
    private recordedEdges: RecordedEdge[] = []
    private edgeAddHooked = false
    private edgeHookCalls = 0
    private validConnCalls = 0
    private seenHookContexts: Array<{ origin: string; kind: string }> = []
    private edgeHookCalledAt = 0
    private busyTransitions: Array<{ at: number; busy: boolean }> = []
    private busyObserver?: MutationObserver
    /** Extra-panel observation state: render counts and the disposers `addPanel` returned. */
    private panelRenders = new Map<string, number>()
    private panelDisposers = new Map<string, () => void>()
    private panelSeq = 0
    /** Write-path observation state (reset by {@link configureWritePath}). */
    private writePathHookCalls = { delete: 0, nodeCreate: 0, edgeEditCommit: 0, edgeEditBody: 0, edgeEditCancel: 0, nodeEditCommit: 0 }
    private seenDeleteContexts: RecordedDeleteContext[] = []
    private removed: { nodes: string[]; edges: string[]; notes: string[] } = { nodes: [], edges: [], notes: [] }
    private recordedNodeChanges: RecordedDataChange[] = []
    private recordedEdgeChanges: RecordedDataChange[] = []
    private writePathHooked = false
    /** Async-content observation state: renders held open, and per-hook call counts. */
    private asyncSpec: AsyncContentSpec = {}
    private heldRenders = new Map<string, HeldRender>()
    private asyncCalls = new Map<AsyncHook, number>()
    private heldPropertiesRenders = new Map<string, () => void>()

    /** Legend observation state, reset per boot. */
    private legendToggles: LegendToggleState[] = []
    private recordedWarnings: string[] = []
    private recordedTranslateCalls: TranslateCall[] = []
    /** Disposers from `addTestRailMode`, so a test can unregister the way a consumer does. */
    private railModeDisposers = new Map<string, () => void>()
    /** Rail-mode lifecycle observation: which modes were entered, left, and which tools ran. */
    private railEnters: string[] = []
    private railExits: string[] = []
    private railRuns: string[] = []
    /** Disposers from `addTestDockTab`, so a test can unregister the way a consumer does. */
    private dockTabDisposers = new Map<string, () => void>()
    /** What `loadWithPluginPane`'s pane has recorded, painted or not. */
    private pluginPaneEntries: string[] = []
    /** Pivot observation state, reset by {@link loadWithPivots}. */
    private pivotSpec: PivotFixtureSpec = {}
    private pivotLog: PivotCall[] = []
    private pivotFail = false
    private ingestHook: IngestHookBehavior = 'accept'
    private ingestHookCallCount = 0
    private seenIngestContexts: Array<{ pivotId: string; origin: string[]; nodes: string[]; edges: string[]; trigger: string }> = []
    private summarizeSettled: Array<{ id: string; total: number | null }> = []
    /** Save observation state: what the fixtures were asked to write, and how they answer. */
    private saveBehavior: SaveBehavior = 'none'
    private saveLog: SaveCall[] = []
    /** What each `'prompt'` save's `promptData` resolved to, `null` for a cancel. */
    private savePrompts: Array<Record<string, unknown> | null> = []
    /** Ids this fake source system has assigned, so a later fetch returns them renamed. */
    private mintedIds = new Map<string, string>()
    private batchLog: number[] = []
    private batchListener?: (changes: GraphDataChange[]) => void

    constructor(container: HTMLElement) {
        this.container = container

        // Several behaviours are only observable as a dev-time warning (a legend
        // category rendering two colours, nodes with no value for its key, …), so
        // they're recorded rather than merely printed.
        const original = console.warn.bind(console)
        console.warn = (...args: unknown[]): void => {
            this.recordedWarnings.push(args.map((arg) => typeof arg === 'string' ? arg : String(arg)).join(' '))
            original(...args)
        }
    }

    private get g(): Pivotick {
        if (!this.graph) throw new Error('No graph loaded — call load() first')
        return this.graph
    }

    private destroy(): void {
        try {
            this.graph?.destroy()
        } catch {
            /* ignore teardown errors */
        }
        this.container.innerHTML = ''
        this.graph = undefined
        try {
            this.otherGraph?.destroy()
        } catch {
            /* ignore teardown errors */
        }
        this.otherHost?.remove()
        this.otherGraph = undefined
        this.otherHost = undefined
    }

    /** Resolves when the graph emits `ready` (layout done, zoom layer revealed). */
    private whenReady(graph: Pivotick): Promise<void> {
        return new Promise<void>((resolve) => {
            let settled = false
            const finish = () => {
                if (settled) return
                settled = true
                resolve()
            }
            graph.on('ready', finish)
        })
    }

    async load(name: FixtureName, overrides: PlainObject = {}): Promise<void> {
        return this.boot(name, overrides)
    }

    /**
     * Build a fixture graph. `beforeReady` runs on the constructed graph *before*
     * `graphReady` fires — the window where a plugin or an early `addPanel` lands.
     */
    private async boot(
        name: FixtureName,
        overrides: PlainObject = {},
        beforeReady?: (graph: Pivotick) => void
    ): Promise<void> {
        return this.bootData(fixtures[name](), mergeOptions(BASE_OPTIONS, overrides), beforeReady)
    }

    /**
     * {@link boot}, for fixtures built from a spec rather than looked up by name.
     * `options` is taken as final — callers do their own {@link BASE_OPTIONS} merge,
     * so one of them can drop a pinned key instead of only overriding it.
     */
    private async bootData(
        data: BuiltFixture,
        options: PlainObject = {},
        beforeReady?: (graph: Pivotick) => void
    ): Promise<void> {
        this.destroy()
        // Snapshot the fixture's positions now — the graph mutates these Node
        // instances during its initial layout pass (see `pin()`).
        this.intended = new Map(
            data.nodes
                .filter((n) => typeof n.x === 'number' && typeof n.y === 'number')
                .map((n) => [n.id, { x: n.x as number, y: n.y as number }])
        )
        this.legendToggles = []
        this.recordedWarnings = []
        // The previous graph's UI is gone, so its disposers refer to nothing.
        this.dockTabDisposers.clear()
        // `data.notes` carries raw note options; the graph normalises them to Notes.
        const graph = new Pivotick(this.container, data as never, options as never)
        this.graph = graph
        graph.on('legendToggle', (state) => this.legendToggles.push(state))
        beforeReady?.(graph)
        await this.whenReady(graph)
        // Wait for web fonts so text metrics (and thus layout/labels) are stable.
        if (document.fonts?.ready) await document.fonts.ready
    }

    async loadSimplify(overrides: PlainObject = {}, fixture: 'simplify' | 'simplifyClusters' | 'simplifyChains' | 'simplifyCore' | 'simplifyCommunities' = 'simplify', look: boolean | 'chip' = false): Promise<void> {
        const typed = {
            render: {
                nodeTypeAccessor: (node: Node) => node.getData().type as string | undefined,
                nodeStyleMap: {
                    event: { color: '#7c3aed', size: 16 },
                    ip: { color: '#0ea5e9' },
                    ttp: { color: '#f97316' },
                    domain: { color: '#10b981' },
                    host: { color: '#475569', size: 14 },
                    file: { color: '#e11d48' },
                    sha256: { color: '#ca8a04' },
                },
            },
        }
        // `look` names the types and draws IP groups black, for the override test.
        // `'chip'` instead adds a zoomed-in chip after the library's own tiers.
        const names: Record<string, [string, string]> = { ip: ['IP', 'IPs'], domain: ['domain', 'domains'], file: ['file', 'files'] }
        const chip = (group: { members: unknown[] }) => {
            const element = document.createElement('div')
            element.className = 'test-group-chip'
            element.style.cssText = 'width:140px;height:44px'
            element.textContent = `${group.members.length} members`
            return element
        }
        const lookOptions = look === 'chip' ? {
            render: {
                groupStyle: (group: { members: unknown[] }, base: { tiers?: unknown[] }) =>
                    ({ tiers: [...(base.tiers ?? []), { width: 140, height: 44, style: { html: () => chip(group) } }] }),
            },
        } : look ? {
            render: { groupStyle: (group: { typeCounts: Record<string, number> }) => group.typeCounts.ip ? { color: '#111111' } : undefined },
            UI: { simplify: { typeLabel: (type: string | undefined, count: number) => `${count} ${(names[type ?? ''] ?? [type, type])[count === 1 ? 0 : 1]}` } },
        } : {}
        return this.bootData(fixtures[fixture](), mergeOptions(mergeOptions(mergeOptions(BASE_OPTIONS, typed), overrides), lookOptions))
    }

    async loadSimplifyHost(overrides: PlainObject, host: { colorOf?: boolean, drawn?: boolean, ruleTypeOf?: boolean } = {}): Promise<void> {
        const typeOf = (node: Node) => node.getData().type as string | undefined
        const options = mergeOptions(mergeOptions(BASE_OPTIONS, {
            render: {
                nodeTypeAccessor: () => 'a',
                ...(host.drawn ? { nodeStyleMap: { a: { shape: 'none', color: 'transparent' } } } : {}),
            },
            UI: {
                simplify: {
                    typeOf: (node: Node) => `a:${typeOf(node)}`,
                    ...(host.colorOf ? { colorOf: (node: Node) => HOST_TYPE_COLORS[typeOf(node) ?? ''] } : {}),
                },
            },
        }), overrides)
        if (host.ruleTypeOf) {
            const simplify = (options.UI as PlainObject).simplify as PlainObject
            simplify.rules = (simplify.rules as PlainObject[]).map((rule) => ({ ...rule, typeOf: (node: Node) => `rule:${typeOf(node)}` }))
        }
        return this.bootData(fixtures.simplify(), options)
    }

    async loadHostGroups(group: 'none' | 'closed' | 'open', useWorker: boolean): Promise<void> {
        const options = mergeOptions(BASE_OPTIONS, { UI: { mode: 'full' }, simulation: { useWorker } })
        return this.bootData(fixtures.simplifyHubs(), options, (graph) => {
            if (group === 'none') return
            graph.simplify.setManualGroups([{ id: 'pvt-manual-1', title: 'Picked', members: HUB_PICKS }])
            if (group === 'open') graph.simplify.open('pvt-manual-1')
        })
    }

    /**
     * {@link fixtures.neighbourhood} as a tree hung from `value`, with a rule folding the
     * objects of one event into a group. Records the zoom as `ready` fires, in
     * {@link zoomAtReady}.
     */
    async loadNeighbourhood(overrides: PlainObject = {}): Promise<void> {
        const byEvent = {
            kind: 'custom', id: 'by-event', label: 'By event', minSize: 3,
            partition: (view: GraphView) => {
                const keys = new Map<string, string>()
                for (const node of view.nodes) {
                    if (view.groupOf(node) || node.getData().type !== 'object') continue
                    const event = view.outNeighbours(node).find((out) => out.getData().type === 'event')
                    if (event) keys.set(node.id, `event:${event.id}`)
                }
                return keys
            },
        }
        const options = mergeOptions(mergeOptions(BASE_OPTIONS, {
            render: {
                nodeTypeAccessor: (node: Node) => node.getData().type as string | undefined,
                edgeTypeAccessor: (edge: Edge) => (edge.getData() as Record<string, unknown>)?.kind,
            },
            layout: { type: 'tree', rootId: 'value', horizontal: true },
            UI: { simplify: { rules: [byEvent] } },
        }), overrides)
        this.zoomAtReady = null
        return this.bootData(fixtures.neighbourhood(), options, (graph) => {
            graph.on('ready', () => {
                this.zoomAtReady = (graph.renderer as unknown as { getZoomTransform: () => { k: number } }).getZoomTransform().k
            })
        })
    }

    /** The zoom as the last {@link loadNeighbourhood} graph fired `ready`. */
    zoomAtReady: number | null = null

    /**
     * {@link fixtures.objectGraph} under the structured layout, typed by `data.type`, each
     * node labelled below itself — a floated label, which the layout may move to another side.
     */
    async loadObjectGraph(overrides: PlainObject = {}): Promise<void> {
        const options = mergeOptions(mergeOptions(BASE_OPTIONS, {
            layout: { type: 'structured' },
            render: {
                nodeTypeAccessor: (node: Node) => node.getData().type as string | undefined,
                defaultNodeStyle: {
                    text: (node: Node) => node.getData().label as string,
                    textVerticalShift: -1.4,
                },
            },
        }), overrides)
        return this.bootData(fixtures.objectGraph(), options)
    }

    spreadOf(ids: string[]): number {
        const nodes = ids.map((id) => this.g.getMutableNode(id)!)
        const cx = nodes.reduce((sum, node) => sum + (node.x ?? 0), 0) / nodes.length
        const cy = nodes.reduce((sum, node) => sum + (node.y ?? 0), 0) / nodes.length
        return nodes.reduce((sum, node) => sum + Math.hypot((node.x ?? 0) - cx, (node.y ?? 0) - cy), 0) / nodes.length
    }

    async loadCustomNodes(overrides: PlainObject = {}): Promise<void> {
        this.destroy()
        // Fixed-size card so the measured size (and thus the radius) is
        // deterministic and font-independent: box-sizing:border-box pins the
        // outer box to exactly CARD_W×CARD_H, inline-flex shrink-wraps to it.
        const CARD_W = 140
        const CARD_H = 44
        const renderNode = (node: Node): HTMLElement => {
            const el = document.createElement('div')
            el.style.cssText = `display:inline-flex;box-sizing:border-box;width:${CARD_W}px;height:${CARD_H}px;border:1px solid #334155;background:#fff`
            el.textContent = String(node.getData().label ?? node.id)
            return el
        }
        // Five cards seeded tightly around the origin (all inside one card's
        // radius) with no edges, so only collision — driven by the measured card
        // size — can spread them apart.
        const seeds: Array<[number, number]> = [[0, 0], [10, 6], [-8, 9], [6, -10], [-12, -4]]
        const nodes = seeds.map(([x, y], i) => {
            const n = new Node(`card-${i}`, { label: `Card ${i}` }, {}, `card-${i}`)
            n.x = x
            n.y = y
            return n
        })
        const options = mergeOptions(BASE_OPTIONS, mergeOptions(overrides, { render: { renderNode } }))
        const graph = new Pivotick(this.container, { nodes, edges: [] } as never, options as never)
        this.graph = graph
        await this.whenReady(graph)
        if (document.fonts?.ready) await document.fonts.ready
    }

    /** Subjects of the anchoring matrix and the shape each one renders as. */
    private static readonly ANCHOR_SUBJECTS: Array<{ subject: AnchorSubject; style: Record<string, unknown> }> = [
        { subject: 'circle', style: { shape: 'circle', size: 20 } },
        { subject: 'square', style: { shape: 'square', size: 20 } },
        { subject: 'triangle', style: { shape: 'triangle', size: 20 } },
        { subject: 'hexagon', style: { shape: 'hexagon', size: 20 } },
        // A wide centred path: the classic "my node is not a circle" case.
        { subject: 'customPath', style: { shape: { d: 'M-60,-15 L60,-15 L60,15 L-60,15 Z' }, size: 20 } },
        // 4:1 picture, so the frame ends up markedly wider than it is tall.
        {
            subject: 'frameImage',
            style: {
                shape: 'circle', size: 30, imageFit: 'frame',
                imagePath: 'data:image/svg+xml;utf8,' + encodeURIComponent(
                    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100"><rect width="400" height="100" fill="#c33"/></svg>'
                ),
            },
        },
        // HTML-in-SVG, the way integrations usually style a node. The card reaches
        // past the shape behind it, so the card is the border.
        { subject: 'htmlCard', style: { shape: 'square', size: 20, html: () => Harness.anchorCard(180, 60) } },
        // ...and the same thing with the shape larger than the card, which must keep
        // its circle rather than shrink onto a card sitting inside it.
        { subject: 'htmlSmallCard', style: { shape: 'circle', size: 60, html: () => Harness.anchorCard(100, 40) } },
    ]

    /** A fixed-size card: `box-sizing` pins the outer box so the measure is font-independent. */
    private static anchorCard(width: number, height: number): HTMLElement {
        const el = document.createElement('div')
        el.style.cssText = `display:inline-flex;box-sizing:border-box;width:${width}px;height:${height}px;border:1px solid #334155;background:#eef`
        return el
    }

    async loadAnchorMatrix(mode: 'shapes' | 'renderNode'): Promise<void> {
        this.destroy()
        const subjects = mode === 'renderNode'
            ? [{ subject: 'renderNodeCard' as AnchorSubject, style: {} }]
            : Harness.ANCHOR_SUBJECTS

        const nodes: Node[] = []
        const edges: Edge[] = []
        // Pinned (fx/fy) and spaced far apart, so the initial fit cannot move a
        // subject and no two subjects' probes interact.
        const pin = (id: string, style: Record<string, unknown>, x: number, y: number): Node => {
            const node = new Node(id, { label: '' }, style as never, id)
            node.x = x; node.y = y; node.fx = x; node.fy = y
            return node
        }
        subjects.forEach(({ subject, style }, index) => {
            const cx = 600, cy = 400 + index * 1200
            const node = pin(subject, style, cx, cy)
            // Probe targets are tiny circles, so their own anchoring is negligible.
            const east = pin(`${subject}-east`, { shape: 'circle', size: 2 }, cx + 400, cy)
            const diag = pin(`${subject}-diag`, { shape: 'circle', size: 2 }, cx + 400, cy - 400)
            const pair = pin(`${subject}-pair`, { shape: 'circle', size: 2 }, cx + 300, cy + 300)
            nodes.push(node, east, diag, pair)
            // No edge leaves `east`/`diag`, so the router keeps these straight.
            edges.push(new EdgeInstance(`${subject}|east`, node, east, {}))
            edges.push(new EdgeInstance(`${subject}|diag`, node, diag, {}))
            // A reciprocal pair: the router flips both of these to curved.
            edges.push(new EdgeInstance(`${subject}|curvedOut`, node, pair, {}))
            edges.push(new EdgeInstance(`${subject}|curvedIn`, pair, node, {}))
            edges.push(new EdgeInstance(`${subject}|loop`, node, node, {}))
        })

        const overrides: PlainObject = mode === 'renderNode'
            ? { render: { renderNode: () => Harness.anchorCard(180, 60) } }
            : {}
        const graph = new Pivotick(this.container, { nodes, edges } as never, mergeOptions(BASE_OPTIONS, overrides) as never)
        this.graph = graph
        await this.whenReady(graph)
        if (document.fonts?.ready) await document.fonts.ready
        // Cards and framed images are measured asynchronously, and only then does
        // the node learn its real border - wait for every subject to have settled
        // rather than trusting a fixed delay.
        await this.whenAnchorGeometrySettled(subjects.map((s) => s.subject))
        this.graph.renderer.nextTick()
    }

    /**
     * Resolve once every subject's measured geometry has stopped changing, so a
     * probe cannot read a card mid-measure. Falls through after a bounded wait -
     * a subject that legitimately never measures must not hang the suite.
     */
    private async whenAnchorGeometrySettled(subjects: string[]): Promise<void> {
        const signature = (): string => subjects
            .map((id) => {
                const node = this.graph?.getMutableNode(id)
                if (!node) return '-'
                const border = node.getBorderBox()
                return `${node.getCircleRadius()}:${border ? `${border.halfWidth}x${border.halfHeight}` : 'circle'}`
            })
            .join('|')

        let previous = signature()
        let stableFrames = 0
        for (let frame = 0; frame < 240 && stableFrames < 6; frame++) {
            await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
            const current = signature()
            stableFrames = current === previous ? stableFrames + 1 : 0
            previous = current
        }
    }

    probeAnchors(): AnchorProbe[] {
        const graph = this.graph
        if (!graph) return []

        const boxesOf = (node: Node): Pick<AnchorProbe, 'shapeBox' | 'cardBox'> => {
            const element = document.getElementById(`node-${node.domID}`)
            const shape = element?.querySelector('.node') as SVGGraphicsElement | null
            const shapeBbox = shape?.getBBox()
            const card = element?.querySelector('foreignObject') as SVGForeignObjectElement | null
            return {
                shapeBox: shapeBbox && shapeBbox.width > 0
                    ? { width: shapeBbox.width, height: shapeBbox.height }
                    : null,
                cardBox: card
                    ? { width: Number(card.getAttribute('width')), height: Number(card.getAttribute('height')) }
                    : null,
            }
        }

        /** Every coordinate pair in a path: the first is where it starts, the last where it ends. */
        const endpointsOf = (d: string): { start: { x: number; y: number }; end: { x: number; y: number } } | null => {
            const numbers = (d.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g) ?? []).map(Number)
            if (numbers.length < 4) return null
            return {
                start: { x: numbers[0], y: numbers[1] },
                end: { x: numbers[numbers.length - 2], y: numbers[numbers.length - 1] },
            }
        }

        const subjectIds = new Set(Harness.ANCHOR_SUBJECTS.map((s) => s.subject as string).concat('renderNodeCard'))
        const probes: AnchorProbe[] = []
        const renderer = graph.renderer as unknown as {
            edgeSelection?: { each(fn: (this: SVGGElement, edge: Edge) => void): void }
        }
        renderer.edgeSelection?.each(function (this: SVGGElement, edge: Edge) {
            const d = this.querySelector('path')?.getAttribute('d')
            if (!d) return
            const endpoints = endpointsOf(d)
            if (!endpoints) return

            const isSelfLoop = edge.from === edge.to
            const kind: AnchorProbe['kind'] = isSelfLoop
                ? 'selfLoop'
                : edge.getStyle()?.edge?.curveStyle === 'curved' ? 'curved' : 'straight'

            for (const end of ['from', 'to'] as const) {
                const node = end === 'from' ? edge.from : edge.to
                if (!subjectIds.has(node.id)) continue
                const otherNode = end === 'from' ? edge.to : edge.from
                const border = node.getBorderBox()
                probes.push({
                    edgeId: edge.id,
                    subject: node.id as AnchorSubject,
                    end,
                    kind,
                    anchor: end === 'from' ? endpoints.start : endpoints.end,
                    center: { x: node.x ?? 0, y: node.y ?? 0 },
                    other: { x: otherNode.x ?? 0, y: otherNode.y ?? 0 },
                    circleRadius: node.getCircleRadius(),
                    borderBox: border ? { halfWidth: border.halfWidth, halfHeight: border.halfHeight } : null,
                    ...boxesOf(node),
                })
            }
        })
        return probes
    }

    probeNoteConnector(noteId: string): { anchor: { x: number; y: number }; center: { x: number; y: number } } | null {
        const renderer = this.graph?.renderer as unknown as {
            noteEdgeSelection?: { each(fn: (this: SVGPathElement, datum: { note: Note; target: Node }) => void): void }
        } | undefined
        let found: { anchor: { x: number; y: number }; center: { x: number; y: number } } | null = null
        renderer?.noteEdgeSelection?.each(function (this: SVGPathElement, datum) {
            if (datum.note.id !== noteId) return
            const numbers = (this.getAttribute('d')?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
            if (numbers.length < 4) return
            // The connector runs note → node, so its *end* is the node's rim.
            found = {
                anchor: { x: numbers[numbers.length - 2], y: numbers[numbers.length - 1] },
                center: { x: datum.target.x ?? 0, y: datum.target.y ?? 0 },
            }
        })
        return found
    }

    async addCardWhileZoomed(id: string, scale: number): Promise<{ cardBox: { width: number; height: number } | null; zoom: number }> {
        const renderer = this.g.renderer as unknown as {
            getZoomBehavior: () => { scaleTo: (selection: unknown, k: number) => void }
            getCanvasSelection: () => unknown
            getZoomTransform: () => { k: number }
        }
        renderer.getZoomBehavior().scaleTo(renderer.getCanvasSelection(), scale)
        await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))

        this.addNode(id, 600, 400)
        await this.whenAnchorGeometrySettled([id])

        const node = this.g.getMutableNode(id)
        const card = node
            ? document.getElementById(`node-${node.domID}`)?.querySelector('foreignObject')
            : null
        return {
            cardBox: card
                ? { width: Number(card.getAttribute('width')), height: Number(card.getAttribute('height')) }
                : null,
            zoom: renderer.getZoomTransform().k,
        }
    }

    async addHtmlCardAfterLoad(id: string): Promise<{ circleRadius: number; borderBox: { halfWidth: number; halfHeight: number } | null }> {
        const style = Harness.ANCHOR_SUBJECTS.find((s) => s.subject === 'htmlCard')!.style
        const node = new Node(id, { label: '' }, style as never, id)
        node.x = 600; node.y = 400; node.fx = 600; node.fy = 400
        this.g.addNode(node)
        await this.whenAnchorGeometrySettled([id])

        const added = this.g.getMutableNode(id)!
        const border = added.getBorderBox()
        return {
            circleRadius: added.getCircleRadius(),
            borderBox: border ? { halfWidth: border.halfWidth, halfHeight: border.halfHeight } : null,
        }
    }

    countStyleResolvesPerTick(ticks: number): number {
        const graph = this.graph
        if (!graph) return -1
        const nodeDrawer = (graph.renderer as unknown as {
            nodeDrawer: { getNodeStyle: (node: Node) => unknown }
        }).nodeDrawer
        const original = nodeDrawer.getNodeStyle.bind(nodeDrawer)
        let calls = 0
        nodeDrawer.getNodeStyle = (node: Node): unknown => {
            calls += 1
            return original(node)
        }
        try {
            for (let i = 0; i < ticks; i++) graph.renderer.nextTick()
        } finally {
            nodeDrawer.getNodeStyle = original
        }
        return calls / ticks
    }

    probeUnrenderedVisibility(): { nodeSelectionUnset: boolean; remeasureThrew: boolean } {
        this.destroy()
        // No data → the Graph constructor skips renderer.init(), so nodeSelection
        // is never assigned; the visibility observer is nonetheless already live.
        const graph = new Pivotick(this.container, undefined as never, mergeOptions(BASE_OPTIONS, {}) as never)
        this.graph = graph
        // Reach the renderer internals the observer callback touches. These are
        // `private`, but that's compile-time only — at runtime this is exactly the
        // code the IntersectionObserver would run when the canvas becomes visible.
        const renderer = graph.renderer as unknown as {
            nodeSelection: unknown
            remeasureVisibleNodes: () => void
        }
        const nodeSelectionUnset = renderer.nodeSelection === undefined
        let remeasureThrew = false
        try {
            renderer.remeasureVisibleNodes()
        } catch {
            remeasureThrew = true
        }
        return { nodeSelectionUnset, remeasureThrew }
    }

    selectNode(id: string): void {
        const node = this.g.getMutableNode(id)
        if (node) this.g.selectElement(node)
    }

    selectEdge(id: string): void {
        const edge = this.g.getMutableEdge(id)
        if (edge) this.g.selectElement(edge)
    }

    highlightNode(id: string): void {
        const node = this.g.getMutableNode(id)
        if (node) this.g.highlightElement(node)
    }

    highlightEdge(id: string): void {
        const edge = this.g.getMutableEdge(id)
        if (edge) this.g.highlightElement(edge)
    }

    edgePaint(id: string): NodeShapePaint | null {
        const path = this.g.getMutableEdge(id)?.getGraphElement()?.querySelector('path')
        if (!path) return null
        const resolved = getComputedStyle(path)
        return {
            fill: resolved.fill,
            stroke: resolved.stroke,
            strokeWidth: resolved.strokeWidth,
            strokeOpacity: resolved.strokeOpacity,
            filter: resolved.filter,
        }
    }

    multiSelect(ids: string[]): void {
        const selection = ids
            .map((id) => this.g.getMutableNode(id))
            .filter((node): node is Node => Boolean(node))
            .map((node) => ({ node, element: node.getGraphElement() }))
            .filter((sel) => Boolean(sel.element))
        this.g.renderer.getGraphInteraction().selectNodes(selection as never)
    }

    selectedNodeIds(): string[] {
        return this.g.renderer.getGraphInteraction().getSelectedNodeIDs() ?? []
    }

    private badgeClicks: string[] = []

    async loadBadges(spec: BadgeHarnessSpec = {}, overrides: PlainObject = {}): Promise<void> {
        this.badgeClicks = []

        // Turn each node's plain `data.badges` descriptors into real badges. Done here and
        // not in the fixture because `onClick` is a function: it cannot cross page.evaluate.
        const badges = (node: Node): NodeBadge[] => {
            const declared = node.getData().badges
            if (!Array.isArray(declared)) return []
            return declared.map((entry) => {
                const descriptor = entry as PlainObject
                const badge: NodeBadge = {
                    text: descriptor.text as string,
                    title: descriptor.title as string,
                    position: descriptor.position as NodeBadge['position'],
                    color: descriptor.color as string | undefined,
                }
                if (descriptor.click) {
                    badge.onClick = () => this.badgeClicks.push(`badge:${badge.text}`)
                }
                return badge
            })
        }

        const options: PlainObject = { render: { defaultNodeStyle: { badges } } }
        if (spec.globalHandler) {
            options.callbacks = {
                onBadgeClick: (_event: PointerEvent, _node: Node, badge: NodeBadge) => {
                    this.badgeClicks.push(`global:${badge.text}`)
                },
            }
        }

        if (spec.customNodes) {
            await this.loadBadgedCustomNodes(options, overrides)
            return
        }

        if (spec.precedence) {
            // Every level declares badges, so which one is drawn says how they combine.
            const render = options.render as PlainObject
            delete (render.defaultNodeStyle as PlainObject).badges
            render.nodeTypeAccessor = () => 'plain'
            render.nodeStyleMap = { plain: { badges: [{ text: 'MAP', title: 'From the style map' }] } }
            await this.load('badges', mergeOptions(options, overrides))
            // Merged, not replaced, so each node keeps the shape and size the fixture gave it.
            this.g.getMutableNode('circle')?.updateStyle({ badges: [{ text: 'OWN', title: 'Declared on the node' }] })
            this.g.getMutableNode('square')?.updateStyle({ badges: [] })
            this.g.renderer.update(false)
            return
        }

        await this.load('badges', mergeOptions(options, overrides))

        this.g.renderer.getGraphInteraction().on('badgeClick', ((
            _event: PointerEvent,
            _node: Node,
            badge: NodeBadge,
            _element: unknown,
            context: { cancel(): void }
        ) => {
            this.badgeClicks.push(`bus:${badge.text}`)
            if (spec.cancelBus) context.cancel()
        }) as never)
    }

    /**
     * Two `renderNode` cards wearing badges. The default node render never runs here, so
     * there is no `.node` shape at all — the badge rim has to come off the measured card.
     */
    private async loadBadgedCustomNodes(options: PlainObject, overrides: PlainObject): Promise<void> {
        const CARD_W = 140
        const CARD_H = 44
        const renderNode = (node: Node): HTMLElement => {
            const el = document.createElement('div')
            el.style.cssText = `display:inline-flex;box-sizing:border-box;width:${CARD_W}px;height:${CARD_H}px;border:1px solid #334155;background:#fff`
            el.textContent = String(node.getData().label ?? node.id)
            return el
        }
        const nodes = [-200, 200].map((x, i) => {
            const node = new Node(`card-${i}`, {
                label: `Card ${i}`,
                // The second card's badge is three characters wide, the most a badge draws.
                badges: [{ text: i === 0 ? '1' : '+99', title: `Card ${i} badge` }],
            }, {}, `card-${i}`)
            node.x = x
            node.y = 0
            node.fx = x
            node.fy = 0
            return node
        })
        const render = mergeOptions(options.render as PlainObject, { renderNode })
        const merged = mergeOptions(BASE_OPTIONS, mergeOptions(overrides, { ...options, render }))
        this.destroy()
        const graph = new Pivotick(this.container, { nodes, edges: [] } as never, merged as never)
        this.graph = graph
        await this.whenReady(graph)
        if (document.fonts?.ready) await document.fonts.ready
    }

    nodeBadges(id: string): NodeBadgeSnapshot[] {
        const group = document.getElementById(`node-${id}`)
        if (!group) return []
        const badges = group.querySelectorAll<SVGGElement>(':scope > .pvt-node-badges > .pvt-node-badge')
        return Array.from(badges).map((badge) => {
            const shape = badge.querySelector<SVGRectElement>('.pvt-node-badge-shape')
            const translate = /translate\(([-\d.]+),\s*([-\d.]+)\)/.exec(badge.getAttribute('transform') ?? '')
            return {
                position: badge.getAttribute('data-pvt-badge-position') ?? '',
                cx: translate ? Number(translate[1]) : NaN,
                cy: translate ? Number(translate[2]) : NaN,
                width: Number(shape?.getAttribute('width') ?? 0),
                height: Number(shape?.getAttribute('height') ?? 0),
                radius: Number(shape?.getAttribute('rx') ?? 0),
                text: badge.querySelector('.pvt-node-badge-text')?.textContent ?? '',
                fill: shape ? getComputedStyle(shape).fill : '',
                title: badge.querySelector('title')?.textContent ?? null,
                interactive: badge.classList.contains('pvt-node-badge-interactive'),
                overflow: badge.classList.contains('pvt-node-badge-overflow'),
            }
        })
    }

    nodeVisual(id: string): NodeVisual | null {
        const group = document.getElementById(`node-${id}`)
        const node = this.graph?.getMutableNode(id)
        if (!group || !node) return null

        const shape = group.querySelector(':scope > .node')
        const box = (el: Element | null): { width: number, height: number } | null => {
            const width = Number(el?.getAttribute('width'))
            const height = Number(el?.getAttribute('height'))
            return width > 0 && height > 0 ? { width, height } : null
        }
        const card = group.querySelector(':scope > foreignObject')
        const label = group.querySelector(':scope > .pvt-node-label-group text')
        const border = node.getBorderBox()
        return {
            shapeTag: shape?.tagName.toLowerCase() ?? null,
            shapeFill: shape?.getAttribute('fill') ?? null,
            shapeBox: box(shape),
            shapeRx: shape?.hasAttribute('rx') ? Number(shape.getAttribute('rx')) : null,
            cardBox: box(card),
            cardShelled: !!card?.firstElementChild?.classList.contains('pvt-node-card'),
            radius: node.getCircleRadius(),
            borderBox: border ? { width: border.halfWidth * 2, height: border.halfHeight * 2 } : null,
            label: label?.textContent ?? null,
            labelFill: label?.getAttribute('fill') ?? null,
            labelPilled: !!group.querySelector(':scope > .pvt-node-label-group rect'),
        }
    }

    nodeShapePaint(id: string): NodeShapePaint | null {
        const shape = document.getElementById(`node-${id}`)?.querySelector(':scope > .node')
        if (!shape) return null
        const resolved = getComputedStyle(shape)
        return {
            fill: resolved.fill,
            stroke: resolved.stroke,
            // A ring only counts as drawn when it has both a width and an opacity: the
            // selection look used to zero the opacity and leave the colour in place.
            strokeWidth: resolved.strokeWidth,
            strokeOpacity: resolved.strokeOpacity,
            filter: resolved.filter,
        }
    }

    emphasis(scope: 'node' | 'edge' = 'node'): EmphasisSnapshot {
        const drawn: { id: string, element: SVGGElement | null }[] = scope === 'edge'
            ? this.g.getMutableEdges().filter((edge) => edge.visible)
                .map((edge) => ({ id: edge.id, element: edge.getGraphElement() }))
            : this.g.getMutableNodes().filter((node) => node.childrenDepth === 0 && node.visible)
                .map((node) => ({ id: node.id, element: node.getGraphElement() }))

        const lit: string[] = []
        const dimmed: string[] = []
        for (const { id, element } of drawn) {
            // The dim lands on the group's children, not the group, so read one of them.
            const painted = element?.firstElementChild
            if (!painted) continue
            if (Number(getComputedStyle(painted).opacity) < 1) dimmed.push(id)
            else lit.push(id)
        }
        return { lit: lit.sort(), dimmed: dimmed.sort() }
    }

    forecast(): ForecastSnapshot {
        const marked = (className: string): string[] => {
            // What the canvas draws too: a group's dot and a stand-in line wear the marks
            // of the members folded into them.
            const elements = new Set<Node | Edge>([
                ...this.g.getMutableNodes(), ...this.g.getMutableEdges(),
                ...this.g.getCanvasNodes(), ...this.g.getDrawnEdges(),
            ])
            return [...elements]
                .filter((element) => element.getGraphElement()?.classList.contains(className))
                .map((element) => element.id)
                .sort()
        }
        const outlines = [...document.querySelectorAll('.pvt-forecast [data-forecast]')]
        return {
            removing: marked('pvt-forecast-removing'),
            hiding: marked('pvt-forecast-hiding'),
            touching: marked('pvt-forecast-touch'),
            arriving: outlines.map((element) => ({
                id: element.getAttribute('data-forecast') ?? '',
                kind: element.tagName === 'circle' ? 'node' : 'edge',
                x: Number(element.getAttribute('cx') ?? element.getAttribute('x1')),
                y: Number(element.getAttribute('cy') ?? element.getAttribute('y1')),
            })),
        }
    }

    async loadBesideAnotherGraph(name: FixtureName, spec: OtherGraphSpec = {}): Promise<void> {
        const arrow = (fill?: string) => fill ? { render: { markerStyleMap: { arrow: { fill } } } } : {}
        const i18n = (options?: PlainObject) => options ? { i18n: options } : {}
        await this.load(name, mergeOptions(arrow(spec.arrowFill), i18n(spec.i18n)))

        const host = document.createElement('div')
        host.style.cssText = 'position: absolute; top: 0; left: 0; width: 320px; height: 240px;'
        if (spec.hidden) host.style.display = 'none'
        this.container.before(host)
        // Its own node ids: the tested fixture's `#node-a` must stay unique on the page.
        const from = new Node('other-from', {}, {}, 'other-from')
        const to = new Node('other-to', {}, {}, 'other-to')
        Object.assign(from, { x: -80, y: 0, fx: -80, fy: 0 })
        Object.assign(to, { x: 80, y: 0, fx: 80, fy: 0 })
        const edge = new Edge('other-edge', from, to)
        this.otherHost = host
        this.otherGraph = new Pivotick(host, { nodes: [from, to], edges: [edge] } as never,
            mergeOptions(BASE_OPTIONS, mergeOptions(arrow(spec.otherArrowFill), i18n(spec.otherI18n))) as never)
    }

    rootLangs(): { tested: string | null, other: string | null } {
        const lang = (graph?: Pivotick) => graph ? document.getElementById(graph.getAppID())?.getAttribute('lang') ?? null : null
        return { tested: lang(this.graph), other: lang(this.otherGraph) }
    }

    async loadTranslated(name: FixtureName, spec: TranslatedSpec): Promise<void> {
        this.recordedTranslateCalls = []
        const translate = (key: string, params: Record<string, string | number>, fallback: string): string | undefined => {
            this.recordedTranslateCalls.push({ key, params: { ...params }, fallback })
            if (spec.throwing?.includes(key)) throw new Error(`translate refused ${key}`)
            return spec.answers?.[key]
        }
        await this.load(name, { i18n: { ...spec.i18n, translate } })
    }

    translateCalls(): TranslateCall[] {
        return [...this.recordedTranslateCalls]
    }

    async loadPseudo(overrides: PlainObject = {}): Promise<void> {
        const typeOf = (node: Node) => node.getData()?.['είδος'] as string | undefined
        const pivots: PivotDefinition[] = [
            {
                id: 'συσχετίσεις',
                label: 'Συσχετίσεις',
                autoIngest: false,
                summarize: () => ({
                    total: 3,
                    facets: [
                        {
                            key: 'είδος', label: 'Είδος', type: 'multiselect', options: [
                                { label: 'τομέας', value: 'τομέας', count: 2 },
                                { label: 'υπολογιστής', value: 'υπολογιστής', count: 1 },
                            ],
                        },
                        { key: 'πρώτη', label: 'Πρώτη εμφάνιση', type: 'numberRange' },
                    ],
                }),
                fetch: (nodes) => ({
                    nodes: [1, 2, 3].map((i) => ({ id: `σ${i}`, data: { label: `συσχέτιση ${i}`, 'είδος': i === 3 ? 'υπολογιστής' : 'τομέας' } })),
                    edges: nodes.flatMap((origin) => [1, 2, 3].map((i) => ({ from: origin.id, to: `σ${i}`, data: { label: 'σχετίζεται' } }))),
                }),
                save: (payload) => ({ savedNodeIds: payload.nodes.map((node) => node.id) }),
            },
            {
                id: 'αρχείο',
                label: 'Αναζήτηση στο αρχείο',
                origin: 'none',
                summarize: () => ({ total: 2, facets: [{ key: 'ερώτημα', label: 'Ερώτημα', type: 'text' }] }),
                fetch: () => ({
                    nodes: [1, 2].map((i) => ({ id: `ρ${i}`, data: { label: `εύρημα ${i}`, 'είδος': 'αρχείο' } })),
                    edges: [],
                }),
            },
            {
                // More than it may take: its gate refuses the run.
                id: 'πληθώρα',
                label: 'Όλα τα συμβάντα',
                maxCandidates: 5,
                summarize: () => ({ total: 40 }),
                fetch: () => ({ nodes: [], edges: [] }),
            },
            {
                // The source fails; its message is the host's, in Greek.
                id: 'αποτυχία',
                label: 'Απομακρυσμένη πηγή',
                summarize: () => { throw new Error('η πηγή δεν απαντά') },
                fetch: () => { throw new Error('η πηγή δεν απαντά') },
            },
        ]
        await this.boot('greek', mergeOptions({
            UI: {
                mode: 'full',
                sidebar: { collapsed: false },
                legend: { key: 'είδος', title: 'Είδη' },
                filter: { edgeFacets: [{ key: 'label', label: 'Σχέση' }] },
            },
            render: { nodeTypeAccessor: typeOf },
            pivots,
            // The library's confirm and prompt modals, around host fields written in Greek.
            callbacks: {
                onBeforeDelete: (ctx: DeleteContext) => ctx.confirm(),
                onBeforeNodeCreate: async (ctx: NodeCreateContext) => {
                    const data = await ctx.promptData({ fields: [{ key: 'label', label: 'Όνομα', type: 'text' }] })
                    return data ? { accept: true, data } : false
                },
                // Slow, so the busy indicator shows while it is awaited.
                onBeforeEdgeCreate: () => new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 4000)),
            },
            i18n: { locale: 'el', messages: pseudoMessages() },
        }, overrides))
    }

    untranslatedText(): UntranslatedText[] {
        return findUntranslatedText(document.body)
    }

    edgeEndMarker(id: string, graph: 'tested' | 'other' = 'tested'): MarkerResolution | null {
        const owner = graph === 'tested' ? this.g : this.otherGraph
        const path = owner?.getMutableEdge(id)?.getGraphElement()?.querySelector('path')
        if (!owner || !path) return null
        return Harness.resolveMarker(path, owner)
    }

    shadowEdgeMarker(): MarkerResolution {
        const root = document.getElementById(this.g.getAppID())
        return Harness.resolveMarker(root?.querySelector('.pvt-shadow-edge') ?? null, this.g)
    }

    repeatedDefIds(): string[] {
        const seen = new Map<string, number>()
        for (const element of document.querySelectorAll('defs [id]'))
            seen.set(element.id, (seen.get(element.id) ?? 0) + 1)
        return [...seen].filter(([, count]) => count > 1).map(([id]) => id)
    }

    /** `url(#id)` lands on the first element in the document with that id, whoever drew it. */
    private static resolveMarker(path: Element | null, graph: Pivotick): MarkerResolution {
        const reference = path?.getAttribute('marker-end') ?? null
        const id = reference?.match(/^url\(#(.+)\)$/)?.[1]
        const marker = id ? document.getElementById(id) : null
        if (!marker) return { owner: 'none', fill: null, reference }
        const root = document.getElementById(graph.getAppID())
        return {
            owner: root?.contains(marker) ? 'own' : 'other graph',
            fill: marker.querySelector('path')?.getAttribute('fill') ?? null,
            reference,
        }
    }

    edgeMarkers(id: string): { start: string | null, end: string | null } | null {
        const path = this.g.getMutableEdge(id)?.getGraphElement()?.querySelector('path')
        if (!path) return null
        return {
            start: path.getAttribute('marker-start'),
            end: path.getAttribute('marker-end'),
        }
    }

    themeColor(name: string): string {
        const root = document.querySelector('.pivotick') ?? document.documentElement
        const declared = getComputedStyle(root).getPropertyValue(name).trim()
        // The variable holds a hex, a computed `stroke` comes back as `rgb(...)`. Let the
        // browser do the conversion rather than parsing colours here.
        const probe = document.createElement('span')
        probe.style.color = declared
        document.body.append(probe)
        const resolved = getComputedStyle(probe).color
        probe.remove()
        return resolved
    }

    /** A card whose root shrink-wraps its content, the way the docs used to require. */
    private static selfSizingCard(width: number, height: number, radius = 0): HTMLElement {
        const el = document.createElement('div')
        el.style.cssText = `display:inline-flex;box-sizing:border-box;width:${width}px;height:${height}px;background:#ede9fe;border-radius:${radius}px`
        return el
    }

    /**
     * A card whose root fills its box instead — `width: 100%` of the placeholder the
     * renderer guessed. Measured naively it reports the guess back and the real content
     * gets squeezed into it, which is the trap the owned shell exists to close.
     */
    private static stretchingCard(width: number, height: number): HTMLElement {
        const wrap = document.createElement('div')
        wrap.style.cssText = 'display:flex;align-items:center;justify-content:center;width:100%;height:100%'
        const inner = document.createElement('div')
        inner.style.cssText = `display:flex;box-sizing:border-box;width:${width}px;height:${height}px;background:#c4b5fd`
        wrap.append(inner)
        return wrap
    }

    async loadCustomHtmlNodes(spec: { renderNode?: boolean } = {}): Promise<void> {
        this.destroy()

        const subjects: CustomNodeSubject[] = [
            'stretchCard', 'shapelessCard', 'shapedCard', 'shapelessEmpty',
            'stringCard', 'cardAndLabel', 'roundedCard', 'labelOnly', 'plain', 'declined',
        ]
        // Every card comes from `nodeStyleMap`, so the scene also proves a card resolves
        // through the same chain as any other channel rather than needing `renderNode`.
        const nodeStyleMap: PlainObject = {
            stretchCard: { shape: 'none', size: 38, html: () => Harness.stretchingCard(260, 60) },
            shapelessCard: { shape: 'none', size: 38, html: () => Harness.selfSizingCard(200, 50) },
            // The shape stays drawn and `size` stays the floor: the pre-existing behaviour.
            shapedCard: { shape: 'hexagon', size: 38, html: () => Harness.selfSizingCard(200, 50) },
            shapelessEmpty: { shape: 'none', size: 24 },
            stringCard: { shape: 'none', size: 38, html: () => 'a plain string' },
            cardAndLabel: {
                shape: 'none', size: 38, html: () => Harness.selfSizingCard(200, 50),
                text: 'beside the card', textVerticalShift: -1.4,
            },
            roundedCard: {
                shape: 'none', size: 38, html: () => Harness.selfSizingCard(200, 50, ROUNDED_CARD_RADIUS),
            },
            // No shape and no card: the text is the whole node.
            labelOnly: { shape: 'none', size: 26, text: 'label only', textTruncate: false },
            plain: { shape: 'hexagon', size: 30, text: 'on a shape' },
            // Declining leaves this one to the rest of its style-map entry.
            declined: { shape: 'hexagon', size: 30, html: () => undefined },
        }

        const nodes = subjects.map((subject, index) => {
            const node = new Node(subject, { label: '', kind: subject }, {} as never, subject)
            const x = 400 + (index % 4) * 700, y = 400 + Math.floor(index / 4) * 700
            node.x = x; node.y = y; node.fx = x; node.fy = y
            return node
        })

        const render: PlainObject = {
            nodeTypeAccessor: (node: Node) => (node.getData() as Record<string, unknown>)?.kind,
            nodeStyleMap,
            // The scene is laid out 700 units apart so the cards do not overlap, which fits
            // it at about k = 0.4 — where a label is 5px and the gate rightly takes it away.
            // This suite is about what a card draws, not about the zoom.
            minLabelFontSize: 0,
        }
        // Cards only `stretchCard`; every other node gets nothing back and falls through to
        // the styling pipeline, which is what makes a global callback usable per node.
        if (spec.renderNode) {
            render.renderNode = (node: Node) => node.id === 'stretchCard'
                ? Harness.stretchingCard(260, 60)
                : undefined
        }

        const graph = new Pivotick(
            this.container,
            { nodes, edges: [] } as never,
            mergeOptions(BASE_OPTIONS, { render }) as never,
        )
        this.graph = graph
        await this.whenReady(graph)
        if (document.fonts?.ready) await document.fonts.ready
        // Cards measure asynchronously, so wait for the geometry to stop moving rather
        // than trusting a fixed delay.
        await this.whenAnchorGeometrySettled(subjects)
        this.graph.renderer.nextTick()
    }

    nodeRimBox(id: string): NodeRimBox | null {
        const group = document.getElementById(`node-${id}`)
        if (!group) return null

        const shape = group.querySelector(':scope > .node')
        if (shape) {
            const tag = shape.tagName.toLowerCase()
            if (tag === 'rect') {
                return {
                    hx: Number(shape.getAttribute('width')) / 2,
                    hy: Number(shape.getAttribute('height')) / 2,
                    round: false,
                }
            }
            if (tag === 'circle') {
                const r = Number(shape.getAttribute('r'))
                return { hx: r, hy: r, round: true }
            }
        }
        const card = group.querySelector(':scope > foreignObject')
        if (card) {
            return {
                hx: Number(card.getAttribute('width')) / 2,
                hy: Number(card.getAttribute('height')) / 2,
                round: false,
            }
        }
        // A path shape carries no honest box; the node's radius is what it was drawn against.
        const radius = this.g.getMutableNode(id)?.getCircleRadius() ?? 0
        return { hx: radius, hy: radius, round: true }
    }

    /**
     * The shift applied to the whole badge group — zero until a cluster expands and the node
     * slides to the bubble's NW rim, taking its badges with it.
     */
    badgeGroupOffset(id: string): { x: number; y: number } | null {
        const group = document.getElementById(`node-${id}`)?.querySelector(':scope > .pvt-node-badges')
        if (!group) return null
        const translate = /translate\(([-\d.]+),\s*([-\d.]+)\)/.exec(group.getAttribute('transform') ?? '')
        return translate ? { x: Number(translate[1]), y: Number(translate[2]) } : { x: 0, y: 0 }
    }

    nodeIconAnchor(id: string): { x: number; y: number } | null {
        const icon = document.getElementById(`node-${id}`)?.querySelector(':scope > .node-icon')
        const translate = /translate\(([-\d.]+),\s*([-\d.]+)\)/.exec(icon?.getAttribute('transform') ?? '')
        return translate ? { x: Number(translate[1]), y: Number(translate[2]) } : null
    }

    clusterRimRadius(id: string): number | null {
        const area = document.getElementById(`node-${id}`)?.querySelector(':scope > .pvt-cluster-area')
        // The drawn `r` is mid-transition on a fresh expand; `_final_r` is where it lands.
        const radius = Number(area?.getAttribute('_final_r'))
        return Number.isFinite(radius) ? radius : null
    }

    badgeClickLog(): string[] {
        return [...this.badgeClicks]
    }

    clearBadgeClickLog(): void {
        this.badgeClicks = []
    }

    deselectAll(): void {
        this.g.deselectAll()
    }

    addNode(id: string, x: number, y: number, label?: string, data: PlainObject = {}): void {
        const node = new Node(id, { label: label ?? id.toUpperCase(), ...data }, {}, id)
        node.x = x
        node.y = y
        node.fx = x
        node.fy = y
        this.g.addNode(node)
    }

    connect(fromId: string, toId: string): void {
        const from = this.g.getMutableNode(fromId)
        const to = this.g.getMutableNode(toId)
        if (from && to) this.g.editing.connectManager.createEdge(from, to)
    }

    startClickConnect(): void {
        this.g.editing.connectManager.startClickConnection()
    }

    pickConnectNode(id: string): void {
        const node = this.g.getMutableNode(id)
        if (node) this.g.editing.connectManager.selectOrConnectNode(node)
    }

    connectArmed(): boolean {
        return this.g.editing.connectManager.isActive()
    }

    startEdgeConnect(): void {
        this.g.editing.connectManager.startNodeClickConnection()
        // The renderer disables canvas panning while a connection is in progress
        // (it gates on `connectManager.isActiveAndNotIdle()`). A real pointer-down
        // on a node flips the session out of 'idle' before the zoom filter runs, so
        // that guard already covers the drag — but registering the same
        // canvasBeforeZoom cancel `enableLasso` uses makes "no pan while connecting"
        // hold regardless of listener ordering. (Node-drag is disabled per-test via
        // `render.dragEnabled:false`, so the source node stays anchored.)
        this.g.renderer.getGraphInteraction().on('canvasBeforeZoom', this.cancelPan)
    }

    openNodeEditor(id: string): void {
        const node = this.g.getMutableNode(id)
        if (node) this.g.editing.openNodeSession(node)
    }

    openInspect(id: string): void {
        const node = this.g.getMutableNode(id)
        if (node) createInspectModal(node, this.g.UIManager)
    }

    async expand(path: string | string[]): Promise<void> {
        const ids = Array.isArray(path) ? path : [path]
        const opened: Array<{ owner: Pivotick; node: Node; subgraph: Pivotick }> = []
        let graph: Pivotick = this.g
        for (const id of ids) {
            const node = graph.getMutableNode(id)
            if (!node || !node.hasChildren()) break
            if (!node.expanded) graph.toggleExpandNode(node)
            const subgraph = await this.awaitSubgraph(node)
            if (!subgraph) break
            // Stop the subgraph's force pass so the children stay where we put them,
            // and give them provisional spots so a nested expand has stable anchors.
            subgraph.simulation.disable()
            this.placeChildren(graph, node, this.visibleChildren(subgraph), node.getCircleRadius() * 0.55)
            subgraph.renderer.nextTick()
            graph.renderer.nextTick()
            // Let the cluster-area circle (+ any parent resize) finish their 250ms d3
            // transitions before we read radii. (Playwright freezes CSS, not d3.)
            await this.sleep(350)
            opened.push({ owner: graph, node, subgraph })
            graph = subgraph // descend for the next id in the path
        }
        // The library's auto cluster radius is oversized for small children, so the
        // area circle reads as mostly empty. Tighten each cluster to snugly fit its
        // children — innermost first, so every parent then grows to contain its
        // already-tightened sub-clusters.
        for (let i = opened.length - 1; i >= 0; i--) {
            const { owner, node, subgraph } = opened[i]
            this.tightenCluster(owner, node, subgraph)
        }
        await this.frames(2)
    }

    async collapse(id: string): Promise<void> {
        const node = this.g.getMutableNode(id)
        if (node && node.expanded) this.g.toggleExpandNode(node)
        await this.frames(2)
    }

    private raf(): Promise<void> {
        return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    }

    private async frames(n: number): Promise<void> {
        for (let i = 0; i < n; i++) await this.raf()
    }

    private sleep(ms: number): Promise<void> {
        return new Promise<void>((resolve) => setTimeout(resolve, ms))
    }

    /** Wait for the subgraph a cluster creates on expand to exist and be populated. */
    private async awaitSubgraph(node: Node): Promise<Pivotick | undefined> {
        for (let i = 0; i < 120; i++) {
            const sub = node.getSubgraph() as Pivotick | undefined
            if (sub && sub.getMutableNodes().length > 0) return sub
            await this.raf()
        }
        return undefined
    }

    private visibleChildren(subgraph: Pivotick): Node[] {
        return subgraph.getMutableNodes().filter((n) => n.visible)
    }

    /**
     * Lay a cluster's children on a deterministic ring (parent-local coords) and
     * mirror each position onto the owner graph's real child (global = parent +
     * local) so edges crossing the cluster boundary track them.
     */
    private placeChildren(owner: Pivotick, node: Node, children: Node[], ring: number): void {
        const count = children.length
        children.forEach((child, i) => {
            const single = count === 1
            const angle = (i / count) * 2 * Math.PI - Math.PI / 2
            const lx = single ? 0 : Math.round(Math.cos(angle) * ring)
            const ly = single ? 0 : Math.round(Math.sin(angle) * ring)
            child.x = lx
            child.y = ly
            child.fx = lx
            child.fy = ly
            const real = owner.getMutableNode(child.id)
            if (real) {
                real.x = (node.x ?? 0) + lx
                real.y = (node.y ?? 0) + ly
                real.fx = real.x
                real.fy = real.y
            }
        })
    }

    /**
     * Shrink an expanded cluster's area circle to snugly enclose its children
     * (sized to fit the largest child, which for nested clusters is an already-
     * tightened sub-cluster), and re-seat the children + the parent's own
     * glyph/collapse-icon to the new radius.
     */
    private tightenCluster(owner: Pivotick, node: Node, subgraph: Pivotick): void {
        const children = this.visibleChildren(subgraph)
        const count = children.length
        const childR = Math.max(14, ...children.map((c) => c.getCircleRadius() || 0))
        const gap = 18
        // Spread children far enough apart that neighbours on the ring don't touch.
        const ring = count <= 1 ? 0 : Math.max((childR + gap) / Math.sin(Math.PI / count), childR * 1.6)
        const radius = (count <= 1 ? childR : ring + childR) + 16

        this.placeChildren(owner, node, children, ring)
        node.setCircleRadius(radius)

        const el = node.getGraphElement()
        if (el) {
            const area = el.querySelector(':scope > .pvt-cluster-area')
            if (area) {
                area.setAttribute('_final_r', String(radius))
                area.setAttribute('r', String(radius))
            }
            // Match the library's expanded layout: parent glyph at the NW rim, its
            // collapse icon at the SE rim (both at distance (r+2)/√2 along the 45°).
            const offset = (radius + 2) / Math.SQRT2
            el.querySelector(':scope > .node')?.setAttribute('transform', `translate(${-offset}, ${-offset})`)
            el.querySelector(':scope > .node-icon')?.setAttribute('transform', `translate(${offset}, ${offset})`)
        }
        subgraph.renderer.nextTick()
        owner.renderer.nextTick()
    }

    addNote(note: RawNote): string {
        const instance = new Note(note, note.id)
        this.g.noteManager.addNote(instance)
        return instance.domID
    }

    async exportImage(options: PlainObject = {}): Promise<string> {
        const blob = await this.g.exporter.toBlob(options)
        return new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result as string)
            reader.onerror = () => reject(reader.error)
            reader.readAsDataURL(blob)
        })
    }

    exportSvg(options: PlainObject = {}): Promise<string> {
        return this.g.exporter.toSvg(options)
    }

    exportDownload(options: PlainObject = {}): Promise<boolean> {
        return this.g.exporter.download(options)
    }

    setViewport(target: PlainObject): void {
        this.g.renderer.setViewport(target)
    }

    pin(): void {
        let changed = false
        for (const node of this.g.getMutableNodes()) {
            const p = this.intended.get(node.id)
            if (!p) continue
            node.x = p.x
            node.y = p.y
            node.fx = p.x
            node.fy = p.y
            changed = true
        }
        if (changed) {
            this.g.renderer.nextTick() // redraw edges + nodes at the pinned positions
            this.g.renderer.fitAndCenter() // reframe to the pinned layout
        }
    }

    applyLayout(): void {
        const layout = this.g.getOptions().layout
        if (!layout || layout.type === 'force') return // force has no exact target
        const d3sim = this.g.simulation.getSimulation()
        const forces = this.g.simulation.getForceSimulation()
        const LayoutClass = layout.type === 'egoTree' ? EgoTreeLayout : TreeLayout
        // Constructing the layout recomputes the d3-hierarchy positions and writes
        // them straight onto the live nodes (via getMutableNode), bypassing the
        // load-time force relaxation entirely.
        new LayoutClass(this.g as never, d3sim, forces as never, layout as never)
        for (const node of this.g.getMutableNodes()) {
            if (typeof node.x === 'number' && typeof node.y === 'number') {
                node.fx = node.x
                node.fy = node.y
            }
        }
        this.g.renderer.nextTick()
        this.g.renderer.fitAndCenter()
    }

    fit(scale?: number): void {
        this.g.renderer.fitAndCenter(scale)
    }

    counts(): { nodes: number; edges: number; notes: number } {
        return {
            nodes: this.g.getNodeCount(),
            edges: this.g.getEdgeCount(),
            notes: this.g.getNotes().length,
        }
    }

    nodePositions(): Record<string, { x: number; y: number }> {
        const out: Record<string, { x: number; y: number }> = {}
        for (const node of this.g.getMutableNodes()) {
            out[node.id] = { x: node.x ?? 0, y: node.y ?? 0 }
        }
        return out
    }

    drawingBoxes(): Record<string, { x: number; y: number; width: number; height: number } | null> {
        return Object.fromEntries(this.g.getDrawings().map(drawing => [drawing.id, drawing.getBox()]))
    }

    rerender(): void {
        this.g.renderer.update(false)
    }

    async loadWithTiers(spec: TierSpec = {}, overrides: PlainObject = {}): Promise<void> {
        // Sized in the element rather than a stylesheet so the card measures exactly its
        // declared tier box. `box-sizing` per element: the library sets none globally.
        const box = (w: number, h: number, label: string, rows: number) => (node: Node) => {
            const card = document.createElement('div')
            card.style.cssText = `box-sizing: border-box; width: ${w}px; height: ${h}px;`
                + 'padding: 6px 10px; border: 1px solid #5b6b82; border-radius: 6px;'
                + 'background: #eef2f7; color: #1c2b3a; font: 12px/1.4 sans-serif; overflow: hidden;'
            const title = document.createElement('div')
            title.style.cssText = 'font-weight: 700; white-space: nowrap;'
            title.textContent = `${label} ${node.id}`
            card.appendChild(title)
            for (let i = 0; i < rows; i++) {
                const row = document.createElement('div')
                row.style.cssText = 'white-space: nowrap; opacity: 0.75;'
                row.textContent = `field ${i + 1}: ${node.id}-${i}`
                card.appendChild(row)
            }
            return card
        }

        const nodeStyle: PlainObject = {}
        if (spec.baseIcon) nodeStyle.svgIcon = TIER_BASE_GLYPH
        if (spec.tiers !== false) {
            const chipStyle: PlainObject = {
                shape: 'none',
                html: box(TIER_CHIP.width, TIER_CHIP.height, 'chip', 0),
            }
            if (spec.tierClearsIcon) chipStyle.svgIcon = null
            nodeStyle.tiers = [
                { ...TIER_DOT, style: { shape: 'circle', size: TIER_DOT.width / 2, color: '#7a869a' } },
                { ...TIER_CHIP, style: chipStyle },
            ]
        }
        if (spec.focus !== false) {
            nodeStyle.focusTier = {
                shape: 'none',
                html: box(FOCUS_CARD.width, FOCUS_CARD.height, 'card', 3),
            }
        }
        if (spec.layoutSize !== undefined) nodeStyle.layoutSize = spec.layoutSize
        if (spec.yieldsAt !== undefined) nodeStyle.focusTierYieldsAt = spec.yieldsAt
        if (spec.badges) nodeStyle.badges = TIER_BADGES.map((text) => ({ text, title: `Badge ${text}` }))
        if (spec.focusBadges && nodeStyle.focusTier) {
            (nodeStyle.focusTier as PlainObject).badges = FOCUS_TIER_BADGES.map((text) => ({ text }))
        }

        const render: PlainObject = { defaultNodeStyle: nodeStyle }
        if (spec.trigger) render.focusTierTrigger = spec.trigger

        await this.load('basic', mergeOptions({ render }, overrides))
    }

    async setZoomScale(scale: number, settleFade = true): Promise<void> {
        const renderer = this.g.renderer as unknown as {
            getZoomBehavior(): { scaleTo: (selection: unknown, k: number) => void }
            getCanvasSelection(): unknown
        }
        renderer.getZoomBehavior().scaleTo(renderer.getCanvasSelection(), scale)
        // The tier pass is coalesced to a frame, and the redraw it triggers takes another.
        await this.frames(3)
        // A crossing leaves the previous drawing on screen for the length of the cross-fade,
        // so anything screenshotting or counting elements straight after a zoom would catch
        // two drawings. Pass `false` to observe that state deliberately.
        if (settleFade) await this.settleDetailFade()
    }

    /**
     * What a node actually put on the canvas, as opposed to what its style resolved to.
     * A card and an icon compete for the same node, so this is how a test says which won.
     */
    nodeDrawing(id: string): { card: boolean; icon: boolean } {
        const element = this.nodeElement(id)
        return {
            card: !!element?.querySelector(':scope > foreignObject'),
            icon: !!element?.querySelector(':scope > svg.node-content'),
        }
    }

    /** How many focus cards are on screen only because they are still fading out. */
    leavingFocusCards(): number {
        return document.querySelectorAll('g.pvt-node-focus.pvt-node-focus-leaving').length
    }

    /** How many outgoing drawings are still fading. */
    detailGhostCount(): number {
        return document.querySelectorAll('g.pvt-detail-ghosts > g').length
    }

    /** Wait until no drawing is mid-fade, bounded so a stuck ghost fails the test not the run. */
    async settleDetailFade(maxFrames = 90): Promise<void> {
        for (let i = 0; i < maxFrames && this.detailGhostCount() > 0; i++) await this.frames(1)
    }

    zoomScale(): number {
        return (this.g.renderer as unknown as { getZoomTransform(): { k: number } }).getZoomTransform().k
    }

    tierOf(id: string): string | null {
        return this.nodeElement(id)?.getAttribute('data-pvt-tier') ?? null
    }

    tiersDrawn(): Record<string, string | null> {
        const out: Record<string, string | null> = {}
        for (const node of this.g.getMutableNodes()) {
            if (node.visible) out[node.id] = this.tierOf(node.id)
        }
        return out
    }

    edgeGapAtNode(edgeId: string, nodeId: string): number | null {
        const node = this.g.getMutableNode(nodeId)
        const path = document.querySelector<SVGPathElement>(`#edge-${this.g.getMutableEdges()
            .find((edge) => edge.id === edgeId)?.domID} path`)
        if (!node || !path) return null

        // How far the endpoint nearest this node sits outside the shape it points at: the
        // distance from the node's centre, less the radius the drawing actually has.
        const total = path.getTotalLength()
        const ends = [path.getPointAtLength(0), path.getPointAtLength(total)]
        const centre = { x: node.x ?? 0, y: node.y ?? 0 }
        const distances = ends.map((p) => Math.hypot(p.x - centre.x, p.y - centre.y))
        return Math.abs(Math.min(...distances) - node.getCircleRadius())
    }

    layoutSizeOf(id: string): number | undefined {
        return this.g.getMutableNodes().find((node) => node.id === id)?.getLayoutSize()
    }

    drawnRadiusOf(id: string): number {
        return this.g.getMutableNodes().find((node) => node.id === id)?.getCircleRadius() ?? 0
    }

    focusCardBox(id: string): { width: number; height: number } | null {
        // The card's own box, which the backing rect is fitted to: the wrapper's would also
        // take in the badges reaching past its corners.
        const card = this.nodeElement(id)
            ?.querySelector<SVGGElement>(':scope > g.pvt-node-focus:not(.pvt-node-focus-leaving) > .node')
        if (!card) return null
        // A client rect, not a bbox: the point of the counter-scale is that the card measures
        // the same in CSS pixels however far out the graph is zoomed.
        const box = card.getBoundingClientRect()
        return { width: Math.round(box.width), height: Math.round(box.height) }
    }

    hasFocusCard(id: string): boolean {
        return !!this.nodeElement(id)?.querySelector(':scope > g.pvt-node-focus:not(.pvt-node-focus-leaving)')
    }

    focusBadges(id: string): FocusBadgeSnapshot[] {
        const wrapper = this.nodeElement(id)?.querySelector<SVGGElement>(':scope > g.pvt-node-focus:not(.pvt-node-focus-leaving)')
        const card = wrapper?.querySelector<SVGGraphicsElement>(':scope > .node')
        if (!wrapper || !card) return []
        const box = card.getBoundingClientRect()
        const centreX = box.left + box.width / 2
        const centreY = box.top + box.height / 2
        return [...wrapper.querySelectorAll<SVGGElement>(':scope > .pvt-node-badges > .pvt-node-badge')].map((badge) => {
            const pill = badge.querySelector('.pvt-node-badge-shape')!.getBoundingClientRect()
            return {
                text: badge.querySelector('.pvt-node-badge-text')?.textContent ?? '',
                position: badge.getAttribute('data-pvt-badge-position') ?? '',
                cx: pill.left + pill.width / 2 - centreX,
                cy: pill.top + pill.height / 2 - centreY,
                height: pill.height,
                cardHx: box.width / 2,
                cardHy: box.height / 2,
            }
        })
    }

    nodeBadgesShown(id: string): boolean {
        const group = this.nodeElement(id)?.querySelector(':scope > .pvt-node-badges')
        return !!group && getComputedStyle(group).visibility !== 'hidden'
    }

    private nodeElement(id: string): SVGGElement | null {
        return this.g.getMutableNodes().find((node) => node.id === id)?.getGraphElement() ?? null
    }

    nodeLabelVisible(id: string): boolean {
        return !!this.nodeElement(id)?.querySelector(':scope > g.pvt-node-label-group')
    }

    edgeLabelVisible(id: string): boolean {
        const edge = this.g.getMutableEdges().find((candidate) => candidate.id === id)
        if (!edge) return false
        return !!document.querySelector(`#edge-${edge.domID} > g.label-container`)
    }

    labelsDrawn(): Record<string, boolean> {
        const drawn: Record<string, boolean> = {}
        for (const node of this.g.getMutableNodes()) {
            if (node.visible) drawn[node.id] = this.nodeLabelVisible(node.id)
        }
        for (const edge of this.g.getMutableEdges()) {
            if (edge.visible) drawn[edge.id] = this.edgeLabelVisible(edge.id)
        }
        return drawn
    }

    labelPillOffset(id: string): number | null {
        const edge = this.g.getMutableEdges().find((candidate) => candidate.id === id)
        const label = edge
            ? document.querySelector(`#edge-${edge.domID} > g.label-container`)
            : this.nodeElement(id)?.querySelector(':scope > g.pvt-node-label-group')
        const pill = label?.querySelector(':scope > rect')
        const text = label?.querySelector<SVGTextElement>(':scope > text')
        if (!pill || !text) return null
        // The renderers pad the pill 4 units across and 2 down from the text's box.
        const box = text.getBBox()
        const expected = { x: box.x - 4, y: box.y - 2, width: box.width + 8, height: box.height + 4 }
        return Math.max(...(['x', 'y', 'width', 'height'] as const)
            .map((key) => Math.abs(Number(pill.getAttribute(key)) - expected[key])))
    }

    visibleRegionOnScreen(): { width: number; height: number; canvasWidth: number; canvasHeight: number } | null {
        const renderer = this.g.renderer
        const bounds = renderer.getVisibleBounds()
        const canvas = renderer.getCanvas()
        if (!bounds) return null
        const k = (renderer as unknown as { getZoomTransform(): { k: number } }).getZoomTransform().k
        return { width: bounds.width * k, height: bounds.height * k, canvasWidth: canvas.clientWidth, canvasHeight: canvas.clientHeight }
    }

    edgeLabelScreenSize(id: string): { width: number; height: number } | null {
        const edge = this.g.getMutableEdges().find((candidate) => candidate.id === id)
        const label = edge && document.querySelector(`#edge-${edge.domID} > g.label-container`)
        if (!label) return null
        const box = label.getBoundingClientRect()
        return { width: Math.round(box.width), height: Math.round(box.height) }
    }

    multiSelectEdges(ids: string[]): void {
        const selection = ids
            .map((id) => this.g.getMutableEdge(id))
            .filter((edge): edge is Edge => Boolean(edge))
            .map((edge) => [edge, edge.getGraphElement()])
            .filter(([, element]) => Boolean(element))
        this.g.renderer.getGraphInteraction().selectEdges(selection as never)
    }

    clearSelection(): void {
        this.g.renderer.getGraphInteraction().unselectAll()
    }

    contentBounds(): { x: number; y: number; width: number; height: number } | null {
        return this.g.renderer.getContentBounds()
    }

    setFilter(key: string, value: FilterFieldConfig): void {
        this.g.queryEngine.setFilter(key, value)
    }

    setFilters(filters: GraphFilters): void {
        this.g.queryEngine.setFilters(filters)
    }

    async loadWithFacets(name: FixtureName, overrides: PlainObject = {}): Promise<void> {
        await this.load(name, mergeOptions(overrides, { UI: { filter: { facets: DECLARED_FACETS } } }))
    }

    async loadWithLegend(name: FixtureName, spec: LegendSpec = {}, overrides: PlainObject = {}): Promise<void> {
        const key = spec.key ?? LEGEND_KEY
        // Colour the graph the way an integrator would — the legend only ever reads
        // these colours back out of the renderer.
        const mapper = new ColorPaletteMapper('pivotick')
        const color = (node: Node): string => node.id === spec.conflictNodeId
            ? LEGEND_CONFLICT_COLOR
            : mapper.getColor(String(node.getData()?.[key] ?? ''))

        const options: PlainObject = {
            render: { defaultNodeStyle: { color } },
            UI: {
                legend: this.buildLegend(spec),
                ...(spec.withFacets ? { filter: { facets: DECLARED_FACETS } } : {}),
            },
        }
        await this.load(name, mergeOptions(options, overrides))
    }

    async loadAutoLegend(name: FixtureName, spec: AutoLegendSpec = {}, overrides: PlainObject = {}): Promise<void> {
        const colorKey = spec.accessor ?? LEGEND_KEY
        const mapper = new ColorPaletteMapper('pivotick')
        const render: PlainObject = {
            defaultNodeStyle: {
                color: spec.constantColor
                    ? LEGEND_COLORS[0]
                    : (node: Node) => mapper.getColor(String(node.getData()?.[colorKey] ?? '')),
            },
        }
        // `null` means "declare no accessor", which is what most graphs look like.
        if (spec.accessor !== null) {
            render.nodeTypeAccessor = (node: Node) => node.getData()?.[colorKey]
        }

        const options: PlainObject = { render }
        if (spec.legend !== undefined) options.UI = { legend: spec.legend }
        await this.load(name, mergeOptions(options, overrides))
    }

    setLegend(spec?: LegendSpec | boolean): void {
        this.g.setLegend(typeof spec === 'boolean' ? spec : this.buildLegend(spec))
    }

    /** Turn a {@link LegendSpec} into the real `UI.legend` block. */
    private buildLegend(spec?: LegendSpec): LegendOptions | undefined {
        if (!spec) return undefined
        const legend: LegendOptions = this.buildLegendSection(spec)
        if (spec.position !== undefined) legend.position = spec.position
        return legend
    }

    /** One section of a legend: a {@link LegendSpec} minus the docking corner. */
    private buildLegendSection(spec: LegendSpec): LegendSection {
        const key = spec.key ?? LEGEND_KEY
        const section: LegendSection = {}

        // An `auto` section declares neither, and keys on `nodeTypeAccessor` instead.
        if (!spec.auto) {
            // `omitKey` is the only way to get declared entries that can't match anything.
            if (!spec.omitKey) section.key = key
            if (spec.mode === 'declared-array') {
                section.entries = this.legendEntriesFor(DECLARED_LEGEND_VALUES, key, spec)
            } else if (spec.mode === 'declared-function') {
                section.entries = (graph) => this.legendEntriesFor(
                    distinctValues(graph as Pivotick, key).map((option) => option.value), key, spec
                )
            }
        }

        if (spec.id !== undefined) section.id = spec.id
        if (spec.title !== undefined) section.title = spec.title
        if (spec.collapsed !== undefined) section.collapsed = spec.collapsed
        if (spec.collapsible !== undefined) section.collapsible = spec.collapsible
        if (spec.filterable !== undefined) section.filterable = spec.filterable
        if (spec.highlightOnHover !== undefined) section.highlightOnHover = spec.highlightOnHover
        if (spec.showCounts !== undefined) section.showCounts = spec.showCounts
        if (spec.maxVisibleEntries !== undefined) section.maxVisibleEntries = spec.maxVisibleEntries
        return section
    }

    /** Turn a {@link LegendGroupSpec} into the real stacked `UI.legend` block. */
    private buildLegendGroup(spec: LegendGroupSpec): LegendGroupOptions {
        const group: LegendGroupOptions = {
            sections: spec.sections.map((section) => this.buildLegendSection(section)),
        }
        if (spec.position !== undefined) group.position = spec.position
        return group
    }

    async loadWithLegendGroup(name: FixtureName, spec: LegendGroupSpec, overrides: PlainObject = {}): Promise<void> {
        // One dimension drives the colours, the way a real graph works: the other
        // sections key on dimensions the canvas encodes some other way.
        const colorKey = spec.colorKey ?? spec.sections[0]?.key ?? LEGEND_KEY
        const mapper = new ColorPaletteMapper('pivotick')
        const render: PlainObject = {
            defaultNodeStyle: {
                color: (node: Node) => mapper.getColor(String(node.getData()?.[colorKey] ?? '')),
            },
        }
        if (spec.accessor !== undefined) {
            const accessorKey = spec.accessor
            render.nodeTypeAccessor = (node: Node) => node.getData()?.[accessorKey]
        }

        const options: PlainObject = {
            render,
            UI: {
                legend: this.buildLegendGroup(spec),
                ...(spec.withFacets ? { filter: { facets: DECLARED_FACETS } } : {}),
            },
        }
        await this.load(name, mergeOptions(options, overrides))
    }

    setLegendGroup(spec: LegendGroupSpec): void {
        this.g.setLegend(this.buildLegendGroup(spec))
    }

    legendSections(): LegendSectionSnapshot[] {
        return [...document.querySelectorAll('.pvt-legend-section')].map((block) => ({
            id: (block as HTMLElement).dataset.section ?? '',
            title: block.querySelector('.pvt-legend-title')?.textContent ?? '',
            collapsed: block.classList.contains('pvt-legend-collapsed'),
            rows: [...block.querySelectorAll('.pvt-legend-entry')].map((row) => this.readLegendRow(row)),
        }))
    }

    /**
     * Declared entries for `values`: fixed colours, upper-cased labels (so a
     * declared label is visibly not the raw value) and an explicit predicate —
     * unless `omitKey`, which leaves them unmatched on purpose.
     */
    private legendEntriesFor(values: string[], key: string, spec: LegendSpec): LegendEntry[] {
        return values.map((value, index) => {
            const entry: LegendEntry = {
                id: value,
                label: value.toUpperCase(),
                color: LEGEND_COLORS[index % LEGEND_COLORS.length],
            }
            if (!spec.omitKey) {
                entry.predicate = (node) => String(node.getData()?.[key] ?? '') === value
            }
            if (spec.badgeFirst && index === 0) entry.badge = { text: LEGEND_BADGE_TEXT }
            return entry
        })
    }

    legendRows(): LegendRow[] {
        return [...document.querySelectorAll('.pvt-legend-entry')].map((row) => this.readLegendRow(row))
    }

    private readLegendRow(row: Element): LegendRow {
        return {
            id: row.getAttribute('data-id') ?? '',
            label: row.querySelector('.pvt-legend-label')?.textContent ?? '',
            count: row.querySelector('.pvt-legend-count')?.textContent ?? null,
            // A node section's dot carries its colour as a custom property; an edge
            // section draws a line instead, whose stroke the CSSOM has normalised.
            color: (row.querySelector('.pvt-legend-swatch') as HTMLElement | null)
                ?.style.getPropertyValue('--pvt-legend-swatch-color').trim()
                || (row.querySelector('.pvt-edge-swatch line') as SVGLineElement | null)?.style.stroke
                || '',
            hidden: row.classList.contains('pvt-legend-hidden'),
            disabled: (row as HTMLButtonElement).disabled === true,
        }
    }

    legendSwatchBadge(id: string): LegendSwatchBadge | null {
        const row = document.querySelector(`.pvt-legend-entry[data-id="${CSS.escape(id)}"]`)
        if (!row) return null
        const shape = row.querySelector<SVGRectElement>('.pvt-badge-swatch .pvt-node-badge-shape')
        if (!shape) return null
        const pill = shape.getBoundingClientRect()
        return {
            text: row.querySelector('.pvt-badge-swatch .pvt-node-badge-text')?.textContent ?? '',
            fill: getComputedStyle(shape).fill,
            textFill: getComputedStyle(row.querySelector('.pvt-badge-swatch .pvt-node-badge-text') ?? shape).fill,
            width: pill.width,
            height: pill.height,
        }
    }

    legendTitle(): string | null {
        return document.querySelector('.pvt-legend-title')?.textContent ?? null
    }

    nodeColor(id: string): string {
        const node = this.g.getMutableNode(id)
        if (!node) return ''
        return String(this.g.renderer.getNodeStyle(node).color)
    }

    nodeStrokeColor(id: string): string {
        const node = this.g.getMutableNode(id)
        if (!node) return ''
        return String(this.g.renderer.getNodeStyle(node).strokeColor)
    }

    styleMapNodeColors(): { color: string; strokeColor: string } {
        return { color: NODE_MAP_COLOR, strokeColor: NODE_MAP_STROKE }
    }

    ownCallbackNodeColor(): string {
        return NODE_CB_COLOR
    }

    legendEvents(): LegendToggleState[] {
        return this.legendToggles.map((state) => ({
            section: state.section,
            hidden: [...state.hidden],
            visible: [...state.visible],
        }))
    }

    activeFilterKeys(): string[] {
        return Object.keys(this.g.queryEngine.getFilters())
            .filter((key) => key !== 'manuallyHidden')
            .sort()
    }

    activeFilter(key: string): FilterFieldConfig | undefined {
        return this.g.queryEngine.getFilters()[key]
    }

    warnings(): string[] {
        return [...this.recordedWarnings]
    }

    async loadWithMinimap(name: FixtureName, options: MinimapOptions = {}, overrides: PlainObject = {}): Promise<void> {
        await this.load(name, mergeOptions({ plugins: [minimap(options)] }, overrides))
    }

    async loadWithPluginPane(name: FixtureName, overrides: PlainObject = {}): Promise<void> {
        this.pluginPaneEntries = []
        await this.load(name, mergeOptions({ plugins: [this.pluginPane()] }, overrides))
    }

    /**
     * A pane contributed the way a real plugin contributes one — nothing but
     * `ctx.addDockTab` and a public event bus. It records while hidden and paints only
     * when it is on screen, so `onActivate` has a backlog to show on return.
     */
    private pluginPane(): PivotickPlugin {
        return {
            name: 'testPluginPane',
            install: (ctx) => {
                let body: HTMLElement | undefined
                // Painting is gated, not the element: the dock keeps what `render`
                // returned and re-attaches it, so dropping the reference on deactivation
                // would leave nothing to paint into on return.
                let visible = false
                const paint = () => {
                    if (!body || !visible) return
                    body.innerHTML = ''
                    for (const label of this.pluginPaneEntries) {
                        const row = document.createElement('div')
                        row.className = 'pvt-plugin-pane-row'
                        row.textContent = label
                        body.appendChild(row)
                    }
                }
                ctx.addDockTab({
                    id: 'pluginPane',
                    label: 'Recorder',
                    render: () => {
                        body = document.createElement('div')
                        body.className = 'pvt-plugin-pane'
                        paint()
                        return body
                    },
                    onActivate: () => { visible = true; paint() },
                    onDeactivate: () => { visible = false },
                })
                // Recording is unconditional — that is the whole contrast with the table.
                ctx.graph.on('nodeAdd', (node) => {
                    this.pluginPaneEntries.push(String(node.getData()?.label ?? node.id))
                    paint()
                })
            },
        }
    }

    pluginPaneRecorded(): string[] {
        return [...this.pluginPaneEntries]
    }

    dockTabIds(): string[] {
        return this.g.UIManager.getDockTabs().map((tab) => tab.id)
    }

    activeDockTabId(): string | null {
        return this.g.UIManager.dock?.getActiveTabId() ?? null
    }

    addTestDockTab(id: string, label: string, order?: number, icon?: string): string {
        this.dockTabDisposers.set(id, this.g.UIManager.addDockTab({
            id,
            label,
            order,
            icon,
            render: () => {
                const body = document.createElement('div')
                body.className = 'pvt-test-dock-body'
                body.textContent = `body of ${label}`
                return body
            },
            toolbar: () => {
                const control = document.createElement('button')
                control.type = 'button'
                control.className = 'pvt-test-dock-control'
                control.textContent = `${label} control`
                return control
            },
        }))
        return id
    }

    /**
     * Calls the *disposer*, not `removeDockTab` — and keeps it, so a second call goes
     * through the disposer's own idempotence rather than round-tripping to a registry
     * that has legitimately forgotten the tab. That distinction is the thing under test.
     */
    removeTestDockTab(id: string): void {
        this.dockTabDisposers.get(id)?.()
    }

    /* ---------- rail modes ---------- */

    /** Turn the plain {@link RailModeSpec} a test passes into a real mode definition. */
    private buildRailMode(spec: RailModeSpec): RailModeDefinition {
        const label = spec.label ?? spec.id
        const tools: RailTool[] = (spec.tools ?? []).map(tool => ({
            id: tool.id,
            label: tool.label ?? tool.id,
            icon: TEST_MODE_ICON,
            kind: tool.kind ?? 'action',
            run: () => { this.railRuns.push(`${spec.id}:${tool.id}`) },
        }))

        const definition: RailModeDefinition = {
            id: spec.id,
            label,
            icon: TEST_MODE_ICON,
            kind: spec.kind ?? 'pointer',
            shortcut: spec.shortcut,
            order: spec.order,
            panelOpen: spec.panelOpen,
            panelWidth: spec.panelWidth,
            panelResizable: spec.panelResizable,
            defaultTool: spec.defaultTool,
            tools: spec.dynamicTools ? () => tools : tools,
            onEnter: () => { this.railEnters.push(spec.id) },
            onExit: () => { this.railExits.push(spec.id) },
        }
        if (spec.withRender) {
            definition.render = () => {
                const extra = document.createElement('div')
                extra.className = 'pvt-test-mode-extra'
                extra.textContent = `${label} extra`
                return extra
            }
        }
        if (definition.kind === 'flyout') {
            definition.flyout = (ui) => new TestRailFlyout(ui, spec.id, label)
        }
        return definition
    }

    addTestRailMode(spec: RailModeSpec): string {
        this.railModeDisposers.set(spec.id, this.g.UIManager.addRailMode(this.buildRailMode(spec)))
        return spec.id
    }

    addTestRailModeViaPlugin(spec: RailModeSpec): string {
        const definition = this.buildRailMode(spec)
        this.g.use({
            name: `rail-mode-plugin-${spec.id}`,
            install: (ctx) => {
                this.railModeDisposers.set(spec.id, ctx.addRailMode(definition))
            },
        })
        return spec.id
    }

    /** Calls the *disposer*, so a second call exercises its own idempotence. */
    removeTestRailMode(id: string): void {
        this.railModeDisposers.get(id)?.()
    }

    railModeIds(): string[] {
        return this.g.UIManager.getRailModes().map(mode => mode.id)
    }

    railModeExits(): string[] {
        return [...this.railExits]
    }

    railModeEnters(): string[] {
        return [...this.railEnters]
    }

    railToolRuns(): string[] {
        return [...this.railRuns]
    }

    activeDockBodyText(): string {
        return (document.querySelector('.pvt-dock-body')?.textContent ?? '').trim()
    }

    refreshDockTab(id: string): void {
        this.g.UIManager.refreshDockTab(id)
    }

    /**
     * The live minimap instance. `UIManager.elements` is private, but plugin-added
     * elements aren't in the keyed registry — and this is the same runtime-reach the
     * unrendered-visibility probe uses.
     */
    private minimapElement(): Minimap | undefined {
        const ui = this.g.UIManager as unknown as { elements: unknown[] }
        return ui.elements.find((element) => element instanceof Minimap) as Minimap | undefined
    }

    setContainerSize(width: number, height: number): void {
        this.container.style.width = `${width}px`
        this.container.style.height = `${height}px`
    }

    minimapCollapsed(): boolean | null {
        return this.minimapElement()?.isCollapsed() ?? null
    }

    minimapViewport(): GraphBounds | null {
        return this.minimapElement()?.getViewportBounds() ?? null
    }

    minimapRebuilds(): number {
        return this.minimapElement()?.getRebuildCount() ?? -1
    }

    minimapDot(id: string): { color: string | null, stroke: string | null } | null {
        const map = this.minimapElement()
        const node = this.g.getMutableNode(id)
        if (!map || !node) return null
        // `dotFor` is private; this reads what the minimap would paint for one node.
        const { color, stroke } = (map as unknown as {
            dotFor(node: Node): { color: string | null, stroke: string | null }
        }).dotFor(node)
        return { color, stroke }
    }

    viewCenter(): { x: number, y: number } | null {
        const canvas = this.g.UIManager.layout?.canvas
        if (!canvas) return null
        const rect = canvas.getBoundingClientRect()
        return this.g.renderer.screenToGraphCoordinates(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
        )
    }

    async loadManyNodes(count: number, overrides: PlainObject = {}): Promise<void> {
        this.destroy()
        const nodes: Node[] = []
        for (let index = 0; index < count; index++) {
            const node = new Node(`bulk-${index}`, { label: `Row ${index}`, seq: index }, {}, `bulk-${index}`)
            node.x = (index % 40) * 24
            node.y = Math.floor(index / 40) * 24
            node.fx = node.x
            node.fy = node.y
            nodes.push(node)
        }

        const graph = new Pivotick(
            this.container,
            { nodes, edges: [] } as never,
            mergeOptions(BASE_OPTIONS, overrides) as never,
        )
        this.graph = graph
        await this.whenReady(graph)
        if (document.fonts?.ready) await document.fonts.ready
    }

    async loadManyNodesWithMinimap(count: number, options: MinimapOptions = {}): Promise<void> {
        this.destroy()
        const nodes: Node[] = []
        for (let index = 0; index < count; index++) {
            // Concentric rings: a stable extent, and enough structure that the density
            // path has something recognisable to draw.
            const angle = (index / count) * Math.PI * 12
            const radius = 60 + (index / count) * 420
            const node = new Node(`bulk-${index}`, {}, {}, `bulk-${index}`)
            node.x = Math.cos(angle) * radius
            node.y = Math.sin(angle) * radius
            node.fx = node.x
            node.fy = node.y
            nodes.push(node)
        }

        const graph = new Pivotick(
            this.container,
            { nodes, edges: [] } as never,
            mergeOptions(BASE_OPTIONS, { plugins: [minimap(options)] }) as never,
        )
        this.graph = graph
        graph.on('legendToggle', (state) => this.legendToggles.push(state))
        await this.whenReady(graph)
        if (document.fonts?.ready) await document.fonts.ready
    }

    async loadCardsWithMinimap(kind: 'transparent' | 'tiered'): Promise<void> {
        const card = () => Harness.anchorCard(140, 44)
        const defaultNodeStyle = kind === 'transparent'
            ? { shape: 'none', html: card, color: 'transparent' }
            : {
                shape: 'none', html: card, color: 'transparent',
                tiers: [
                    { width: 20, height: 20, style: { shape: 'circle', size: 10, color: MINIMAP_TIER_COLOR } },
                    { width: 140, height: 44, style: { shape: 'none', html: card } },
                ],
            }
        await this.load('basic', { plugins: [minimap()], render: { defaultNodeStyle } })
    }

    visibleNodeIds(): string[] {
        // `childrenDepth === 0` = the nodes of *this* graph, mirroring what the query
        // engine considers visible here (a cluster's children live in its subgraph).
        return this.g.getMutableNodes()
            .filter((node) => node.childrenDepth === 0 && node.visible)
            .map((node) => node.id)
    }

    hiddenNodeCount(): number {
        return this.g.queryEngine.getHiddenNodeCount()
    }

    disconnectedNodeCount(): number {
        return this.g.queryEngine.getDisconnectedNodeCount()
    }

    hideDisconnectedOn(): boolean {
        return this.g.queryEngine.isHideDisconnected()
    }

    reapplyFilters(): void {
        this.g.queryEngine.reapply()
    }

    /* ---------- edge layers ---------- */

    async loadWithEdgeLayers(
        name: FixtureName,
        spec: EdgeLayerSpec = {},
        overrides: PlainObject = {}
    ): Promise<void> {
        const key = spec.key ?? EDGE_LAYER_KEY
        const render: PlainObject = {
            edgeTypeAccessor: (edge: Edge) => (edge.getData() as Record<string, unknown>)?.[key] as string | undefined,
        }
        if (!spec.noStyleMap) render.edgeStyleMap = EDGE_STYLE_MAP

        // A node-scoped section beside the edge one only *shows* anything if the nodes
        // are actually coloured by that dimension — the legend reports colours, it never
        // assigns them. Coloured the way an integrator would, as loadWithLegend does.
        if (spec.nodeSection) {
            const mapper = new ColorPaletteMapper('pivotick')
            render.defaultNodeStyle = {
                color: (node: Node) => mapper.getColor(String(node.getData()?.type ?? '')),
            }
        }

        const UI: PlainObject = {}
        if (spec.facet !== false) {
            const facet: EdgeFacet = { key, label: 'Relationship layer' }
            if (spec.facetType && spec.facetType !== 'multiselect') facet.type = spec.facetType
            UI.filter = { edgeFacets: [facet] }
        }
        if (spec.legend) {
            const sections: LegendSection[] = []
            if (spec.nodeSection) sections.push({ key: 'type', title: 'Element' })
            sections.push({ key, title: 'Relationship', scope: 'edge' })
            UI.legend = { sections }
        }

        await this.load(name, mergeOptions({ render, UI }, overrides))

        // Applied after the load, on the edges themselves: only an edge's *own*
        // `style.edge.styleCb` is ever called (`render.defaultEdgeStyle.styleCb` is
        // declared but never invoked), and that is the precedence being tested.
        if (spec.styleCb) {
            for (const edge of this.g.getMutableEdges()) {
                edge.updateStyle({ edge: { styleCb: () => ({ strokeColor: STYLE_CB_COLOR }) } })
            }
            this.g.onChange()
        }
    }

    async loadWithStyleCallbacks(
        name: FixtureName,
        spec: StyleCbSpec = {},
        overrides: PlainObject = {}
    ): Promise<void> {
        const render: PlainObject = {}
        if (spec.node) render.defaultNodeStyle = { styleCb: () => ({ color: DEFAULT_CB_COLOR }) }
        if (spec.edge) {
            render.defaultEdgeStyle = {
                styleCb: () => ({ strokeColor: DEFAULT_CB_COLOR, strokeWidth: DEFAULT_CB_WIDTH }),
            }
        }
        if (spec.label) render.defaultLabelStyle = { styleCb: () => ({ color: DEFAULT_CB_COLOR }) }
        if (spec.edgeStyleMap) {
            render.edgeTypeAccessor = (edge: Edge) =>
                (edge.getData() as Record<string, unknown>)?.kind as string | undefined
            render.edgeStyleMap = EDGE_STYLE_MAP
        }
        if (spec.nodeStyleMap) {
            render.nodeTypeAccessor = () => 'plain'
            render.nodeStyleMap = { plain: { color: NODE_MAP_COLOR, strokeColor: NODE_MAP_STROKE } }
        }

        await this.load(name, mergeOptions({ render }, overrides))

        if (spec.nodeOwn) {
            // Only a colour: whether the map's stroke still lands is the point.
            for (const node of this.g.getMutableNodes()) {
                node.updateStyle({ styleCb: () => ({ color: NODE_CB_COLOR }) })
            }
            this.g.onChange()
        }

        if (spec.edgeOwn) {
            // Only a colour: what the default callback's width does next is the point.
            for (const edge of this.g.getMutableEdges()) {
                edge.updateStyle({ edge: { styleCb: () => ({ strokeColor: STYLE_CB_COLOR }) } })
            }
            this.g.onChange()
        }
    }

    /** The colour a `render.default*Style.styleCb` paints, for a test to assert against. */
    defaultCallbackColor(): string {
        return DEFAULT_CB_COLOR
    }

    /** The width a default edge `styleCb` sets. */
    defaultCallbackWidth(): number {
        return DEFAULT_CB_WIDTH
    }

    /** The stroke width the renderer resolved for an edge. */
    edgeStrokeWidth(id: string): number | null {
        const edge = this.g.getMutableEdges().find((candidate) => candidate.id === id)
        if (!edge) return null
        return Number(this.g.renderer?.getEdgeStyle(edge)?.strokeWidth)
    }

    /** The inline `fill` of every rendered edge label — where a label style lands. */
    edgeLabelFills(): string[] {
        return [...this.container.querySelectorAll('.pvt-edge-label')]
            .map((label) => (label as SVGTextElement).style.fill)
    }

    /** Ids of the edges currently drawn — a layer-hidden edge is removed from the render. */
    visibleEdgeIds(): string[] {
        return this.g.getDrawnEdges().map((edge) => edge.id).sort()
    }

    /**
     * Ids of the edges the **link force** is holding. This is the layout question: an
     * edge switched off by a layer must stay in here, or the equilibrium changes and
     * the graph drifts. Endpoint-hidden edges and unchosen cluster stand-ins do leave.
     */
    simulationEdgeIds(): string[] {
        return this.g.simulation.getActiveEdges().map((edge) => edge.id).sort()
    }

    /** What the filter pill reports as hidden by an edge layer. */
    hiddenEdgeCount(): number {
        return this.g.queryEngine.getHiddenEdgeCount()
    }

    setEdgeFilter(key: string, value: FilterFieldConfig): void {
        this.g.queryEngine.setEdgeFilter(key, value)
    }

    removeEdgeFilter(key: string): void {
        this.g.queryEngine.removeEdgeFilter(key)
    }

    /** The panel's Relationships rows, in display order. */
    edgeLayerRows(): EdgeLayerRow[] {
        return [...this.container.querySelectorAll('.pvt-edge-layer')].map((row) => ({
            value: row.getAttribute('data-value') ?? '',
            label: row.querySelector('.pvt-edge-layer-label')?.textContent ?? '',
            count: row.querySelector('.pvt-edge-layer-count')?.textContent ?? null,
            hidden: row.classList.contains('pvt-edge-layer-hidden'),
        }))
    }

    /**
     * The stroke the renderer resolves for an edge — what is actually painted, and so
     * what a line swatch must report back.
     */
    edgeStyleOf(id: string): EdgeSwatchSnapshot | null {
        const edge = this.g.getMutableEdges().find((candidate) => candidate.id === id)
        if (!edge) return null
        const style = this.g.renderer?.getEdgeStyle(edge)
        return {
            stroke: String(style?.strokeColor ?? ''),
            dashed: style?.dashed === true,
            marker: typeof style?.markerEnd === 'string' && style.markerEnd !== '',
        }
    }

    /**
     * A CSS colour as the browser reports it back. A swatch's colour is written through
     * the CSSOM (so a bogus value from consumer data is dropped rather than taken
     * verbatim), which normalises `#888888` to `rgb(136, 136, 136)` — so an assertion
     * against a declared hex has to go through the same normalisation.
     */
    cssColor(value: string): string {
        const probe = document.createElement('span')
        probe.style.color = value
        return probe.style.color
    }

    /** What a rendered line swatch draws, read off the DOM inside `container`. */
    edgeSwatchOf(container: string, index: number): EdgeSwatchSnapshot | null {
        const swatches = this.container.querySelectorAll(`${container} .pvt-edge-swatch`)
        const svg = swatches[index]
        if (!svg) return null
        const line = svg.querySelector('line')
        return {
            stroke: line ? (line as SVGLineElement).style.stroke : '',
            dashed: line?.hasAttribute('stroke-dasharray') === true,
            marker: svg.querySelector('path') !== null,
        }
    }

    subgraphVisibleNodeIds(clusterId: string): string[] {
        const subgraph = this.g.getMutableNode(clusterId)?.getSubgraph() as Pivotick | undefined
        if (!subgraph) return []
        return subgraph.getMutableNodes().filter((node) => node.visible).map((node) => node.id)
    }

    private filterForm(): HTMLFormElement | null {
        return this.container.querySelector('.pvt-graph-filter-container .pvt-form')
    }

    setPanelValue(key: string, value: string): void {
        const control = this.filterForm()?.querySelector(`[data-field-key="${key}"]`)
        if (!control) return
        if (control instanceof HTMLSelectElement) {
            control.value = value
            ;(control as HTMLSelectElement & { _picker?: { sync(): void } })._picker?.sync()
        } else if (control instanceof HTMLInputElement) {
            control.value = value
        } else {
            return
        }
        control.dispatchEvent(new Event('change', { bubbles: true }))
    }

    panelValues(): Record<string, unknown> {
        const form = this.filterForm()
        return form ? FormFactory.getValues(form) : {}
    }

    filterFields(): Array<{ key: string; label: string; type: string }> {
        const form = this.filterForm()
        if (!form) return []
        return [...form.querySelectorAll('.pvt-form-element')].map((wrapper) => {
            const control = wrapper.querySelector('[data-field-key]')
            return {
                key: control?.getAttribute('data-field-key') ?? '',
                label: wrapper.querySelector('label')?.textContent ?? '',
                type: control?.getAttribute('data-field-type') ?? '',
            }
        })
    }

    resetFilters(): void {
        this.g.queryEngine.resetFilters()
    }

    excludeNode(id: string): void {
        this.g.queryEngine.excludeNode(id)
    }

    hideNode(id: string): void {
        const node = this.g.getMutableNode(id)
        if (node) this.g.hideNode(node)
    }

    showNode(id: string): void {
        const node = this.g.getMutableNode(id)
        if (node) this.g.showNode(node)
    }

    openFilterPanel(): void {
        this.g.UIManager.mainHeader?.filteringSlidepanel?.open()
    }

    configureConnect(config: ConnectConfig = {}): void {
        const delay = config.asyncDelayMs ?? 60
        const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

        this.recordedEdges = []
        this.edgeHookCalls = 0
        this.validConnCalls = 0
        this.seenHookContexts = []

        // Record every edge that actually enters the model (post-decision). Register
        // once — the graph bus has no `off`, so re-registering per call would stack
        // listeners and double-count. The single listener always reads the latest
        // `recordedEdges` (reset above), so re-configuring still starts from empty.
        if (!this.edgeAddHooked) {
            this.edgeAddHooked = true
            this.g.on('edgeAdd', (edge) => {
                this.recordedEdges.push({
                    id: edge.id,
                    data: edge.getData() as Record<string, unknown>,
                    directed: edge.directed,
                })
            })
        }

        const opts = this.g.getOptions() as { callbacks?: InterractionCallbacks }
        const callbacks: InterractionCallbacks = opts.callbacks ?? (opts.callbacks = {})

        if (config.edgeHook) {
            const behavior = config.edgeHook
            callbacks.onBeforeEdgeCreate = async (ctx: EdgeCreateContext): Promise<EdgeCreateDecision> => {
                this.edgeHookCalls++
                this.edgeHookCalledAt = performance.now()
                this.seenHookContexts.push({ origin: ctx.origin, kind: ctx.kind })
                if (behavior.endsWith('-async')) await sleep(delay)
                if (behavior === 'reject-async') throw new Error('hook failed')
                if (behavior === 'own-dialog') {
                    await ctx.prompting(sleep(delay))
                    return true
                }
                if (behavior === 'slow-prompt-slow') {
                    await sleep(delay)
                    const values = await ctx.promptData({ fields: [{ key: 'label', label: 'Label', type: 'text' }] })
                    if (values === null) return false
                    await sleep(delay)
                    return { accept: true, data: values }
                }
                // Veto the first attempt only, so a test can prove connect mode
                // stays usable and a retry succeeds.
                if (behavior === 'veto-once') return this.edgeHookCalls > 1
                if (behavior.startsWith('veto')) return false
                if (behavior.startsWith('accept-data')) {
                    return { accept: true, data: { label: 'linked-to', kind: ctx.kind }, directed: true }
                }
                if (behavior === 'prompt-inline' || behavior === 'prompt-modal') {
                    const mode = behavior === 'prompt-modal' ? 'modal' : 'inline'
                    const label = await ctx.promptLabel({ mode })
                    // Cancel (null) vetoes; otherwise accept carrying the entered label.
                    if (label === null) return false
                    return { accept: true, data: { label } }
                }
                if (behavior === 'prompt-data-fields') {
                    const values = await ctx.promptData({
                        fields: [
                            { key: 'label', label: 'Label', type: 'text' },
                            { key: 'note', label: 'Note', type: 'text' },
                        ],
                    })
                    if (values === null) return false
                    return { accept: true, data: values }
                }
                if (behavior === 'prompt-data-render') {
                    let labelEl: HTMLInputElement | null = null
                    let noteEl: HTMLInputElement | null = null
                    const data = await ctx.promptData({
                        render: (body) => {
                            body.innerHTML = '<input class="test-label"><input class="test-note">'
                            labelEl = body.querySelector('.test-label')
                            noteEl = body.querySelector('.test-note')
                        },
                        getValues: () => ({ label: labelEl?.value, note: noteEl?.value }),
                    })
                    if (data === null) return false
                    return { accept: true, data }
                }
                if (behavior === 'prompt-by-origin') {
                    // Drag → inline free-text; click-click → modal dropdown of labels.
                    if (ctx.origin === 'drag') {
                        const label = await ctx.promptLabel({ mode: 'inline' })
                        if (label === null) return false
                        return { accept: true, data: { label } }
                    }
                    const values = await ctx.promptData({
                        fields: [{
                            key: 'label',
                            label: 'Relationship',
                            type: 'select',
                            defaultValue: 'mentors',
                            options: [
                                { value: 'mentors', label: 'mentors' },
                                { value: 'reports to', label: 'reports to' },
                                { value: 'manages', label: 'manages' },
                            ],
                        }],
                    })
                    if (values === null) return false
                    return { accept: true, data: values }
                }
                return true
            }
        }

        if (config.validConnection) {
            const vc = config.validConnection
            callbacks.isValidConnection = (_source, target): boolean => {
                this.validConnCalls++
                if (vc === 'reject-all') return false
                if (vc === 'reject-target-b') return target.id !== 'b'
                return true
            }
        }
    }

    setEdgeLabelPrompt(mode: 'inline' | 'modal' | null): void {
        const ui = this.g.UIManager.getOptions() as { editors?: { edgeEditor?: { labelPrompt?: 'inline' | 'modal' } } }
        ui.editors = ui.editors ?? {}
        ui.editors.edgeEditor = mode ? { labelPrompt: mode } : {}
    }

    edgeEvents(): RecordedEdge[] {
        return this.recordedEdges
    }

    hookCalls(): { edge: number; validConnection: number } {
        return { edge: this.edgeHookCalls, validConnection: this.validConnCalls }
    }

    watchBusy(): void {
        const root = this.g.UIManager.getRootContainer()
        this.busyTransitions = []
        this.busyObserver?.disconnect()
        this.busyObserver = new MutationObserver(() => {
            const busy = root.hasAttribute('data-pvt-busy')
            const last = this.busyTransitions[this.busyTransitions.length - 1]
            if (last?.busy !== busy) this.busyTransitions.push({ at: performance.now(), busy })
        })
        this.busyObserver.observe(root, { attributes: true, attributeFilter: ['data-pvt-busy'] })
    }

    busyLog(): Array<{ ms: number; busy: boolean }> {
        return this.busyTransitions.map(({ at, busy }) => ({ ms: Math.round(at - this.edgeHookCalledAt), busy }))
    }

    setBusyIndicator(options: { enabled?: boolean; delay?: number; label?: string } | boolean): void {
        (this.g.UIManager.getOptions() as { busyIndicator?: unknown }).busyIndicator = options
    }

    hookContexts(): Array<{ origin: string; kind: string }> {
        return this.seenHookContexts
    }

    linkNote(noteId: string, nodeId: string): void {
        const cm = this.g.editing.connectManager
        cm.startNoteClickConnection()
        const note = this.g.noteManager.getNote(noteId)
        const node = this.g.getMutableNode(nodeId)
        if (!note || !node) return
        // Set the note as the connection source (the note-handle click the real UI
        // fires), then pick the node as target — driving the same session path.
        const internal = cm as unknown as { activeSession: { handleNoteClick(n: Note): boolean } | null }
        internal.activeSession?.handleNoteClick(note)
        cm.selectOrConnectNode(node)
    }

    noteAttachment(noteId: string): { type: string; id: string } | null {
        const attached = this.g.noteManager.getNote(noteId)?.getAttachedElement()
        return attached ? { type: attached.type, id: attached.id } : null
    }

    /* ---------- sidebar extra panels ---------- */

    async loadWithPanels(name: FixtureName, panels: PanelSpec[], overrides: PlainObject = {}): Promise<void> {
        const built = panels.map((spec) => ({ spec, panel: this.buildPanel(spec) }))
        const declared = built.filter(({ spec }) => spec.register !== 'early').map(({ panel }) => panel)
        const early = built.filter(({ spec }) => spec.register === 'early')

        await this.boot(name, mergeOptions({ UI: { extraPanels: declared } }, overrides), (graph) => {
            for (const { panel } of early) {
                this.panelDisposers.set(panel.id, graph.UIManager.addPanel(panel))
            }
        })
    }

    addPanel(spec: PanelSpec): string {
        const panel = this.buildPanel(spec)
        this.panelDisposers.set(panel.id, this.g.UIManager.addPanel(panel))
        return panel.id
    }

    addPanelViaPlugin(spec: PanelSpec): string {
        const panel = this.buildPanel(spec)
        this.g.use({
            name: `panel-plugin-${panel.id}`,
            install: (ctx) => {
                this.panelDisposers.set(panel.id, ctx.addPanel(panel))
            },
        })
        return panel.id
    }

    disposePanel(id: string): void {
        this.panelDisposers.get(id)?.()
    }

    removePanel(id: string): void {
        this.g.UIManager.removePanel(id)
    }

    refreshPanel(id?: string): void {
        this.g.UIManager.refreshPanel(id)
    }

    panelIds(): string[] {
        return this.g.UIManager.getPanels().map((panel) => panel.id)
    }

    panelRenderCount(id: string): number {
        return this.panelRenders.get(id) ?? 0
    }

    probePanelAfterTeardown(spec: PanelSpec): { panelsBefore: number; registered: boolean; domPanelsAfter: number } {
        const ui = this.g.UIManager
        const panelsBefore = ui.getPanels().length
        this.g.destroy()

        const panel = this.buildPanel(spec)
        ui.addPanel(panel)
        return {
            panelsBefore,
            registered: ui.getPanels().some((registered) => registered.id === panel.id),
            domPanelsAfter: this.container.querySelectorAll('[data-panel-id]').length,
        }
    }

    /**
     * A panel whose title and body report the selection they were handed plus
     * their own render count, so both the re-render contract and the pinned
     * (`reactive: false`) case are readable from the DOM.
     */
    private buildPanel(spec: PanelSpec): ExtraPanel & { id: string } {
        const id = spec.id ?? `panel-${++this.panelSeq}`
        this.panelRenders.set(id, 0)

        return {
            id,
            order: spec.order,
            alwaysVisible: spec.alwaysVisible,
            reactive: spec.reactive,
            title: spec.noTitle ? undefined : (selection) => `${id} · ${describeSelection(selection)}`,
            render: (selection, handle, ctx) => {
                const renders = (this.panelRenders.get(id) ?? 0) + 1
                this.panelRenders.set(id, renders)

                const build = (suffix: string): HTMLElement => {
                    const body = document.createElement('div')
                    body.className = 'pvt-test-panel'
                    const summary = document.createElement('span')
                    summary.className = 'pvt-test-panel-summary'
                    summary.textContent = `${describeSelection(selection)} · renders=${renders}${suffix}`
                    body.append(summary)

                    if (spec.selfDriven) {
                        body.append(
                            panelButton('pvt-test-panel-refresh', 'refresh me', () => handle.refresh()),
                            panelButton('pvt-test-panel-remove', 'remove me', () => handle.remove())
                        )
                    }
                    return body
                }

                if (!spec.async) return build('')
                return this.holdRender('extraPanel.render', id, ctx).then((text) => build(` · ${text}`))
            },
        }
    }

    /* ---------- empty-canvas state ---------- */

    private emptyRenders: boolean[] = []
    private emptyClicks = 0

    async loadEmptyState(name: FixtureName, overrides: PlainObject = {}): Promise<void> {
        this.emptyRenders = []
        this.emptyClicks = 0
        const render = ({ initial }: { initial: boolean }): HTMLElement => {
            this.emptyRenders.push(initial)
            const box = document.createElement('div')
            box.className = 'test-empty-state'
            const text = document.createElement('p')
            text.textContent = initial ? 'Nothing here is related.' : 'You emptied the canvas.'
            const button = document.createElement('button')
            button.textContent = 'Find related'
            button.addEventListener('click', () => { this.emptyClicks++ })
            box.append(text, button)
            return box
        }
        await this.boot(name, mergeOptions({ UI: { emptyState: { render } } }, overrides))
    }

    emptyStateRenders(): boolean[] {
        return [...this.emptyRenders]
    }

    emptyStateClicks(): number {
        return this.emptyClicks
    }

    addRecordedNode(id: string): void {
        const node = new Node(id, { label: id.toUpperCase() }, {}, id)
        node.x = 0
        node.y = 0
        this.g.addNode(node)
        this.g.history.recordCreate({ node })
    }

    /* ---------- async content hooks ---------- */

    async loadAsyncContent(name: FixtureName, spec: AsyncContentSpec, overrides: PlainObject = {}): Promise<void> {
        this.heldRenders.clear()
        this.asyncCalls.clear()
        this.asyncSpec = spec

        const asyncContent: PlainObject = {}
        if (spec.placeholder !== undefined) asyncContent.placeholder = spec.placeholder
        if (spec.error !== undefined) asyncContent.error = spec.error

        const installed = [...(spec.hooks ?? []), ...(spec.syncHooks ?? [])]
        const wants = (hook: AsyncHook): boolean => installed.includes(hook)
        const tooltip: PlainObject = {}
        const propertiesPanel: PlainObject = {}
        const neighborsPanel: PlainObject = {}
        const mainHeader: PlainObject = {}

        if (wants('tooltip.render')) {
            tooltip.render = (element: Node | Edge, ctx: RenderContext) =>
                this.hookContent('tooltip.render', element.id, ctx, asyncTestElement)
        }
        if (wants('tooltip.renderNodeExtra')) {
            tooltip.renderNodeExtra = (node: Node, ctx: RenderContext) =>
                this.hookContent('tooltip.renderNodeExtra', node.id, ctx, asyncTestElement)
        }
        if (wants('tooltip.nodePropertiesMap')) {
            tooltip.nodePropertiesMap = (node: Node, ctx: RenderContext) =>
                this.hookContent('tooltip.nodePropertiesMap', node.id, ctx, asyncTestProperties)
        }
        if (wants('propertiesPanel.render')) {
            propertiesPanel.render = (selection: ExtraPanelSelection, ctx: RenderContext) =>
                this.hookContent('propertiesPanel.render', describeSelection(selection), ctx, asyncTestElement)
        }
        if (wants('propertiesPanel.nodePropertiesMap')) {
            propertiesPanel.nodePropertiesMap = (node: Node, ctx: RenderContext) =>
                this.hookContent('propertiesPanel.nodePropertiesMap', node.id, ctx, asyncTestProperties)
        }
        if (wants('neighborsPanel.render')) {
            neighborsPanel.render = (selection: ExtraPanelSelection, ctx: RenderContext) =>
                this.hookContent('neighborsPanel.render', describeSelection(selection), ctx, asyncTestElement)
        }
        if (wants('mainHeader.render')) {
            mainHeader.render = (selection: ExtraPanelSelection, ctx: RenderContext) =>
                this.hookContent('mainHeader.render', describeSelection(selection), ctx, asyncTestElement)
        }

        await this.boot(name, mergeOptions({
            UI: { asyncContent, tooltip, propertiesPanel, neighborsPanel, mainHeader },
        }, overrides))
    }

    pendingAsync(): string[] {
        return [...this.heldRenders.keys()]
    }

    settleAsync(key: string, text: string = `settled ${key}`): void {
        this.heldRenders.get(key)?.resolve(text)
        this.heldRenders.delete(key)
    }

    failAsync(key: string, message: string = `failed ${key}`): void {
        this.heldRenders.get(key)?.reject(new Error(message))
        this.heldRenders.delete(key)
    }

    asyncAborted(key: string): boolean {
        return this.heldRenders.get(key)?.signal.aborted ?? false
    }

    asyncStale(key: string): boolean {
        return this.heldRenders.get(key)?.isStale() ?? false
    }

    asyncCallCount(hook: AsyncHook): number {
        return this.asyncCalls.get(hook) ?? 0
    }

    destroyGraph(): void {
        this.g.destroy()
    }

    async loadPropertiesFallback(name: FixtureName, spec: PropertiesFallbackSpec, overrides: PlainObject = {}): Promise<void> {
        await this.loadRenderFallback('propertiesPanel', name, spec, overrides)
    }

    async loadRenderFallback(surface: FallbackSurface, name: FixtureName, spec: PropertiesFallbackSpec, overrides: PlainObject = {}): Promise<void> {
        this.heldPropertiesRenders.clear()
        const kindOf = (selection: ExtraPanelSelection): Exclude<keyof PropertiesFallbackSpec, 'async'> => {
            if (selection === null) return 'none'
            if (Array.isArray(selection)) return selection[0] instanceof Node ? 'nodes' : 'edges'
            return selection instanceof Node ? 'node' : 'edge'
        }
        const outcome = (selection: ExtraPanelSelection): HTMLElement | null | undefined => {
            const returns = spec[kindOf(selection)]
            if (returns === 'custom') return asyncTestElement(`custom · ${describeSelection(selection)}`)
            return returns === 'null' ? null : undefined
        }
        const render = (selection: ExtraPanelSelection) => {
            if (!spec.async) return outcome(selection)
            return new Promise<HTMLElement | null | undefined>((resolve) => {
                this.heldPropertiesRenders.set(describeSelection(selection), () => resolve(outcome(selection)))
            })
        }
        const ui = surface === 'extraPanel'
            ? { extraPanels: [{ id: 'fallback', title: 'Fallback', render, alwaysVisible: true }] }
            : { [surface]: { render } }
        await this.boot(name, mergeOptions({ UI: ui }, overrides))
    }

    async loadTypedFilterable(overrides: PlainObject = {}): Promise<void> {
        const nodeTypeAccessor = (node: Node): unknown => node.getData()?.type
        await this.boot('filterable', mergeOptions({ render: { nodeTypeAccessor } }, overrides))
    }

    /** The neighbours panel's ego graph, reached through the sidebar's private fields. */
    private egoGraph(): Graph | undefined {
        const sidebar = this.g.UIManager.sidebar as unknown as { sidebarNeighbors?: { egoGraph?: Graph } } | undefined
        return sidebar?.sidebarNeighbors?.egoGraph
    }

    egoNodeFill(id: string): string | null {
        const shape = this.egoGraph()?.getMutableNode(id)?.getGraphElement()?.querySelector(':scope > .node')
        return shape ? getComputedStyle(shape).fill : null
    }

    egoNodePosition(id: string): { x: number, y: number } | null {
        const node = this.egoGraph()?.getMutableNode(id)
        return node && node.x !== undefined && node.y !== undefined ? { x: node.x, y: node.y } : null
    }

    async loadNeighborFold(name: 'neighborFold' | 'neighborCap' | 'neighbors', overrides: PlainObject = {}): Promise<void> {
        const options = mergeOptions(mergeOptions(BASE_OPTIONS, {
            render: {
                nodeTypeAccessor: (node: Node) => node.getData().type as string | undefined,
                nodeStyleMap: {
                    service: { color: '#7c3aed', size: 14 },
                    ip: { color: '#0ea5e9' },
                    domain: { color: '#10b981' },
                    file: { color: '#e11d48' },
                    host: { color: '#475569' },
                    router: { color: '#f97316' },
                },
            },
            UI: { mode: 'full', sidebar: { collapsed: false } },
        }), overrides)
        return this.bootData(fixtures[name](), options)
    }

    egoGroups(): EgoGroup[] {
        const ego = this.egoGraph()
        if (!ego) return []
        return ego.simplify.getDrawnGroups()
            .map((group) => ({
                label: ego.simplify.labelOf(group.info),
                rule: group.info.rule,
                members: group.info.members.map((member) => member.id).sort(),
            }))
            .sort((a, b) => a.label.localeCompare(b.label))
    }

    egoDots(): string[] {
        return (this.egoGraph()?.getCanvasNodes() ?? []).filter((node) => !node.isGroup).map((node) => node.id).sort()
    }

    egoScreenPoint(idOrLabel: string): { x: number, y: number } | null {
        const ego = this.egoGraph()
        if (!ego) return null
        const group = ego.simplify.getDrawnGroups().find((drawn) => ego.simplify.labelOf(drawn.info) === idOrLabel)
        const node = group ?? ego.getCanvasNode(idOrLabel)
        const shape = (node?.getGraphElement() as Element | undefined)?.querySelector(':scope > .node')
        if (!shape) return null
        const box = shape.getBoundingClientRect()
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }

    emphasisedNodeIds(): string[] {
        return this.g.getCanvasNodes()
            .filter((node) => (node.getGraphElement() as Element | undefined)?.classList.contains('pvt-node-emphasised'))
            .map((node) => node.id)
            .sort()
    }

    async loadMultiValuedTags(overrides: PlainObject = {}): Promise<void> {
        const nodePropertiesMap = (node: Node): PropertyEntry[] => {
            const data = node.getData() as { kind: string, tags: string[] }
            return [{ name: 'kind', value: data.kind }, ...data.tags.map((tag) => ({ name: 'Tag', value: tag }))]
        }
        await this.boot('multiTag', mergeOptions({ UI: { propertiesPanel: { nodePropertiesMap } } }, overrides))
    }

    pendingPropertiesRenders(): string[] {
        return [...this.heldPropertiesRenders.keys()]
    }

    settlePropertiesRender(selection: string): void {
        this.heldPropertiesRenders.get(selection)?.()
        this.heldPropertiesRenders.delete(selection)
    }

    /* ---------- write-path lifecycle hooks ---------- */

    configureWritePath(config: WritePathConfig = {}): void {
        const delay = config.asyncDelayMs ?? 60
        const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

        this.writePathHookCalls = { delete: 0, nodeCreate: 0, edgeEditCommit: 0, edgeEditBody: 0, edgeEditCancel: 0, nodeEditCommit: 0 }
        this.seenDeleteContexts = []
        this.removed = { nodes: [], edges: [], notes: [] }
        this.recordedNodeChanges = []
        this.recordedEdgeChanges = []

        // Register the recorders once — the graph bus has no `off`, so re-registering
        // per call would stack listeners and double-count. They always read the latest
        // (reset above) arrays, so re-configuring still starts from empty.
        if (!this.writePathHooked) {
            this.writePathHooked = true
            this.g.on('nodeRemove', (node) => { this.removed.nodes.push(node.id) })
            this.g.on('edgeRemove', (edge) => { this.removed.edges.push(edge.id) })
            this.g.on('noteRemove', (note) => { this.removed.notes.push(note.id) })
            this.g.on('nodeChange', (node, previous, next) => {
                this.recordedNodeChanges.push({
                    id: node.id,
                    previous: { ...previous } as Record<string, unknown>,
                    next: { ...next } as Record<string, unknown>,
                })
            })
            this.g.on('edgeChange', (edge, previous, next) => {
                this.recordedEdgeChanges.push({
                    id: edge.id,
                    previous: { ...previous } as Record<string, unknown>,
                    next: { ...next } as Record<string, unknown>,
                })
            })
        }

        const opts = this.g.getOptions() as { callbacks?: InterractionCallbacks }
        const callbacks: InterractionCallbacks = opts.callbacks ?? (opts.callbacks = {})

        if (config.deleteHook) {
            const behavior = config.deleteHook
            callbacks.onBeforeDelete = async (ctx: DeleteContext): Promise<DeleteDecision> => {
                this.writePathHookCalls.delete++
                this.seenDeleteContexts.push({
                    nodes: ctx.nodes.map((node) => node.id),
                    edges: ctx.edges.map((edge) => edge.id),
                    notes: ctx.notes.map((note) => note.id),
                    cascadingEdges: ctx.cascadingEdges.map((edge) => edge.id),
                    origin: ctx.origin,
                })
                if (behavior.endsWith('-async')) await sleep(delay)
                if (behavior.startsWith('veto')) return false
                if (behavior === 'narrow-nodes') return { accept: true, nodes: ctx.nodes.slice(0, 1) }
                if (behavior === 'spare-edges') return { accept: true, edges: [] }
                if (behavior === 'confirm') {
                    return await ctx.confirm({ title: 'Delete?', body: `${ctx.nodes.length} node(s) will go.` })
                }
                if (behavior === 'accept-persisted') return { accept: true, persisted: true }
                return true
            }
        }

        if (config.nodeCreateHook) {
            const behavior = config.nodeCreateHook
            callbacks.onBeforeNodeCreate = async (ctx: NodeCreateContext): Promise<NodeCreateDecision> => {
                this.writePathHookCalls.nodeCreate++
                if (behavior.endsWith('-async')) await sleep(delay)
                if (behavior === 'veto') return false
                if (behavior === 'accept-data') {
                    return {
                        accept: true,
                        id: 'created',
                        // Echo the position back as data, so a test can prove the hook
                        // was handed the graph-space point the gesture landed on.
                        data: { label: 'Created', origin: ctx.origin, at: `${Math.round(ctx.position.x)},${Math.round(ctx.position.y)}` },
                        style: { color: '#e6194B' },
                    }
                }
                if (behavior === 'prompt-data') {
                    const values = await ctx.promptData({
                        fields: [
                            { key: 'label', label: 'Label', type: 'text' },
                            { key: 'kind', label: 'Kind', type: 'text' },
                        ],
                    })
                    if (values === null) return false
                    return { accept: true, id: 'prompted', data: values }
                }
                if (behavior === 'accept-persisted') {
                    return { accept: true, id: 'persisted-node', persisted: true }
                }
                return true
            }
        }

        if (config.edgeEditBody) {
            callbacks.onEdgeEdit = (session): HTMLDivElement => {
                this.writePathHookCalls.edgeEditBody++
                const body = document.createElement('div')
                body.className = 'test-edge-body'
                const input = document.createElement('input')
                input.className = 'test-edge-label'
                input.value = String(session.draft.label ?? '')
                // No form for the library to read: the handler owns the draft.
                input.addEventListener('input', () => session.setDraft({ ...session.draft, label: input.value }))
                body.appendChild(input)
                return body
            }
            callbacks.onEdgeEditCancel = (): void => { this.writePathHookCalls.edgeEditCancel++ }
        }

        if (config.edgeEditHook) {
            const behavior = config.edgeEditHook
            callbacks.onBeforeEdgeEditCommit = async (): Promise<boolean> => {
                this.writePathHookCalls.edgeEditCommit++
                if (behavior.endsWith('-async')) await sleep(delay)
                return !behavior.startsWith('veto')
            }
        }

        if (config.nodeEditHook) {
            const behavior = config.nodeEditHook
            callbacks.onBeforeNodeEditCommit = async (): Promise<boolean> => {
                this.writePathHookCalls.nodeEditCommit++
                if (behavior.endsWith('-async')) await sleep(delay)
                return !behavior.startsWith('veto')
            }
        }
    }

    writePathCalls(): WritePathCalls {
        return { ...this.writePathHookCalls }
    }

    deleteContexts(): RecordedDeleteContext[] {
        return this.seenDeleteContexts
    }

    removedIds(): { nodes: string[]; edges: string[]; notes: string[] } {
        return this.removed
    }

    nodeChanges(): RecordedDataChange[] {
        return this.recordedNodeChanges
    }

    edgeChanges(): RecordedDataChange[] {
        return this.recordedEdgeChanges
    }

    edgeLabel(id: string): { text: string; x: number; y: number } | null {
        const label = this.g.getMutableEdge(id)?.getGraphElement()?.querySelector('text.pvt-edge-label')
        if (!label) return null
        // Where it is actually drawn: a label the renderer never positioned sits at the
        // group origin, not on its edge.
        const box = (label as SVGGraphicsElement).getBoundingClientRect()
        return { text: label.textContent ?? '', x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }

    async requestDelete(spec: DeleteRequestSpec): Promise<RecordedDeleteOutcome> {
        const outcome = await this.g.editing.requestDelete({
            nodes: (spec.nodes ?? []).map((id) => this.g.getMutableNode(id)).filter((n): n is Node => Boolean(n)),
            edges: (spec.edges ?? []).map((id) => this.g.getMutableEdge(id)).filter((e): e is Edge => Boolean(e)),
            notes: (spec.notes ?? []).map((id) => this.g.noteManager.getNote(id)).filter((n): n is Note => Boolean(n)),
            origin: spec.origin ?? 'bulk-action',
        })
        return {
            accepted: outcome.accepted,
            nodes: outcome.nodes.map((node) => node.id),
            edges: outcome.edges.map((edge) => edge.id),
            notes: outcome.notes.map((note) => note.id),
        }
    }

    /**
     * Fire two delete requests back-to-back *within one page task*, so the second
     * genuinely lands while the first is still deciding — the pending-lock case.
     */
    async raceDeleteRequests(first: DeleteRequestSpec, second: DeleteRequestSpec): Promise<RecordedDeleteOutcome[]> {
        const a = this.requestDelete(first)
        const b = this.requestDelete(second)
        return [await a, await b]
    }

    edgePoint(id: string): { x: number; y: number } | null {
        const path = this.g.getMutableEdge(id)?.getGraphElement()?.querySelector('path')
        if (!path) return null
        // Sample the *rendered* path, so the point is on the line whether it's drawn
        // straight or curved, then map it into viewport space for a real pointer event.
        const line = path as SVGPathElement
        const point = line.getPointAtLength(line.getTotalLength() / 2)
        const ctm = line.getScreenCTM()
        if (!ctm) return null
        return { x: point.x * ctm.a + point.y * ctm.c + ctm.e, y: point.x * ctm.b + point.y * ctm.d + ctm.f }
    }

    graphRemoveNode(id: string): void {
        this.g.removeNode(id)
    }

    graphRemoveEdge(id: string): void {
        this.g.removeEdge(id)
    }

    openEdgeSession(id: string): void {
        const edge = this.g.getMutableEdge(id)
        if (edge) this.g.editing.openEdgeSession(edge)
    }

    edgeData(id: string): Record<string, unknown> | null {
        const edge = this.g.getMutableEdge(id)
        return edge ? ({ ...edge.getData() } as Record<string, unknown>) : null
    }

    nodeData(id: string): Record<string, unknown> | null {
        const node = this.g.getMutableNode(id)
        return node ? ({ ...node.getData() } as Record<string, unknown>) : null
    }

    noteIds(): string[] {
        return this.g.noteManager.getNotes().map((note) => note.id)
    }

    /**
     * Run a content hook: count the call, then either answer straight away or —
     * for a hook the spec listed as async — hand back a promise this holds open
     * until the test settles it.
     */
    private hookContent<T>(
        hook: AsyncHook,
        elementKey: string,
        ctx: RenderContext,
        build: (text: string) => T,
    ): T | Promise<T> {
        this.asyncCalls.set(hook, (this.asyncCalls.get(hook) ?? 0) + 1)

        if (!this.asyncSpec.hooks?.includes(hook)) return build(`sync ${hook} · ${elementKey}`)
        return this.holdRender(hook, elementKey, ctx).then(build)
    }

    /** Park a render under `<hook>:<element>` until the test settles or fails it. */
    private holdRender(hook: AsyncHook, elementKey: string, ctx: RenderContext): Promise<string> {
        const key = `${hook}:${elementKey}`
        return new Promise<string>((resolve, reject) => {
            // `signal` is read now, as a consumer forwarding it to `fetch` would —
            // so a later abort is observable even for a render nobody polls.
            this.heldRenders.set(key, { resolve, reject, signal: ctx.signal, isStale: () => ctx.isStale() })
        })
    }

    enableLasso(): void {
        this.g.renderer.toggleLassoMode(true)
        // Mirror the toolbar's two guards while the lasso is active:
        //  - cancel canvas panning, so a plain left-drag draws the polygon, and
        //  - cancel the canvas click that fires on release (it would otherwise
        //    `unselectAll`, wiping the nodes the lasso just selected — the selection
        //    box escapes this because it `preventDefault()`s its mousedown).
        const interaction = this.g.renderer.getGraphInteraction()
        interaction.on('canvasBeforeZoom', this.cancelPan)
        interaction.on('canvasClick', this.cancelClick)
    }

    /** Cancels canvas pan/zoom for drag gestures (kept for wheel + middle-button). */
    private cancelPan = (event: unknown, context: GraphInteractionContext): void => {
        const e = event as { type?: string; button?: number }
        if (e.type === 'wheel' || e.button === 1) return
        context.cancel()
    }

    /** Cancels the canvas click (so a lasso/box release doesn't deselect). */
    private cancelClick = (_event: unknown, context: GraphInteractionContext): void => {
        context.cancel()
    }

    /* ---------- auto physics ---------- */

    /** Reheats since the last `loadAuto` — the calm policy is a claim about this number. */
    private reheats = 0

    async loadAuto(spec: AutoFixtureSpec, overrides: PlainObject = {}): Promise<void> {
        // Auto only means anything with the simulation actually running, so these
        // fixtures override the suite-wide `enabled: false` / `physics: 'manual'` pin.
        // The worker stays off: it would compute the opening layout on a second thread
        // and the test could not observe the tune that produced it.
        await this.bootData(buildAutoFixture(spec), mergeOptions(BASE_OPTIONS, mergeOptions(
            { simulation: { enabled: true, useWorker: false, physics: 'auto' } },
            overrides,
        )))
        this.countReheats()
    }

    /**
     * Boot an auto fixture with a *raw* simulation config — including the absence of
     * `physics`, which is the whole point: auto's default-on rule is decided from
     * which keys the consumer set, so the suite-wide `physics: 'manual'` pin has to
     * be removed rather than overridden for that rule to be observable at all.
     */
    async loadAutoWithConfig(spec: AutoFixtureSpec, simulation: PlainObject = {}): Promise<void> {
        const options = mergeOptions(BASE_OPTIONS, {
            simulation: { enabled: true, useWorker: false, ...simulation },
        }) as { simulation: PlainObject }
        if (!('physics' in simulation)) delete options.simulation.physics
        await this.bootData(buildAutoFixture(spec), options)
        this.countReheats()
    }

    async loadPositioned(simulation: PlainObject = {}, overrides: PlainObject = {}): Promise<void> {
        // A ring of linked pairs, far from where the forces would settle them, so any
        // layout pass that runs shows up as drift.
        await this.bootPositioned((i) => {
            const angle = (i / 12) * 2 * Math.PI
            return { x: Math.round(Math.cos(angle) * 300), y: Math.round(Math.sin(angle) * 300) }
        }, simulation, overrides)
    }

    async reopenAsLeft(simulation: PlainObject = {}, overrides: PlainObject = {}): Promise<void> {
        const left = new Map(this.g.getMutableNodes().map((node) => [node.id, { x: node.x ?? 0, y: node.y ?? 0 }]))
        await this.bootPositioned((i) => left.get(`p${i}`)!, simulation, overrides)
    }

    async loadPinned(simulation: PlainObject = {}, free = 0): Promise<void> {
        await this.bootPositioned((i) => {
            const angle = (i / 12) * 2 * Math.PI
            return { x: Math.round(Math.cos(angle) * 300), y: Math.round(Math.sin(angle) * 300) }
        }, simulation, {}, (i) => i >= free)
    }

    simulationTicks(): number {
        return (this.g.simulation as unknown as { totalTickCount: number }).totalTickCount
    }

    private async bootPositioned(
        at: (i: number) => { x: number; y: number },
        simulation: PlainObject,
        overrides: PlainObject,
        pinned: (i: number) => boolean = () => false,
    ): Promise<void> {
        const nodes = Array.from({ length: 12 }, (_, i) => {
            const node = new Node(`p${i}`, { label: `P${i}` }, {}, `p${i}`)
            node.x = at(i).x
            node.y = at(i).y
            if (pinned(i)) {
                node.fx = node.x
                node.fy = node.y
            }
            return node
        })
        const edges = nodes.map((node, i) => new EdgeInstance(`p${i}-p${(i + 5) % 12}`, node, nodes[(i + 5) % 12]))
        await this.bootData({ nodes, edges, notes: [] }, mergeOptions(BASE_OPTIONS, mergeOptions(
            { simulation: { enabled: true, ...simulation } },
            overrides,
        )))
        this.countReheats()
    }

    private topBarCallLog: string[] = []
    private topBarPrompts: Array<Record<string, unknown> | null> = []
    private topBarSaved = false
    private topBarLocked = false
    private topBarSaveHold?: { promise: Promise<void>; release: () => void }
    private topBarPluginDispose?: () => void

    async loadWithTopBarActions(overrides: PlainObject = {}): Promise<void> {
        this.topBarCallLog = []
        this.topBarPrompts = []
        this.topBarSaved = false
        this.topBarLocked = false
        const record = (id: string) => () => { this.topBarCallLog.push(id) }
        const save = async (ctx: TopBarActionContext, id: string): Promise<void> => {
            this.topBarCallLog.push(id)
            const values = await ctx.promptData({ fields: [{ key: 'name', label: 'Name', type: 'text' }] })
            this.topBarPrompts.push(values)
            if (values) this.topBarSaved = true
            await this.topBarSaveHold?.promise
        }
        const actions = (): TopBarAction[] => [
            { id: 'export', text: 'Export', placement: 'start', onclick: record('export') },
            { id: 'hidden', text: 'Hidden', visible: false, onclick: record('hidden') },
            { id: 'lock', text: 'Lock', enabled: () => !this.topBarLocked, onclick: record('lock') },
            {
                id: 'save',
                text: () => this.topBarSaved ? 'Update graph' : 'Save as graph',
                onclick: (_event, ctx) => this.topBarSaved ? record('update')() : save(ctx, 'save'),
                menu: (ctx) => this.topBarSaved
                    ? [{ text: 'Save as new graph…', onclick: () => { void save(ctx, 'save-new') } }]
                    : [],
            },
        ]
        await this.load('basic', mergeOptions({ UI: { topBar: { actions } } }, overrides))
    }

    topBarCalls(): string[] {
        return [...this.topBarCallLog]
    }

    topBarPromptValues(): Array<Record<string, unknown> | null> {
        return [...this.topBarPrompts]
    }

    setTopBarLocked(locked: boolean): void {
        this.topBarLocked = locked
    }

    refreshTopBar(): void {
        this.g.UIManager.refreshTopBar()
    }

    holdTopBarSave(): void {
        let release!: () => void
        const promise = new Promise<void>((resolve) => { release = resolve })
        this.topBarSaveHold = { promise, release }
    }

    releaseTopBarSave(): void {
        this.topBarSaveHold?.release()
        this.topBarSaveHold = undefined
    }

    addPluginTopBarAction(): void {
        this.g.use({
            name: 'topbar-test-plugin',
            install: (ctx) => {
                this.topBarPluginDispose = ctx.addTopBarAction({
                    id: 'plugin-action', text: 'From plugin', onclick: () => { this.topBarCallLog.push('plugin-action') },
                })
            },
        })
    }

    disposePluginTopBarAction(): void {
        this.topBarPluginDispose?.()
    }

    maxDriftFromGiven(): number {
        let drift = 0
        for (const node of this.g.getMutableNodes()) {
            const given = this.intended.get(node.id)
            if (!given) continue
            drift = Math.max(drift, Math.hypot((node.x ?? 0) - given.x, (node.y ?? 0) - given.y))
        }
        return drift
    }

    /**
     * Count every reheat from here on. The simulation has no reheat event, and
     * adding one just for a test would be a production API nobody asked for — so
     * the test wraps the public method instead.
     */
    private countReheats(): void {
        this.reheats = 0
        const sim = this.g.simulation as unknown as { reheat: (alpha?: number) => void }
        const original = sim.reheat.bind(sim)
        sim.reheat = (alpha?: number) => {
            this.reheats++
            original(alpha)
        }
    }

    resetReheatCount(): void {
        this.reheats = 0
    }

    simulationRunning(): boolean {
        return (this.g.simulation as unknown as { engineRunning: boolean }).engineRunning
    }

    simulationAlpha(): number {
        return (this.g.simulation as unknown as { simulation: { alpha(): number } }).simulation.alpha()
    }

    reheatCount(): number {
        return this.reheats
    }

    /**
     * Add `count` nodes to an auto graph, chained onto the last node already there —
     * growth by insertion, as a pivot would produce, rather than a reload.
     */
    growAuto(count: number, radius: number): void {
        const existing = this.g.getNodeCount()
        const prefix = `g${existing}_`
        const { nodes: added } = buildAutoFixture({ nodes: count, radius, prefix })

        const anchor = this.g.getMutableNodes().filter((node) => node.visible).pop()
        const addedEdges: EdgeInstance[] = []
        added.forEach((node, index) => {
            const previous = index === 0 ? anchor : added[index - 1]
            if (previous) addedEdges.push(new EdgeInstance(`${prefix}e${index}`, previous, node))
        })
        this.g.updateData(added, addedEdges)
    }

    /**
     * Everything the auto acceptance criteria are stated in terms of, measured off
     * the live graph: what auto chose, what the layout actually looks like at zoom 1,
     * and what the camera then made of it.
     */
    autoState(): AutoState {
        const sim = this.g.simulation
        const run = sim.getAutoRun()
        const canvasEl = this.g.renderer.getCanvas()
        const box = canvasEl?.getBoundingClientRect()
        const canvas = { width: box?.width ?? 0, height: box?.height ?? 0 }
        const nodes = this.g.getMutableNodes()
            .filter((node) => node.visible)
            .map((node) => ({ x: node.x, y: node.y, radius: node.getCircleRadius() }))
        const measured = measureLayout(nodes, canvas)
        // getZoomTransform lives on the SVG renderer, not the abstract interface.
        const renderer = this.g.renderer as unknown as { getZoomTransform?: () => { k: number } }
        const zoom = renderer.getZoomTransform?.().k ?? 1

        return {
            auto: sim.isAutoPhysicsEnabled(),
            skipped: run?.skipped ?? false,
            tunedNodeCount: run?.context.nodeCount ?? -1,
            knobs: sim.getPhysicsKnobs(),
            enabled: sim.isEnabled(),
            nodeCount: nodes.length,
            canvas,
            measured,
            zoom,
            // What the viewer ends up seeing: the layout's linear fill, scaled by the
            // camera fit. This — not the raw fill — is what "covers ~80%" means.
            coverage: measured.fill * zoom,
        }
    }

    // --- Pivots ------------------------------------------------------------------------

    async loadWithPivots(name: FixtureName, spec: PivotFixtureSpec = {}, overrides: PlainObject = {}): Promise<void> {
        this.pivotSpec = spec
        this.pivotFail = spec.fail === true
        this.pivotLog = []
        this.summarizeSettled = []
        this.ingestHook = 'accept'
        this.ingestHookCallCount = 0
        this.seenIngestContexts = []
        this.saveBehavior = spec.save ?? 'none'
        this.saveLog = []
        this.savePrompts = []
        this.mintedIds.clear()

        const names = spec.pivots ?? ALL_FAKE_PIVOTS
        const options: PlainObject = { pivots: names.map((n) => this.fakePivot(n)) }
        for (let i = 1; i <= (spec.bulk ?? 0); i++) {
            (options.pivots as PivotDefinition[]).push(this.bulkPivot(i))
        }
        for (const definition of options.pivots as PivotDefinition[]) {
            if (spec.autoIngest?.includes(definition.id as PivotFixtureName)) definition.autoIngest = true
            if (spec.stage?.includes(definition.id as PivotFixtureName)) definition.autoIngest = false
            // `'none'` leaves `save` undeclared, which is the *not savable* path: the
            // ledger never hears about the pivot's results at all.
            if (this.saveBehavior !== 'none') {
                definition.save = (payload, ctx) => this.serveSave(payload, ctx)
            }
            if (spec.autoSave?.includes(definition.id as PivotFixtureName)) definition.autoSave = true
        }
        if (spec.ceiling !== undefined) options.pivotCandidateCeiling = spec.ceiling
        if (spec.quickLimit !== undefined) options.pivotQuickIngestLimit = spec.quickLimit
        if (spec.typed) options.render = { nodeTypeAccessor: (node: Node) => node.getData()?.type as string | undefined }
        await this.boot(name, mergeOptions(options, overrides))
        // Registered after the load, so the fixture's own batch isn't counted.
        this.watchBatches()
    }

    pivotCalls(): PivotCall[] {
        return this.pivotLog.map((call) => ({ ...call }))
    }

    resetPivotCalls(): void {
        this.pivotLog = []
    }

    setPivotFail(fail: boolean): void {
        this.pivotFail = fail
    }

    pivotsFor(nodeIds: string[] = []): string[] {
        return this.g.pivots.for(this.pivotNodes(nodeIds)).map((def) => def.id)
    }

    registerTestPivot(name: PivotFixtureName): void {
        this.g.pivots.register(this.fakePivot(name))
    }

    unregisterPivot(id: string): void {
        this.g.pivots.unregister(id)
    }

    pivotCount(): number {
        return this.g.pivots.size
    }

    async pivotSave(target?: string | { elements: string[] }, interactive?: boolean): Promise<RecordedSaveReport> {
        const report = await this.g.pivots.save(target, { interactive })
        return {
            runs: report.runs,
            cancelled: report.cancelled,
            savedNodes: report.savedNodes,
            savedEdges: report.savedEdges,
            pendingNodes: report.pendingNodes,
            pendingEdges: report.pendingEdges,
            errors: report.errors.map((entry) => String((entry.error as Error)?.message ?? entry.error)),
        }
    }

    saveCalls(): SaveCall[] {
        return this.saveLog.map((call) => ({ ...call }))
    }

    savePromptValues(): Array<Record<string, unknown> | null> {
        return [...this.savePrompts]
    }

    pivotUnsavedCount(pivotId?: string): { nodes: number; edges: number } {
        return this.g.pivots.unsavedCount(pivotId)
    }

    pivotUnsavedRuns(): string[] {
        return this.g.pivots.unsaved().map((run) => run.runId)
    }

    pivotSavedState(nodeId: string): { saved: boolean; savable: boolean } {
        const node = this.g.getMutableNode(nodeId)
        if (!node) return { saved: false, savable: false }
        return { saved: this.g.pivots.isSaved(node), savable: this.g.pivots.isSavable(node) }
    }

    pivotCanonicalId(nodeId: string): string | null {
        const node = this.g.getMutableNode(nodeId)
        return (node && this.g.pivots.canonicalId(node)) ?? null
    }

    setSaveBehavior(behavior: SaveBehavior): void {
        this.saveBehavior = behavior
    }

    setSaveControls(shown: boolean): void {
        this.g.pivots.saveControls = shown
    }

    async pivotSummarize(
        id: string,
        nodeIds: string[] = [],
        narrowing: PivotNarrowing = {}
    ): Promise<{ total: number | null; facets: Array<{ key: string; type: string; options: number }> } | null> {
        const summary = await this.g.pivots.summarize(id, this.pivotNodes(nodeIds), narrowing)
        if (!summary) return null
        return {
            total: summary.total ?? null,
            facets: (summary.facets ?? []).map((facet) => ({
                key: facet.key,
                type: facet.type,
                options: facet.options?.length ?? 0,
            })),
        }
    }

    startPivotSummarize(id: string, nodeIds: string[] = [], narrowing: PivotNarrowing = {}): void {
        void this.g.pivots.summarize(id, this.pivotNodes(nodeIds), narrowing)
            .then((summary) => { this.summarizeSettled.push({ id, total: summary?.total ?? null }) })
            .catch(() => { this.summarizeSettled.push({ id, total: null }) })
    }

    summarizeResults(): Array<{ id: string; total: number | null }> {
        return [...this.summarizeSettled]
    }

    cachedPivotSummary(id: string, nodeIds: string[] = [], narrowing: PivotNarrowing = {}): number | null {
        return this.g.pivots.cachedSummary(id, this.pivotNodes(nodeIds), narrowing)?.total ?? null
    }

    invalidatePivot(id?: string, nodeIds?: string[]): void {
        this.g.pivots.invalidate(id, nodeIds ? this.pivotNodes(nodeIds) : undefined)
    }

    cancelPivot(id?: string): void {
        this.g.pivots.cancel(id)
    }

    async runPivot(id: string, nodeIds: string[] = [], narrowing: PivotNarrowing = {}): Promise<RecordedRunOutcome> {
        return recordOutcome(await this.g.pivots.run(id, this.pivotNodes(nodeIds), narrowing))
    }

    startPivotRun(id: string, nodeIds: string[] = [], narrowing: PivotNarrowing = {}): void {
        void this.g.pivots.run(id, this.pivotNodes(nodeIds), narrowing).catch(() => {})
    }

    async runQuickPivot(id: string, nodeIds: string[] = []): Promise<RecordedRunOutcome> {
        return recordOutcome(await this.g.UIManager.quickPivot(this.pivotNodes(nodeIds), id))
    }

    pivotCandidates(id: string): RecordedCandidates | null {
        const set = this.g.pivots.candidates(id)
        if (!set) return null
        return {
            fetched: set.fetched,
            deduped: set.deduped,
            suppressed: set.suppressed,
            loading: set.loading,
            error: set.error ? String((set.error as Error).message ?? set.error) : null,
            refused: set.refused ? { ...set.refused } : null,
            rows: set.nodes.map((c) => ({ id: c.id, deduped: c.deduped, state: c.state })),
            edgeRows: set.edges.map((e) => ({ id: e.id, state: e.state })),
            carried: set.carried?.length ?? 0,
        }
    }

    markPivotCandidates(id: string, ids: string[] | 'all'): void {
        if (ids === 'all') {
            this.g.pivots.markAll(id)
            return
        }
        for (const candidateId of ids) this.g.pivots.mark(id, candidateId)
    }

    rejectPivotCandidates(id: string, ids: string[]): void {
        this.g.pivots.reject(id, ids)
    }

    rejectRemainingPivotCandidates(id: string): void {
        this.g.pivots.rejectRemaining(id)
    }

    rejectedPivotIds(id: string): string[] {
        return this.g.pivots.rejectedIds(id)
    }

    discardPivot(id: string): void {
        this.g.pivots.discard(id)
    }

    async ingestPivot(id: string): Promise<RecordedRunOutcome> {
        return recordOutcome(await this.g.pivots.ingest(id))
    }

    configureIngestHook(behavior: IngestHookBehavior): void {
        this.ingestHook = behavior
        this.ingestHookCallCount = 0
        this.seenIngestContexts = []

        const opts = this.g.getOptions() as { callbacks?: InterractionCallbacks }
        const callbacks: InterractionCallbacks = opts.callbacks ?? (opts.callbacks = {})
        callbacks.onBeforeIngest = async (ctx: IngestContext): Promise<IngestDecision> => {
            this.ingestHookCallCount++
            this.seenIngestContexts.push({
                pivotId: ctx.pivotId,
                origin: ctx.origin.map((node) => node.id),
                nodes: ctx.candidates.nodes.map((raw) => String(raw.id)),
                edges: ctx.candidates.edges.map((raw) => String(raw.id ?? `${raw.from}-${raw.to}`)),
                trigger: ctx.trigger,
            })
            if (behavior === 'accept-async') await new Promise((resolve) => setTimeout(resolve, 40))
            if (behavior === 'veto') return false
            if (behavior === 'narrow-first') return { accept: true, nodes: ctx.candidates.nodes.slice(0, 1) }
            if (behavior === 'narrow-none') return { accept: true, nodes: [], edges: [] }
            if (behavior === 'confirm') return await ctx.confirm({ title: 'Ingest?' })
            return true
        }
    }

    ingestHookCalls(): number {
        return this.ingestHookCallCount
    }

    ingestHookContexts(): Array<{ pivotId: string; origin: string[]; nodes: string[]; edges: string[]; trigger: string }> {
        return this.seenIngestContexts.map((ctx) => ({ ...ctx }))
    }

    undoPivot(runId?: string): string | null {
        return this.g.history.undo(runId)[0]?.id ?? null
    }

    redoPivot(): string | null {
        return this.g.history.redo()[0]?.id ?? null
    }

    pivotRunIds(): string[] {
        return this.g.history.entries()
            .filter((entry) => entry.kind === 'pivot')
            .map((entry) => entry.id)
            .reverse()
    }

    /** Every entry, newest first, flattened to what a test can assert on. */
    historyEntries(): RecordedHistoryEntry[] {
        return this.g.history.entries().map((entry) => ({
            id: entry.id,
            kind: entry.kind,
            label: entry.label,
            act: entry.act,
            sealed: entry.sealed,
            persisted: entry.persisted,
            nodes: [...entry.nodeIds],
            edges: [...entry.edgeIds],
            ordinal: entry.ordinal,
        }))
    }

    /** Draw a node the way the Create tool does, so it records a `create` entry. */
    async createNodeAt(x: number, y: number): Promise<string | null> {
        const node = await this.g.editing.requestNodeCreate({ position: { x, y }, origin: 'tool' })
        return node?.id ?? null
    }

    clearHistory(): void {
        this.g.history.clear()
    }

    excludedNodeIds(): string[] {
        return this.g.queryEngine.getExcludedNodeIds()
    }

    includeNode(id: string): void {
        this.g.queryEngine.includeNode(id)
    }

    /** Whether an id is in the model at all — a *hidden* node is still there. */
    hasGraphNode(id: string): boolean {
        return Boolean(this.g.getMutableNode(id))
    }

    edgeBinding(edgeId: string): RecordedEdgeBinding | null {
        const edge = this.g.getMutableEdge(edgeId)
        if (!edge) return null
        const from = this.g.getMutableNode(edge.from.id)
        const to = this.g.getMutableNode(edge.to.id)
        const drawn = document.querySelector(`#edge-${edge.domID} path`)?.getAttribute('d') ?? ''
        const numbers = (drawn.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g) ?? []).map(Number)
        const gap = (node: Node | undefined, x?: number, y?: number): number => {
            if (!node || x === undefined || y === undefined) return Infinity
            return Math.hypot(x - (node.x ?? 0), y - (node.y ?? 0))
        }
        return {
            bound: from === edge.from && to === edge.to,
            counted: Boolean(
                from?.getEdgesOut().includes(edge) && to?.getEdgesIn().includes(edge)
            ),
            fromGap: gap(from, numbers[0], numbers[1]),
            toGap: gap(to, numbers[numbers.length - 2], numbers[numbers.length - 1]),
        }
    }

    updateExistingNode(id: string, data: Record<string, unknown>): void {
        const existing = this.g.getMutableNode(id)
        if (!existing) return
        this.g.updateData([new Node(id, { ...existing.getData(), ...data })])
    }

    updateExistingEdge(edgeId: string, fromId?: string, toId?: string): void {
        const existing = this.g.getMutableEdge(edgeId)
        if (!existing) return
        const from = this.g.getMutableNode(fromId ?? existing.from.id)
        const to = this.g.getMutableNode(toId ?? existing.to.id)
        if (!from || !to) return
        this.g.updateData(undefined, [new EdgeInstance(edgeId, from, to, { label: 'refreshed' })])
    }

    watchUpdateData(spec: UpdateDataSpec): UpdateDataReport {
        const graph = this.g
        const node = (id: string) => {
            const existing = graph.getMutableNode(id)
            if (existing) return existing
            const added = new Node(id, { label: id.toUpperCase() }, {}, id)
            Object.assign(added, { x: 0, y: 220, fx: 0, fy: 220 })
            return added
        }
        const nodes = [
            ...(spec.refresh ?? []).map((id) => new Node(id, { ...graph.getMutableNode(id)?.getData(), label: 'refreshed' })),
            ...(spec.addNodes ?? []).map(node),
        ]
        const fresh = new Map(nodes.map((each) => [each.id, each]))
        const endpoint = (id: string) => graph.getMutableNode(id) ?? fresh.get(id) ?? node(id)
        const edges = (spec.addEdges ?? []).map(([id, from, to]) => new EdgeInstance(id, endpoint(from), endpoint(to)))

        let renders = 0
        const renderer = graph.renderer as unknown as { update: (...args: unknown[]) => void }
        const update = renderer.update.bind(renderer)
        renderer.update = (...args: unknown[]) => {
            renders++
            update(...args)
        }
        const announcements: string[][] = []
        const onBatch = (changes: GraphDataChange[]) => announcements.push(changes.map((change) =>
            `${change.type} ${'edge' in change ? change.edge.id : 'node' in change ? change.node.id : change.note.id}`))
        graph.on('dataBatchChanged', onBatch)
        try {
            graph.updateData(nodes.length ? nodes : undefined, edges.length ? edges : undefined)
        } finally {
            delete (renderer as { update?: unknown }).update
            graph.off('dataBatchChanged', onBatch)
        }
        return {
            renders,
            announcements,
            drawnEdges: edges.filter((edge) => graph.getMutableEdge(edge.id)?.getGraphElement()).length,
        }
    }

    edgeEnds(edgeId: string): { from: string; to: string } | null {
        const edge = this.g.getMutableEdge(edgeId)
        if (!edge) return null
        return { from: edge.from.id, to: edge.to.id }
    }

    nodeDegree(id: string): { out: number; in: number } | null {
        const node = this.g.getMutableNode(id)
        if (!node) return null
        return { out: node.getEdgesOut().length, in: node.getEdgesIn().length }
    }

    nodePlacement(id: string): RecordedPlacement | null {
        const node = this.g.getMutableNode(id)
        if (!node) return null
        return { x: node.x, y: node.y, pinned: node.fx !== undefined && node.fy !== undefined }
    }

    moveNode(id: string, x: number, y: number): void {
        const node = this.g.getMutableNode(id)
        if (!node) return
        node.x = x
        node.y = y
        node.fx = x
        node.fy = y
        this.g.renderer.nextTick()
    }

    redoableEntryIds(): string[] {
        return this.g.history.redoable().map((entry) => entry.id)
    }

    /** Undo the span down through an entry, and report which entries actually reversed. */
    undoThrough(entryId?: string): string[] {
        return this.g.history.undo(entryId).map((entry) => entry.id)
    }

    redoThrough(entryId?: string): string[] {
        return this.g.history.redo(entryId).map((entry) => entry.id)
    }

    /** What a span would do, without doing it — the numbers the menu's footer states. */
    historyPreview(entryId: string, direction: 'undo' | 'redo' = 'undo'): RecordedHistoryPreview {
        const preview = this.g.history.preview(entryId, direction)
        return {
            entries: preview.entries.map((entry) => entry.id),
            skipped: preview.skipped.map((entry) => entry.id),
            canvasOnly: preview.canvasOnly.map((entry) => entry.id),
            nodes: preview.nodes.map((node) => node.id),
            edges: preview.edges.map((edge) => edge.id),
            effect: { ...preview.effect },
        }
    }

    nodeSources(nodeId: string): string[] {
        return this.g.getMutableNode(nodeId)?.getSources() ?? []
    }

    edgeSources(edgeId: string): string[] {
        return this.g.getMutableEdge(edgeId)?.getSources() ?? []
    }

    edgeSourcesEveryWay(edgeId: string): RecordedEdgeSourceReads | null {
        const edge = this.g.getMutableEdge(edgeId)
        if (!edge) return null
        const find = (edges: Edge[]): Edge | undefined => edges.find((e) => e.id === edgeId)
        const clone = find(this.g.getEdges())
        const reads = {
            mutable: edge.getSources(),
            getEdges: clone?.getSources() ?? [],
            fromNode: find(this.g.getEdgesFromNode(edge.from.id))?.getSources() ?? [],
            toNode: find(this.g.getEdgesToNode(edge.to.id))?.getSources() ?? [],
        }
        clone?.vouch('probe', 'probe-run')
        return { ...reads, afterCloneVouch: edge.getSources() }
    }

    removeBySource(source: string): { nodes: string[]; edges: string[] } {
        const removed = this.g.removeBySource(source)
        return {
            nodes: removed.nodes.map((node) => node.id),
            edges: removed.edges.map((edge) => edge.id),
        }
    }

    setNodePotential(nodeId: string, pivotId: string, count: number): void {
        this.g.getMutableNode(nodeId)?.setPotential(pivotId, count)
        // `setPotential` marks the node dirty; the badge appears on the next render, which
        // is what a consumer setting one from a data handler would already be inside.
        this.g.renderer.update()
    }

    /** The total belonging to no pivot — what the `summary` rim badge prefers. */
    setNodeSummaryPotential(nodeId: string, count: number): void {
        this.g.getMutableNode(nodeId)?.setPotential(count)
        this.g.renderer.update()
    }

    /** Switch what the rim draws. The setter dirties every node; this repaints them. */
    setPivotRimBadge(mode: PivotRimBadge): void {
        this.g.pivots.rimBadge = mode
        this.g.renderer.update()
    }

    /** How much of an origin one pivot took: the nodes it will actually be run with. */
    pivotOriginFor(id: string, nodeIds: string[]): string[] {
        return this.g.pivots.originFor(id, this.pivotNodes(nodeIds)).map((node) => String(node.id))
    }

    /** How many pivots apply to one node — what a `summary` badge counts. */
    pivotApplicableCount(nodeId: string): number {
        const node = this.g.getMutableNode(nodeId)
        return node ? this.g.pivots.applicableCount(node) : -1
    }

    nodePotentials(nodeId: string): Array<[string, number]> {
        return [...(this.g.getMutableNode(nodeId)?.getPotentials() ?? [])]
    }

    pointViewAt(x: number, y: number): void {
        this.g.renderer.setViewport({ x, y })
    }

    childCount(nodeId: string): number {
        return this.g.getMutableNode(nodeId)?.children.length ?? -1
    }

    childIds(nodeId: string): string[] {
        return this.g.getMutableNode(nodeId)?.children.map((child) => child.id) ?? []
    }

    nodeContainer(nodeId: string): string | null {
        return this.g.getMutableNode(nodeId)?.parentNode?.id ?? null
    }

    isExpanded(nodeId: string): boolean {
        return this.g.getMutableNode(nodeId)?.expanded === true
    }

    subgraphNodeCount(nodeId: string): number {
        return this.g.getMutableNode(nodeId)?.getSubgraph()?.getNodeCount() ?? -1
    }

    batchSizes(): number[] {
        return [...this.batchLog]
    }

    resetBatchSizes(): void {
        this.batchLog = []
    }

    /**
     * Start counting `dataBatchChanged` announcements on the live graph. Safe to call
     * again after a reload; `loadWithPivots` does it itself.
     */
    watchBatches(): void {
        this.batchLog = []
        if (this.batchListener) this.g.off('dataBatchChanged', this.batchListener)
        this.batchListener = (changes: GraphDataChange[]): void => { this.batchLog.push(changes.length) }
        this.g.on('dataBatchChanged', this.batchListener)
    }

    /** Live nodes for the ids a test names — an empty list is a legitimate empty origin. */
    private pivotNodes(ids: string[]): Node[] {
        return ids
            .map((id) => this.g.getMutableNode(id))
            .filter((node): node is Node => !!node)
    }

    /**
     * Log the call, apply the configured latency and failure, then honour
     * cancellation — so the call log tells served from cancelled from failed.
     */
    private async serveProvider<T>(
        pivot: string,
        call: 'summarize' | 'fetch',
        nodes: Node[],
        narrowing: PivotNarrowing,
        ctx: RenderContext,
        produce: () => T
    ): Promise<T> {
        const entry: PivotCall = {
            pivot,
            call,
            nodes: nodes.map((node) => node.id),
            narrowing: { ...narrowing },
            outcome: 'served',
        }
        this.pivotLog.push(entry)

        if (this.pivotFail) {
            this.pivotFail = false
            entry.outcome = 'failed'
            throw new Error(`${pivot}.${call} failed`)
        }
        const latency = this.pivotSpec.latency ?? 0
        if (latency) await new Promise((resolve) => setTimeout(resolve, latency))
        if (ctx.isStale()) {
            entry.outcome = 'cancelled'
            throw new DOMException(`${pivot}.${call} aborted`, 'AbortError')
        }
        const produced = produce()
        // A fetch after a minting save speaks the source's ids, not the ones it first
        // used — the whole reason canonical-id aliases exist.
        return call === 'fetch' && this.mintedIds.size
            ? this.asSourceSees(produced as PivotResult) as T
            : produced
    }

    /**
     * The write half. Logs what it was handed — which is how "the retry carries
     * exactly the three that failed, as attempt 2" is asserted rather than assumed —
     * then answers the way {@link SaveBehavior} says.
     */
    private async serveSave(payload: PivotSavePayload, ctx: PivotSaveContext): Promise<PivotSaveOutcome> {
        this.saveLog.push({
            pivot: payload.pivotId,
            runId: payload.runId,
            attempt: payload.attempt,
            nodes: payload.nodes.map((node) => node.id),
            children: payload.children.map((node) => node.id),
            edges: payload.edges.map((edge) => edge.id),
            origin: payload.origin.map((node) => node.id),
            vouchedNodes: payload.vouched.nodes.map((node) => node.id),
        })

        const latency = this.pivotSpec.latency ?? 0
        if (latency) await new Promise((resolve) => setTimeout(resolve, latency))
        if (ctx.signal.aborted) throw new DOMException(`${payload.pivotId}.save aborted`, 'AbortError')

        const nodes = [...payload.nodes, ...payload.children]
        if (this.saveBehavior === 'throw') throw new Error(`${payload.pivotId}.save refused`)
        if (this.saveBehavior === 'prompt') {
            const values = await ctx.promptData({
                fields: [{ key: 'relationship', label: 'Relationship', type: 'text', defaultValue: 'related-to' }],
            })
            this.savePrompts.push(values)
            return values ? true : { cancelled: true }
        }
        if (this.saveBehavior === 'half') {
            const kept = nodes.filter((_, i) => i % 2 === 0)
            return {
                savedNodeIds: kept.map((node) => node.id),
                message: `${nodes.length - kept.length} refused`,
            }
        }
        if (this.saveBehavior === 'mint') {
            for (const node of nodes) this.mintedIds.set(node.id, `uuid-${node.id}`)
            return {
                savedNodeIds: nodes.map((node) => node.id),
                savedEdgeIds: payload.edges.map((edge) => edge.id),
                canonicalIds: Object.fromEntries(nodes.map((node) => [node.id, `uuid-${node.id}`])),
            }
        }
        return true
    }

    /**
     * What the fake source would return today: anything it has minted an id for comes
     * back wearing it, which is the case the library's aliases exist to survive.
     */
    private asSourceSees(result: PivotResult): PivotResult {
        if (!this.mintedIds.size) return result
        const out = (id: unknown): string => this.mintedIds.get(String(id)) ?? String(id)
        const node = (raw: RawNode): RawNode => ({
            ...raw,
            id: out(raw.id),
            ...(raw.children ? { children: raw.children.map(node) } : {}),
        })
        return {
            nodes: result.nodes.map(node),
            edges: result.edges.map((raw) => ({ ...raw, from: out(raw.from), to: out(raw.to) })),
        }
    }

    /**
     * A bare-run pivot with nothing to advertise: no `summarize`, so no count, no facets
     * and no cap. Every name carries a searchable word so a filter can be aimed at a
     * subset rather than at one row.
     */
    private bulkPivot(index: number): PivotDefinition {
        const family = ['geo', 'hash', 'whois', 'sandbox'][index % 4]
        const id = `bulk-${String(index).padStart(2, '0')}`
        return {
            id,
            label: `${family} lookup ${index}`,
            fetch: (nodes, narrowing, ctx) => this.serveProvider(id, 'fetch', nodes, narrowing, ctx, () => ({
                nodes: [{ id: `${id}-result`, expanded: false, data: { label: `${id} result` } }],
                edges: nodes.length
                    ? [{ from: String(nodes[0].id), to: `${id}-result`, data: {} }]
                    : [],
            })),
        }
    }

    /** One of the fake providers the pivot specs share. */
    private fakePivot(name: PivotFixtureName): PivotDefinition {
        switch (name) {
            case 'correlation':
                return {
                    id: 'correlation',
                    label: 'Correlations',
                    maxCandidates: 2000,
                    summarize: (nodes, narrowing, ctx) => this.serveProvider(
                        'correlation', 'summarize', nodes, narrowing, ctx,
                        (): PivotSummary => ({
                            total: correlationTotal(narrowing, this.pivotSpec.typeDefault),
                            facets: [
                                {
                                    key: 'type',
                                    label: 'Type',
                                    type: 'multiselect',
                                    // Counted under the rest of the narrowing but not
                                    // under the type picks, so ticking one type does
                                    // not zero the others.
                                    options: correlationTypes(narrowing)
                                        .map((t) => ({ label: t.label, value: t.value, count: t.count })),
                                    ...(this.pivotSpec.typeDefault ? { default: this.pivotSpec.typeDefault } : {}),
                                },
                                { key: 'seen', label: 'First seen', type: 'numberRange' },
                            ],
                        })
                    ),
                    fetch: (nodes, narrowing, ctx) => this.serveProvider(
                        'correlation', 'fetch', nodes, narrowing, ctx,
                        () => this.correlationFragment(narrowing, nodes)
                    ),
                }
            case 'event-objects':
                return {
                    id: 'event-objects',
                    label: 'Objects & attributes',
                    autoIngest: true,
                    appliesTo: (nodes) => nodes.length === 1,
                    fetch: (nodes, narrowing, ctx) => this.serveProvider(
                        'event-objects', 'fetch', nodes, narrowing, ctx,
                        (): PivotResult => ({
                            nodes: [{
                                id: `event-${nodes[0]?.id ?? 'orphan'}`,
                                data: { label: 'Event 5f2a', type: 'event' },
                                children: Array.from({ length: 12 }, (_, i) => ({
                                    id: `object-${i}`,
                                    data: { label: `object ${i}`, type: 'object' },
                                })),
                            }],
                            edges: nodes[0] ? [{ from: nodes[0].id, to: `event-${nodes[0].id}` }] : [],
                        })
                    ),
                }
            case 'oversized':
                return {
                    id: 'oversized',
                    label: 'Everything, everywhere',
                    fetch: (nodes, narrowing, ctx) => this.serveProvider(
                        'oversized', 'fetch', nodes, narrowing, ctx,
                        (): PivotResult => ({
                            nodes: Array.from({ length: 14_203 }, (_, i) => ({ id: `huge-${i}` })),
                            edges: [],
                        })
                    ),
                }
            case 'search-archive':
                return {
                    id: 'search-archive',
                    label: 'Search the archive',
                    origin: 'none',
                    summarize: (nodes, narrowing, ctx) => this.serveProvider(
                        'search-archive', 'summarize', nodes, narrowing, ctx,
                        (): PivotSummary => ({
                            total: 30,
                            facets: [{ key: 'query', label: 'Query', type: 'text' }],
                        })
                    ),
                    fetch: (nodes, narrowing, ctx) => this.serveProvider(
                        'search-archive', 'fetch', nodes, narrowing, ctx,
                        (): PivotResult => ({
                            nodes: Array.from({ length: 30 }, (_, i) => ({
                                id: `hit-${i}`,
                                data: { label: `hit ${i}`, query: String(narrowing.query ?? '') },
                            })),
                            edges: [],
                        })
                    ),
                }
            case 'union-children':
                return {
                    id: 'union-children',
                    label: 'More objects',
                    fetch: (nodes, narrowing, ctx) => this.serveProvider(
                        'union-children', 'fetch', nodes, narrowing, ctx,
                        (): PivotResult => {
                            const union = this.pivotSpec.union ?? { parent: 'event-a', children: [] }
                            const child = (entry: string | { id: string; children: string[] }): RawNode =>
                                typeof entry === 'string'
                                    ? { id: entry, data: { label: entry, from: 'union' } }
                                    : {
                                        id: entry.id,
                                        data: { label: entry.id, from: 'union' },
                                        children: entry.children.map((id) => child(id)),
                                    }
                            return {
                                // The container is already on canvas, so it dedups — and
                                // its children are what the union merges in.
                                nodes: [{
                                    id: union.parent,
                                    data: { label: 'replaced?', from: 'union' },
                                    children: union.children.map((entry) => child(entry)),
                                }],
                                edges: (union.edges ?? []).map(([from, to]) => ({ id: `corr:${from}:${to}`, from, to })),
                            }
                        }
                    ),
                }
            case 'subset-only':
                // The per-node `appliesTo`: it returns the nodes it accepts rather than a
                // verdict on the origin, so a mixed selection keeps it and it is run
                // against its own share. `hub` is deliberately outside the set.
                return {
                    id: 'subset-only',
                    label: 'Only a, b and c',
                    appliesTo: (nodes) => nodes.filter((node) => SUBSET_ACCEPTS.includes(String(node.id))),
                    summarize: (nodes, narrowing, ctx) => this.serveProvider(
                        'subset-only', 'summarize', nodes, narrowing, ctx,
                        (): PivotSummary => ({ total: nodes.length * 10 })
                    ),
                    fetch: (nodes, narrowing, ctx) => this.serveProvider(
                        'subset-only', 'fetch', nodes, narrowing, ctx,
                        (): PivotResult => ({
                            nodes: nodes.map((node) => ({ id: `subset-${node.id}` })),
                            edges: nodes.map((node) => ({ from: String(node.id), to: `subset-${node.id}`, data: {} })),
                        })
                    ),
                }
            case 'enrich-object': {
                // An object enriched through its attributes: which modules are on offer
                // depends on which attributes are ticked, and a text filter narrows them.
                const modulesOf: Record<string, string[]> = {
                    ip: ['dns', 'whois', 'geo'], domain: ['dns', 'whois'], email: ['mx'],
                }
                const pairs = (narrowing: PivotNarrowing): Array<[string, string]> => {
                    const attributes = asList(narrowing.attribute) ?? Object.keys(modulesOf)
                    const modules = asList(narrowing.module)
                    const filter = String(narrowing.filter ?? '')
                    return attributes.flatMap((attribute) => (modulesOf[attribute] ?? [])
                        .filter((module) => module.includes(filter) && (!modules || modules.includes(module)))
                        .map((module): [string, string] => [attribute, module]))
                }
                const offered = (narrowing: PivotNarrowing): string[] => {
                    const attributes = asList(narrowing.attribute) ?? Object.keys(modulesOf)
                    const filter = String(narrowing.filter ?? '')
                    return [...new Set(attributes.flatMap((attribute) => modulesOf[attribute] ?? []))]
                        .filter((module) => module.includes(filter))
                }
                return {
                    id: 'enrich-object',
                    label: 'Enrich',
                    maxCandidates: 2,
                    menuChoices: () => this.pivotSpec.enrichChoices ?? ENRICH_CHOICES,
                    summarize: (nodes, narrowing, ctx) => this.serveProvider(
                        'enrich-object', 'summarize', nodes, narrowing, ctx,
                        (): PivotSummary => ({
                            total: pairs(narrowing).length,
                            facets: [
                                {
                                    key: 'attribute', label: 'Attribute', type: 'multiselect',
                                    options: Object.keys(modulesOf).map((value) => ({ label: value, value })),
                                },
                                {
                                    key: 'module', label: 'Module', type: 'multiselect',
                                    options: offered(narrowing).map((value) => ({ label: value, value })),
                                },
                                { key: 'filter', label: 'Filter modules', type: 'text' },
                            ],
                        })
                    ),
                    fetch: (nodes, narrowing, ctx) => this.serveProvider(
                        'enrich-object', 'fetch', nodes, narrowing, ctx,
                        (): PivotResult => ({
                            nodes: pairs(narrowing).map(([attribute, module]) => ({ id: `enrich-${attribute}-${module}` })),
                            edges: nodes[0]
                                ? pairs(narrowing).map(([attribute, module]) => ({
                                    from: String(nodes[0].id), to: `enrich-${attribute}-${module}`,
                                }))
                                : [],
                        })
                    ),
                }
            }
            case 'unknown-count':
                // A source asked live: it offers facets but cannot say how much is out
                // there. The cap of 1 would refuse its three results if it were judged.
                return {
                    id: 'unknown-count',
                    label: 'Enrich',
                    maxCandidates: 1,
                    summarize: (nodes, narrowing, ctx) => this.serveProvider(
                        'unknown-count', 'summarize', nodes, narrowing, ctx,
                        (): PivotSummary => ({
                            total: null,
                            facets: [{
                                key: 'module',
                                label: 'Module',
                                type: 'multiselect',
                                options: [{ label: 'dns', value: 'dns' }, { label: 'whois', value: 'whois' }],
                            }],
                        })
                    ),
                    fetch: (nodes, narrowing, ctx) => this.serveProvider(
                        'unknown-count', 'fetch', nodes, narrowing, ctx,
                        (): PivotResult => ({
                            nodes: Array.from({ length: 3 }, (_, i) => ({ id: `enriched-${i}` })),
                            edges: nodes[0]
                                ? Array.from({ length: 3 }, (_, i) => ({ from: String(nodes[0].id), to: `enriched-${i}` }))
                                : [],
                        })
                    ),
                }
            case 'known-zero':
                return {
                    id: 'known-zero',
                    label: 'Nothing out there',
                    summarize: (nodes, narrowing, ctx) => this.serveProvider(
                        'known-zero', 'summarize', nodes, narrowing, ctx,
                        (): PivotSummary => ({ total: 0 })
                    ),
                    fetch: (nodes, narrowing, ctx) => this.serveProvider(
                        'known-zero', 'fetch', nodes, narrowing, ctx,
                        (): PivotResult => ({ nodes: [], edges: [] })
                    ),
                }
            case 'blind':
                return {
                    id: 'blind',
                    label: 'No advertised count',
                    maxCandidates: 1,
                    fetch: (nodes, narrowing, ctx) => this.serveProvider(
                        'blind', 'fetch', nodes, narrowing, ctx,
                        (): PivotResult => {
                            const types = this.pivotSpec.blindTypes
                            if (types) return {
                                nodes: types.map((type, i) => ({ id: `blind-${i}`, data: { type } })),
                                edges: nodes[0]
                                    ? types.map((_, i) => ({ from: String(nodes[0].id), to: `blind-${i}` }))
                                    : [],
                            }
                            return {
                                nodes: Array.from({ length: 3 }, (_, i) => ({ id: `blind-${i}` })),
                                // Three nodes and, on request, edges between nodes already on
                                // canvas: the small result a one-click run lands, with the
                                // edge-only rows that count towards its limit like any other.
                                edges: (this.pivotSpec.edgeOnly ?? []).map(([from, to]) => ({
                                    id: `only-${from}-${to}`, from, to, data: { label: 'correlates' },
                                })),
                            }
                        }
                    ),
                }
        }
    }

    /**
     * The CORRELATION fragment, sized by the narrowing so 2,143 → 210 is the same arithmetic
     * in both calls. The first `collide` ids are re-used from the graph, which is what
     * dedup has to skip.
     */
    private correlationFragment(narrowing: PivotNarrowing, origin: Node[]): PivotResult {
        const collide = this.pivotSpec.collide ?? []
        const nodes: RawNode[] = []
        for (const type of chosenTypes(narrowing, this.pivotSpec.typeDefault)) {
            for (let i = 0; i < type.count; i++) {
                const seq = nodes.length
                nodes.push({
                    id: seq < collide.length ? collide[seq] : `${type.value}-${i}`,
                    data: { label: `${type.value} ${i}`, type: type.value, seen: i },
                })
            }
        }
        const edges: RawEdge[] = origin[0]
            ? nodes.map((node) => ({ from: origin[0].id, to: node.id, data: { label: 'correlates' } }))
            : []
        for (const [from, to] of this.pivotSpec.edgeOnly ?? []) {
            edges.push({ id: `only-${from}-${to}`, from, to, data: { label: 'correlates' } })
        }
        return { nodes, edges }
    }

}

/** {@link HarnessApi.autoState}'s return shape. */
export interface AutoState {
    auto: boolean
    skipped: boolean
    /** Node count the last tune actually saw — tells "auto has not looked yet" from "auto looked and left it alone". */
    tunedNodeCount: number
    knobs: PhysicsKnobs
    enabled: boolean
    nodeCount: number
    canvas: { width: number; height: number }
    measured: MeasuredLayout
    zoom: number
    coverage: number
}

declare global {
    interface Window {
        __pivotick: HarnessApi
    }
}

const app = document.getElementById('app')
if (!app) throw new Error('#app container not found')
window.__pivotick = new Harness(app)
