import { Graph } from './Graph'
import { Node } from './Node'
import { Edge } from './Edge'
import { Note } from './Note'
import { ColorPaletteMapper } from './plugins/colors/ColorPaletteMapper'
import { UIComponent } from './ui/UIComponent'
import { Flyout } from './ui/elements/Flyout/Flyout'
import { minimap } from './plugins/minimap'
import { tableColumns } from './ui/elements/Table/TableColumns'
import { messagesEn } from './i18n/en'
import { bundledMessages, messagesAr, messagesDe, messagesEs, messagesFr, messagesJa, messagesNl, messagesPt, messagesZh } from './i18n/locales'
import './styles/style.scss'

// @ts-expect-error Make usage of browser build easier
Graph.Node = Node
// @ts-expect-error Make usage of browser build easier
Graph.Edge = Edge
// @ts-expect-error Make usage of browser build easier
Graph.Note = Note
// @ts-expect-error Make usage of browser build easier
Graph.ColorPaletteMapper = ColorPaletteMapper
// @ts-expect-error Make usage of browser build easier
Graph.UIComponent = UIComponent
// @ts-expect-error Make usage of browser build easier
Graph.Flyout = Flyout
// @ts-expect-error Make usage of browser build easier
Graph.minimap = minimap
// @ts-expect-error Make usage of browser build easier
Graph.tableColumns = tableColumns
// @ts-expect-error Make usage of browser build easier
Graph.messagesEn = messagesEn
// @ts-expect-error Make bundled catalogues available in browser builds
Graph.bundledMessages = bundledMessages
// @ts-expect-error Make bundled catalogues available in browser builds
Graph.messagesAr = messagesAr
// @ts-expect-error Make bundled catalogues available in browser builds
Graph.messagesDe = messagesDe
// @ts-expect-error Make bundled catalogues available in browser builds
Graph.messagesEs = messagesEs
// @ts-expect-error Make bundled catalogues available in browser builds
Graph.messagesFr = messagesFr
// @ts-expect-error Make bundled catalogues available in browser builds
Graph.messagesJa = messagesJa
// @ts-expect-error Make bundled catalogues available in browser builds
Graph.messagesNl = messagesNl
// @ts-expect-error Make bundled catalogues available in browser builds
Graph.messagesPt = messagesPt
// @ts-expect-error Make bundled catalogues available in browser builds
Graph.messagesZh = messagesZh

// export default Graph

// Named exports (still available for modular imports)
export { Graph as Pivotick, Node, Edge, Note, ColorPaletteMapper, UIComponent, Flyout, minimap, tableColumns, messagesEn }
export { bundledMessages, messagesAr, messagesDe, messagesEs, messagesFr, messagesJa, messagesNl, messagesPt, messagesZh }
export type { UIPhase } from './ui/UIComponent'
export type { PivotickPlugin, PluginContext } from './interfaces/Plugin'
export type { MinimapOptions, MinimapPosition } from './plugins/minimap'
export type { GraphBounds, ViewportTarget } from './GraphRenderer'
export type { TableOptions, TableColumn, TableTab, TableSortDirection, TableExportFormat } from './interfaces/GraphUI'
export type { DockTab, DockTabHandle } from './interfaces/GraphUI'
export type { TopBar, TopBarAction, TopBarActionContext } from './interfaces/GraphUI'
export type { RailModeDefinition, RailTool } from './interfaces/GraphUI'
export type { TooltipKind, TooltipKinds } from './interfaces/GraphUI'
export type { RailMode, RailModeKind, ModeState } from './ui/ModeStore'
export type { TableVisibility } from './ui/elements/Table/TableColumns'
export type { NodeBorderBox } from './Node'
export type { NoteOptions, NoteSurface, AttachedElement } from './Note'
export type {
    PivotDefinition, PivotSummary, PivotFacet, PivotNarrowing, NarrowingFacetType, PivotResult,
    PivotContext, PivotRunOutcome, PivotRefusal, PivotCandidate, PivotCandidateEdge,
    PivotCandidateSet, PivotRun, PivotRestageRecord,
    PivotSavePayload, PivotSaveContext, PivotSaveOptions, PivotSaveOutcome, PivotSaveReport, PivotSaveSelection,
} from './interfaces/Pivot'
export type { PivotManager, PivotChange } from './PivotManager'
export type {
    GraphHistoryLike, HistoryAct, HistoryEffect, HistoryEntry, HistoryKind, HistoryPreview,
} from './interfaces/History'
export type { GraphHistory } from './GraphHistory'
export type {
    SimplifyOptions, SimplifyRule, NeighboursRule, ChainsRule, DegreeRule, KCoreRule, CommunitiesRule, LandingsRule, ManualRule, ManualGroupRecord, CustomRule, SimplifyRuleSetting, GroupInfo, GraphView, SimplifyRuleStatus,
} from './interfaces/Simplify'
export type { Simplification } from './Simplification/Simplification'
export type { GraphExport } from './export/GraphExport'
export type { ExportArea, ExportFormat, ExportOptions } from './interfaces/Export'
export type { IngestContext, IngestDecision } from './interfaces/InterractionCallbacks'
export type { I18n } from './i18n/I18n'
export type { I18nOptions, Messages, MessageKey, MessageValue, MessageParams, PluralForms } from './interfaces/I18n'
