import type { Edge } from '../Edge'
import type { EdgeEditSession } from '../editing/EdgeEditSession'
import type { NodeEditSession } from '../editing/NodeEditSession'
import type { ConfirmOptions, EdgeLabelPromptMode, PromptDataOptions } from './InterractionCallbacks'
import type { Graph } from '../Graph'
import type { Node } from '../Node'
import type { Note } from '../Note'
import type { UIElement, UIManager } from '../ui/UIManager'
import type { Flyout } from '../ui/elements/Flyout/Flyout'
import type { FieldConfig } from '../utils/FormFactory'
import type { FilterFacet, FilterOptions } from './GraphQueryEngine'
import type { AsyncContentOptions, FallbackRenderResult, RenderContext, RenderResult } from './AsyncContent'
import type { MinimapOptions } from '../plugins/minimap/options'
import type { GroupInfo, SimplifyOptions } from './Simplify'
import type { GraphRendererOptions, NodeBadge } from './RendererOptions'
import type { EgoTreeLayoutOptions } from './LayoutOptions'
import type { DeepPartial } from '../utils/utils'

/**
 * A UI feature that is either offered or not.
 *
 * Every one of these is **on unless it is switched off**, and switching one off
 * removes its affordances rather than leaving them to refuse: no button, no menu
 * entry, no keyboard shortcut, no panel. See {@link UIManager.isFeatureEnabled}.
 *
 * @category Main Options
 */
export interface FeatureToggle {
    /** @default true */
    enabled?: boolean
}

/**
 * `UI.topBar`: the strip along the top of the canvas, and the host's own pills in it.
 *
 * @category Main Options
 */
export interface TopBar extends FeatureToggle {
    /**
     * Pills the host adds beside the built-in ones, in the same style. The function form
     * is called again on every refresh, so it may return a different set.
     * @default undefined
     */
    actions?: TopBarAction[] | (() => TopBarAction[])
}

/**
 * One host pill in the top bar: an action on the whole canvas, such as saving it.
 * Every function field is re-read on {@link UIManager.refreshTopBar}, after a data
 * change, and once an `onclick` that returned a promise settles.
 *
 * @category Main Options
 */
export interface TopBarAction {
    /** Stable id: the pill's `data-action`, and the key {@link UIManager.removeTopBarAction} takes. */
    id: string
    /** The label: "Save as graph", then "Update graph" once saved. */
    text: string | ((graph: Graph) => string)
    /** Shown on hover. */
    title?: string | ((graph: Graph) => string)
    iconClass?: IconClass
    svgIcon?: SVGIcon
    /**
     * `'start'` follows the built-in pills on the left; `'end'` sits just before the
     * undo-redo group on the right. Declaration order within each.
     * @default 'end'
     */
    placement?: 'start' | 'end'
    /** `false` draws no pill. @default true */
    visible?: boolean | ((graph: Graph) => boolean)
    /** `false` draws the pill disabled. @default true */
    enabled?: boolean | ((graph: Graph) => boolean)
    /**
     * Runs on a click, or Enter / Space on the focused pill. A returned promise disables
     * the pill until it settles, so a slow save cannot be started twice, then refreshes
     * every action.
     */
    onclick?: (evt: MouseEvent | KeyboardEvent, ctx: TopBarActionContext) => void | Promise<void>
    /**
     * Rows behind a caret: the pill becomes a split button, the label running `onclick`
     * and the caret opening these. The same row type as the context menus, with one level
     * of `submenu` (a submenu's own rows open nothing further). A row that returns a
     * promise disables the pill until it settles, as `onclick` does. The function form gets
     * the context, so a row can prompt too; it is called on every refresh and every open,
     * and no rows means no caret.
     */
    menu?: MenuActionItemOptions[] | ((ctx: TopBarActionContext) => MenuActionItemOptions[])
    /** Shown as a badge on the pill. Visual only: the binding is the host's to register. */
    shortcut?: string
}

/**
 * What a {@link TopBarAction}'s `onclick` and `menu` are handed.
 *
 * @category Main Options
 */
export interface TopBarActionContext {
    graph: Graph
    /**
     * Open the library's modal and resolve to the values, or `null` on cancel. The same
     * declarative form the editors and a pivot's save use; titled with the action's label
     * and submitted with *OK* unless the options say otherwise.
     */
    promptData: <T = Record<string, unknown>>(options: PromptDataOptions<T>) => Promise<T | null>
    /** Ask before doing something; resolves `true` only on the confirm button. */
    confirm: (options?: ConfirmOptions) => Promise<boolean>
    /** Re-read every action's fields, as {@link UIManager.refreshTopBar} does. */
    refresh: () => void
}

/**
 * @category Main Options
 *
 * Options for the UI
 */
export interface GraphUI {
    mode: GraphUIMode,
    /**
     * The classname of the theme to force the UI to ignore user's prefered color scheme.
     * Available by default: `light` and `dark`.
     * Keep it `undefined` to use user's prefered color scheme.
     * @default undefined
     */
    theme?: string,
    sidebar: SidebarOptions,
    mainHeader: MainHeader,
    propertiesPanel: PropertiesPanel,
    neighborsPanel: NeighborsPanel,
    extraPanels: ExtraPanel[],
    tooltip: Tooltip,
    contextMenu: ContextMenu,
    navigation: Navigation,
    editors: Editors,
    /**
     * The strip along the top of the canvas: the Search / Filter / Notes pills, the
     * host's own {@link TopBar.actions} and the undo-redo group. `enabled: false` removes
     * the strip, the 48px it reserved and the shortcuts its controls own.
     *
     * Not to be confused with {@link GraphUI.mainHeader}, which is how elements are
     * *named* wherever they are shown. Each pill also has its own switch
     * ({@link GraphUI.search}, `UI.filter.enabled`, {@link GraphUI.notes},
     * {@link GraphUI.history}) for taking one away rather than all of them.
     * @default { enabled: true }
     */
    topBar?: TopBar,
    /**
     * Free-floating notes on the canvas: the strip's **Notes** button and its panel,
     * the Create ▸ Add note tool, the canvas menu's **Add Note**, and the `N` /
     * `Shift+N` shortcuts.
     *
     * `enabled: false` takes every one of them away *and* closes the door behind them:
     * `graph.noteManager.addNote` refuses, so nothing — not a plugin, not the initial
     * data — puts a note on a canvas that offers no way to read or remove one.
     * @default { enabled: true }
     */
    notes?: FeatureToggle,
    /**
     * Drawing on the canvas: sections, arrows, shapes, text and hand-drawn strokes, through
     * the rail's **Draw** mode. See the Drawing guide.
     *
     * Off by default. Off, `graph.addDrawing` refuses and `data.drawings` is ignored, so
     * nothing lands on a canvas that offers no way to edit or remove it.
     * @default { enabled: false }
     */
    draw?: FeatureToggle,
    /**
     * Node search: the header's **Search** button, its picker modal and `Shift+J`.
     * `graph.selectElement` and the pickers other features open are untouched.
     * @default { enabled: true }
     */
    search?: FeatureToggle,
    /**
     * The undo / redo split buttons, their history dropdown and `Mod+Z` / `Mod+Shift+Z`.
     *
     * Only the controls: `graph.history` goes on recording either way, so a consumer
     * driving undo from its own chrome switches this off and keeps the engine.
     * @default { enabled: true }
     */
    history?: FeatureToggle,
    /**
     * The top bar's **Export** button, beside undo and redo: a PNG of the whole graph, and
     * behind its arrow PNG, JPEG, SVG and a copy to the clipboard, each of the whole graph
     * or the visible area, with a switch to leave the background out.
     *
     * Off unless `enabled: true`. Only the button: `graph.exporter` works either way, for a
     * host with its own chrome.
     * @default { enabled: false }
     */
    export?: FeatureToggle,
    /**
     * The inspect-properties modal — the node menu's **Inspect Properties** entry and
     * the `I` shortcut.
     * @default { enabled: true }
     */
    inspector?: FeatureToggle,
    /**
     * Toast notifications. `enabled: false` silences the corner: every
     * `graph.notifier.*` call becomes a no-op returning `undefined`, which is already
     * what a mode with no notification slot returns.
     * @default { enabled: true }
     */
    notifications?: FeatureToggle,
    /**
     * The **View** rail mode — the flyout holding the layout, grid and visibility
     * switches. `enabled: false` takes its rail button and its panel away.
     * @default { enabled: true }
     */
    viewFlyout?: FeatureToggle,
    /**
     * The **Physics** rail mode — the flyout holding the simulation sliders and
     * presets. `enabled: false` takes its rail button and its panel away; whether the
     * simulation runs at all is `simulation.enabled`'s business.
     * @default { enabled: true }
     */
    physicsFlyout?: FeatureToggle,
    /**
     * Fold nodes that play the same role into one group node, and the **Simplify** rail
     * mode that switches the rules. Left out, `full` mode offers the neighbour rule
     * switched off; the other modes show and run nothing unless rules are declared.
     * `enabled: false` removes the feature.
     */
    simplify?: SimplifyOptions,
    /**
     * The filter panel's facets. Omit to derive them by scanning node data
     * (the zero-config default); declare `facets` to generate the form from
     * your own declaration instead. See {@link FilterOptions}.
     */
    filter?: FilterOptions,
    /**
     * The canvas legend: a key for the graph's colours that doubles as a filter.
     *
     * Left out, a legend appears **by itself** when the graph's colours are
     * explained by a declared `render.nodeTypeAccessor` — see
     * {@link LegendOptions}. `false` suppresses it, `true` asks for it without the
     * check, and an object configures it. A graph that encodes several things at
     * once passes {@link LegendGroupOptions} instead: one docked card, one section
     * per encoding.
     */
    legend?: LegendOptions | LegendGroupOptions | boolean,
    /**
     * The canvas minimap: an overview of the whole graph with a rectangle showing what is
     * on screen. Click it to recentre the view, drag it to pan.
     *
     * `full` mode mounts one for you, opening in `collapsed: 'auto'` so it folds itself
     * away on a canvas with no corner to spare. `false` suppresses it; `true` or an object
     * asks for it in any mode — see {@link MinimapOptions}. Passing your own
     * `minimap()` plugin in `plugins` also wins over this.
     */
    minimap?: MinimapOptions | boolean,
    /**
     * What the canvas says while the graph holds no node and no note: a card centred in
     * the canvas, shown and hidden as data comes and goes, so an ingest takes it away and
     * undoing that ingest brings it back.
     *
     * Left out, or `true`, it reads "Nothing on the canvas yet". `false` shows nothing.
     * Declare `render` to say something of your own. See {@link EmptyStateOptions}.
     * @default true
     */
    emptyState?: EmptyStateOptions | boolean,
    /**
     * What the canvas shows while it waits on one of your async hooks
     * (`onBeforeEdgeCreate`, `onBeforeDelete`, `onBeforeNodeCreate`, the edit-commit
     * hooks, `onBeforeIngest`): a progress cursor and a small spinner, never while a
     * prompt the hook opened through its context is on screen. `false` shows nothing,
     * for a consumer that draws its own. See {@link BusyIndicatorOptions}.
     * @default true
     */
    busyIndicator?: BusyIndicatorOptions | boolean,
    /**
    /**
     * What to show while a content hook's promise is in flight, and if it
     * rejects. Only async hooks ever reach it — see {@link AsyncContentOptions}.
     */
    asyncContent?: AsyncContentOptions,
    /**
     * The data dock: the graph's nodes and edges as a sortable, selectable grid
     * split off the bottom of the canvas.
     *
     * `full` mode offers one by default; `false` suppresses it entirely, an object
     * configures it. Other modes never mount it. See {@link TableOptions}.
     */
    table?: TableOptions | boolean,
    /**
     * The bottom dock itself — the region the table and any registered
     * {@link DockTab} share, rather than what is in it.
     *
     * `UI.table` carries the same three settings; those are honoured, and anything
     * set here wins. Declare them here when the table is switched off, since that is
     * the only way to reach the dock a plugin's tab brings with it.
     */
    dock?: DockOptions,
    /**
     * The Pivot rail mode — where an analyst picks an origin, reads what each
     * registered pivot advertises, narrows it and runs it.
     *
     * `'auto'` (the default) ties the rail button to the registry: it appears when the
     * first pivot registers and goes when the last one leaves, so a consumer with no
     * pivots sees no trace of the feature. `true` keeps it there regardless, for pivots
     * that arrive asynchronously; `false` never shows it. Never mounted in `viewer` or
     * `static` mode.
     *
     * @default 'auto'
     */
    pivotMode?: boolean | 'auto',
    keybindings?: Keybinding[];
}

/**
 * `UI.emptyState`: the card an empty canvas shows.
 *
 * The card is click-through, so panning and the canvas menu work over it, except for
 * interactive content inside it (a button, a link, a form control, anything with a
 * `tabindex`), which receives its own clicks.
 *
 * @example
 * ```js
 * UI: {
 *     emptyState: {
 *         render: ({ initial }) => {
 *             const box = document.createElement('div')
 *             box.textContent = initial ? 'Nothing is related to this record.' : 'The canvas is empty.'
 *             return box
 *         },
 *     },
 * }
 * ```
 *
 * @category UI Options
 */
export interface EmptyStateOptions extends FeatureToggle {
    /**
     * The card's content. Run each time the card appears, not on every change while it
     * is up, so it can say something different once the graph has held a node. A
     * returned `string` renders as plain text; return an `HTMLElement` to render your
     * own markup. May be `async`.
     * @default 'Nothing on the canvas yet'
     */
    render?: ((ctx: EmptyStateContext) => RenderResult) | HTMLElement | string
}

/**
 * `UI.busyIndicator`: the cue shown while an async hook is in flight, or while a large
 * image export holds the page.
 *
 * It sits at the end of the preview edge for `onBeforeEdgeCreate`, at the drop point
 * for `onBeforeNodeCreate`, and at the bottom-centre of the canvas otherwise. While it
 * shows, the graph's root carries `data-pvt-busy`.
 *
 * A large export shows it at once, with its own words, over a veil that keeps pointer
 * input off the canvas: `delay` and `label` are for hooks.
 *
 * @category UI Options
 */
export interface BusyIndicatorOptions extends FeatureToggle {
    /**
     * Milliseconds to wait before showing anything, so a fast hook never flickers.
     * Applies again each time a prompt the hook opened closes.
     * @default 200
     */
    delay?: number
    /**
     * Announced to assistive technology, and shown beside the spinner at the
     * bottom-centre.
     * @default 'Waiting…'
     */
    label?: string
}

/**
 * Handed to {@link EmptyStateOptions.render}.
 *
 * @category UI Options
 */
export interface EmptyStateContext extends RenderContext {
    graph: Graph
    /**
     * `true` while the graph has never held a node since it was built; `false` once it
     * has, so an analyst emptying a full canvas can be told something other than what
     * an empty source is told.
     */
    initial: boolean
}

/**
 * `UI.dock` — the bottom dock's own settings: the region, not its occupants.
 *
 * Everything about *what is in* the dock is declared elsewhere — the table under
 * `UI.table`, anything else through `addDockTab()`. What is left here is the region
 * the occupants share, which is why there is exactly one of each setting however
 * many tabs are registered.
 *
 * @example
 * ```js
 * // A dock holding only a plugin's pane, open on load
 * UI: { mode: 'full', table: false, dock: { open: true, height: 0.3 } }
 * ```
 *
 * @category Main Options
 */
export interface DockOptions {
    /**
     * Whether the region is present, and expanded when it is. Three states, because
     * the collapsed bar is the control that opens it:
     *
     * - `true` — present and expanded.
     * - `false` — not present at all. `Shift+T` still brings it in.
     * - **unset (default)** — present, folded to its header bar.
     */
    open?: boolean,
    /**
     * Folded away to just its header bar. `'auto'` follows the room available, until
     * the first explicit collapse or expand hands control to the user for good.
     * @default 'auto'
     */
    collapsed?: boolean | 'auto',
    /** Expanded height: a pixel count, or a fraction of the canvas between 0 and 1. */
    height?: number,
}

/**
 * One tool in a rail mode's contextual panel — a row in the panel the mode owns.
 *
 * `'default'` is the tool a mode rests on when nothing special is armed (Select's
 * Pointer); `'toggle'` arms a modal tool and morphs the rail slot to match it;
 * `'action'` runs once and leaves the armed tool alone.
 */
export interface RailTool {
    /** Stable identity: what the store arms, and the `data-tool` on the row. */
    id: string
    /** The row's label, used verbatim (so it can be translated). */
    label: string
    /**
     * An SVG string. It is injected with `innerHTML` and **is not sanitised**, so it
     * must come from a source you trust. CSS sizes it to 18px in the panel.
     */
    icon: string
    kind: 'default' | 'toggle' | 'action'
    /** Perform the tool's effect. A `'toggle'` receives the desired armed state. */
    run?: (armed: boolean) => void
    /** When it returns false the row is disabled. Re-checked on every selection change. */
    enabled?: () => boolean
    /**
     * Other tools that share this one's row, as a select tool and its lasso do. The row
     * carries a small arrow that lists them; the one picked takes the row's icon and
     * label, and a click on the row arms it again. Each is armed by its own `id`.
     */
    variants?: RailTool[]
}

/**
 * A mode registered onto the mode rail — the door an integrator builds their own
 * Explore or Enrich mode through.
 *
 * Registered modes render **below a divider**, after the four built-in modes, ordered by
 * {@link order}. Register one at any point in the graph's life with
 * `graph.UIManager.addRailMode()`, or from a plugin's `install` via `ctx.addRailMode()`.
 * Either returns a disposer.
 *
 * A `'pointer'` mode owns the contextual tool panel: it declares {@link tools}, and may
 * add anything else through {@link render}. A `'flyout'` mode instead supplies a
 * {@link flyout} factory whose panel opens while the mode is active.
 *
 * @example
 * ```js
 * const dispose = graph.UIManager.addRailMode({
 *     id: 'explore', label: 'Explore', icon: compassSvg, shortcut: 'E',
 *     tools: [{ id: 'expand', label: 'Expand', icon: plusSvg, kind: 'action', run: () => … }],
 * })
 * ```
 */
export interface RailModeDefinition {
    /** Stable identity: what the store holds, and the `data-mode` on the rail button. */
    id: string
    /** The rail button's label, used verbatim. */
    label: string
    /**
     * An SVG string, injected with `innerHTML` and **not sanitised** — it must be
     * trusted. CSS sizes it to 20px on the rail.
     */
    icon: string
    /**
     * `'pointer'` modes own the tool panel; `'flyout'` modes open a settings overlay and
     * have no tools.
     * @default 'pointer'
     */
    kind?: 'pointer' | 'flyout'
    /**
     * A single key that activates the mode, or toggles its panel when it is already
     * active. Registered through the normal keybinding manager, so a key already bound is
     * shadowed (with a warning) until this mode is removed.
     */
    shortcut?: string
    /**
     * Display order among registered modes, ascending. Equal orders keep registration
     * order. Does not affect the built-in modes, which always come first.
     * @default 0
     */
    order?: number
    /** The tool this mode rests on when nothing is armed. @default null */
    defaultTool?: string | null
    /**
     * Whether the tool panel is expanded the first time the mode is entered. Defaults to
     * open so the mode's tools are discoverable.
     * @default true
     */
    panelOpen?: boolean
    /**
     * How wide this mode's tool panel is, in pixels. The built-in width fits a row of
     * icon + label; a mode whose {@link render} slot holds a form or a list needs more.
     * @default 216
     */
    panelWidth?: number
    /**
     * Let the analyst drag this mode's panel wider or narrower by its right edge.
     *
     * Off by default: a panel of icon rows has one right width, and a handle on it is a
     * control with nothing to do. A mode whose panel is the workspace — a form, a list,
     * a set of results — is where the choice is worth offering. The width is remembered
     * per mode for the session and is not persisted, so a reload starts from
     * {@link panelWidth} again.
     * @default false
     */
    panelResizable?: boolean
    /**
     * Keep the panel open when one of this mode's tools is armed. Arming normally
     * collapses the panel so the canvas is clear — right for Select's Lasso, wrong for a
     * mode whose panel *is* the workspace and whose tools only say how to feed it.
     * @default false
     */
    keepPanelOpen?: boolean
    /**
     * Keep the mode's own icon and label on its rail button whatever tool is armed.
     * By default the button shows the armed tool, which suits a mode with one alternate
     * tool; a mode with many reads better under its own name.
     * @default false
     */
    fixedFace?: boolean
    /**
     * The mode's tools, as rows in its panel. Pass a function when the set depends on
     * the current selection or data; it is re-read on every render.
     */
    tools?: RailTool[] | (() => RailTool[])
    /**
     * Extra panel content, appended **below** the tool rows — a slider, a search box,
     * anything the rows cannot express. Re-invoked whenever the panel is rebuilt.
     */
    render?: () => HTMLElement
    /**
     * Builds this mode's flyout panel. Required for `kind: 'flyout'` and ignored
     * otherwise. The panel is mounted into the flyout slot and torn down with the mode;
     * the subclass's own `mode` must equal this definition's {@link id}.
     */
    flyout?: (ui: UIManager) => Flyout
    /** Called when the mode becomes active. */
    onEnter?: () => void
    /**
     * Called when the mode is left, and when it is unregistered while active. Disarm
     * whatever the mode armed here. Not called on UI teardown — use the disposers your
     * plugin already tracks for that.
     */
    onExit?: () => void
}

/** Which canvas corner the legend is docked in. */
export type LegendPosition = 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right'

/** Which collection a legend section keys on. @default 'node' */
export type LegendScope = 'node' | 'edge'

/**
 * One row in the legend: a swatch, a label, and how to tell which elements it
 * stands for — nodes, or edges in an `edge`-scoped section.
 *
 * @example
 * ```js
 * { id: 'hub', label: 'Hub', color: '#7EA2FB',
 *   predicate: (node) => node.getData()?.type === 'hub' }
 * ```
 */
export interface LegendEntry {
    /** Stable identity: the toggle key, and the value written to the filter. */
    id: string
    /**
     * Human label, used verbatim (so it can be translated).
     * @default a prettified `id`
     */
    label?: string
    /**
     * The swatch colour — any CSS colour. Sampled from the renderer in derived mode:
     * the node's fill, or an edge's stroke in an `edge`-scoped section.
     */
    color: string
    /**
     * Draw this badge as the swatch instead of a dot, for elements told apart by a
     * `NodeStyle.badges` mark rather than by their fill. It is drawn the way the canvas
     * draws it, so the legend shows the same mark. A badge naming no `color` takes the
     * entry's. Ignored in an `edge`-scoped section, whose swatch is a line.
     *
     * @example
     * ```js
     * { id: 'enriched', label: 'From enrichment', color: '#8b5cf6',
     *   badge: { svgIcon: sparkle }, predicate: (node) => node.getData().enriched }
     * ```
     */
    badge?: NodeBadge
    /**
     * Which elements this entry stands for. Defaults to matching `id` against
     * `LegendOptions.key` on the element's data, when a `key` is declared.
     *
     * Receives a `Node`, or an `Edge` when the section declares `scope: 'edge'`.
     */
    predicate?: ((node: Node) => boolean) | ((edge: Edge) => boolean)
    /** Display order, ascending. @default declaration (or first-seen) order */
    order?: number
}

/**
 * One section of the legend: a key for one dimension of the data. These are
 * {@link LegendOptions} minus `position` — a section never claims a corner of the
 * canvas, the card it is stacked in does (see {@link LegendGroupOptions}).
 */
export interface LegendSection {
    /** @default true when the block is present */
    enabled?: boolean
    /**
     * Which collection this section keys on. `'edge'` lists the graph's relation
     * kinds with a **line** swatch — stroke colour, dash and marker as the renderer
     * resolved them — and its toggles hide edge *layers*: the nodes stay put, and so
     * do the layout, the selection and the camera.
     *
     * An `edge` section filters whether or not `UI.filter.edgeFacets` declares its
     * key: given one it drives that facet, so the panel and the legend are two views
     * of one filter; without one it reserves a facet of its own.
     *
     * @default 'node'
     */
    scope?: LegendScope
    /**
     * Stable identity: the section's own filter key (`__legend:<id>`) and the
     * `section` field of the `legendToggle` event.
     * @default `key`, else `section-<index>`
     */
    id?: string
    /**
     * Header text, used verbatim (so it can be translated).
     * @default a prettified `key`, else `'Legend'`
     */
    title?: string
    /**
     * Derived mode: the data key whose distinct values become the entries, each
     * swatch sampled from the renderer's resolved style. Read off nodes, or off edges
     * when {@link scope} is `'edge'`. Also supplies the default predicate when
     * `entries` are declared without one.
     */
    key?: string
    /**
     * Declared entries, or a function re-resolved against the live graph every
     * time the legend rebuilds (so the list can follow the data).
     */
    entries?: LegendEntry[] | ((graph: Graph) => LegendEntry[])
    /** @default true */
    collapsible?: boolean
    /** Start collapsed. @default false */
    collapsed?: boolean
    /** Show a per-entry element count. @default true */
    showCounts?: boolean
    /** Clicking an entry filters the graph. `false` renders a pure key. @default true */
    filterable?: boolean
    /**
     * Hovering an entry reads its category off the canvas: the elements it stands for
     * keep their look, everything else dims until the pointer leaves. Works on a
     * `filterable: false` key too — pointing at a category asks nothing of the graph.
     * @default true
     */
    highlightOnHover?: boolean
    /** Entries shown before the list scrolls. @default 12 */
    maxVisibleEntries?: number
}

/**
 * `UI.legend` — the canvas legend. It is **descriptive**: it reports the colours
 * the renderer already resolved and never assigns one, so the consumer stays the
 * sole owner of node colouring.
 *
 * Entries come from `key` (derived from the data, swatches sampled from the
 * renderer), from `entries` (declared), or from both — `key` then supplies the
 * default predicate for entries that don't carry one.
 *
 * With **neither**, the legend keys itself on `render.nodeTypeAccessor` (the
 * dimension you already declared for `nodeStyleMap`) — but only after checking
 * that this dimension really is the colour dimension: every category must resolve
 * to exactly one colour, there must be at least two of them, and few enough of
 * them to be categories. That check is what makes a legend nobody asked for safe;
 * `UI.legend: true` skips it, `false` suppresses the legend entirely.
 *
 * To key a graph on more than one dimension at a time, pass
 * {@link LegendGroupOptions} instead.
 *
 * Shown in `full` and `light` modes only.
 *
 * @example
 * ```js
 * UI: { legend: { key: 'type', title: 'Node type' } }
 * ```
 */
export interface LegendOptions extends LegendSection {
    /**
     * Which corner it docks in. In `full` mode the default is the right column,
     * stacked above the minimap — the left one belongs to the mode rail and its
     * panels. Other modes keep the bottom-left corner.
     * @default 'bottom-right' in `full` mode, `'bottom-left'` otherwise
     */
    position?: LegendPosition
}

/**
 * `UI.legend` in its **multi-section** form: one docked card keying the graph on
 * several encodings at once. Sections stack top to bottom in declaration order,
 * each with its own title, entries and collapse toggle.
 *
 * Every filterable section owns its own filter, and filters **and** together: with
 * `attribute` switched off in one section and `self` in another, what stays on the
 * canvas is the nodes that are neither.
 *
 * A section declaring neither `key` nor `entries` is the dimension already declared
 * as `render.nodeTypeAccessor` — the one spelling for a styling dimension that
 * isn't a plain data key. Only one section may do that.
 *
 * @example
 * ```js
 * UI: {
 *     legend: {
 *         position: 'bottom-left',
 *         sections: [
 *             { key: 'type',  title: 'Element' },
 *             { key: 'scope', title: 'Provenance' },
 *         ],
 *     },
 * }
 * ```
 */
export interface LegendGroupOptions {
    /** @default true when the block is present */
    enabled?: boolean
    /**
     * Which corner the whole card docks in.
     * @default 'bottom-right' in `full` mode, `'bottom-left'` otherwise
     */
    position?: LegendPosition
    /** The sections, rendered top to bottom in declaration order. */
    sections: LegendSection[]
}

/** The payload of the `legendToggle` event: which legend entries are on and off. */
export interface LegendToggleState {
    /** Which section was toggled — its {@link LegendSection.id}. */
    section: string
    /** Ids of the entries whose nodes are hidden. */
    hidden: string[]
    /** Ids of the entries whose nodes are shown. */
    visible: string[]
}

/**
 * A key combination: modifiers then the key, joined by `+` — `'Ctrl+C'`, `'Shift+K'`,
 * `'ArrowUp'`. Modifiers are written `Ctrl`, `Meta` (Cmd on macOS), `Shift`, `Alt`, in
 * that order, and **`Mod` matches either `Ctrl` or `Meta`**, which is what a shortcut
 * meant to work on both platforms should use.
 *
 * The key itself is `KeyboardEvent.key` verbatim, so it is case-sensitive and shift
 * changes it: the two halves of an undo pair are `'Mod+z'` and `'Mod+Shift+Z'`.
 */
export type Key = string;
export interface Keybinding {
    key: Key;
    callback: (event: KeyboardEvent) => void;
    description?: string;
    /** Takes the key over from an earlier binding on purpose, until disposed: no warning. */
    shadows?: boolean;
}

/**
 * - `"full"`: Full UI and interactions.
 * - `"light"`: Minimal UI, interactions enabled.
 * - `"viewer"`: Navigate the graph (pan, zoom, drag), no UI panels.
 * - `"static"`: Static graph, no UI, no interactions.
 * @default 'full'
 */
export type GraphUIMode = 'viewer' | 'full' | 'light' | 'static';

export interface SidebarOptions {
    /**
     * Whether the sidebar exists at all. `false` gives `full` mode a canvas with no
     * side column — the properties, neighbours and extra panels have nowhere to go,
     * and `addPanel()` keeps its registry without a host to draw it.
     * @default true
     */
    enabled?: boolean
    /**
     * Determines whether the sidebar is collapsed by default.
     * - `'auto'` Keeps the sidebar open unless there isn't enough screen space, in which case it collapses automatically.
     * @default 'auto'
     */
    collapsed: boolean | 'auto'
}

/**
 * Define what should be displayed in the sidebar's main header slot for node or edges.
 *
 * These maps also name elements elsewhere — the tooltip's header, the table's `Name`
 * column, `[[node]]` note references — so they are about *naming*, not about one
 * panel. The strip along the top of the canvas is a different thing entirely: switch
 * that off with {@link GraphUI.topBar}.
 */
export interface MainHeader {
    nodeHeaderMap: HeaderMapEntry<Node>
    edgeHeaderMap: HeaderMapEntry<Edge>
    /**
    * Custom renderer for the main header. This content will override the default sidebar main header.
    * @default undefined
    * @example
    * (element) => `element id: ${element.id}`
    * @remarks A returned `string` renders as plain text; return an `HTMLElement` to render HTML.
    * May be `async`: the slot shows a placeholder until it resolves, and a result
    * arriving after the selection moved on is dropped.
    *
    * Return (or resolve to) `undefined` to hand the selection back to the default
    * header: the {@link nodeHeaderMap} / {@link edgeHeaderMap} title for one element,
    * the selection count for several, the canvas total for none. Return `null` to
    * draw nothing.
    * @example
    * // A custom header for a lone element, the default counts for everything else.
    * (element) => (element && !Array.isArray(element)) ? headerFor(element) : undefined
    */
    render?: ((element: Node | Edge | Node[] | Edge[] | null, ctx: RenderContext) => FallbackRenderResult) | HTMLElement | string,
}

/**
 * Mapping functions to extract a node/edge's title and subtitle.
 *
 * Example for node. Replace with edge for edge mapping.
 * @default
 * title   = node.getData().label || "Could not resolve title"
 * subtitle= node.getData().description || "Could not resolve subtitle"
 *
 * @remarks **Synchronous only.** These feed the header's auto-fitting title slot
 * and `resolveNodeByName` (node search, `[[node]]` note autocomplete), all of
 * which need the text now. To show fetched detail, use an async
 * {@link MainHeader.render} or {@link PropertiesPanel.nodePropertiesMap} instead.
 */
export interface HeaderMapEntry<T extends Node | Edge> {
    title: ((element: T) => string) | string,
    subtitle: ((element: T) => string) | string,
}

/**
 * Represents a single property entry to display in the properties panel.
 *
 * - `name` is the label or key of the property.
 * - `value` is the value associated to the key for the node or edge.
 *
 * A `string` (for either field) renders as plain text; to render HTML, pass an
 * `HTMLElement` (or a function returning one). Since 1.4.0 string values are no
 * longer parsed as markup — wrap HTML in an element instead.
 *
 * @remarks **Synchronous only.** Fetch the rows instead: an async
 * {@link PropertiesPanel.nodePropertiesMap} resolves once and then hands back
 * plain entries, rather than putting a spinner in every cell.
 */
export interface PropertyEntry {
    name: ((element: Node | Edge | null) => HTMLElement | string) | HTMLElement | string,
    value: ((element: Node | Edge | null) => HTMLElement | string) | HTMLElement | string,
}

/**
 * Represents the configuration for the properties panel in the graph UI's sidebar
 * 
 * Defines how to compute and display properties for nodes and edges.
 * @default All key/value pairs from node.getData() or edge.getData()
 */
export interface PropertiesPanel {
    /**
     * Whether the sidebar shows a properties panel at all. `false` removes it and its
     * separator, leaving the header, the neighbours panel and any extra panels.
     * @default true
     */
    enabled?: boolean
    /**
     * A function that computes the list of node properties to display.
     *
     * May be `async` — return a promise of the entries and the panel shows a
     * placeholder until it resolves.
     *
     * @default All key/value pairs from node.getData()
     */
    nodePropertiesMap: ((node: Node, ctx: RenderContext) => PropertyEntry[] | Promise<PropertyEntry[]>)
    /**
     * A function that computes the list of edge properties to display.
     *
     * May be `async` — return a promise of the entries and the panel shows a
     * placeholder until it resolves.
     *
     * @default All key/value pairs from edge.getData()
     */
    edgePropertiesMap: ((edge: Edge, ctx: RenderContext) => PropertyEntry[] | Promise<PropertyEntry[]>)
    /**
    * Custom renderer for the property panel. This content will override the default sidebar property panel.
    * @default undefined
    * @example
    * (element) => `element id: ${element.id}`
    * @remarks A returned `string` renders as plain text; return an `HTMLElement` to render HTML.
    * May be `async`: the slot shows a placeholder until it resolves, and a result
    * arriving after the selection moved on is dropped.
    *
    * Return (or resolve to) `undefined` to hand the selection back to the default
    * panel: the {@link nodePropertiesMap} / {@link edgePropertiesMap} rows for one
    * element, the aggregated table for several. Return `null` to draw nothing.
    * @example
    * // A custom view for a lone node, the aggregated table for everything else.
    * (element) => (element instanceof Node) ? viewFor(element) : undefined
    */
    render?: ((element: Node | Edge | Node[] | Edge[] | null, ctx: RenderContext) => FallbackRenderResult) | HTMLElement | string,
}

/**
 * Represents the configuration for the neighbors panel in the graph UI's sidebar
 * 
 * Defines how to compute and display neighbors for nodes and edges.
 * @default All neighbor for the chosen entity
 */
export interface NeighborsPanel {
    /**
     * Whether the sidebar shows a neighbours panel at all. `false` removes it and its
     * separator — right for a graph whose edges say nothing worth listing.
     * @default true
     */
    enabled?: boolean
    /**
     * @remarks A returned `string` renders as plain text; return an `HTMLElement` to render HTML.
     * May be `async`: the slot shows a placeholder until it resolves, and a result
     * arriving after the selection moved on is dropped.
     */
    render?: ((element: Node | Edge | Node[] | Edge[] | null, ctx: RenderContext) => RenderResult) | HTMLElement | string,
    /**
     * Options for the panel's neighbour graph, which otherwise draws with the main
     * graph's render options.
     * @example
     * // Small plain nodes in the panel, never zoomed past 1×.
     * graph: { render: { nodeStyleMap: plainStyles, maxZoom: 1 }, layout: { radialGap: 80 } }
     */
    graph?: NeighborsGraphOptions
}

/**
 * Overrides for the neighbours panel's graph. See {@link NeighborsPanel.graph}.
 */
export interface NeighborsGraphOptions {
    /**
     * Shallow-merged over the main graph's render options. The panel's own settings
     * (no drag, no zoom, no node expansion, no focus mode) still win.
     */
    render?: DeepPartial<GraphRendererOptions>
    /**
     * Merged over the panel's radial `egoTree` layout. The root is always the
     * selected node.
     */
    layout?: Partial<Omit<EgoTreeLayoutOptions, 'type' | 'rootId'>>
    /**
     * Above 12 neighbours, fold the neighbours of one type joined to the selected node by
     * the same edges (direction and label) into one group, named after the connection.
     * Neighbours linked to each other stay dots, at most 50 of them; the rest fold by type.
     * Clicking a group selects its members on the main graph. `false` draws the first 50
     * neighbours and one "N more" node instead.
     * @default true
     */
    simplify?: boolean
}

/**
 * The current sidebar selection handed to an {@link ExtraPanel}'s `title` /
 * `render`: the selected `Node` or `Edge`, an array for a multi-selection, or
 * `null` when nothing is selected. Same shape as {@link PropertiesPanel.render}.
 */
export type ExtraPanelSelection = Node | Edge | Node[] | Edge[] | null

/**
 * A handle on a live panel, passed as the second argument to its own `title` /
 * `render`. It lets a panel drive itself — re-render when its own data changed,
 * or unregister — without capturing the graph or the disposer `addPanel`
 * returned.
 */
export interface ExtraPanelHandle {
    /** The panel's id — the declared one, or the auto-generated one. */
    readonly id: string
    /** Re-resolve this panel's `title` and `render` against the current selection. */
    refresh(): void
    /** Unregister the panel and remove its DOM. */
    remove(): void
}

/**
 * A panel's title or body: static content, or a function of the current
 * selection (and the panel's own {@link ExtraPanelHandle}).
 *
 * A `string` renders as plain **text**; return an `HTMLElement` to render your
 * own markup. May be `async`: the panel shows a placeholder until it resolves,
 * and a result arriving after the selection moved on is dropped.
 */
export type ExtraPanelContent =
    | ((element: ExtraPanelSelection, panel: ExtraPanelHandle, ctx: RenderContext) => RenderResult)
    | HTMLElement
    | string

/**
 * Additional panel in the graph UI's sidebar.
 *
 * Both `title` and `render` can be:
 * - A string or `HTMLElement` for static content, or
 * - A function of the current selection (a `Node`, an `Edge`, an array of either
 *   for a multi-selection, or `null` when nothing is selected) — re-invoked on
 *   every selection change unless {@link ExtraPanel.reactive} is `false`.
 *
 * Declare panels up front via `UI.extraPanels`, or register them at any point in
 * the graph's life with `graph.UIManager.addPanel()` (which returns a disposer).
 *
 * @example
 * ```ts
 * {
 *     id: 'description',
 *     title: 'Description',
 *     render: (element): HTMLElement => {
 *         const node = element instanceof Node ? element : null
 *         const div = document.createElement('div')
 *         div.textContent = node?.getData().description ?? 'Empty node description'
 *         return div
 *     },
 * }
 * ```
 */
export interface ExtraPanel {
    /**
     * Stable identifier, used to address the panel in `removePanel` /
     * `refreshPanel`. Auto-generated when omitted.
     */
    id?: string,
    /**
     * The panel's header row. A `string` renders as plain text; pass an
     * `HTMLElement` to render HTML. Omit it (or resolve to blank) for a panel
     * with no header at all.
     */
    title?: ExtraPanelContent,
    /** A `string` renders as plain text; pass an `HTMLElement` to render HTML. */
    render: ExtraPanelContent,
    /**
     * should the panel be always visible
     * @default false
     */
    alwaysVisible?: boolean,
    /**
     * Display order in the sidebar, ascending. Panels sharing an `order` keep
     * their registration order, so `UI.extraPanels` reads top-to-bottom and
     * runtime panels append after them.
     * @default 0
     */
    order?: number,
    /**
     * Re-resolve `title` and `render` whenever the selection changes. Set
     * `false` for a panel that is expensive to build and doesn't describe the
     * selection: it then renders once, and only an explicit `refreshPanel()`
     * rebuilds it.
     * @default true
     */
    reactive?: boolean
}

/** An {@link ExtraPanel} once registered: its `id` is always resolved. */
export interface RegisteredExtraPanel extends ExtraPanel {
    id: string
}

/** What a tooltip is shown for: a group made by `UI.simplify`, any other node, or an edge. */
export type TooltipKind = 'node' | 'edge' | 'group'

/** Which kinds show a tooltip. A missing key is `true`. */
export interface TooltipKinds {
    nodes?: boolean
    edges?: boolean
    groups?: boolean
}

export interface Tooltip {
    /**
     * Which hovers show a tooltip.
     * - `true` / `false`: all or none.
     * - `{ nodes, edges, groups }`: per kind. A missing key is `true`, so `{ edges: false }`
     *   means everything but edges.
     * - `(element, kind) => boolean`: asked on every hover. One that throws counts as `false`.
     * @default true
     */
    enabled?: boolean | TooltipKinds | ((element: Node | Edge, kind: TooltipKind) => boolean)
    allowPinning?: boolean /** @default true */
    /**
     * Custom renderer for node tooltips. This content is added after the default tooltip.
     *
     * May be `async` — the tooltip shows a placeholder, then swaps in the content and
     * repositions itself. Hovering another node first drops the stale result and aborts
     * `ctx.signal`.
     * @default undefined
     */
    renderNodeExtra?: (node: Node, ctx: RenderContext) => RenderResult,
    /**
    * Custom renderer for edge tooltips. This content is added after the default tooltip.
    *
    * May be `async`, on the same terms as {@link Tooltip.renderNodeExtra}.
    * @default undefined
    */
    renderEdgeExtra?: (edge: Edge, ctx: RenderContext) => RenderResult,
    /**
     * Custom renderer for a group's tooltip, made by `UI.simplify`. Added after its
     * members and the nodes it links to. A group skips `render` and `renderNodeExtra`,
     * which are about one node's data.
     *
     * May be `async`, on the same terms as {@link Tooltip.renderNodeExtra}.
     * @default undefined
     */
    renderGroupExtra?: (group: GroupInfo, ctx: RenderContext) => RenderResult,
    nodeHeaderMap: Partial<HeaderMapEntry<Node>>,
    edgeHeaderMap: Partial<HeaderMapEntry<Edge>>,
    /** May be `async` — the property list shows a placeholder until it resolves. */
    nodePropertiesMap: ((node: Node, ctx: RenderContext) => Array<PropertyEntry> | Promise<Array<PropertyEntry>>),
    /** May be `async` — the property list shows a placeholder until it resolves. */
    edgePropertiesMap: ((edge: Edge, ctx: RenderContext) => Array<PropertyEntry> | Promise<Array<PropertyEntry>>),
    /**
    * Custom renderer for the tooltip. This content will override the default tooltip
    * @default undefined
    * @example
    * (element) => `element id: ${element.id}`
    * @remarks A returned `string` renders as plain text; return an `HTMLElement` to render HTML.
    * May be `async`, on the same terms as {@link Tooltip.renderNodeExtra}.
    */
    render?: ((element: Node | Edge, ctx: RenderContext) => RenderResult) | HTMLElement | string,
    setPosition?: (tooltip: HTMLElement, hoveredBCR: DOMRect, canvasBbox: DOMRect) => void, 
}

export interface Navigation {
    enabled?: boolean /** @default true */
}

export interface ContextMenu {
    enabled?: boolean /** @default true */
    menuNode?: {
        topbar?: MenuQuickActionItemOptions[],
        menu?: MenuActionItemOptions[],
    },
    menuEdge?: {
        topbar?: MenuQuickActionItemOptions[],
        menu?: MenuActionItemOptions[],
    },
    menuNote?: {
        topbar?: MenuQuickActionItemOptions[],
        menu?: MenuActionItemOptions[],
    },
    /**
     * The menu over a node that is part of a multi-selection. Its entries receive the
     * selected nodes, as a `Node[]`, in both `visible` and `onclick`.
     */
    menuSelection?: {
        topbar?: MenuQuickActionItemOptions[],
        menu?: MenuActionItemOptions[],
    },
    menuCanvas?: {
        topbar?: MenuQuickActionItemOptions[],
        menu?: MenuActionItemOptions[],
    },
}

/**
 * Options to define an action item in a menu.
 * Can be used in contextual menus or multi-select menus.
 */
export type MenuActionItemOptions<TThis extends UIElement = UIElement> = {
    /** Unicode character for the icon (optional) */
    iconUnicode?: IconUnicode,
    iconClass?: IconClass,
    svgIcon?: SVGIcon,
    imagePath?: ImagePath,
    /** Text of the option. */
    text: string,
    /** Title to be shown when hovering over the option. */
    title?: string,
    /** @default outline-primary */
    variant?: UIBaseVariant | UIOutlineVariant | UIOutlineSoftVariant,
    visible?: boolean | ((element: Node | Node[] | Edge | Note | null) => boolean)
    /** Optional: a row that only opens a {@link MenuActionItemOptions.submenu} needs no action of its own. */
    onclick?: (this: TThis, evt: PointerEvent | MouseEvent, element?: Node | Node[] | Edge | Edge[] | Note | Note[] | null) => void,
    /**
     * Rows that open in a panel beside this one, which then carries the click. The
     * function form is resolved every time the menu opens, so a submenu may depend on
     * the element it was opened over.
     *
     * A row with a submenu keeps its own `onclick` if it has one; the click opens the
     * panel either way, and closes it again on a second click.
     */
    submenu?: MenuActionItemOptions<TThis>[] | ((element: Node | Node[] | Edge | Note | null) => MenuActionItemOptions<TThis>[]),
    /**
     * An element pinned to the row's right-hand end, after the label — a count, a
     * badge, anything the row's own text should not have to carry.
     *
     * Held by the caller rather than described to the library, so it can still be
     * written to once the menu is drawn: a value that is still being fetched fills its
     * slot when it arrives. An element is in one place at a time, so a row built fresh
     * on every open needs a fresh one too.
     */
    suffix?: HTMLElement,
    /** Draw a rule above this row, to group what follows apart from what came before. */
    dividerBefore?: boolean,
    /** The keybinding activates this function. This is just visual. The actual binding is defined in UIManager */
    shortcut?: string
}
export type MenuQuickActionItemOptions = MenuActionItemOptions & {
    /**
     * Should the quick action item be flushed to the right of the menu
     * @default false
     */
    flushRight?: boolean;
}

export interface Editors {
    nodeEditor?: {
        /**
         * Offer the node editor at all. `false` hides the Create ▸ Edit node tool —
         * a consumer whose backend forbids edits removes the affordance rather than
         * vetoing every commit.
         * @default true
         */
        enabled?: boolean

        /**
         * Optional custom field generator. Inferred if undefined
         * @default undefined
         */
        fields?: FieldConfig[]

        /**
         * Optional custom modal renderer. Leave undefined for default edition modal
         * @default undefined
         */
        render?: (session: NodeEditSession) => void
    }
    /**
     * Interactive node creation — the Create ▸ Add node tool and the canvas
     * context-menu's "Add Node Here". What the new node carries is decided by
     * {@link InterractionCallbacks.onBeforeNodeCreate}.
     */
    nodeCreator?: {
        /**
         * Offer the create-node affordances at all.
         * @default true
         */
        enabled?: boolean
    }
    /**
     * Interactive edge creation — the Create ▸ Add edge tool (drag-to-connect and
     * click-click alike) and the node context-menu's "Connect to…". What the new edge
     * carries, and whether it is allowed, is decided by
     * {@link InterractionCallbacks.onBeforeEdgeCreate}.
     */
    edgeCreator?: {
        /**
         * Offer the connect affordances at all. `false` removes them, so a graph whose
         * relations come only from the backend never arms a connect session.
         * @default true
         */
        enabled?: boolean
    }
    /**
     * Deleting graph elements from the UI — the sidebar bulk-action Delete button and
     * the node / edge / note context-menu delete entries. Every one of them is gated
     * by {@link InterractionCallbacks.onBeforeDelete}; this switch decides whether
     * they are shown in the first place.
     */
    deletion?: {
        /**
         * Offer the delete affordances at all. `false` removes them, which is what a
         * read-only integration wants — cleaner than vetoing every click.
         * @default true
         */
        enabled?: boolean
    }
    edgeEditor?: {
        /**
         * Offer the edge editor at all. `false` hides the "Edit Edge" context-menu
         * entry.
         * @default true
         */
        enabled?: boolean

        /**
         * Optional field list for the edge edit modal. Inferred from the edge's data
         * when undefined.
         * @default undefined
         */
        fields?: FieldConfig[]

        /**
         * Optional custom body renderer for the edge edit modal — the static twin of
         * {@link InterractionCallbacks.onEdgeEdit}. A custom body owns the draft:
         * mutate `session.draft` as the user types.
         * @default undefined
         */
        render?: (session: EdgeEditSession) => HTMLDivElement

        /**
         * When set, every interactive edge create prompts the end-user for a label
         * (stored on the new edge's `data.label`) using the chosen UI — no callback
         * needed. An `onBeforeEdgeCreate` hook, if present, takes over and this is
         * ignored (the hook can prompt itself via `ctx.promptLabel`).
         * @default undefined
         */
        labelPrompt?: EdgeLabelPromptMode
    }
}

/** Variant defined in the theme */
export type UIBaseVariant = 'primary' | 'secondary' | 'info' | 'warning' | 'danger' | 'success'
export type UIOutlineVariant = 'outline-primary' | 'outline-secondary' | 'outline-info' | 'outline-warning' | 'outline-danger' | 'outline-success'
export type UIOutlineSoftVariant = 'outline-soft-primary' | 'outline-soft-secondary' | 'outline-soft-info' | 'outline-soft-warning' | 'outline-soft-danger' | 'outline-soft-success'

/**
 * Raw SVG markup as a string
 * @example `<svg>...</svg>`
 */
export type SVGIcon = string
/**
 * Raw unicode to be used in icon libraries such as fontawesome
 * @example `\uf007`
 */
export type IconUnicode = string
/**
 * Classe(s) to be added on the element, typically used in icon libraries such as fontawesome
 * @example 'fa-solid fa-user'
 */
export type IconClass = string
/**
 * An URL path to access the image content
 * @example '/icon.svg'
 */
export type ImagePath = string

/**
 * What a live dock tab gets to drive itself with — passed to its own `render`,
 * `toolbar` and activation hooks. It lets a tab bring itself to the front or
 * unregister without capturing the graph, the dock, or the disposer
 * `addDockTab` returned.
 */
export interface DockTabHandle {
    /** The tab's id — the declared one, or the auto-generated one. */
    readonly id: string
    /** Whether this is the tab currently on show. */
    readonly active: boolean
    /** Bring this tab to the front, unfolding the dock if it is folded. */
    activate(): void
    /**
     * Rebuild this tab's body: `render` is called again and what it returns replaces
     * what is there.
     *
     * This is how a pane with **its own** internal views switches between them — the
     * data table does exactly this for `Nodes` / `Edges`. Doing it by hand is not an
     * option: the dock keeps the element `render` gave it, so an occupant that swapped
     * its own DOM would leave the dock holding a stale reference to re-attach later.
     */
    refresh(): void
    /**
     * Rename the tab in the strip. Nothing else moves — the body, its scroll position
     * and whether the tab is on show all survive, which re-registering the tab to
     * change a word would not. This is how a pane carries a live count.
     */
    setLabel(label: string): void
    /** Unregister the tab and take its DOM with it. */
    remove(): void
}

/**
 * A pane in the bottom dock — one entry in its tab strip.
 *
 * The dock owns the **region**: the grid row, its height, the resize divider and the
 * fold. A tab owns what is *in* it — a body, and optionally its own header controls,
 * which the dock swaps in and out as the active tab changes. With only one tab
 * registered no strip is drawn at all; there is nothing to switch.
 *
 * Register one at any point in the graph's life with `graph.UIManager.addDockTab()`,
 * or from a plugin's `install` via `ctx.addDockTab()`. Either returns a disposer.
 *
 * **One tab is one pane, not one view of one.** A pane with several views of its own —
 * the data table's `Nodes` and `Edges` — is a *single* dock tab that draws its own
 * switch in its `toolbar` and calls {@link DockTabHandle.refresh} to change body. So
 * the dock's strip lists panes (`Table`, `Events`) and never flattens one pane's views
 * out alongside another pane; the two levels are drawn differently for the same reason.
 *
 * The data table is itself just such a tab, so a registered tab is exactly as
 * privileged as the built-in one.
 *
 * @example
 * ```js
 * const dispose = graph.UIManager.addDockTab({
 *     label: 'Audit',
 *     render: () => myAuditPane(),
 *     toolbar: () => [clearButton],
 * })
 * ```
 */
export interface DockTab {
    /**
     * Stable identity: what `removeDockTab` / `activateDockTab` take, and the
     * `data-tab` written onto the strip's button.
     * @default an auto-generated `pvt-dock-tab-N`
     */
    id?: string
    /** The strip's label, used verbatim (so it can be translated). */
    label: string
    /**
     * A glyph drawn before the label in the strip, marking where the pane came from.
     *
     * An SVG string, injected with `innerHTML` and **not sanitised** — it must be
     * trusted, exactly like {@link PivotDefinition.icon}. Useful when several tabs are
     * the same *kind* of pane: four candidate reviews and a data table read as one list
     * of five otherwise.
     */
    icon?: string
    /**
     * Build the pane's body. Called **once**, lazily, the first time the tab comes to
     * the front — a tab nobody opens costs nothing. The element is kept and re-attached
     * on later activations, so it holds its own state (scroll position included).
     */
    render: (tab: DockTabHandle) => HTMLElement
    /**
     * Build this tab's header controls, laid out as part of the dock's header row.
     * Re-invoked on **every** activation, so the controls can reflect the tab's
     * current state.
     *
     * A pane with several views of its own draws the switch here. Two public classes
     * give it the same look the built-in table has — `pvt-dock-views` on the strip,
     * `pvt-dock-view` on each button, `active` on the current one — so it stays a pill
     * group beside the dock's own tabs and follows the theme.
     */
    toolbar?: (tab: DockTabHandle) => HTMLElement | HTMLElement[]
    /**
     * Display order in the strip, ascending. Equal orders keep registration order —
     * and since plugins install after the UI is built, a plugin's tabs land after the
     * built-in ones without having to say so.
     * @default 0
     */
    order?: number
    /**
     * Called when this tab comes to the front, and when it leaves. A tab that watches
     * live data should stop working in `onDeactivate` and catch up in `onActivate`:
     * nothing else tells it that it is off screen.
     */
    onActivate?: (tab: DockTabHandle) => void
    onDeactivate?: (tab: DockTabHandle) => void
}

/** A {@link DockTab} once registered: its `id` is resolved. */
export interface RegisteredDockTab extends DockTab {
    id: string
}

/**
 * The data dock's configuration. Everything here is read-only behaviour: the table
 * reflects and selects, and never changes the graph. Hiding, pinning and restoring stay
 * with the sidebar's bulk actions and the filter panel.
 *
 * @example
 * ```js
 * UI: { mode: 'full', table: { open: true, height: 0.4,
 *                              sort: { key: 'degree', direction: 'desc' } } }
 * ```
 *
 * @category Main Options
 */
export interface TableOptions {
    /** @default true whenever `UI.table` isn't `false` */
    enabled?: boolean,
    /** Which tabs to offer, in order. @default ['nodes', 'edges'] */
    tabs?: TableTab[],
    /**
     * The node columns. Omit to have them resolved for you: from declared
     * {@link FilterOptions.facets} if there are any, otherwise by scanning node data.
     */
    columns?: TableColumn[],
    /** The edge columns, on the same terms as {@link TableOptions.columns}. */
    edgeColumns?: TableColumn<Edge>[],
    /**
     * Whether the dock starts expanded. Three states, because the collapsed bar is the
     * control that opens it:
     *
     * - `true` — present and expanded, showing the grid.
     * - `false` — not present at all, for a canvas with no dock. `Shift+T` still brings
     *   it in.
     * - **unset (default)** — present, folded to its header bar. The bar is the
     *   affordance, which is why there is no toolbar button for the dock.
     */
    open?: boolean,
    /**
     * Folded away to just its header bar. `'auto'` follows the room available, until the
     * first explicit collapse or expand hands control to the user for good.
     * @default 'auto'
     */
    collapsed?: boolean | 'auto',
    /**
     * The dock's height: a pixel count, or a fraction of the canvas between 0 and 1.
     * Clamped so the canvas keeps a usable minimum whatever you ask for.
     * @default 0.35
     */
    height?: number,
    /** Initial sort. @default the first sortable column, ascending */
    sort?: { key: string, direction: TableSortDirection },
    /** What clicking a row does. @default 'select' */
    rowActivate?: 'select' | 'selectAndCenter' | 'none',
    /**
     * Offer the **Apply to graph** button, which hides the elements the column filters
     * leave out — the one thing in the dock that changes what the canvas shows.
     *
     * Nothing happens until it is pressed: narrowing a column is still reading, and the
     * `Visibility` column goes on reporting the truth beside it. Pass `false` for a dock
     * that can never touch the canvas at all.
     *
     * @default true
     */
    filterGraph?: boolean,
    /** Export buttons offered in the dock header. `false` hides them. @default ['csv', 'json'] */
    export?: TableExportFormat[] | false,
    /** Row count above which rows are windowed rather than all rendered. @default 200 */
    virtualizeAbove?: number,
    /**
     * Whether a cluster's nested nodes get rows of their own, as peers of the graph's own
     * nodes, with a `Cluster` column carrying the path they came from. A **Nested nodes**
     * switch in the header takes them back out for a reader who only wants the top level.
     *
     * They are listed flat rather than as a tree on purpose: the dock exists to answer
     * questions the canvas cannot — which are the hubs, which are over a threshold — and
     * that only keeps working if a sort or a filter reaches every row equally.
     *
     * A nested node is not a node of this graph: the canvas draws it from a separate
     * subgraph, so it has no dot of its own here and its `Visibility` reads `nested` while
     * any cluster above it is shut. Pass `false` for a dock that never lists them, where
     * `Children` is all a cluster's row says about its contents.
     *
     * @default true (the `Cluster` column appears only on a graph that has clusters)
     */
    nested?: boolean,
}

/** Which set of rows the dock is showing. */
export type TableTab = 'nodes' | 'edges'

export type TableSortDirection = 'asc' | 'desc'

export type TableExportFormat = 'csv' | 'json'

/**
 * One column of the data dock.
 *
 * Deliberately an extension of {@link FilterFacet}: a facet already says how to read a
 * value off an element and what kind of value it is, which is exactly what a column
 * needs. So declaring `UI.filter.facets` describes your data once and the filter panel
 * and the table agree about it.
 *
 * @example
 * ```js
 * { key: 'severity', label: 'Severity', type: 'numberRange', align: 'right', filterable: true }
 * ```
 */
export interface TableColumn<T extends Node | Edge = Node> extends Pick<FilterFacet, 'key' | 'label' | 'type' | 'order'> {
    /**
     * How to read this column off an element. Defaults to `element.getData()[key]`, which
     * is what makes a {@link FilterFacet} usable as a column unchanged.
     */
    accessor?: (element: T) => unknown,
    /** Column width — a pixel count, or any CSS length. @default sized from its content */
    width?: number | string,
    /** @default 'right' for `numberRange`, `'left'` otherwise */
    align?: 'left' | 'right' | 'center',
    /** @default true */
    sortable?: boolean,
    /**
     * Give this column a filter control in its header, typed off its {@link type} — a
     * Min/Max pair for a `numberRange`, a dropdown of the values present for a `select`,
     * a substring box otherwise.
     *
     * It narrows the **rows**; the canvas is left alone unless someone presses the dock's
     * **Apply to graph** button (see {@link TableOptions.filterGraph}), so reading and
     * filtering stay separate acts.
     *
     * @default false for a column you declare — but `true` throughout the **derived**
     * column set, which infers its filters off the types it already inferred. Declare
     * `columns` and you get exactly what you asked for.
     */
    filterable?: boolean,
    /** Start hidden (still listed in the column picker). @default false */
    hidden?: boolean,
    /**
     * Render the cell. A string is inserted as text, an `HTMLElement` as markup.
     * Ignored by export, which always writes the raw value.
     * @default `String(value)`
     */
    format?: (value: unknown, element: T) => string | HTMLElement,
}
