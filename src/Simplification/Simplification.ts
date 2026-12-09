import type { Graph } from '../Graph'
import type { Node } from '../Node'
import type { GraphUIMode } from '../interfaces/GraphUI'
import type { MessageKey } from '../interfaces/I18n'
import type {
    CustomRule, GraphView, GroupInfo, ManualGroupRecord, SimplifyOptions, SimplifyRule, SimplifyRuleSetting, SimplifyRuleStatus,
} from '../interfaces/Simplify'
import { GroupNode } from './GroupNode'
import { defaultGroupStyle, groupRadius } from './groupStyle'
import { chainsPartition, degreePartition, kCorePartition, landingRunOf, landingsPartition, neighboursPartition } from './rules'
import { COMMUNITY_RESOLUTIONS, type CommunityGraph } from '../plugins/analytics/Leiden'
import { findCommunities } from '../SimulationWorkerWrapper'

export const MIN_GROUP_SIZE = 2
export const MAX_GROUP_SIZE = 50
export const MIN_THRESHOLD = 1
export const MAX_THRESHOLD = 10
const DEFAULT_BUILTIN_MIN = 5
const DEFAULT_CUSTOM_MIN = 2
const DEFAULT_THRESHOLD = 2
const DEFAULT_LEVEL = 4
const DEFAULT_OPEN_CONFIRM_ABOVE = 100
const FALLBACK_COLOR = 'var(--pvt-node-color, #007acc)'

type BuiltinKind = Exclude<SimplifyRule['kind'], 'custom'>

/** What a built-in rule says about itself on its card, in the order they are offered. */
const BUILTIN_TEXT: Record<BuiltinKind, { label: MessageKey, description: MessageKey }> = {
    neighbours: { label: 'simplify.builtin.neighbours.label', description: 'simplify.builtin.neighbours.description' },
    chains: { label: 'simplify.builtin.chains.label', description: 'simplify.builtin.chains.description' },
    degree: { label: 'simplify.builtin.degree.label', description: 'simplify.builtin.degree.description' },
    kcore: { label: 'simplify.builtin.kcore.label', description: 'simplify.builtin.kcore.description' },
    communities: { label: 'simplify.builtin.communities.label', description: 'simplify.builtin.communities.description' },
    landings: { label: 'simplify.builtin.landings.label', description: 'simplify.builtin.landings.description' },
    manual: { label: 'simplify.builtin.manual.label', description: 'simplify.builtin.manual.description' },
}

/** Offered in full mode when no rule is declared; Communities only when declared. */
const OFFERED: BuiltinKind[] = ['neighbours', 'chains', 'degree', 'kcore']

/** The rules that fold nodes below a threshold, and what their setting is called. */
const THRESHOLD_LABEL: Partial<Record<BuiltinKind, MessageKey>> = { degree: 'simplify.setting.fewestLinks', kcore: 'simplify.setting.coreStrength' }

/** The communities found for one shape of the graph: each level's key per node id. */
interface CommunityCache {
    signature: string
    levels: Array<Map<string, string>>
}

interface RuleState {
    rule: SimplifyRule
    id: string
    enabled: boolean
    /** Fewer parts than this stay plain nodes; 1 for a threshold rule, which folds any group. */
    minSize: number
    /** A threshold rule's fewest links or core strength. */
    threshold?: number
    /** The Communities level, 1 (fine) to 7 (coarse). */
    level?: number
    /** The last communities found, and the shape a job is running for. */
    communities?: { found?: CommunityCache, pending?: string }
    failed: boolean
    groups: number
    folded: number
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)))

type GroupRef = GroupInfo | GroupNode | string
type NodeRef = Node | string

const refIds = (refs: NodeRef | NodeRef[]): string[] =>
    (Array.isArray(refs) ? refs : [refs]).map(ref => typeof ref === 'string' ? ref : ref.id)

/**
 * Folds nodes that play the same role into one group drawn in their place — `graph.simplify`.
 *
 * Groups are view state. They live here, never in `graph.nodes`; a folded member stays in
 * the data with its `visible` flag, and only its `foldedInto` says the canvas draws it as a
 * group. So edges reroute through `canvasRepresentative()` as they do for a closed cluster.
 *
 * Rules run in order on the drawn graph, after the node filters: each one sees the groups
 * the ones above it made as ordinary nodes. Recomputed before every redraw.
 */
/** Each node's community key, named after the smallest id in it: `ids` come sorted. */
function communityKeys(level: Int32Array, ids: string[]): Map<string, string> {
    const names = new Map<number, string>()
    const keys = new Map<string, string>()
    ids.forEach((id, i) => {
        let name = names.get(level[i])
        if (name === undefined) {
            name = `community\u0001${id}`
            names.set(level[i], name)
        }
        keys.set(id, name)
    })
    return keys
}

export class Simplification {
    private readonly graph: Graph
    private rules: RuleState[] = []
    private groups: GroupNode[] = []
    private readonly pulledOut = new Set<string>()
    /** The ingests asked to land in a group, by run id. */
    private readonly landingRuns = new Set<string>()
    /** The groups made by hand, in the order they were made. */
    private manual: ManualGroupRecord[] = []
    private nextManualId = 1
    /** Told of every change to the hand-made groups, with the list before it. @private */
    manualHistory?: (before: ManualGroupRecord[], act: 'group' | 'ungroup' | 'rename', label: string, members: string[]) => void
    /** Where each folded node sat relative to its group, to put it back there. */
    private readonly offsets = new Map<Node, { dx: number, dy: number }>()
    private readonly listeners = new Set<() => void>()
    private nextGroupId = 1
    private readonly featureEnabled: boolean
    private readonly typeLabelFn?: SimplifyOptions['typeLabel']
    private readonly typeOfFn?: SimplifyOptions['typeOf']
    private readonly colorOfFn?: SimplifyOptions['colorOf']
    private readonly openConfirmAboveValue: number
    /** What the last run produced, to tell listeners only about a real change. */
    private signature = ''
    private destroyed = false
    /** Custom rules whose title threw, reported once each. */
    private readonly titleFailures = new Set<string>()
    /** A search's matches, shown on the groups that hold them. */
    private matches?: { ids: Set<string>, query: string }
    private readonly matchListeners = new Set<() => void>()

    constructor(graph: Graph, options: SimplifyOptions | undefined, mode: GraphUIMode | undefined) {
        this.graph = graph
        this.featureEnabled = options?.enabled !== false
        this.typeLabelFn = options?.typeLabel
        this.typeOfFn = options?.typeOf
        this.colorOfFn = options?.colorOf
        this.openConfirmAboveValue = options?.openConfirmAbove ?? DEFAULT_OPEN_CONFIRM_ABOVE
        if (!this.featureEnabled) return
        const offered = OFFERED.map(kind => ({ kind, enabled: false }))
        const declared = options?.rules ?? (mode === 'full' ? offered : [])
        this.rules = this.buildRules(declared)
    }

    /* ---------- rules ---------- */

    /** Whether the feature is on at all (`UI.simplify.enabled`). */
    isEnabled(): boolean {
        return this.featureEnabled
    }

    /** Replace the rules. Their order is the order they run in. */
    setRules(rules: SimplifyRule[]): void {
        if (!this.featureEnabled) return
        this.rules = this.buildRules(rules)
        if (this.manual.length > 0) this.ensureRule('manual', false)
        if (this.landingRuns.size > 0) this.ensureRule('landings', false)
        this.regroup()
    }

    /** Every rule, in run order, with what it did on the last run. */
    getRules(): SimplifyRuleStatus[] {
        return this.rules.map((state) => {
            const builtin = state.rule.kind === 'custom' ? undefined : BUILTIN_TEXT[state.rule.kind]
            const custom = state.rule.kind === 'custom' ? state.rule : undefined
            const setting = this.settingOf(state)
            return {
                id: state.id,
                kind: state.rule.kind,
                label: builtin ? this.graph.i18n.t(builtin.label) : custom?.label ?? state.id,
                description: builtin ? this.graph.i18n.t(builtin.description) : custom?.description ?? '',
                enabled: state.enabled,
                minSize: setting?.id === 'minSize' ? setting.value : undefined,
                setting,
                custom: state.rule.kind === 'custom',
                groups: state.groups,
                folded: state.folded,
                failed: state.failed,
                computing: state.communities?.pending !== undefined,
            }
        })
    }

    /** A rule's one setting, if it has one. */
    private settingOf(state: RuleState): SimplifyRuleSetting | undefined {
        if (state.level !== undefined) {
            return { id: 'level', label: this.graph.i18n.t('simplify.setting.level'), value: state.level, min: 1, max: COMMUNITY_RESOLUTIONS.length, control: 'slider' }
        }
        if (state.threshold !== undefined) {
            return { id: 'threshold', label: this.graph.i18n.t(THRESHOLD_LABEL[state.rule.kind as BuiltinKind]!), value: state.threshold, min: MIN_THRESHOLD, max: MAX_THRESHOLD, control: 'stepper' }
        }
        if (state.rule.kind === 'manual') return undefined
        if (state.rule.kind === 'custom' && state.rule.minSize === undefined) return undefined
        return { id: 'minSize', label: this.graph.i18n.t('simplify.setting.minSize'), value: state.minSize, min: MIN_GROUP_SIZE, max: MAX_GROUP_SIZE, control: 'stepper' }
    }

    /** Switch one rule on or off. Switching a failed rule back on tries it again. */
    setRuleEnabled(id: string, enabled: boolean): void {
        const state = this.rules.find(candidate => candidate.id === id)
        if (!state || (state.enabled === enabled && !state.failed)) return
        state.enabled = enabled
        state.failed = false
        this.regroup()
    }

    /** Set a rule's smallest group, clamped to 2–50. A rule with another setting has none. */
    setRuleMinSize(id: string, minSize: number): void {
        const state = this.rules.find(candidate => candidate.id === id)
        if (state && this.settingOf(state)?.id === 'minSize') this.applySetting(state, minSize)
    }

    /**
     * Set a rule's one setting, what its stepper or slider does: the smallest group (2–50),
     * the fewest links or core strength (1–10), or the Communities level (1–7).
     */
    setRuleSetting(id: string, value: number): void {
        const state = this.rules.find(candidate => candidate.id === id)
        if (state) this.applySetting(state, value)
    }

    private applySetting(state: RuleState, value: number): void {
        const setting = this.settingOf(state)
        if (!setting || !Number.isFinite(value)) return
        const clamped = clamp(value, setting.min, setting.max)
        if (clamped === setting.value) return
        if (state.level !== undefined) state.level = clamped
        else if (state.threshold !== undefined) state.threshold = clamped
        else state.minSize = clamped
        this.regroup()
    }

    /* ---------- groups ---------- */

    /**
     * Every group from the last run, open ones included, and those a later rule folded
     * again: the group holding one lists its members too. `summary().groups` counts the
     * closed groups the canvas draws.
     */
    getGroups(): GroupInfo[] {
        return this.groups.map(group => group.info)
    }

    /** The group the first rule to fold this node put it in. */
    groupOf(node: Node | string): GroupInfo | undefined {
        const id = typeof node === 'string' ? node : node.id
        return this.groups.find(group => group.info.members.some(member => member.id === id))?.info
    }

    /** The drawn dot of a group, by id. @private */
    getGroupNode(id: string): GroupNode | undefined {
        return this.groups.find(group => group.id === id)
    }

    /** The closed groups the canvas draws. @private */
    getDrawnGroups(): GroupNode[] {
        return this.groups.filter(group => !group.info.open && !group.foldedInto)
    }

    /** The open groups, whose members are back on the canvas. @private */
    getOpenGroupNodes(): GroupNode[] {
        return this.groups.filter(group => group.info.open)
    }

    /**
     * What the canvas holds: `total` top-level nodes pass the filters, `folded` of them sit
     * in closed groups, and `shown` dots are drawn for them, `groups` of which are groups.
     */
    summary(): { shown: number, total: number, groups: number, folded: number } {
        let total = 0
        let folded = 0
        for (const node of this.graph.getMutableNodes()) {
            if (node.childrenDepth !== 0 || !node.visible) continue
            total++
            if (node.foldedInto) folded++
        }
        const groups = this.getDrawnGroups().length
        return { shown: total - folded + groups, total, groups, folded }
    }

    /** Put a group's members back on the canvas. It stays open until closed or dissolved. */
    open(group: GroupRef): void {
        this.setOpen(group, true)
    }

    /** Fold an open group's members back into it. */
    close(group: GroupRef): void {
        this.setOpen(group, false)
    }

    /**
     * Take nodes out of their groups for the session; each stays a plain node until put
     * back. Several at once regroup once.
     */
    pullOut(nodes: NodeRef | NodeRef[]): void {
        let changed = false
        for (const id of refIds(nodes)) {
            if (this.pulledOut.has(id)) continue
            this.pulledOut.add(id)
            changed = true
        }
        if (changed) this.regroup()
    }

    /** Let pulled-out nodes be grouped again. */
    putBack(nodes: NodeRef | NodeRef[]): void {
        let changed = false
        for (const id of refIds(nodes)) changed = this.pulledOut.delete(id) || changed
        if (changed) this.regroup()
    }

    /** Whether a node was pulled out of its group. */
    isPulledOut(node: Node | string): boolean {
        return this.pulledOut.has(typeof node === 'string' ? node : node.id)
    }

    /**
     * Land what this pivot run adds in groups, one per type. Call it with
     * `graph.pivots.candidates(pivotId).runId` before `pivots.ingest`, so the nodes are
     * never drawn loose; calling it after folds them on the next redraw. Adds the Pivot
     * landings rule at the top when it is not declared, and switches it on.
     */
    groupLanding(runId: string): void {
        if (!this.featureEnabled) return
        this.landingRuns.add(runId)
        this.ensureRule('landings', true)
        this.regroup()
    }

    /**
     * An implicit rule, added at the top when not declared: hand-made groups first, then
     * pivot landings. `switchOn` turns a declared one back on.
     */
    private ensureRule(kind: 'manual' | 'landings', switchOn: boolean): void {
        const state = this.rules.find(candidate => candidate.rule.kind === kind)
        if (state) {
            if (switchOn) {
                state.enabled = true
                state.failed = false
            }
            return
        }
        const at = kind === 'landings' && this.rules[0]?.rule.kind === 'manual' ? 1 : 0
        this.rules.splice(at, 0, ...this.buildRules([{ kind }]))
    }

    /** Let what this run added be drawn as plain nodes again. */
    ungroupLanding(runId: string): void {
        if (this.landingRuns.delete(runId)) this.regroup()
    }

    /** Whether this pivot run was asked to land in a group. */
    isLandingGrouped(runId: string): boolean {
        return this.landingRuns.has(runId)
    }

    /* ---------- groups made by hand ---------- */

    /**
     * Fold these nodes into one group of their own, titled `title` (unset or the default
     * label: labelled by its types). A group among them gives its members. A node already
     * in a hand-made group leaves it; annotated nodes and expanded clusters stay out.
     * Returns the new group's id, or nothing when fewer than two nodes can be grouped.
     */
    groupNodes(nodes: Array<Node | string>, title?: string): string | undefined {
        if (!this.featureEnabled) return undefined
        const ids = this.groupableIds(nodes)
        if (ids.length < 2) return undefined
        const before = this.getManualGroups()
        const taken = new Set(ids)
        this.manual = this.manual
            .map(record => ({ ...record, members: record.members.filter(id => !taken.has(id)) }))
            .filter(record => record.members.length >= 2)
        const id = `pvt-manual-${this.nextManualId++}`
        const record = { id, title: this.cleanTitle(title, ids), members: ids }
        this.manual.push(record)
        this.ensureRule('manual', true)
        this.regroup()
        this.manualHistory?.(before, 'group', this.graph.i18n.t('history.entry.grouped', { group: this.recordName(record) }), ids)
        return id
    }

    /** Remove hand-made groups, as one step; their members are drawn as they would be without them. */
    ungroup(groups: GroupRef | GroupRef[]): void {
        const ids = new Set((Array.isArray(groups) ? groups : [groups]).map(group => typeof group === 'string' ? group : group.id))
        const removed = this.manual.filter(record => ids.has(record.id))
        if (removed.length === 0) return
        const before = this.getManualGroups()
        this.manual = this.manual.filter(record => !ids.has(record.id))
        this.regroup()
        const label = removed.length === 1
            ? this.graph.i18n.t('history.entry.ungrouped', { group: this.recordName(removed[0]) })
            : this.graph.i18n.t('history.entry.ungroupedMany', { count: removed.length })
        this.manualHistory?.(before, 'ungroup', label, removed.flatMap(record => record.members))
    }

    /** Retitle a hand-made group; an empty title labels it by its types again. */
    renameGroup(group: GroupRef, title: string): void {
        const id = typeof group === 'string' ? group : group.id
        const record = this.manual.find(candidate => candidate.id === id)
        if (!record) return
        const next = this.cleanTitle(title, record.members)
        if (next === record.title) return
        const before = this.getManualGroups()
        record.title = next
        this.regroup()
        this.manualHistory?.(before, 'rename', this.graph.i18n.t('history.entry.renamed', { group: this.recordName(record) }), record.members)
    }

    /** Whether this group was made by hand. */
    isManual(group: GroupRef): boolean {
        const id = typeof group === 'string' ? group : group.id
        return this.manual.some(record => record.id === id)
    }

    /** The hand-made groups, for a host to save. */
    getManualGroups(): ManualGroupRecord[] {
        return this.manual.map(record => ({ ...record, members: [...record.members] }))
    }

    /** Replace the hand-made groups, as a host restoring them does. Not an undo step. */
    setManualGroups(records: ManualGroupRecord[]): void {
        if (!this.featureEnabled) return
        this.manual = records.map(record => ({ ...record, members: [...record.members] }))
        for (const record of this.manual) {
            const n = Number(/^pvt-manual-(\d+)$/.exec(record.id)?.[1])
            if (n >= this.nextManualId) this.nextManualId = n + 1
        }
        if (this.manual.length > 0) this.ensureRule('manual', false)
        this.regroup()
    }

    /** The label these nodes would get from their types, what the title prompt starts from. */
    defaultTitle(nodes: Array<Node | string>): string {
        const typeOf = this.typeResolver('manual')
        const typeCounts: Record<string, number> = {}
        for (const id of this.groupableIds(nodes)) {
            const node = this.graph.getMutableNode(id)
            const type = (node && typeOf?.(node)) ?? ''
            typeCounts[type] = (typeCounts[type] ?? 0) + 1
        }
        return this.typesLabelOf({ typeCounts })
    }

    /** The real nodes a selection stands for that a hand-made group may hold. */
    groupableIds(nodes: Array<Node | string>): string[] {
        const annotated = this.annotatedIds()
        const ids = new Set<string>()
        for (const ref of nodes) {
            const group = typeof ref === 'string' ? this.getGroupNode(ref) : ref instanceof GroupNode ? ref : undefined
            const members = group ? group.info.members : [typeof ref === 'string' ? this.graph.getMutableNode(ref) : ref]
            for (const node of members) {
                if (!node || node instanceof GroupNode || node.childrenDepth !== 0 || annotated.has(node.id)) continue
                if (node.expanded && node.hasChildren()) continue
                if (this.graph.getMutableNode(node.id) !== node) continue
                ids.add(node.id)
            }
        }
        return [...ids]
    }

    /** Put the list back as it was, for the history. @private */
    restoreManualGroups(records: ManualGroupRecord[]): void {
        this.manual = records.map(record => ({ ...record, members: [...record.members] }))
        if (this.manual.length > 0) this.ensureRule('manual', false)
        this.regroup()
    }

    /** What a history row calls a hand-made group: its title, else its types. */
    private recordName(record: ManualGroupRecord): string {
        return record.title ?? this.defaultTitle(record.members)
    }

    private cleanTitle(title: string | undefined, ids: string[]): string | undefined {
        const trimmed = title?.trim()
        if (!trimmed || trimmed === this.defaultTitle(ids)) return undefined
        return trimmed
    }

    /** The members above which Open asks first (`UI.simplify.openConfirmAbove`). */
    get openConfirmAbove(): number {
        return this.openConfirmAboveValue
    }

    /** The name of one part of a group, `12 × ip` unless `UI.simplify.typeLabel` says otherwise. */
    typeLabel(type: string | undefined, count: number): string {
        if (this.typeLabelFn) return this.typeLabelFn(type, count)
        const i18n = this.graph.i18n
        return i18n.t('simplify.typeLabel', { count, type: type ?? i18n.t('simplify.untyped') })
    }

    /** A group's label: its title, else its parts joined, largest first. */
    labelOf(info: GroupInfo): string {
        return info.title ?? this.typesLabelOf(info)
    }

    /** A group's parts joined, largest first, whatever its title. */
    typesLabelOf(info: Pick<GroupInfo, 'typeCounts'>): string {
        return Object.entries(info.typeCounts)
            .sort((a, b) => b[1] - a[1])
            .map(([type, count]) => this.typeLabel(type === '' ? undefined : type, count))
            .join(', ')
    }

    /** The name a rule goes by on its card, for a group's subtitle. */
    ruleLabel(id: string): string {
        return this.getRules().find(rule => rule.id === id)?.label ?? id
    }

    /** The colour a member of this type is drawn in; `''` is no type. */
    typeColor(info: GroupInfo, type: string): string {
        const typeOf = this.typeResolver(info.rule)
        const member = info.members.find(candidate => (typeOf?.(candidate) ?? '') === type) ?? info.members[0]
        return member ? this.colorOf(member) : FALLBACK_COLOR
    }

    /** The colour a dot is drawn in: `UI.simplify.colorOf`, else a node's style, or a group's own. */
    colorOf(node: Node): string {
        const own = node instanceof GroupNode ? undefined : this.colorOfFn?.(node)
        if (own !== undefined) return own
        const color = node instanceof GroupNode || !this.graph.renderer
            ? node.getStyle().color
            : this.graph.renderer.getNodeStyle(node).color
        return (typeof color === 'function' ? color(node) : color) ?? FALLBACK_COLOR
    }

    /**
     * Mark a search's matches: a closed group holding some draws their share over its ring,
     * and its tooltip counts them. An empty list clears them.
     */
    setMatches(nodes: Node[], query = ''): void {
        this.matches = nodes.length > 0 ? { ids: new Set(nodes.map(node => node.id)), query } : undefined
        for (const listener of [...this.matchListeners]) listener()
    }

    /** The matches set now, for a caller that shows its own for a moment. @private */
    saveMatches(): { ids: Set<string>, query: string } | undefined {
        return this.matches
    }

    /** Put back what {@link saveMatches} returned. @private */
    restoreMatches(saved: { ids: Set<string>, query: string } | undefined): void {
        this.matches = saved
        for (const listener of [...this.matchListeners]) listener()
    }

    /** How many of a group's members are among the matches set. */
    matchesIn(group: GroupInfo | GroupNode): number {
        const matches = this.matches
        if (!matches) return 0
        const info = group instanceof GroupNode ? group.info : group
        return info.members.filter(member => matches.ids.has(member.id)).length
    }

    /** What the matches set were matched on. */
    get matchQuery(): string | undefined {
        return this.matches?.query
    }

    /** Subscribe to changes of the matches set. Returns its own unsubscribe. @private */
    onMatchesChange(listener: () => void): () => void {
        this.matchListeners.add(listener)
        return () => { this.matchListeners.delete(listener) }
    }

    /** Subscribe to changes of the grouping. Returns its own unsubscribe. */
    onChange(listener: () => void): () => void {
        this.listeners.add(listener)
        return () => { this.listeners.delete(listener) }
    }

    /* ---------- the run ---------- */

    /**
     * Recompute every group from the graph as it stands. Returns whether the canvas now
     * holds different dots. Run by the root graph before each redraw.
     * @private
     */
    recompute(): boolean {
        const previous = this.groups
        const previousFold = new Map<Node, GroupNode>()
        for (const node of this.graph.getMutableNodes()) {
            if (node.foldedInto) previousFold.set(node, node.foldedInto as GroupNode)
            node.foldedInto = undefined
        }
        for (const group of previous) {
            if (group.foldedInto) previousFold.set(group, group.foldedInto as GroupNode)
            group.foldedInto = undefined
        }

        const next: GroupNode[] = []
        const claimed = new Set<GroupNode>()
        const active = this.rules.filter(state => state.enabled)
        for (const state of this.rules) {
            state.groups = 0
            state.folded = 0
        }

        if (active.length > 0) {
            const annotated = this.annotatedIds()
            for (const state of active) {
                const view = this.buildView(state, next, annotated)
                let partition: Map<string, string>
                try {
                    partition = this.partitionOf(state, view)
                } catch (error) {
                    console.error(`[Pivotick] Simplify rule "${state.id}" failed and was switched off.`, error)
                    state.enabled = false
                    state.failed = true
                    continue
                }
                for (const group of this.formGroups(state, view, partition, previous, claimed, next)) {
                    group.info.level = state.level
                    next.push(group)
                    state.groups++
                    state.folded += group.info.members.length
                    if (group.info.open) continue
                    for (const part of group.parts) this.fold(part, group, previousFold.get(part) === group)
                }
            }
        }

        this.groups = next
        this.resolveAnchors()
        this.placeReleased(previousFold)
        for (const node of [...this.offsets.keys()]) {
            if (!node.foldedInto) this.offsets.delete(node)
        }

        const signature = this.describe()
        const changed = signature !== this.signature
        this.signature = signature
        if (changed) {
            for (const listener of [...this.listeners]) listener()
            // After the redraw this run is part of: a selected group that is gone leaves the selection.
            queueMicrotask(() => this.dropDissolvedFromSelection())
        }
        return changed
    }

    private partitionOf(state: RuleState, view: GraphView): Map<string, string> {
        switch (state.rule.kind) {
            case 'custom': return state.rule.partition(view)
            case 'chains': return chainsPartition(view, state.minSize)
            case 'degree': return degreePartition(view, state.threshold!)
            case 'kcore': return kCorePartition(view, state.threshold!)
            case 'communities': return this.communitiesPartition(state, view)
            case 'landings': return landingsPartition(view, this.landingRuns)
            case 'manual': return this.manualPartition(view)
            default: return neighboursPartition(view)
        }
    }

    /** Each hand-made group's members still on the canvas, keyed by the group's id. */
    private manualPartition(view: GraphView): Map<string, string> {
        const recordOf = new Map<string, string>()
        for (const record of this.manual) for (const id of record.members) recordOf.set(id, record.id)
        const partition = new Map<string, string>()
        for (const node of view.nodes) {
            const id = recordOf.get(node.id)
            if (id !== undefined) partition.set(node.id, id)
        }
        return partition
    }

    /**
     * The communities for the graph as it stands. When its shape changed, a job starts and
     * the last communities found stay meanwhile, for the nodes still here.
     */
    private communitiesPartition(state: RuleState, view: GraphView): Map<string, string> {
        const cache = state.communities!
        const dots = new Set<Node>(view.nodes)
        for (const node of view.nodes) {
            for (const neighbour of view.inNeighbours(node)) dots.add(neighbour)
            for (const neighbour of view.outNeighbours(node)) dots.add(neighbour)
        }
        const ordered = [...dots].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
        const index = new Map(ordered.map((node, i) => [node, i]))
        const edges: number[] = []
        for (const node of ordered) {
            for (const out of view.outNeighbours(node)) {
                const to = index.get(out)
                if (to !== undefined) edges.push(index.get(node)!, to)
            }
        }
        const ids = ordered.map(node => node.id)
        const signature = `${ids.join(',')}|${edges.join(',')}`
        if (cache.found?.signature !== signature && cache.pending !== signature) {
            cache.pending = signature
            const graph: CommunityGraph = { nodeCount: ids.length, edges: Int32Array.from(edges) }
            const useWorker = state.rule.kind === 'communities' && state.rule.useWorker !== false
            findCommunities(graph, COMMUNITY_RESOLUTIONS, useWorker).then((levels) => {
                if (this.destroyed || cache.pending !== signature) return
                cache.found = { signature, levels: levels.map(level => communityKeys(level, ids)) }
                cache.pending = undefined
                this.regroup()
            }, (error) => {
                if (this.destroyed || cache.pending !== signature) return
                console.error(`[Pivotick] Simplify rule "${state.id}" failed and was switched off.`, error)
                cache.pending = undefined
                state.enabled = false
                state.failed = true
                this.regroup()
            })
        }
        const keys = cache.found?.levels[state.level! - 1]
        const partition = new Map<string, string>()
        if (!keys) return partition
        for (const node of view.nodes) {
            const key = keys.get(node.id)
            if (key !== undefined) partition.set(node.id, key)
        }
        return partition
    }

    /** Stop acting on jobs still running. @private */
    destroy(): void {
        this.destroyed = true
        this.listeners.clear()
        this.matchListeners.clear()
    }

    private dropDissolvedFromSelection(): void {
        const interaction = this.graph.renderer?.getGraphInteraction()
        if (!interaction) return
        const live = new Set(this.groups)
        const gone = interaction.getSelectedNodes()
            .filter(({ node }) => node instanceof GroupNode && !live.has(node))
        if (gone.length === 0) return
        if (gone.length === interaction.getSelectedNodes().length) interaction.clearNodeSelectionList()
        else interaction.removeNodesFromSelection(gone)
    }

    private buildRules(rules: SimplifyRule[]): RuleState[] {
        const seen = new Set<string>()
        const states: RuleState[] = []
        for (const rule of rules) {
            const id = rule.kind === 'custom' ? rule.id : rule.kind
            if (seen.has(id)) {
                console.warn(`[Pivotick] Simplify rule "${id}" is declared twice; the second is ignored.`)
                continue
            }
            seen.add(id)
            const threshold = rule.kind === 'degree' ? rule.minDegree : rule.kind === 'kcore' ? rule.k : undefined
            const isThreshold = rule.kind === 'degree' || rule.kind === 'kcore'
            const isCommunities = rule.kind === 'communities'
            const fallbackMin = rule.kind === 'custom' || rule.kind === 'landings' ? DEFAULT_CUSTOM_MIN : DEFAULT_BUILTIN_MIN
            states.push({
                rule,
                id,
                enabled: rule.enabled !== false,
                minSize: isThreshold ? 1
                    : isCommunities || rule.kind === 'manual' ? MIN_GROUP_SIZE
                        : clamp(rule.minSize ?? fallbackMin, MIN_GROUP_SIZE, MAX_GROUP_SIZE),
                threshold: isThreshold ? clamp(threshold ?? DEFAULT_THRESHOLD, MIN_THRESHOLD, MAX_THRESHOLD) : undefined,
                level: isCommunities ? clamp(rule.level ?? DEFAULT_LEVEL, 1, COMMUNITY_RESOLUTIONS.length) : undefined,
                communities: isCommunities ? {} : undefined,
                failed: false,
                groups: 0,
                folded: 0,
            })
        }
        return states
    }

    /** Redraw after a change made here, through the funnel every visible change takes. */
    private regroup(): void {
        this.graph.onChange()
    }

    private setOpen(ref: GroupRef, open: boolean): void {
        const id = typeof ref === 'string' ? ref : ref.id
        const group = this.getGroupNode(id)
        if (!group || group.info.open === open) return
        group.info.open = open
        this.regroup()
        // As a cluster does: a little heat to make room, and the fit if asked for.
        const simulation = this.graph.simulation
        if (simulation?.isEnabled()) simulation.reheat(open ? 0.1 : 0.05)
        if (simulation?.isFitViewOnExpandCollapse()) this.graph.renderer?.fitAndCenterWhenSettled()
    }

    /** Nodes with a note attached, which are never grouped. */
    private annotatedIds(): Set<string> {
        const ids = new Set<string>()
        for (const note of this.graph.noteManager.getNotes()) {
            const attached = note.getAttachedElement()
            if (attached?.type === 'node') ids.add(attached.id)
        }
        return ids
    }

    /**
     * The graph the next rule sees: every dot on the main canvas, with the lines between
     * them. A line counts while both its real ends pass the filters, whatever its layer.
     */
    private buildView(state: RuleState, made: GroupNode[], annotated: Set<string>): GraphView {
        const dots: Node[] = this.graph.getMutableNodes()
            .filter(node => node.childrenDepth === 0 && node.visible && !node.foldedInto)
        for (const group of made) {
            if (!group.info.open && !group.foldedInto) dots.push(group)
        }

        const ins = new Map<Node, Set<Node>>()
        const outs = new Map<Node, Set<Node>>()
        const link = (map: Map<Node, Set<Node>>, key: Node, value: Node) => {
            const set = map.get(key)
            if (set) set.add(value)
            else map.set(key, new Set([value]))
        }
        for (const edge of this.graph.getMutableEdges()) {
            if (!edge.visibleIgnoringLayer || !this.graph.edgeCounts(edge)) continue
            const from = edge.from.canvasRepresentative()
            const to = edge.to.canvasRepresentative()
            if (from === to) continue
            link(outs, from, to)
            link(ins, to, from)
        }

        const typeOf = this.typeResolver(state.id)
        const nodes = dots.filter(node =>
            !annotated.has(node.id)
            && !this.pulledOut.has(node.id)
            && !(node.expanded && node.hasChildren()))

        return {
            nodes,
            inNeighbours: (node) => [...ins.get(node) ?? []],
            outNeighbours: (node) => [...outs.get(node) ?? []],
            typeOf: (node) => node instanceof GroupNode ? this.typeOf(node) : typeOf?.(node),
            groupOf: (node) => node instanceof GroupNode ? node.info : undefined,
        }
    }

    /**
     * @private
     * What a node is typed by outside any one rule: a group by its members, a node by
     * `UI.simplify.typeOf`, else `nodeTypeAccessor`.
     */
    public typeOf(node: Node): string | undefined {
        if (node instanceof GroupNode) {
            const types = Object.keys(node.info.typeCounts)
            return types.length === 1 ? (types[0] === '' ? undefined : types[0]) : '\u0000mixed'
        }
        return this.typeResolver('')?.(node)
    }

    /** What a rule types a real node by: its own `typeOf`, else `UI.simplify.typeOf`, else `nodeTypeAccessor`. */
    private typeResolver(ruleId: string): ((node: Node) => string | undefined) | undefined {
        const rule = this.rules.find(state => state.id === ruleId)?.rule
        const own = rule && (rule.kind === 'neighbours' || rule.kind === 'chains' || rule.kind === 'landings')
            ? rule.typeOf : undefined
        return own ?? this.typeOfFn ?? this.graph.getOptions().render?.nodeTypeAccessor
    }

    /** Turn one rule's partition into groups, keeping each one's identity where it can. */
    private formGroups(state: RuleState, view: GraphView, partition: Map<string, string>, previous: GroupNode[], claimed: Set<GroupNode>, placed: GroupNode[]): GroupNode[] {
        const byId = new Map(view.nodes.map(node => [node.id, node]))
        const buckets = new Map<string, Node[]>()
        for (const [id, key] of partition) {
            const node = byId.get(id)
            if (!node || typeof key !== 'string') continue
            const bucket = buckets.get(key)
            if (bucket) bucket.push(node)
            else buckets.set(key, [node])
        }

        const formed: GroupNode[] = []
        for (const [key, parts] of buckets) {
            if (parts.length < state.minSize) continue
            const members = parts.flatMap(part => part instanceof GroupNode ? part.info.members : [part])
            const inherited = this.inherit(state.id, key, members, previous, claimed)
            // A hand-made group is drawn under its own id, so the API and history can name it.
            const group = inherited ?? this.createGroup(state.id, parts, state.rule.kind === 'manual' ? key : undefined)
            if (state.rule.kind === 'manual') group.info.title = this.manual.find(record => record.id === key)?.title
            if (state.rule.kind === 'landings') group.info.landing = this.landingOf(landingRunOf(key), members)
            claimed.add(group)
            group.key = key
            group.parts = parts
            group.info.members = members
            group.info.typeCounts = this.countTypes(parts, view)
            group.info.anchors = this.anchorsOf(parts, view)
            if (state.rule.kind === 'custom') group.info.title = this.customTitle(state.rule, key, group.info)
            if (!inherited && state.rule.kind === 'manual') this.placeAtClearCentroid(group, [...placed, ...formed])
            else if (!inherited) this.keepOffAnchors(group, [...placed, ...formed])
            this.applyStyle(group)
            formed.push(group)
        }
        return formed
    }

    /** A custom rule's name for a group, or none: then the group shows its types. */
    private customTitle(rule: CustomRule, key: string, info: GroupInfo): string | undefined {
        if (!rule.title) return undefined
        info.title = undefined
        try {
            const title = rule.title(key, info)
            return typeof title === 'string' && title.trim() !== '' ? title : undefined
        } catch (error) {
            if (!this.titleFailures.has(rule.id)) console.error(`[Pivotick] Simplify rule "${rule.id}" could not name a group.`, error)
            this.titleFailures.add(rule.id)
            return undefined
        }
    }

    /** A landings group's run, with the pivot its members were vouched for by. */
    private landingOf(runId: string, members: Node[]): GroupInfo['landing'] {
        const pivotId = members.map(member => member.landing()).find(landing => landing?.runId === runId)?.pivotId
        if (pivotId === undefined) return undefined
        return { runId, pivotId, pivotLabel: this.graph.pivots.get(pivotId)?.label ?? pivotId }
    }

    /**
     * The previous group this one continues: the same rule and key, else one it holds more
     * than half the members of. That group lends its id, position and open state.
     */
    private inherit(rule: string, key: string, members: Node[], previous: GroupNode[], claimed: Set<GroupNode>): GroupNode | undefined {
        const candidates = previous.filter(group => group.info.rule === rule && !claimed.has(group))
        const sameKey = candidates.find(group => group.key === key)
        if (sameKey) return sameKey
        const ids = new Set(members.map(member => member.id))
        let best: GroupNode | undefined
        let bestOverlap = 0
        for (const group of candidates) {
            const overlap = group.info.members.filter(member => ids.has(member.id)).length
            if (overlap * 2 > group.info.members.length && overlap > bestOverlap) {
                best = group
                bestOverlap = overlap
            }
        }
        return best
    }

    /** A new, closed group, placed at its parts' centroid and never pinned. */
    private createGroup(rule: string, parts: Node[], id?: string): GroupNode {
        const group = new GroupNode(id ?? `pvt-group-${this.nextGroupId++}`, rule)
        const placed = parts.filter(part => typeof part.x === 'number' && typeof part.y === 'number')
        if (placed.length) {
            group.x = placed.reduce((sum, part) => sum + (part.x as number), 0) / placed.length
            group.y = placed.reduce((sum, part) => sum + (part.y as number), 0) / placed.length
        }
        return group
    }

    /**
     * A hub's leaves are centred on the hub, so their centroid lands on it. Then the group
     * takes the place of the member nearest that centroid instead.
     */
    private keepOffAnchors(group: GroupNode, placed: GroupNode[]): void {
        if (typeof group.x !== 'number' || typeof group.y !== 'number') return
        const clearance = groupRadius(group.info.members.length)
        const anchorUnder = (x: number, y: number, margin: number) => group.info.anchors.find(anchor =>
            typeof anchor.x === 'number' && typeof anchor.y === 'number'
            && Math.hypot(anchor.x - x, anchor.y - y) < anchor.getLayoutRadius() + margin)
        const cx = group.x
        const cy = group.y
        const under = anchorUnder(cx, cy, clearance)
        if (!under) return
        let nearest: Node | undefined
        let best = Infinity
        for (const part of group.parts) {
            if (typeof part.x !== 'number' || typeof part.y !== 'number') continue
            const distance = Math.hypot(part.x - cx, part.y - cy)
            if (distance < best) {
                best = distance
                nearest = part
            }
        }
        if (nearest && !anchorUnder(nearest.x as number, nearest.y as number, 0)) {
            group.x = nearest.x
            group.y = nearest.y
            return
        }
        this.placeBeside(group, under, clearance, placed)
    }

    /**
     * Every part sits on the anchor, as nodes a pivot added together do: the group takes
     * the first clear spot on rings around that anchor.
     */
    private placeBeside(group: GroupNode, anchor: Node, radius: number, placed: GroupNode[]): void {
        this.placeClear(group, anchor.x as number, anchor.y as number, anchor.getLayoutRadius() + radius * 2, radius, placed, false)
    }

    /**
     * A hand-made group's members can sit anywhere, so their centroid may land on any dot:
     * the group takes it if clear, else the nearest clear spot around it.
     */
    private placeAtClearCentroid(group: GroupNode, placed: GroupNode[]): void {
        if (typeof group.x !== 'number' || typeof group.y !== 'number') return
        const radius = groupRadius(group.info.members.length)
        this.placeClear(group, group.x, group.y, radius * 2, radius, placed, true)
    }

    /** The first spot clear of every dot, on rings `gap` apart around (cx, cy). */
    private placeClear(group: GroupNode, cx: number, cy: number, gap: number, radius: number, placed: GroupNode[], centreFirst: boolean): void {
        const parts = new Set(group.parts)
        const others: Array<{ x: number, y: number, r: number }> = []
        const add = (node: Node) => {
            if (typeof node.x === 'number' && typeof node.y === 'number') others.push({ x: node.x, y: node.y, r: node.getLayoutRadius() })
        }
        for (const node of this.graph.getMutableNodes()) {
            if (node.childrenDepth === 0 && node.visible && !node.foldedInto && !parts.has(node)) add(node)
        }
        for (const other of placed) if (other !== group) add(other)
        // A radius of air between the rims, so two clear dots never read as touching.
        const clear = (x: number, y: number) => others.every(spot => Math.hypot(spot.x - x, spot.y - y) >= spot.r + radius * 2)

        if (centreFirst && clear(cx, cy)) return
        for (let ring = 1; ring <= 6; ring++) {
            const distance = gap * ring
            const steps = 8 * ring
            for (let i = 0; i < steps; i++) {
                const angle = -Math.PI / 2 + (i * 2 * Math.PI) / steps
                const x = cx + distance * Math.cos(angle)
                const y = cy + distance * Math.sin(angle)
                if (!clear(x, y)) continue
                group.x = x
                group.y = y
                return
            }
        }
    }

    private countTypes(parts: Node[], view: GraphView): Record<string, number> {
        const counts: Record<string, number> = {}
        for (const part of parts) {
            if (part instanceof GroupNode) {
                for (const [type, n] of Object.entries(part.info.typeCounts)) counts[type] = (counts[type] ?? 0) + n
                continue
            }
            const type = view.typeOf(part) ?? ''
            counts[type] = (counts[type] ?? 0) + 1
        }
        return counts
    }

    private anchorsOf(parts: Node[], view: GraphView): Node[] {
        const inside = new Set(parts)
        const anchors = new Set<Node>()
        for (const part of parts) {
            for (const neighbour of [...view.inNeighbours(part), ...view.outNeighbours(part)]) {
                if (!inside.has(neighbour)) anchors.add(neighbour)
            }
        }
        return [...anchors]
    }

    /**
     * A group's anchors as the canvas draws them: an anchor a rule folded since, into a
     * chain's heads or a later rule's group, reads as that group.
     */
    private resolveAnchors(): void {
        for (const group of this.groups) {
            const drawn = new Set(group.info.anchors.map(anchor => anchor.canvasRepresentative()))
            drawn.delete(group)
            group.info.anchors = [...drawn]
        }
    }

    /** Rebuild a group's style and label when what they show has changed. */
    private applyStyle(group: GroupNode): void {
        const info = group.info
        const label = this.labelOf(info)
        const signature = `${label}|${JSON.stringify(info.typeCounts)}`
        if (signature === group.styleSignature) return
        group.styleSignature = signature
        group.setData({ label, count: info.members.length })

        const colorOf = (type: string) => this.typeColor(info, type)
        const base = defaultGroupStyle(info, label, colorOf)
        const custom = this.graph.getOptions().render?.groupStyle?.(info, base)
        group.setStyle(custom ? { ...base, ...custom } : base)
        group.markDirty()
    }

    /** Fold a part into its group, remembering where it sat relative to it. */
    private fold(part: Node, group: GroupNode, wasHere: boolean): void {
        part.foldedInto = group
        if (wasHere && this.offsets.has(part)) return
        const placed = typeof part.x === 'number' && typeof part.y === 'number'
            && typeof group.x === 'number' && typeof group.y === 'number'
        // Folded before it was ever laid out: it is given a place when it leaves.
        if (!placed) return void this.offsets.delete(part)
        this.offsets.set(part, { dx: (part.x as number) - (group.x as number), dy: (part.y as number) - (group.y as number) })
    }

    /**
     * A node leaving a group comes back where it sat relative to it, so a group that moved
     * brings its members along. A pinned one returns to its pin, which the simulation holds.
     * One with no place of its own, or whose place another member already took (nodes added
     * together start on one point), goes to the next free point of a spiral around the group.
     */
    private placeReleased(previousFold: Map<Node, GroupNode>): void {
        const released = new Map<GroupNode, Node[]>()
        for (const [node, group] of previousFold) {
            if (node.foldedInto || typeof group.x !== 'number' || typeof group.y !== 'number') continue
            const nodes = released.get(group)
            if (nodes) nodes.push(node)
            else released.set(group, [node])
        }
        for (const [group, nodes] of released) this.placeAround(group, nodes)
    }

    private placeAround(group: GroupNode, nodes: Node[]): void {
        const taken: Array<{ x: number, y: number, r: number }> = []
        const clear = (x: number, y: number, r: number) =>
            taken.every(spot => Math.hypot(spot.x - x, spot.y - y) >= spot.r + r)
        const crowded: Node[] = []
        for (const node of nodes) {
            const r = node.getLayoutRadius()
            const pinned = typeof node.fx === 'number' && typeof node.fy === 'number'
            const offset = this.offsets.get(node)
            const x = pinned ? node.fx! : offset ? group.x! + offset.dx : undefined
            const y = pinned ? node.fy! : offset ? group.y! + offset.dy : undefined
            if (x === undefined || y === undefined || (!pinned && !clear(x, y, r))) {
                crowded.push(node)
                continue
            }
            this.place(node, x, y)
            taken.push({ x, y, r })
        }
        if (crowded.length === 0) return

        // A sunflower spiral: evenly packed at any count, neighbours about three radii apart.
        const radius = Math.max(...crowded.map(node => node.getLayoutRadius()))
        const step = (3 * radius) / Math.sqrt(Math.PI)
        const golden = Math.PI * (3 - Math.sqrt(5))
        let slot = 0
        for (const node of crowded) {
            const r = node.getLayoutRadius()
            let x: number
            let y: number
            do {
                const distance = step * Math.sqrt(slot + 0.5)
                x = group.x! + distance * Math.cos(slot * golden)
                y = group.y! + distance * Math.sin(slot * golden)
                slot++
            } while (!clear(x, y, r))
            this.place(node, x, y)
            taken.push({ x, y, r })
        }
    }

    private place(node: Node, x: number, y: number): void {
        node.x = x
        node.y = y
        node.vx = 0
        node.vy = 0
    }

    private describe(): string {
        const groups = this.groups.map(group => `${group.id}:${group.info.members.length}:${group.info.open ? 1 : 0}:${group.foldedInto?.id ?? ''}`)
        const rules = this.rules.map(state => `${state.id}:${state.enabled ? 1 : 0}:${state.minSize}:${state.threshold ?? ''}:${state.level ?? ''}:${state.communities?.pending ? 1 : 0}:${state.failed ? 1 : 0}:${state.groups}:${state.folded}`)
        return `${groups.join(',')}|${rules.join(',')}`
    }
}

