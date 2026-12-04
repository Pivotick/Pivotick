import { Edge, type EdgeData } from '../Edge'
import type { Graph } from '../Graph'
import type { GraphInteractionContext } from '../interfaces/GraphInteractions'
import type {
    EdgeCreateContext,
    EdgeCreateOrigin,
    EdgeLabelPromptOptions,
    EdgePromptDataOptions,
    InterractionCallbacks,
} from '../interfaces/InterractionCallbacks'
import type { PartialEdgeFullStyle } from '../interfaces/RendererOptions'
import { Node } from '../Node'
import { Note } from '../Note'
import { generateSafeDomId } from '../utils/ElementCreation'
import { promptEdgeData, promptEdgeLabel } from './EdgeLabelPrompt'
import { EdgeCreationSession, type ConnectionMode } from './EdgeCreationSession'
import { promptingOf, runHook, type BusyAnchor } from './HookBusy'

type Events = 'start' | 'stop'

/** Normalised form of an {@link InterractionCallbacks.onBeforeEdgeCreate} return value. */
type ResolvedDecision = {
    accept: boolean
    data?: EdgeData
    style?: PartialEdgeFullStyle
    id?: string
    directed?: boolean | null
    persisted?: boolean
}

/** How {@link GraphConnectManager.connect} was asked, and where its busy cue sits. */
export interface ConnectOptions {
    /** What asked: the gesture, or the node menu's *Connect to…*. Handed to the hook as `ctx.origin`. */
    origin: EdgeCreateOrigin
    /** Where the busy cue sits while the hook decides. @default the canvas's bottom-centre */
    anchor?: BusyAnchor
    /** Aborting takes the busy cue down, as Escape does mid-decision. */
    signal?: AbortSignal
}

export class GraphConnectManager {

    private graph: Graph

    private activeSession: EdgeCreationSession | null = null
    private modeActive = false
    private deferUIActivation = false
    private currentMode: ConnectionMode | null = null
    /** Takes away the Escape binding registered while a connection is armed. */
    private releaseEscape: (() => void) | null = null

    private listeners = {
        start: new Set<(connectManager: GraphConnectManager) => void>(),
        stop: new Set<(connectManager: GraphConnectManager) => void>(),
    }
    

    public constructor(graph: Graph) {

        this.graph = graph
    }

    public on(event: Events, callback: (connectManager: GraphConnectManager) => void): void {

        this.listeners[event].add(callback)
    }

    public off(event: Events, callback: (connectManager: GraphConnectManager) => void): void {

        this.listeners[event].delete(callback)
    }

    public startClickConnection(deferUI = false): void {

        this.deferUIActivation = deferUI
        if (this.modeActive) return

        this.modeActive = true

        this.activeSession = new EdgeCreationSession(
            this.graph,
            this,
            this.currentMode!,
            !this.deferUIActivation
        )
        this.activeSession.start()

        if (this.currentMode === 'node-edge') {
            this.graph.simulation.disable()
        }

        // Escape leaves the mode in every UI mode, not only where the tool panel is drawn.
        // It shadows the other Escape bindings while the connection is armed.
        this.releaseEscape = this.graph.UIManager?.keyManager.register({
            key: 'Escape',
            callback: () => this.exitClickConnectionMode(),
            shadows: true,
        }) ?? null

        this.listeners.start.forEach(cb => cb(this))
    }

    public startNodeClickConnection(): void {

        this.currentMode = 'node-edge'
        this.exitClickConnectionMode()
        this.startClickConnection()

        this.graph.renderer.getGraphInteraction().on('nodeClick', this.nodeClickCB)
        this.graph.renderer.getGraphInteraction().on('nodePointerDown', this.nodePointerDownCB)
    }

    public startNoteClickConnection(): void {

        this.currentMode = 'note-link'
        this.exitClickConnectionMode()
        this.startClickConnection(true)

        this.graph.renderer.getGraphInteraction().on('nodeClick', this.nodeClickCB)

        this.graph.renderer.getGraphInteraction().on('noteHandleClick', this.noteHandleClickCB)
        this.graph.renderer.getGraphInteraction().on('noteHandlePointerDown', this.noteHandlePointerDownCB)
    }

    public cancel(): void {
        this.exitClickConnectionMode()
    }

    public restart(): void {

        if (!this.modeActive) {
            this.startClickConnection()
            return
        }

        this.finishInteraction(true)
    }

    public finishInteraction(continueInteraction = false): void {
        this.activeSession?.cancel()
        if (!continueInteraction) {
            this.activeSession = null
            return
        }

        this.activeSession = new EdgeCreationSession(
            this.graph,
            this,
            this.currentMode!,
            !this.deferUIActivation
        )
        this.activeSession.start()
    }

    public exitClickConnectionMode(): void {

        this.modeActive = false
        this.releaseEscape?.()
        this.releaseEscape = null

        if (this.currentMode === 'node-edge') {
            this.graph.simulation.enable()
        }

        this.activeSession?.cancel()
        this.activeSession = null

        this.listeners.stop.forEach(cb => cb(this))

        this.graph.renderer.getGraphInteraction().off('nodeClick', this.nodeClickCB)
        this.graph.renderer.getGraphInteraction().off('nodePointerDown', this.nodePointerDownCB)

        this.graph.renderer.getGraphInteraction().off('noteHandleClick', this.noteHandleClickCB)
        this.graph.renderer.getGraphInteraction().off('noteHandlePointerDown', this.noteHandlePointerDownCB)
    }

    private resetSession(): void {
        this.activeSession?.cancel()
        this.activeSession = new EdgeCreationSession(
            this.graph,
            this,
            this.currentMode!,
            !this.deferUIActivation
        )
        this.activeSession.start()
    }

    public isActive(): boolean {

        return this.activeSession !== null
    }

    /**
     * True while `session` is still the live session of an active connect mode.
     * Async settle callbacks guard on this so a mode exited (Escape) or re-entered
     * while an `onBeforeEdgeCreate` decision was in flight isn't resurrected/disturbed.
     */
    public ownsSession(session: EdgeCreationSession): boolean {

        return this.modeActive && this.activeSession === session
    }

    public isActiveAndNotIdle(): boolean {

        return this.activeSession !== null && this.activeSession.getState() !== 'idle'
    }

    public getMode(): ConnectionMode | null {

        return this.currentMode
    }

    public selectOrConnectNode(node: Node): boolean {

        if (!this.activeSession) {
            return false
        }

        return this.activeSession.selectOrConnectNode(node)
    }

    /** True if a source→target edge already exists. Exposed so an `onBeforeEdgeCreate` hook can run its own duplicate policy. */
    public edgeExists(source: Node, target: Node): boolean {

        return this.graph
            .getEdges()
            .some(edge =>
                edge.source.id === source.id &&
                edge.target.id === target.id
            )
    }

    /**
     * Create a source→target edge.
     *
     * `decision` carries the (optional) data/style/id/direction resolved by the
     * `onBeforeEdgeCreate` hook in {@link EdgeCreationSession}; omitted on the
     * programmatic path, where the edge is created with defaults.
     *
     * By default a same-pair edge is treated as a duplicate and skipped — right
     * for the hook-less flow, where every connect yields an identical empty edge.
     * With `allowDuplicate` set (the session passes this when a hook is present)
     * the check is skipped, because once the consumer supplies data/labels a
     * second A→B edge is a legitimately distinct edge, not a duplicate — the
     * consumer owns that policy (see {@link edgeExists}).
     */
    public createEdge(
        source: Node,
        target: Node,
        decision?: {
            data?: EdgeData, style?: PartialEdgeFullStyle, id?: string,
            directed?: boolean | null, persisted?: boolean,
        },
        { allowDuplicate = false }: { allowDuplicate?: boolean } = {}
    ): Edge | undefined {

        if (!allowDuplicate && this.edgeExists(source, target)) return undefined

        const edgeID = decision?.id ?? generateSafeDomId(8, 'edge-')
        const edge = new Edge(edgeID, source, target, decision?.data ?? {}, undefined, decision?.directed ?? null)
        // Apply the consumer's style overrides via the partial-merge API (the
        // constructor's `style` param expects a full style, not partial-at-both-levels).
        if (decision?.style) edge.updateStyle(decision.style)
        this.graph.addEdge(edge)
        this.graph.history.recordCreate({ edge }, decision?.persisted === true)
        return edge
    }

    /**
     * Connect `source` to `target` the way the connect gestures do: `isValidConnection`
     * first, then the `onBeforeEdgeCreate` decision (or the static label prompt), then the
     * duplicate check, the edge and its history entry. The gestures and the node menu's
     * *Connect to…* both end here.
     *
     * @returns the edge created, or `null` when none was (refused, vetoed, a duplicate, or a
     * note-link, which is no edge).
     */
    public async connect(source: Node | Note, target: Node, { origin, anchor = 'canvas', signal }: ConnectOptions): Promise<Edge | null> {

        if (source === target || this.isConnectionInvalid(source, target)) return null

        const hook = this.graph.getOptions().callbacks?.onBeforeEdgeCreate
        // The hook owns the decision when present; otherwise the static label-prompt
        // option (if set) collects a label and stamps it onto the new edge's data.
        const decision = hook
            ? await this.resolveDecision(hook, source, target, { origin, anchor, signal })
            : await this.resolveStaticDecision(source, target)

        if (!decision.accept) return null

        if (source instanceof Note) {
            this.createNoteLink(source, target)
            return null
        }

        // A hook owns its own duplicate policy (it can call edgeExists), so only a hook
        // bypasses the same-pair dedup. The static labelPrompt has no such owner, so the
        // library keeps the default: a second identical A→B is refused.
        return this.createEdge(source, target, decision, { allowDuplicate: Boolean(hook) }) ?? null
    }

    /** True when a live `isValidConnection` predicate refuses `target` for `source`. */
    public isConnectionInvalid(source: Node | Note, target: Node | null): boolean {

        if (!target || source === target) return false

        const isValid = this.graph.getOptions().callbacks?.isValidConnection
        if (!isValid) return false

        return !isValid(source, target)
    }

    /** Invoke the before-create hook and normalise its return value. */
    private async resolveDecision(
        hook: NonNullable<InterractionCallbacks['onBeforeEdgeCreate']>,
        source: Node | Note,
        target: Node,
        { origin, anchor, signal }: Required<Pick<ConnectOptions, 'origin' | 'anchor'>> & Pick<ConnectOptions, 'signal'>
    ): Promise<ResolvedDecision> {

        const kind = source instanceof Note ? 'note-link' : 'edge'
        const decision = await runHook(this.graph, anchor, wrap => {
            const context: EdgeCreateContext = {
                source,
                target,
                origin,
                kind,
                promptLabel: wrap((options?: EdgeLabelPromptOptions) => this.promptEdgeLabel(source, target, options)),
                promptData: wrap((options: EdgePromptDataOptions) => promptEdgeData(this.graph, options)),
                prompting: promptingOf(wrap),
            }
            return hook(context)
        }, signal)

        if (decision === true) return { accept: true }
        if (!decision) return { accept: false }

        return {
            accept: decision.accept,
            data: decision.data,
            style: decision.style,
            id: decision.id,
            directed: decision.directed,
            persisted: decision.persisted
        }
    }

    /**
     * Hook-less path for the static `editors.edgeEditor.labelPrompt` option: prompt for a
     * label and stamp it onto the edge's data. A cancel vetoes the create. Note-links carry
     * no data, so they always accept with defaults here.
     */
    private async resolveStaticDecision(source: Node | Note, target: Node): Promise<ResolvedDecision> {

        const mode = this.graph.UIManager.getOptions().editors?.edgeEditor?.labelPrompt
        if (!mode || !(source instanceof Node)) return { accept: true }

        const label = await this.promptEdgeLabel(source, target, { mode })
        if (label === null) return { accept: false }

        return { accept: true, data: { label } }
    }

    /** Open the label prompt anchored at the (source→target) edge midpoint. */
    private promptEdgeLabel(source: Node | Note, target: Node, options?: EdgeLabelPromptOptions): Promise<string | null> {

        const tx = target.x ?? 0
        const ty = target.y ?? 0
        let gx = tx
        let gy = ty
        if (source instanceof Node && source.x != null && source.y != null) {
            gx = (source.x + tx) / 2
            gy = (source.y + ty) / 2
        }

        const anchor = this.graph.renderer.graphToScreenCoordinates(gx, gy)
        return promptEdgeLabel(this.graph, anchor, options)
    }

    public createNoteLink(source: Note, target: Node): void {
        source.setAttachedElement({ type: 'node', 'id': target.id })
        this.graph.renderer.update(true)
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private nodeClickCB = (_event: any, node: Node, _element: any, context: GraphInteractionContext) => {
        if (!this.activeSession) {
            return false
        }

        if (this.currentMode === 'note-link' && this.activeSession.getState() === 'idle') {
            return false
        }

        context.cancel()
        this.selectOrConnectNode(node)
    }

    private nodePointerDownCB = (event: PointerEvent, node: Node) => {

        if (!this.activeSession) {
            return
        }

        if (this.currentMode === 'note-link' && this.activeSession.getState() === 'idle') {
            return
        }

        this.activeSession.beginDragConnection(node, event)
    }

    private noteClick(note: Note): boolean {

        if (!this.activeSession) {
            return false
        }

        return this.activeSession.handleNoteClick(note)
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private noteHandleClickCB = (_event: any, note: Note, _element: any, context: GraphInteractionContext) => {

        if (!this.activeSession) {
            return false
        }

        context.cancel()

        this.noteClick(note)
    }

    private noteHandlePointerDownCB = (
        event: PointerEvent,
        note: Note
    ) => {

        if (!this.activeSession) {
            return
        }

        this.activeSession.beginDragConnection(note, event)
    }
}