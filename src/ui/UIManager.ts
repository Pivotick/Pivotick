import { Graph } from '../Graph'
import { Node } from  '../Node'
import { Edge } from  '../Edge'
import { GraphNavigation } from './elements/GraphNavigation/GraphNavigation'
import { Layout } from './elements/Layout'
import { Sidebar } from './elements/Sidebar/Sidebar'
import { SlidePanel, type SlidepanelOptions } from './elements/SlidePanel/SlidePanel'
import { Mainheader } from './elements/Mainheader/Mainheader'
import { Modal, type ModalOptions } from './components/Modal'
import { mountToast } from './Notifier'
import type { Notification, NotificationHandle } from './Notifier'
import merge from 'lodash.merge'
import { Tooltip, tooltipMounts } from './elements/Tooltip/Tooltip'
import { ContextMenu } from './elements/ContextMenu/ContextMenu'
import type { DockTab, Editors, ExtraPanel, FeatureToggle, GraphUI, GraphUIMode, LegendGroupOptions, LegendOptions, PropertyEntry, RailModeDefinition, RegisteredDockTab, RegisteredExtraPanel, TableOptions, TopBarAction } from '../interfaces/GraphUI'
import { KeybindingManager } from './KeybindingManager'
import { createInspectModal } from './elements/modals/InspectNodeModal/InspectNodeModal'
import { Note } from '../Note'
import { UIComponent, type UIPhase } from './UIComponent'
import { ModeStore, type RailMode } from './ModeStore'
import { ModeRail } from './elements/ModeRail/ModeRail'
import { ToolPanel } from './elements/ToolPanel/ToolPanel'
import { ViewFlyout } from './elements/ViewFlyout/ViewFlyout'
import { PhysicsFlyout } from './elements/PhysicsFlyout/PhysicsFlyout'
import { SimplifyFlyout } from './elements/SimplifyFlyout/SimplifyFlyout'
import { simplifyOffered } from './railModes'
import { Legend } from './elements/Legend/Legend'
import { EmptyState } from './elements/EmptyState/EmptyState'
import { Dock, type DockConfig } from './elements/Dock/Dock'
import { PivotMode, PIVOT_MODE } from './elements/Pivot/PivotMode'
import { DrawMode } from './elements/DrawMode/DrawMode'
import { PivotTriage } from './elements/Pivot/PivotTriage'
import { Table } from './elements/Table/Table'
import { clearNodeSelection, hideNodes, selectedNodes } from './selectionActions'
import type { PivotickPlugin, PluginContext } from '../interfaces/Plugin'
import type { PivotNarrowing, PivotRunOutcome } from '../interfaces/Pivot'
import { exportTopBarAction } from './elements/Mainheader/ExportAction'


const basicPropertyGetter = (element: Node | Edge): PropertyEntry[] => {
    const properties = []
    properties.push({
        name: 'id',
        value: element.id,
    } as PropertyEntry)
    for (const [key, value] of Object.entries(element.getData())) {
        if (key && value) {
            properties.push({
                name: key,
                value: value,
            } as PropertyEntry)
        }
    }
    return properties
}

const basicStringGetter = (element: Node | Edge, key: string, fallbackStr: string = ''): string => {
    const str = element.getData()?.[key]
    return typeof str === 'string' ? str : fallbackStr
}

// No label resolves to '', which `nodeNameGetter` turns into "Could not resolve title" in the graph's language.
const defaultHeaderMapNodeTitle = (node: Node): string => basicStringGetter(node, 'label')
const defaultHeaderMapNodeSubtitle = (node: Node): string => basicStringGetter(node, 'description')
const defaultHeaderMapEdgeTitle = (edge: Edge): string => basicStringGetter(edge, 'label', '')
const defaultHeaderMapEdgeSubtitle = (edge: Edge): string => basicStringGetter(edge, 'description')

const defaultPropertiesMapNode = (node: Node): PropertyEntry[] => basicPropertyGetter(node)
const defaultPropertiesMapEdge = (edge: Edge): PropertyEntry[] => basicPropertyGetter(edge)

const DEFAULT_HEADERS_MAPS = {
    nodeHeaderMap: {
        title: defaultHeaderMapNodeTitle,
        subtitle: defaultHeaderMapNodeSubtitle,
    },
    edgeHeaderMap: {
        title: defaultHeaderMapEdgeTitle,
        subtitle: defaultHeaderMapEdgeSubtitle,
    },
    render: undefined,
}

export const DEFAULT_UI_OPTIONS: GraphUI = {
    mode: 'viewer',
    mainHeader: DEFAULT_HEADERS_MAPS,
    sidebar: {
        collapsed: 'auto'
    },
    propertiesPanel: {
        nodePropertiesMap: defaultPropertiesMapNode,
        edgePropertiesMap: defaultPropertiesMapEdge,
    },
    neighborsPanel: {
    },
    tooltip: {
        enabled: true,
        allowPinning: true,
        nodePropertiesMap: defaultPropertiesMapNode,
        edgePropertiesMap: defaultPropertiesMapEdge,
        ...DEFAULT_HEADERS_MAPS
    },
    navigation: {
        enabled: true,
    },
    contextMenu: {
        enabled: true,
        menuNode: {
            topbar: [],
            menu: [],
        },
        menuEdge: {
            topbar: [],
            menu: [],
        },
        menuNote: {
            topbar: [],
            menu: [],
        },
        menuSelection: {
            topbar: [],
            menu: [],
        },
        menuCanvas: {
            topbar: [],
            menu: [],
        },
    },
    extraPanels: [],
    filter: {},
    editors: {
        nodeEditor: {
            enabled: true
        }
    },
    topBar: { enabled: true },
    notes: { enabled: true },
    draw: { enabled: false },
    search: { enabled: true },
    history: { enabled: true },
    export: { enabled: false },
    inspector: { enabled: true },
    notifications: { enabled: true },
    viewFlyout: { enabled: true },
    physicsFlyout: { enabled: true },
}

/**
 * The UI features that carry a plain on/off switch — the argument to
 * {@link UIManager.isFeatureEnabled}. Each names an option block of its own whose
 * `enabled` is read; `filter` reaches `UI.filter.enabled`, the rest their own block.
 */
export type UIFeature =
    | 'notes' | 'draw' | 'search' | 'filter' | 'history' | 'export' | 'inspector' | 'notifications'
    | 'sidebar' | 'topBar' | 'propertiesPanel' | 'neighborsPanel'
    | 'viewFlyout' | 'physicsFlyout'

export interface UIElement {
    mount(container?: HTMLElement): void;
    destroy(): void;
    afterMount(): void;
    graphReady(): void;
}

/**
 * A change to the sidebar's extra-panel registry, broadcast to whatever is
 * currently hosting the panels (the sidebar's `ExtraPanelManager`). The host
 * owns the DOM; the registry is the single source of truth for *which* panels
 * exist and in what order.
 */
export type ExtraPanelChange =
    | { type: 'add', panel: RegisteredExtraPanel, index: number }
    | { type: 'remove', id: string }
    /** Re-render one panel, or every panel when `id` is omitted. */
    | { type: 'refresh', id?: string }

/**
 * A change to the dock's tab registry, broadcast to the {@link Dock} when one is
 * mounted. Same division of labour as {@link ExtraPanelChange}: the registry is the
 * single source of truth for which tabs exist and in what order, and the dock owns
 * the strip's DOM.
 *
 * The registry outlives any particular dock — tabs can be registered before the
 * region is built, and survive it being torn down and rebuilt.
 */
export type DockTabChange =
    | { type: 'add', tab: RegisteredDockTab, index: number }
    /** Carries the tab, not just its id: it is already out of the registry by now, and
     *  the dock still owes a departing tab its `onDeactivate`. */
    | { type: 'remove', tab: RegisteredDockTab }
    /** Bring one tab to the front. */
    | { type: 'activate', id: string }
    /** Rebuild one tab's body — how a pane switches between its own internal views. */
    | { type: 'refresh', id: string }
    /** The registry has the new label already; the strip has to catch up. */
    | { type: 'relabel', id: string }

/**
 * A change to the rail-mode registry, broadcast to the {@link ModeRail} and the
 * {@link ToolPanel}. Same division of labour again: the registry says which modes exist
 * and in what order, and the rail owns the buttons.
 *
 * The four built-in modes are never in this registry — they are hardcoded in the rail,
 * and registered modes always render after them.
 */
export type RailModeChange =
    | { type: 'add', mode: RailModeDefinition, index: number }
    /** Carries the definition: it is already out of the registry, and still owed its `onExit`. */
    | { type: 'remove', mode: RailModeDefinition }

/**
 * Declarative catalog of the built-in UI elements. Each entry says which
 * modes it appears in, an optional `enabled` gate, how to construct it, and
 * which layout slot it mounts into. Adding a new built-in element is a single
 * row here.
 *
 * Order matters: `layout` is first because every other slot getter reads from
 * it.
 */
interface UIElementSpec {
    key: string
    modes: GraphUIMode[] | '*'
    enabled?: (options: GraphUI) => boolean
    make: (ui: UIManager) => UIComponent
    slot: (ui: UIManager) => HTMLElement | undefined
}

/**
 * Is a legend wanted at all? Only `false` (or `enabled: false`) says no — with no
 * declaration the legend decides for itself whether the graph's colours warrant
 * one, which it can only judge once the renderer and the data exist.
 */
function legendWanted(legend?: LegendOptions | LegendGroupOptions | boolean): boolean {
    if (legend === false) return false
    if (typeof legend === 'object' && legend.enabled === false) return false
    return true
}

/**
 * Is a data table wanted? `full` mode offers one unless it is explicitly turned off.
 * It gates the bottom dock's *construction* too — no table, no region to build up front —
 * but a dock tab registered later can bring one into being on its own (`ensureDock`), and
 * an emptied registry hands the row back. The mode gate lives in {@link UI_ELEMENTS}.
 */
function tableWanted(table?: TableOptions | boolean): boolean {
    if (table === false) return false
    if (typeof table === 'object' && table.enabled === false) return false
    return true
}

/** The declared table options, normalised — `true` and omitted both mean "defaults". */
function tableOptions(table?: TableOptions | boolean): TableOptions {
    return typeof table === 'object' ? table : {}
}

/**
 * The region's settings, from `UI.dock` — falling back to the copies `UI.table` has
 * carried since the dock was the table's. Those predate the region having tabs and are
 * still honoured; `UI.dock` wins where both are set, and is the only door when the table
 * is switched off, which is exactly the case a plugin's tab creates.
 */
function dockOptions(options: GraphUI): DockConfig {
    const table = tableOptions(options.table)
    const dock = options.dock ?? {}
    return {
        open: dock.open ?? table.open,
        collapsed: dock.collapsed ?? table.collapsed,
        height: dock.height ?? table.height,
    }
}

const UI_ELEMENTS: UIElementSpec[] = [
    {
        key: 'layout', modes: '*',
        make: ui => new Layout(ui), slot: ui => ui.getRootContainer()
    },
    {
        key: 'emptyState', modes: '*',
        enabled: o => o.emptyState !== false && (typeof o.emptyState !== 'object' || o.emptyState.enabled !== false),
        make: ui => new EmptyState(ui), slot: ui => ui.layout?.emptyState
    },
    {
        key: 'navigation', modes: ['viewer', 'full', 'light'],
        enabled: o => !!o.navigation?.enabled,
        make: ui => new GraphNavigation(ui), slot: ui => ui.layout?.graphnavigation
    },
    {
        key: 'tooltip', modes: ['viewer', 'full', 'light'],
        enabled: o => tooltipMounts(o.tooltip?.enabled),
        make: ui => new Tooltip(ui), slot: ui => ui.layout?.canvas
    },
    {
        key: 'contextMenu', modes: ['viewer', 'full', 'light'],
        enabled: o => !!o.contextMenu?.enabled,
        make: ui => new ContextMenu(ui), slot: ui => ui.layout?.canvas
    },
    {
        key: 'modeRail', modes: ['full', 'light'],
        make: ui => new ModeRail(ui), slot: ui => ui.layout?.moderail
    },
    {
        key: 'toolPanel', modes: ['full', 'light'],
        make: ui => new ToolPanel(ui), slot: ui => ui.layout?.toolpanel
    },
    {
        // The flyouts are full/light only; viewer mode is read-only chrome.
        key: 'viewFlyout', modes: ['full', 'light'],
        enabled: o => o.viewFlyout?.enabled !== false,
        make: ui => new ViewFlyout(ui), slot: ui => ui.layout?.flyout
    },
    {
        key: 'physicsFlyout', modes: ['full', 'light'],
        enabled: o => o.physicsFlyout?.enabled !== false,
        make: ui => new PhysicsFlyout(ui), slot: ui => ui.layout?.flyout
    },
    {
        key: 'simplifyFlyout', modes: ['full', 'light'],
        enabled: o => simplifyOffered(o),
        make: ui => new SimplifyFlyout(ui), slot: ui => ui.layout?.flyout
    },
    {
        // Built unless suppressed: with no `UI.legend` the component tries to derive
        // one from `render.nodeTypeAccessor` and renders nothing if that doesn't
        // explain the colours. `setLegend` builds it later if it was suppressed.
        key: 'legend', modes: ['full', 'light'],
        enabled: o => legendWanted(o.legend),
        make: ui => new Legend(ui), slot: ui => ui.layout?.legend
    },
    {
        // `full` only: the dock is a grid row beside the sidebar, and the other modes
        // promise a canvas without that much chrome. It owns its own toggle and shortcut,
        // so nothing else has to exist first — but it must come before the table, whose
        // tabs it has to be there to receive.
        //
        // A dock is *also* built on demand by `addDockTab` when a tab arrives without one
        // (see `ensureDock`), which is the only way a plugin can get in: plugins install
        // after this whole catalogue has run.
        key: 'dock', modes: ['full'],
        enabled: o => tableWanted(o.table),
        make: ui => new Dock(ui, dockOptions(ui.getOptions())), slot: ui => ui.layout?.dock
    },
    {
        // Not an occupant of the dock so much as a contributor to it: the table registers
        // one dock tab per `TableTab` and owns no region of its own, which is why it asks
        // for no slot.
        key: 'table', modes: ['full'],
        enabled: o => tableWanted(o.table),
        make: ui => new Table(ui, tableOptions(ui.getOptions().table), ui.dock),
        slot: () => undefined
    },
    {
        // The Pivot rail mode registers itself, and only while the registry says it should
        // (`UI.pivotMode`) — so it is built here in every mode that has a rail, and may
        // still put no button on it. `viewer` and `static` have no rail at all.
        key: 'pivotMode', modes: ['full', 'light'],
        enabled: o => o.pivotMode !== false,
        make: ui => new PivotMode(ui), slot: () => undefined
    },
    {
        // The Draw rail mode registers itself, and only while `UI.draw` is on. Drawings
        // still show in `viewer` and `static`; only making and editing them needs a rail.
        key: 'drawMode', modes: ['full', 'light'],
        enabled: o => o.draw?.enabled === true,
        make: ui => new DrawMode(ui), slot: () => undefined
    },
    {
        // A contributor to the dock as well, and costing nothing until a pivot is run:
        // it registers one review tab while anything is staged, and none while nothing is.
        // `full` only, because the dock is — a staged set in another mode stays reachable
        // through `graph.pivots` and simply has no pane.
        key: 'pivotTriage', modes: ['full'],
        make: ui => new PivotTriage(ui), slot: () => undefined
    },
    {
        key: 'mainHeader', modes: ['full', 'light'],
        enabled: o => o.topBar?.enabled !== false,
        make: ui => new Mainheader(ui), slot: ui => ui.layout?.mainheader
    },
    {
        key: 'sidebar', modes: ['full'],
        enabled: o => o.sidebar?.enabled !== false,
        make: ui => new Sidebar(ui), slot: ui => ui.layout?.sidebar
    },
]

/**
 * Responsible for creating UI elements and registering interactions
 * based on the selected mode.
 *
 * Elements are declared once in {@link UI_ELEMENTS} and driven through their
 * lifecycle phases (afterMount / graphReady / destroy) by {@link emitPhase}.
 * Plugins hook the same phases via {@link installPlugin} / {@link onPhase}.
 */
export class UIManager {
    public graph: Graph
    protected container: HTMLElement
    private options: GraphUI

    public keyManager: KeybindingManager

    /**
     * Mode-rail state (Select / Create pointer-modes + the View / Physics
     * flyouts). The rail, contextual panels, both flyouts and the canvas cursor
     * subscribe to it. Lives on
     * the manager (not per-component) so it survives element rebuilds and is
     * reachable from the interaction layer via `graph.UIManager.modeStore`.
     */
    public readonly modeStore: ModeStore = new ModeStore()

    /** Lifecycle-managed elements, in registration order. */
    private elements: UIComponent[] = []
    private byKey = new Map<string, UIComponent>()
    /** Phase callbacks contributed by plugins / cross-cutting hooks. */
    private phaseHandlers: Record<UIPhase, Array<() => void>> = { afterMount: [], graphReady: [], destroy: [] }
    private emittedPhases = new Set<UIPhase>()
    /** UIManager-level teardown (global keybindings, container listeners). */
    private uiDisposables: Array<() => void> = []
    /**
     * Sidebar extra panels, in display order. Lives here rather than on the
     * sidebar so registration works in any mode and at any point in the graph's
     * life — including before the sidebar is built, or in a mode that has none.
     */
    private panels: RegisteredExtraPanel[] = []
    /** Monotonic counter behind auto-generated panel ids (never reset, so stale disposers can't collide). */
    private panelSeq = 0
    /** Hosts subscribed to registry changes (the sidebar's panel manager). */
    private panelSubscribers: Array<(change: ExtraPanelChange) => void> = []
    /**
     * Dock tabs, in display order. Here rather than on the dock for the same reason the
     * panels are here rather than on the sidebar — and for one more: a tab may be the
     * *reason* the region gets built, so the registry has to exist before the dock does.
     */
    private dockTabs: RegisteredDockTab[] = []
    /** Monotonic counter behind auto-generated tab ids (never reset, so stale disposers can't collide). */
    private dockTabSeq = 0
    /** Top-bar pills added at runtime, after the ones `UI.topBar.actions` declares. */
    private topBarActions: TopBarAction[] = []
    /** The library's own top-bar pills, after the host's: the Export button, when enabled. */
    private builtInTopBarActions?: TopBarAction[]
    /** The mounted dock, subscribed to registry changes. At most one. */
    private dockTabSubscribers: Array<(change: DockTabChange) => void> = []
    /**
     * Registered rail modes, in display order. Here rather than on the rail for the same
     * reason as the others: registration must work before the rail is built, and in modes
     * that have no rail at all.
     */
    private railModes: RailModeDefinition[] = []
    /** The mounted rail and tool panel, subscribed to registry changes. */
    private railModeSubscribers: Array<(change: RailModeChange) => void> = []
    /** Flyout panels mounted on a registered mode's behalf, so they go when it does. */
    private railModeFlyouts = new Map<string, UIComponent>()
    /** The mode at the previous store emit, so onEnter / onExit fire only on real changes. */
    private lastRailMode: RailMode = 'select'
    /** Unsubscribes the enter/exit dispatcher; created lazily with the first registration. */
    private railModeWatcher?: () => void
    /** True after `destroy()`; late registrations are refused until `setup()` reruns. */
    private destroyed = false
    /** Names of installed plugins, for de-duplication. Reset on `destroy()`. */
    private installedPlugins = new Set<string>()

    constructor(graph: Graph, container: HTMLElement, options: GraphUI) {
        this.graph = graph
        this.container = container
        this.options = merge({}, DEFAULT_UI_OPTIONS, options)

        this.keyManager = new KeybindingManager(this.container)

        this.setup()
    }

    /* ---------- typed accessors (public API, backed by the registry) ---------- */

    public get layout(): Layout | undefined { return this.byKey.get('layout') as Layout | undefined }
    public get sidebar(): Sidebar | undefined { return this.byKey.get('sidebar') as Sidebar | undefined }
    public get mainHeader(): Mainheader | undefined { return this.byKey.get('mainHeader') as Mainheader | undefined }
    public get graphNavigation(): GraphNavigation | undefined { return this.byKey.get('navigation') as GraphNavigation | undefined }
    public get modeRail(): ModeRail | undefined { return this.byKey.get('modeRail') as ModeRail | undefined }
    public get toolPanel(): ToolPanel | undefined { return this.byKey.get('toolPanel') as ToolPanel | undefined }
    public get viewFlyout(): ViewFlyout | undefined { return this.byKey.get('viewFlyout') as ViewFlyout | undefined }
    public get physicsFlyout(): PhysicsFlyout | undefined { return this.byKey.get('physicsFlyout') as PhysicsFlyout | undefined }
    public get simplifyFlyout(): SimplifyFlyout | undefined { return this.byKey.get('simplifyFlyout') as SimplifyFlyout | undefined }
    public get legend(): Legend | undefined { return this.byKey.get('legend') as Legend | undefined }
    public get emptyState(): EmptyState | undefined { return this.byKey.get('emptyState') as EmptyState | undefined }
    public get dock(): Dock | undefined { return this.byKey.get('dock') as Dock | undefined }
    public get table(): Table | undefined { return this.byKey.get('table') as Table | undefined }
    public get tooltip(): Tooltip | undefined { return this.byKey.get('tooltip') as Tooltip | undefined }
    public get contextMenu(): ContextMenu | undefined { return this.byKey.get('contextMenu') as ContextMenu | undefined }
    public get pivotMode(): PivotMode | undefined { return this.byKey.get('pivotMode') as PivotMode | undefined }
    public get pivotTriage(): PivotTriage | undefined { return this.byKey.get('pivotTriage') as PivotTriage | undefined }

    /**
     * Enter Pivot mode with `nodes` as its origin — the route a rim badge and a context
     * menu entry both take. Selecting the nodes is deliberate, not a side effect: the
     * origin *is* the selection while the mode is active, and a badge click otherwise
     * consumes the click that would have made it.
     *
     * `pivotId` scopes the arrival: that pivot's entry is brought into view and marked,
     * so a badge for one pivot does not land the analyst on a list of five. `narrowing`
     * is set on that entry and asked about, so a capped run opens on its own question.
     *
     * A no-op where the mode does not exist — `UI.pivotMode: false`, no pivot registered,
     * or a UI mode with no rail.
     */
    public openPivotMode(nodes: Node[] = [], pivotId?: string, narrowing?: PivotNarrowing): void {
        if (!this.modeStore.hasMode(PIVOT_MODE)) return
        const interaction = this.graph.renderer.getGraphInteraction()
        if (nodes.length) {
            interaction.selectNodes(nodes.map(node => ({ node, element: node.getGraphElement() as SVGGElement })))
        }
        this.modeStore.setMode(PIVOT_MODE)
        this.modeStore.setPanelOpen(PIVOT_MODE, true)
        if (pivotId) this.pivotMode?.focus(pivotId, narrowing)
    }

    /**
     * Run one pivot on the spot, with no panel and nothing to fill in — the gesture
     * behind a context-menu pivot row, and behind a rim badge with only one pivot to
     * offer. The selection is left alone: this is a question about `nodes`, not a move
     * to somewhere the analyst can then work.
     *
     * `narrowing` is `{}` unless a menu choice names one. Where the results go is the
     * pivot's `autoIngest` if it declared one and otherwise their size — `pivots.quickIngestLimit` new candidates
     * or fewer land on the canvas, more than that opens triage.
     *
     * Nothing opens on the way: the run only comes forward if it turns out to need
     * triage. The one answer that has to move the analyst is a refusal made *before* the
     * fetch — nothing was staged, so there is no pane to carry the number, and lifting a
     * cap means narrowing. Then the panel opens on that pivot, where the count and the
     * narrowing both live. A failure has nothing to decide, only something to retry, and
     * says so from the notifier.
     */
    public async quickPivot(nodes: Node[], pivotId: string, narrowing: PivotNarrowing = {}): Promise<PivotRunOutcome> {
        const pivots = this.graph.pivots
        const outcome = await pivots.run(pivotId, nodes, narrowing, { autoIngestUpTo: pivots.quickIngestLimit })
        const capped = outcome.status === 'refused' && outcome.refusal?.kind === 'cap'
        if (capped && !pivots.candidates(pivotId)) this.openPivotMode(nodes, pivotId, narrowing)
        return outcome
    }

    public getRootContainer(): HTMLElement {
        return this.container
    }

    private setup() {
        this.destroy()
        this.destroyed = false

        if (this.options.theme) {
            this.container.setAttribute('data-theme', this.options.theme.toString())
        }

        this.resolveMode()
        // `UI.extraPanels` is sugar for addPanel(): seeding before build() means
        // the sidebar finds them already registered when it mounts.
        for (const panel of this.options.extraPanels ?? []) this.addPanel(panel)
        this.build()
        this.emitPhase('afterMount')
        this.setupGlobalInteractions()
    }

    /** Downgrade / adjust the mode when the container can't fit the chosen UI. */
    private resolveMode() {
        const validModes: GraphUIMode[] = ['viewer', 'full', 'light', 'static']
        if (!validModes.includes(this.options.mode)) {
            console.warn(`Unknown mode: ${this.options.mode}. Defaulting to 'viewer'.`)
            this.options.mode = 'viewer'
        }

        if (this.options.mode === 'light' && !this.hasEnoughSpaceForLightMode()) {
            console.warn('Not enough space for light mode UI. Switching to viewer mode.')
            this.options.mode = 'viewer'
        }

        if (
            this.options.mode === 'full' &&
            this.options?.sidebar?.collapsed === 'auto' &&
            !this.hasEnoughSpaceForFullMode()
        ) {
            console.debug('Not enough space for full mode UI. Collapsing sidebar')
            this.options.sidebar.collapsed = true
        }
    }

    /** Construct + mount every element declared for the current mode. */
    private build() {
        const mode = this.options.mode
        for (const spec of UI_ELEMENTS) {
            if (spec.modes !== '*' && !spec.modes.includes(mode)) continue
            if (spec.enabled && !spec.enabled(this.options)) continue
            this.register(spec)
        }
    }

    private register(spec: UIElementSpec) {
        const element = spec.make(this)
        this.byKey.set(spec.key, element)
        this.elements.push(element)
        element.mount(spec.slot(this))
    }

    private hasEnoughSpaceForFullMode(): boolean {
        const bcr = this.container.getBoundingClientRect()
        return bcr.width > 1200 && bcr.height > 800
    }

    private hasEnoughSpaceForLightMode(): boolean {
        const bcr = this.container.getBoundingClientRect()
        return bcr.width > 600 && bcr.height > 600
    }

    /* ---------- lifecycle phases ---------- */

    /**
     * Broadcast a lifecycle phase to every element (in registration order,
     * reversed for `destroy`) and every phase hook.
     */
    private emitPhase(phase: UIPhase) {
        // Each non-destroy phase fires once; late subscribers catch up via emittedPhases in onPhase()/addElement().
        if (phase !== 'destroy' && this.emittedPhases.has(phase)) return
        this.emittedPhases.add(phase)
        if (phase === 'destroy') {
            for (const callback of [...this.phaseHandlers.destroy].reverse()) callback()
            for (const element of [...this.elements].reverse()) element.destroy()
        } else {
            // Snapshot: a reentrant addElement/onPhase during the broadcast is
            // caught up by emittedPhases; the copy stops the live loop firing it again.
            for (const element of [...this.elements]) element[phase]()
            for (const callback of [...this.phaseHandlers[phase]]) callback()
        }
    }

    /**
     * Subscribe to a lifecycle phase. If the phase has already fired (a late
     * registration, e.g. a plugin installed after the graph is live), the
     * callback runs immediately to catch up. Returns an unsubscribe function.
     */
    public onPhase(phase: UIPhase, callback: () => void): () => void {
        if (this.destroyed) {
            console.warn('Cannot register a phase handler after the UI is destroyed.')
            return () => {}
        }
        this.phaseHandlers[phase].push(callback)
        if (phase !== 'destroy' && this.emittedPhases.has(phase)) callback()
        return () => {
            this.phaseHandlers[phase] = this.phaseHandlers[phase].filter(h => h !== callback)
        }
    }

    /** Give the graph the keyboard, as a click on it would, so its shortcuts answer. */
    focus(): void {
        this.container.focus({ preventScroll: true })
    }

    private setupGlobalInteractions() {
        const onKeydown = (event: KeyboardEvent) => this.keyManager.handleKeyPress(event)
        this.container.addEventListener('keydown', onKeydown)
        this.uiDisposables.push(() => this.container.removeEventListener('keydown', onKeydown))
        this.container.setAttribute('tabindex', '0') // make it focusable

        // Del hides rather than deletes: a hide costs nothing to undo.
        this.uiDisposables.push(this.keyManager.register({
            key: 'Delete',
            description: 'Hide the selected nodes',
            callback: () => {
                const nodes = selectedNodes(this)
                if (!nodes.length) return
                hideNodes(this, nodes)
                clearNodeSelection(this)
            },
        }))

        // Every other shortcut below belongs to a feature that can be switched off, and a
        // shortcut is an affordance like any other: an unregistered key does nothing
        // rather than reaching past a removed button.
        if (this.isFeatureEnabled('inspector')) {
            this.uiDisposables.push(this.keyManager.register({
                key: 'i',
                callback: () => {
                    const node = this.graph.renderer.getNodeClosestToCursor(100)
                    if (node && !node.isGroup) createInspectModal(node, this)
                }
            }))
        }
        if (this.isEditorEnabled('nodeEditor') || this.isFeatureEnabled('notes')) {
            this.uiDisposables.push(this.keyManager.register({
                key: 'Shift+E',
                callback: () => {
                    const element = this.graph.renderer.getClosestElementToCursor(100)
                    if (!element) return

                    if (element instanceof Node) {
                        if (!this.isEditorEnabled('nodeEditor') || element.isGroup) return
                        this.graph.renderer.getGraphInteraction().selectNode(element.getGraphElement(), element)
                        requestAnimationFrame(() => {
                            this.graph.editing.openNodeSession(element)
                        })
                    } else if (element instanceof Note) {
                        if (!this.isFeatureEnabled('notes')) return
                        this.graph.renderer.enterNoteEditMode(element)
                    }
                }
            }))
        }
        if (this.isFeatureEnabled('notes')) {
            this.uiDisposables.push(this.keyManager.register({
                key: 'n',
                callback: () => {
                    const renderer = this.graph.renderer
                    const pointerEvent = this.graph.renderer.getGraphInteraction().getLastPointerEvent()
                    if (!pointerEvent) return

                    const { x, y } = renderer.screenToGraphCoordinates(
                        pointerEvent.clientX,
                        pointerEvent.clientY
                    )
                    const note: Note = new Note({
                        content: this.graph.i18n.t('note.defaultContent'),
                        x,
                        y
                    })
                    this.graph.noteManager.addNote(note)
                }
            }))
        }
    }

    /* ---------- plugins ---------- */

    /**
     * Whether a plugin of that name is already installed. Lets a mode's default
     * plugins stand aside for a consumer's own configured copy.
     */
    public hasPlugin(name: string): boolean {
        return this.installedPlugins.has(name)
    }

    /**
     * Install a plugin, handing it a {@link PluginContext} to register UI
     * elements, keybindings and lifecycle hooks. Called for each entry in
     * `GraphOptions.plugins` and by {@link Graph.use}.
     */
    public installPlugin(plugin: PivotickPlugin) {
        if (this.destroyed) {
            console.warn(`Cannot install plugin "${plugin.name}" after the UI is destroyed.`)
            return
        }
        if (this.installedPlugins.has(plugin.name)) {
            console.warn(`Plugin "${plugin.name}" is already installed; skipping the duplicate.`)
            return
        }
        this.installedPlugins.add(plugin.name)

        const ctx: PluginContext = {
            graph: this.graph,
            ui: this,
            // Live view, not an install-time snapshot: the layout is rebuilt on
            // setup() and its slots vary by mode, so read it on access.
            get layout() { return this.ui.layout },
            keyManager: this.keyManager,
            i18n: this.graph.i18n,
            addElement: (element, slot) => this.addElement(element, slot),
            addPanel: (panel) => this.addPanel(panel),
            removePanel: (id) => this.removePanel(id),
            refreshPanel: (id) => this.refreshPanel(id),
            addDockTab: (tab) => this.addDockTab(tab),
            removeDockTab: (id) => this.removeDockTab(id),
            refreshDockTab: (id) => this.refreshDockTab(id),
            setDockTabLabel: (id, label) => this.setDockTabLabel(id, label),
            addRailMode: (mode) => this.addRailMode(mode),
            removeRailMode: (id) => this.removeRailMode(id),
            addTopBarAction: (action) => this.addTopBarAction(action),
            removeTopBarAction: (id) => this.removeTopBarAction(id),
            addPivot: (definition) => this.graph.pivots.register(definition),
            onPhase: (phase, callback) => this.onPhase(phase, callback),
            addKeybinding: (binding) => { this.uiDisposables.push(this.keyManager.register(binding)) },
        }
        plugin.install(ctx)
    }

    /**
     * Add a UI element into the lifecycle after the initial build (e.g. from a
     * plugin). The element is mounted, then caught up to whatever phase the UI
     * has already reached.
     */
    public addElement(element: UIComponent, slot?: HTMLElement) {
        if (this.destroyed) {
            console.warn('Cannot add a UI element after the UI is destroyed.')
            return
        }
        this.elements.push(element)
        element.mount(slot)
        if (this.emittedPhases.has('afterMount')) element.afterMount()
        if (this.emittedPhases.has('graphReady')) element.graphReady()
    }

    /* ---------- canvas legend ---------- */

    /**
     * Replace `UI.legend` at runtime. The element is built on first need, so a graph
     * that started without a legend can be given one; an `undefined` config empties
     * the legend and drops its filter.
     */
    public setLegend(config?: LegendOptions | LegendGroupOptions | boolean) {
        if (this.destroyed) {
            console.warn('Cannot set the legend after the UI is destroyed.')
            return
        }
        this.options.legend = config

        const existing = this.legend
        if (existing) {
            existing.refresh()
            return
        }
        // Nothing to build: the legend is suppressed, or this mode has no slot for it.
        if (!legendWanted(config) || !this.layout?.legend) return

        const legend = new Legend(this)
        this.byKey.set('legend', legend)
        this.addElement(legend, this.layout.legend)
    }

    /* ---------- sidebar extra panels ---------- */

    /**
     * Register a sidebar panel at any point in the graph's life — before or
     * after `graphReady`, and from a plugin's `install`. A panel added late
     * mounts immediately and is rendered against the current selection.
     *
     * Registration succeeds in every mode; the panel is only *shown* in the
     * modes that have a sidebar (`full`), and mounts as soon as one exists.
     *
     * @param panel - The panel. `id` is auto-generated when omitted.
     * @returns A disposer that removes the panel. Calling it twice is a no-op.
     */
    public addPanel(panel: ExtraPanel): () => void {
        if (this.destroyed) {
            console.warn('Cannot add a sidebar panel after the UI is destroyed.')
            return () => {}
        }
        const id = panel.id ?? `pvt-panel-${++this.panelSeq}`
        if (this.panels.some(p => p.id === id)) {
            console.warn(`A sidebar panel with id "${id}" is already registered; skipping the duplicate.`)
            return () => {}
        }

        const registered: RegisteredExtraPanel = { ...panel, id }
        const index = this.panelInsertIndex(registered.order ?? 0)
        this.panels.splice(index, 0, registered)
        this.emitPanelChange({ type: 'add', panel: registered, index })

        let disposed = false
        return () => {
            if (disposed) return
            disposed = true
            this.removePanel(id)
        }
    }

    /** Remove a registered panel by id: its DOM goes and it stops re-rendering. */
    public removePanel(id: string): void {
        const index = this.panels.findIndex(p => p.id === id)
        if (index === -1) {
            // Silent after teardown: a disposer held across destroy() is a no-op, not a mistake.
            if (!this.destroyed) console.warn(`No sidebar panel with id "${id}" to remove.`)
            return
        }
        this.panels.splice(index, 1)
        this.emitPanelChange({ type: 'remove', id })
    }

    /**
     * Re-resolve a panel's `title` and `render` against the current selection —
     * for when the panel's *own* data changed rather than the selection. Omit
     * `id` to refresh every panel. Refreshes a `reactive: false` panel too.
     */
    public refreshPanel(id?: string): void {
        if (id !== undefined && !this.panels.some(p => p.id === id)) {
            console.warn(`No sidebar panel with id "${id}" to refresh.`)
            return
        }
        this.emitPanelChange({ type: 'refresh', id })
    }

    /** The registered panels, in display order (a copy — mutate through addPanel / removePanel). */
    public getPanels(): ReadonlyArray<RegisteredExtraPanel> {
        return [...this.panels]
    }

    /**
     * Subscribe to registry changes. Used by the sidebar's panel host to keep
     * its DOM in step; returns an unsubscribe function.
     */
    public onPanelsChanged(callback: (change: ExtraPanelChange) => void): () => void {
        this.panelSubscribers.push(callback)
        return () => {
            this.panelSubscribers = this.panelSubscribers.filter(s => s !== callback)
        }
    }

    /** First index whose `order` sorts after `order` — so equal orders keep registration order. */
    private panelInsertIndex(order: number): number {
        const index = this.panels.findIndex(p => (p.order ?? 0) > order)
        return index === -1 ? this.panels.length : index
    }

    private emitPanelChange(change: ExtraPanelChange): void {
        // Snapshot: a subscriber that registers/removes a panel while reacting
        // shouldn't mutate the list being iterated.
        for (const subscriber of [...this.panelSubscribers]) subscriber(change)
    }

    /* ---------- dock tabs ---------- */

    /**
     * Register a pane in the bottom dock, at any point in the graph's life — before or
     * after `graphReady`, and from a plugin's `install`.
     *
     * **The first tab brings the region with it.** Plugins install after the UI is
     * built (`Graph` constructs the UIManager before it runs `options.plugins`), so a
     * tab always arrives too late for the dock's `UI_ELEMENTS` gate to have said yes on
     * its behalf. Rather than make every consumer turn the dock on separately,
     * registering a tab builds it — the same on-first-need construction
     * {@link setLegend} uses.
     *
     * Registration succeeds in every mode; the tab is only *shown* in the modes that
     * have a dock (`full`).
     *
     * @param tab - The tab. `id` is auto-generated when omitted.
     * @returns A disposer that removes the tab. Calling it twice is a no-op.
     */
    public addDockTab(tab: DockTab): () => void {
        if (this.destroyed) {
            console.warn('Cannot add a dock tab after the UI is destroyed.')
            return () => {}
        }
        const id = tab.id ?? `pvt-dock-tab-${++this.dockTabSeq}`
        if (this.dockTabs.some(t => t.id === id)) {
            console.warn(`A dock tab with id "${id}" is already registered; skipping the duplicate.`)
            return () => {}
        }

        const registered: RegisteredDockTab = { ...tab, id }
        const index = this.dockTabInsertIndex(registered.order ?? 0)
        this.dockTabs.splice(index, 0, registered)
        this.emitDockTabChange({ type: 'add', tab: registered, index })
        // After the broadcast: a dock that already exists has taken the tab, and one that
        // doesn't gets built holding it. Either way the registry is the truth first.
        this.ensureDock()

        let disposed = false
        return () => {
            if (disposed) return
            disposed = true
            this.removeDockTab(id)
        }
    }

    /** Remove a registered dock tab by id: its DOM goes, and the strip closes over it. */
    public removeDockTab(id: string): void {
        const index = this.dockTabs.findIndex(t => t.id === id)
        if (index === -1) {
            // Silent after teardown: a disposer held across destroy() is a no-op, not a mistake.
            if (!this.destroyed) console.warn(`No dock tab with id "${id}" to remove.`)
            return
        }
        const [removed] = this.dockTabs.splice(index, 1)
        this.emitDockTabChange({ type: 'remove', tab: removed })
    }

    /** Bring a registered tab to the front, unfolding the dock if it is folded. */
    public activateDockTab(id: string): void {
        if (!this.dockTabs.some(t => t.id === id)) {
            console.warn(`No dock tab with id "${id}" to activate.`)
            return
        }
        this.emitDockTabChange({ type: 'activate', id })
    }

    /**
     * Rebuild a registered tab's body by calling its `render` again. A pane with its own
     * internal views uses this to switch between them — see {@link DockTabHandle.refresh}.
     */
    public refreshDockTab(id: string): void {
        if (!this.dockTabs.some(t => t.id === id)) {
            if (!this.destroyed) console.warn(`No dock tab with id "${id}" to refresh.`)
            return
        }
        this.emitDockTabChange({ type: 'refresh', id })
    }

    /**
     * Rename a registered tab. Only the strip's button changes: the pane keeps its
     * body, its scroll position and whether it is on show — which is the whole point,
     * since re-registering the tab to change a word would throw all three away.
     *
     * A live count in the label is what this is for (`Correlations (198)`).
     */
    public setDockTabLabel(id: string, label: string): void {
        const tab = this.dockTabs.find(t => t.id === id)
        if (!tab) {
            if (!this.destroyed) console.warn(`No dock tab with id "${id}" to relabel.`)
            return
        }
        if (tab.label === label) return
        tab.label = label
        this.emitDockTabChange({ type: 'relabel', id })
    }

    /* ---------- top-bar actions ---------- */

    /**
     * Add a pill to the top bar, after those `UI.topBar.actions` declares at the same
     * placement. Registration succeeds in every mode; the pill is only drawn where there
     * is a top bar (`full` and `light`, unless `UI.topBar.enabled` is `false`).
     *
     * @returns A disposer that removes the pill. Calling it twice is a no-op.
     */
    public addTopBarAction(action: TopBarAction): () => void {
        if (this.destroyed) {
            console.warn('Cannot add a top-bar action after the UI is destroyed.')
            return () => {}
        }
        if (this.getTopBarActions().some(a => a.id === action.id)) {
            console.warn(`A top-bar action with id "${action.id}" is already registered; skipping the duplicate.`)
            return () => {}
        }
        this.topBarActions.push(action)
        this.refreshTopBar()

        let disposed = false
        return () => {
            if (disposed) return
            disposed = true
            this.removeTopBarAction(action.id)
        }
    }

    /** Remove a top-bar action added with {@link addTopBarAction}, by id. */
    public removeTopBarAction(id: string): void {
        const index = this.topBarActions.findIndex(a => a.id === id)
        if (index === -1) {
            if (!this.destroyed) console.warn(`No top-bar action with id "${id}" to remove.`)
            return
        }
        this.topBarActions.splice(index, 1)
        this.refreshTopBar()
    }

    /** Re-read the text, title, visibility, enabled state and menu of every top-bar action. */
    public refreshTopBar(): void {
        this.mainHeader?.refreshActions()
    }

    /**
     * Every top-bar action, declared then added, in order (a copy). The library's own come
     * last, so the Export button sits beside undo and redo, whatever the host adds.
     */
    public getTopBarActions(): TopBarAction[] {
        const declared = this.options.topBar?.actions
        this.builtInTopBarActions ??= this.isFeatureEnabled('export') ? [exportTopBarAction(this.graph)] : []
        return [
            ...(typeof declared === 'function' ? declared() : declared ?? []),
            ...this.topBarActions,
            ...this.builtInTopBarActions,
        ]
    }

    /** The registered tabs, in display order (a copy — mutate through addDockTab / removeDockTab). */
    public getDockTabs(): ReadonlyArray<RegisteredDockTab> {
        return [...this.dockTabs]
    }

    /**
     * Subscribe to registry changes. Used by the dock to keep its strip in step;
     * returns an unsubscribe function.
     */
    public onDockTabsChanged(callback: (change: DockTabChange) => void): () => void {
        this.dockTabSubscribers.push(callback)
        return () => {
            this.dockTabSubscribers = this.dockTabSubscribers.filter(s => s !== callback)
        }
    }

    /** First index whose `order` sorts after `order` — so equal orders keep registration order. */
    private dockTabInsertIndex(order: number): number {
        const index = this.dockTabs.findIndex(t => (t.order ?? 0) > order)
        return index === -1 ? this.dockTabs.length : index
    }

    private emitDockTabChange(change: DockTabChange): void {
        for (const subscriber of [...this.dockTabSubscribers]) subscriber(change)
    }

    /**
     * Build the dock if tabs want one and this mode has a slot for it. A no-op once it
     * exists, so it is safe to call on every registration.
     */
    private ensureDock(): void {
        if (this.dock || !this.dockTabs.length || !this.layout?.dock) return
        const dock = new Dock(this, dockOptions(this.options))
        this.byKey.set('dock', dock)
        this.addElement(dock, this.layout.dock)
    }

    /* ---------- rail modes ---------- */

    /**
     * Register a mode on the mode rail — the door an integrator's own Explore or Enrich
     * mode comes through, and the same one `ctx.addRailMode()` opens for a plugin.
     *
     * Registered modes render below a divider, after the four built-in modes, ordered by
     * `order`. Registration succeeds in every UI mode; the button is only *drawn* where
     * there is a rail (`full` and `light`).
     *
     * @param mode - The mode. See {@link RailModeDefinition}.
     * @returns A disposer that removes the mode. Calling it twice is a no-op.
     */
    public addRailMode(mode: RailModeDefinition): () => void {
        if (this.destroyed) {
            console.warn(`Cannot add the rail mode "${mode.id}" after the UI is destroyed.`)
            return () => {}
        }
        if (!mode.id) {
            console.warn('Pivotick: a rail mode needs an id; skipping it.')
            return () => {}
        }
        if (this.modeStore.hasMode(mode.id)) {
            console.warn(`A rail mode with id "${mode.id}" already exists; skipping the duplicate.`)
            return () => {}
        }
        const kind = mode.kind ?? 'pointer'
        if (kind === 'flyout' && !mode.flyout) {
            console.warn(`Rail mode "${mode.id}" is a flyout mode but declares no \`flyout\` factory; skipping it.`)
            return () => {}
        }

        const index = this.railModeInsertIndex(mode.order ?? 0)
        this.railModes.splice(index, 0, mode)
        this.modeStore.registerMode(mode.id, kind, mode.defaultTool ?? null, mode.panelOpen ?? true)
        this.watchRailModes()
        this.mountRailModeFlyout(mode)
        this.emitRailModeChange({ type: 'add', mode, index })

        let disposed = false
        return () => {
            if (disposed) return
            disposed = true
            this.removeRailMode(mode.id)
        }
    }

    /**
     * Remove a registered rail mode: its button goes, and its flyout panel with it.
     *
     * Removing the *active* mode sees it out with its `onExit` and falls back to Select,
     * which is built in and therefore always available.
     */
    public removeRailMode(id: string): void {
        const index = this.railModes.findIndex(m => m.id === id)
        if (index === -1) {
            // Silent after teardown: a disposer held across destroy() is a no-op, not a mistake.
            if (!this.destroyed) console.warn(`No rail mode with id "${id}" to remove.`)
            return
        }
        const [removed] = this.railModes.splice(index, 1)

        if (this.modeStore.getMode() === id) {
            removed.onExit?.()
            // Set before switching so the watcher does not fire onExit a second time.
            this.lastRailMode = 'select'
            this.modeStore.setMode('select')
        }

        this.railModeFlyouts.get(id)?.destroy()
        this.railModeFlyouts.delete(id)
        this.modeStore.unregisterMode(id)
        this.emitRailModeChange({ type: 'remove', mode: removed })
    }

    /** The registered modes, in display order (a copy — mutate through add/removeRailMode). */
    public getRailModes(): ReadonlyArray<RailModeDefinition> {
        return [...this.railModes]
    }

    /**
     * Subscribe to registry changes. Used by the rail and the tool panel to keep in step;
     * returns an unsubscribe function.
     */
    public onRailModesChanged(callback: (change: RailModeChange) => void): () => void {
        this.railModeSubscribers.push(callback)
        return () => {
            this.railModeSubscribers = this.railModeSubscribers.filter(s => s !== callback)
        }
    }

    /** First index whose `order` sorts after `order` — so equal orders keep registration order. */
    private railModeInsertIndex(order: number): number {
        const index = this.railModes.findIndex(m => (m.order ?? 0) > order)
        return index === -1 ? this.railModes.length : index
    }

    private emitRailModeChange(change: RailModeChange): void {
        for (const subscriber of [...this.railModeSubscribers]) subscriber(change)
    }

    /**
     * Mount a flyout mode's panel into the flyout slot. A mode registered in a UI mode
     * with no flyout region (`viewer`, `static`) simply never builds one.
     */
    private mountRailModeFlyout(mode: RailModeDefinition): void {
        if ((mode.kind ?? 'pointer') !== 'flyout' || !mode.flyout) return
        const slot = this.layout?.flyout
        if (!slot) return

        const panel = mode.flyout(this)
        if (panel.getMode() !== mode.id) {
            console.warn(`Rail mode "${mode.id}" mounted a flyout whose own mode is "${panel.getMode()}"; the button will not open it.`)
        }
        this.railModeFlyouts.set(mode.id, panel)
        this.addElement(panel, slot)
    }

    /**
     * Dispatch `onEnter` / `onExit` as the active mode changes. Lives here rather than on
     * the rail so it works in every UI mode, and is installed once, with the first
     * registration. It deliberately does *not* fire on teardown — a plugin's own tracked
     * disposers cover that, and re-entering the store mid-teardown is how
     * `ui-lifecycle-emitphase-reentrancy` happened.
     */
    private watchRailModes(): void {
        if (this.railModeWatcher) return
        this.lastRailMode = this.modeStore.getMode()
        this.railModeWatcher = this.modeStore.subscribe(state => {
            if (state.mode === this.lastRailMode) return
            const left = this.railModes.find(m => m.id === this.lastRailMode)
            const entered = this.railModes.find(m => m.id === state.mode)
            this.lastRailMode = state.mode
            left?.onExit?.()
            entered?.onEnter?.()
        })
        this.uiDisposables.push(() => {
            this.railModeWatcher?.()
            this.railModeWatcher = undefined
        })
    }

    public destroy() {
        this.destroyed = true
        this.emitPhase('destroy')
        this.elements = []
        this.byKey.clear()
        this.phaseHandlers = { afterMount: [], graphReady: [], destroy: [] }
        this.emittedPhases.clear()
        this.installedPlugins.clear()
        this.panels = []
        this.panelSubscribers = []
        this.dockTabs = []
        this.dockTabSubscribers = []
        this.topBarActions = []
        this.railModes = []
        this.railModeSubscribers = []
        this.railModeFlyouts.clear()
        this.lastRailMode = 'select'
        this.modeStore.dispose()
        for (const dispose of this.uiDisposables.splice(0)) dispose()
    }

    public async toggleFullscreen(forcedState?: boolean) {
        const shouldEnable =
            forcedState !== undefined
                ? forcedState
                : !document.fullscreenElement

        if (shouldEnable) {
            if (!document.fullscreenElement) {
                await this.container.requestFullscreen()
            }
        } else {
            if (document.fullscreenElement) {
                await document.exitFullscreen()
            }
        }
    }

    public isFullscreenOn() {
        return !!document.fullscreenElement
    }

    public getOptions() {
        return this.options
    }

    /**
     * Whether one of the write-path editors is offered at all, per its
     * `editors.<editor>.enabled` flag (on unless explicitly `false`). Affordances ask
     * this before rendering themselves, so an integration whose backend forbids an
     * operation *removes* the button instead of vetoing every click.
     */
    public isEditorEnabled(editor: keyof Editors): boolean {
        return this.options.editors?.[editor]?.enabled !== false
    }

    /**
     * Whether a UI feature is offered at all, per its own `enabled` flag (on unless
     * explicitly `false`). The same rule as {@link isEditorEnabled}, for the features
     * that are not write-path editors: every affordance asks before rendering itself,
     * and every shortcut before registering, so a switched-off feature leaves nothing
     * behind that could be clicked or pressed.
     */
    public isFeatureEnabled(feature: UIFeature): boolean {
        return (this.options[feature] as FeatureToggle | undefined)?.enabled !== false
    }

    /**
     * Whether the Create rail mode has anything to offer — its four tools are node
     * creation, edge creation, notes and the node editor, each with its own switch.
     * With all four off the mode is dropped from the rail rather than opening onto an
     * empty panel.
     */
    public hasCreateTools(): boolean {
        return this.isEditorEnabled('nodeCreator')
            || this.isEditorEnabled('edgeCreator')
            || this.isEditorEnabled('nodeEditor')
            || this.isFeatureEnabled('notes')
    }

    public getAppContainer(): HTMLElement {
        const appID = this.graph.getAppID()
        return document.getElementById(appID)!
    }

    public callGraphReady() {
        this.emitPhase('graphReady')
    }

   /**
   * Show a notification in the UI.
   *
   * @param notification - The notification to display
   * @returns A handle onto the toast — update it in place or take it away — or
   * `undefined` in a UI mode with nowhere to show one.
   */
    public showNotification(notification: Notification): NotificationHandle | undefined {
        if (!this.isFeatureEnabled('notifications')) return
        const container = this.layout?.notification
        if (!container) return
        return mountToast(container, notification, this.graph.i18n)
    }

   /**
   * Show a modal in the UI.
   *
   * @param modalOption - The option for the modal
   */
    public createModal(modalOptions: ModalOptions): Modal | undefined {
        const container = this.layout?.modal
        if (!container) return

        const modal = new Modal(this, modalOptions)
        modal.mount(this.layout?.modal)

        requestAnimationFrame(() => {
            modal.show()
        })

        return modal
    }

   /**
   * Show a sidepanel in the UI.
   *
   * @param slidepanelOption - The notification to display
   */
    public createSlidepanel(slidepanelOptions: SlidepanelOptions): SlidePanel | undefined {
        const container = this.layout?.slidePanel
        if (!container) return

        const slidePanel = new SlidePanel(this, slidepanelOptions)
        slidePanel.mount(this.layout?.slidePanel)

        return slidePanel
    }
}
