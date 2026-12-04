import type { Graph } from '../Graph'
import type { EdgeCreateOrigin } from '../interfaces/InterractionCallbacks'
import { Node } from '../Node'
import { Note } from '../Note'
import { GraphConnectManager } from './GraphConnectManager'

type InteractionState =
    | 'idle'
    | 'click-connect'
    | 'pending-drag'
    | 'dragging'

type Connectable = Node | Note

export type ConnectionMode = 'node-edge' | 'note-link'

export class EdgeCreationSession {

    private graph: Graph
    private connectManager: GraphConnectManager

    private canvas: HTMLDivElement

    private activateImmediately: boolean

    private mode: ConnectionMode
    private sourceElement: Connectable | null = null
    private hoveredNode: Node | null = null
    private pointerPosition: { x: number, y: number } | null = null

    private dragStartPosition: { x: number, y: number } | null = null

    private state: InteractionState = 'idle'

    /** True while an async `onBeforeEdgeCreate` decision is in flight — locks out new gestures. */
    private deciding = false

    /** Takes the busy cue down when the gesture is cancelled mid-decision. */
    private decisionAbort: AbortController | null = null

    private static readonly DRAG_THRESHOLD = 4

    public constructor(
        graph: Graph,
        connectManager: GraphConnectManager,
        mode: ConnectionMode,
        activateImmediately = true
    ) {

        this.graph = graph
        this.connectManager = connectManager
        this.canvas = this.graph.UIManager.layout!.canvas!
        this.mode = mode
        this.activateImmediately = activateImmediately
    }

    public start(): void {
        if (this.activateImmediately) {
            this.activateInteractionUI()
        }

        window.addEventListener('contextmenu', this.handleContextMenu)
        window.addEventListener('pointermove', this.handlePointerMove)
        window.addEventListener('pointerup', this.handlePointerUp)
    }

    private activateInteractionUI(): void {

        this.canvas.classList.add('pvt-connect-mode-active')

        this.updateCanvasState()
    }

    private deactivateInteractionUI(): void {

        this.canvas.classList.remove('pvt-connect-mode-active', 'select-first', 'pick-second')
    }

    public cancel(): void {

        this.decisionAbort?.abort()
        this.decisionAbort = null

        this.clearSource()

        this.hoveredNode = null
        this.pointerPosition = null
        this.dragStartPosition = null
        this.state = 'idle'

        this.updateCanvasState()

        this.deactivateInteractionUI()

        window.removeEventListener('pointermove', this.handlePointerMove)
        window.removeEventListener('contextmenu', this.handleContextMenu)
        window.removeEventListener('pointerup', this.handlePointerUp)

        this.graph.renderer.hideShadowEdge()
    }

    public selectOrConnectNode(node: Node): boolean {

        if (this.deciding) return true

        if (this.state === 'idle') {

            this.sourceElement = node
            this.graph.highlightElement(node)

            this.state = 'click-connect'
            this.activateInteractionUI()

            return true
        }

        if (this.sourceElement === node) {

            this.connectManager.finishInteraction()

            return true
        }

        if (this.sourceElement) {
            const source = this.sourceElement
            // Run the (possibly async) decision while the preview stays up, then
            // re-arm connect mode. `deciding` ignores gestures until it settles.
            void this.settleDecision(
                () => this.attemptConnection(source, node, 'click'),
                () => this.connectManager.finishInteraction(true)
            )
            return true
        }

        this.connectManager.finishInteraction(true)

        return true
    }

    public handleNoteClick(note: Note): boolean {

        if (this.deciding) return true // lock swallows the gesture, like selectOrConnectNode

        if (this.state === 'idle') {

            this.sourceElement = note

            this.state = 'click-connect'
            this.activateInteractionUI()
            this.updateCanvasState()

            return true
        }

        return false
    }

    private handlePointerMove = (event: PointerEvent): void => {

        if (this.deciding) return

        this.updateDragState(event)

        if (
            this.state !== 'dragging' &&
            this.state !== 'click-connect'
        ) {
            return
        }

        this.updatePointerPosition(event)

        this.updateHoveredNode()

        this.updateShadowEdge()
    }


    private updateDragState(event: PointerEvent): void {

        if (!this.dragStartPosition) {
            return
        }

        const dx = event.clientX - this.dragStartPosition.x
        const dy = event.clientY - this.dragStartPosition.y

        if (
            this.state === 'pending-drag' &&
            Math.hypot(dx, dy) > EdgeCreationSession.DRAG_THRESHOLD
        ) {

            this.state = 'dragging'
            this.activateInteractionUI()

            if (this.sourceElement instanceof Node) {
                this.graph.highlightElement(this.sourceElement)
            }

            this.updateCanvasState()
        }
    }

    private updatePointerPosition(event: PointerEvent): void {

        this.pointerPosition = this.graph.renderer.screenToGraphCoordinates(
            event.clientX,
            event.clientY
        )
    }

    private updateHoveredNode(): void {

        this.hoveredNode =
            this.graph.renderer.getNodeClosestToCursor(30)
    }

    private updateShadowEdge(): void {

        if (!this.sourceElement || !this.pointerPosition) return

        const invalid = this.connectManager.isConnectionInvalid(this.sourceElement, this.hoveredNode)

        this.graph.renderer.showShadowEdge({
            source: this.sourceElement,
            targetNode: this.hoveredNode ?? undefined,
            targetPosition: this.hoveredNode ? undefined : this.pointerPosition,
            invalid
        })
    }

    /**
     * Turn a resolved source-to-target gesture into an edge (or note-link) through the
     * connect manager's pipeline. The busy cue sits at the preview edge's end, and
     * cancelling the session takes it down.
     */
    private async attemptConnection(source: Connectable, target: Node, origin: EdgeCreateOrigin): Promise<void> {

        this.decisionAbort = new AbortController()
        await this.connectManager.connect(source, target, {
            origin,
            anchor: () => this.graph.renderer.getShadowEdgeEnd(),
            signal: this.decisionAbort.signal,
        })
    }

    /** Run an async decision under the `deciding` lock (keeps the preview up, blocks new gestures). */
    private async runDecision(fn: () => Promise<void>): Promise<void> {

        this.deciding = true
        try {
            await fn()
        } finally {
            this.deciding = false
        }
    }

    /**
     * Await a connect decision, then re-arm for the next gesture — but only if this
     * session still owns the active connect mode. If the user exited (Escape) or
     * re-entered the mode while the decision was in flight, re-arming would
     * resurrect a handler-less zombie mode / disturb the new session, so skip it.
     * A rejecting hook is logged (not left unhandled with a wedged preview); either
     * way the re-arm — which cancels this session — clears any stuck preview.
     */
    private async settleDecision(attempt: () => Promise<void>, reArm: () => void): Promise<void> {

        try {
            await this.runDecision(attempt)
        } catch (error) {
            console.warn('Pivotick: onBeforeEdgeCreate decision failed', error)
        }

        if (this.connectManager.ownsSession(this)) reArm()
    }

    private handleContextMenu = (event: MouseEvent): void => {

        event.preventDefault()
        event.stopPropagation()

        if (this.deciding) return

        if (this.sourceElement) {

            this.clearSource()

            this.hoveredNode = null

            this.updateCanvasState()

            this.graph.renderer.hideShadowEdge()

            return
        }

        this.connectManager.finishInteraction()
    }

    public beginDragConnection(source: Connectable, event: PointerEvent): void {

        if (this.deciding) return

        // Don't interrupt existing click-connect flow
        if (this.state === 'dragging' || this.state === 'click-connect') {
            return
        }

        this.state = 'pending-drag'
        this.sourceElement = source

        this.dragStartPosition = {
            x: event.clientX,
            y: event.clientY
        }

    }

    private handlePointerUp = (): void => {

        if (this.deciding) return

        if (this.state === 'pending-drag') {

            this.clearSource()

            this.state = 'idle'
            this.dragStartPosition = null

            return
        }

        if (this.state !== 'dragging') {
            return
        }

        const target = this.graph.renderer.getNodeClosestToCursor(30)

        if (target && this.sourceElement) {


            if (this.sourceElement === target) {
                this.connectManager.finishInteraction()
                return
            }

            const source = this.sourceElement
            this.dragStartPosition = null

            // Await the decision (preview persists) before re-arming the next drag.
            void this.settleDecision(
                () => this.attemptConnection(source, target, 'drag'),
                () => this.connectManager.restart()
            )
            return
        }

        this.dragStartPosition = null
        this.connectManager.restart()
        return

    }

    private clearSource(): void {

        if (this.sourceElement instanceof Node) {
            this.graph.unHighlightElement?.(this.sourceElement)
        }

        this.sourceElement = null
    }

    private updateCanvasState(): void {

        this.canvas.classList.remove('select-first', 'pick-second')

        if (this.state === 'idle') {
            this.canvas.classList.add('select-first')
            return
        }

        this.canvas.classList.add('pick-second')
    }

    public getState(): InteractionState {
        return this.state
    }
}
