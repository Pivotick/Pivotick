import type { Graph } from './Graph'
import type { GroupNode } from './Simplification/GroupNode'
import { openGroupFromCanvas } from './ui/groupActions'
import type { Node } from './Node'
import type { Edge } from './Edge'
import type { InterractionCallbacks } from './interfaces/InterractionCallbacks'
import type { EdgeSelection, GraphInteractionContext, GraphInteractionEvents, NodeSelection } from './interfaces/GraphInteractions'
import type { Note } from './Note'
import type { NodeBadge } from './interfaces/RendererOptions'


/**
 * The edge a gesture on a drawn line is about: a stand-in for a single real edge is that
 * edge, so callbacks and the sidebar get its data. A line for several stays itself.
 */
function subjectOf(drawn: Edge): Edge {
    return drawn.representedEdges?.length === 1 ? drawn.representedEdges[0] : drawn
}

/** Each node once, where it first appears: a selection is a set. */
function uniqueNodes<TElement>(selection: NodeSelection<TElement>[]): NodeSelection<TElement>[] {
    const seen = new Set<string>()
    return selection.filter(({ node }) => {
        if (seen.has(node.id)) return false
        seen.add(node.id)
        return true
    })
}

export class GraphInteractions<TElement = unknown> {

    private graph: Graph
    private callbacks: Partial<InterractionCallbacks>
    private listeners: Record<keyof GraphInteractionEvents<TElement>, Array<GraphInteractionEvents<TElement>[keyof GraphInteractionEvents<TElement>]>>

    private lastPointerEvent: MouseEvent | null = null

    private selectedNode: NodeSelection<TElement> | null = null
    private selectedEdge: EdgeSelection<TElement> | null = null
    private selectedNodes: NodeSelection<TElement>[] = []
    private selectedEdges: EdgeSelection<TElement>[] = []

    constructor(graph: Graph) {
        this.graph = graph
        this.callbacks = this.graph.getCallbacks() ?? {}
        this.listeners = {
            nodeClick: [], nodeDbclick: [], nodeHoverIn: [], nodeHoverOut: [], nodePointerDown: [], nodePointerUp: [],
            nodeSelect: [], nodeBlur: [], dragging: [], dragended: [], nodeContextmenu: [], badgeClick: [],
            edgeClick: [], edgeDbclick: [], edgeHoverIn: [], edgeHoverOut: [],
            edgeSelect: [], edgeBlur: [], edgeContextmenu: [],
            noteClick: [], noteDbclick: [], notePointerDown: [], notePointerUp: [], noteContextmenu: [], noteHoverIn: [], noteHoverOut: [],
            noteHandleClick: [], noteHandlePointerDown: [], noteDragging: [],
            canvasClick: [], canvasMousemove: [], canvasPointerDown: [], canvasPointerUp: [], canvasContextmenu: [], canvasBeforeZoom: [], canvasZoom: [],
            simulationTick: [], simulationSlowTick: [],
            selectNode: [], unselectNode: [], selectEdge: [], unselectEdge: [],
            selectNodes: [], unselectNodes: [], selectEdges: [], unselectEdges: [],
        }

        // Enter expands the selection — the keyboard twin of the chevron, and gone
        // with it when `render.enableNodeExpansion` is false.
        this.graph.UIManager.keyManager.register({ key: 'Enter', callback: () => {
            if (this.graph.renderer?.getOptions().enableNodeExpansion === false) return
            this.expandNodeSelection()
        } })
    }

    public on<K extends keyof GraphInteractionEvents<TElement>>(
        event: K,
        handler: GraphInteractionEvents<TElement>[K]
    ): void {
        this.listeners[event].push(handler)
    }

    public off<K extends keyof GraphInteractionEvents<TElement>>(
        event: K,
        handler: GraphInteractionEvents<TElement>[K]
    ): void {
        this.listeners[event] = this.listeners[event].filter(h => h !== handler)
    }

    public getGraph(): Graph {
        return this.graph
    }

    private emit<K extends keyof GraphInteractionEvents<TElement>>(
        event: K,
        ...args: Parameters<GraphInteractionEvents<TElement>[K]>
    ): void {
        for (const handler of this.listeners[event]) {
            (handler as (...args: Parameters<GraphInteractionEvents<TElement>[K]>) => void)(...args)
        }
    }

    public nodeClick(element: TElement, event: PointerEvent, node: Node): void {

        const interaction: GraphInteractionContext = {
            cancelled: false,
            cancel() {
                this.cancelled = true
            }
        }

        this.emit('nodeClick', event, node, element, interaction)

        if (interaction.cancelled) {
            return
        }

        if (event.shiftKey) {
            this.addNodesToSelection([{ node: node, element: element }])
        } else if (event.altKey) {
            this.selectNodes([{ node: node, element: element }])
        } else if (event.ctrlKey) {
            this.removeNodesFromSelection([{ node: node, element: element }])
        } else {
            if (this.getSelectedNode()?.node !== node) {
                this.selectNode(element, node)
            }
        }
        if (this.callbacks.onNodeClick && typeof this.callbacks.onNodeClick === 'function') {
            this.callbacks.onNodeClick(event, node, element)
        }
    }

    /**
     * A rim badge was clicked. Specific before general: the badge's own `onClick` runs first,
     * then the graph-wide `onBadgeClick`. Neither can suppress the other — a bus listener
     * calling `cancel()` is the one way to stop both.
     */
    public badgeClick(element: TElement, event: PointerEvent, node: Node, badge: NodeBadge): void {
        const interaction: GraphInteractionContext = {
            cancelled: false,
            cancel() {
                this.cancelled = true
            }
        }

        this.emit('badgeClick', event, node, badge, element, interaction)

        if (interaction.cancelled) {
            return
        }

        badge.onClick?.(event, node, badge)

        if (typeof this.callbacks.onBadgeClick === 'function') {
            this.callbacks.onBadgeClick(event, node, badge, element)
        }
    }

    public nodeDbclick(element: TElement, event: PointerEvent, node: Node): void {
        const interaction: GraphInteractionContext = {
            cancelled: false,
            cancel() {
                this.cancelled = true
            }
        }

        this.emit('nodeDbclick', event, node, element, interaction)
        if (interaction.cancelled) {
            return
        }

        if (this.callbacks.onNodeDbclick && typeof this.callbacks.onNodeDbclick === 'function') {
            this.callbacks.onNodeDbclick(event, node, element)
        }
        if (node.isGroup && this.graph.UIManager) openGroupFromCanvas(this.graph.UIManager, node as GroupNode)
        // this.graph.toggleExpandNode(node)
    }

    public nodeContextmenu(element: TElement, event: PointerEvent, node: Node): void {
        const interaction: GraphInteractionContext = {
            cancelled: false,
            cancel() {
                this.cancelled = true
            }
        }

        this.emit('nodeContextmenu', event, node, element, interaction)
        if (interaction.cancelled) {
            return
        }

        if (this.callbacks.onNodeContextmenu && typeof this.callbacks.onNodeContextmenu === 'function') {
            this.callbacks.onNodeContextmenu(event, node, element)
        }
    }

    public nodePointerDown = (element: TElement, event: PointerEvent, node: Node): void => {
        const interaction: GraphInteractionContext = {
            cancelled: false,
            cancel() {
                this.cancelled = true
            }
        }

        this.emit('nodePointerDown', event, node, element, interaction)
        if (interaction.cancelled) {
            return
        }

        if (this.callbacks.onNodePointerDown && typeof this.callbacks.onNodePointerDown === 'function') {
            this.callbacks.onNodePointerDown(event, node, element)
        }
    }

    public nodePointerUp = (element: TElement, event: PointerEvent, node: Node): void => {
        this.emit('nodePointerUp', event, node, element)
        if (this.callbacks.onNodePointerUp && typeof this.callbacks.onNodePointerUp === 'function') {
            this.callbacks.onNodePointerUp(event, node, element)
        }
    }

    public nodeHoverIn = (element: TElement, event: PointerEvent, node: Node): void => {
        this.emit('nodeHoverIn', event, node, element)
        if (this.callbacks.onNodeHoverIn && typeof this.callbacks.onNodeHoverIn === 'function') {
            this.callbacks.onNodeHoverIn(event, node, element)
        }
    }

    public nodeHoverOut = (element: TElement, event: PointerEvent, node: Node): void => {
        this.emit('nodeHoverOut', event, node, element)
        if (this.callbacks.onNodeHoverOut && typeof this.callbacks.onNodeHoverOut === 'function') {
            this.callbacks.onNodeHoverOut(event, node, element)
        }
    }

    public dragging = (event: PointerEvent, node: Node): void => {
        this.emit('dragging', event, node)
        if (this.callbacks.onNodeDragging && typeof this.callbacks.onNodeDragging === 'function') {
            this.callbacks.onNodeDragging(event, node)
        }
    }

    public dragended = (event: PointerEvent, node: Node): void => {
        this.emit('dragended', event, node)
        if (this.callbacks.onNodeDragended && typeof this.callbacks.onNodeDragended === 'function') {
            this.callbacks.onNodeDragended(event, node)
        }
    }

    public edgeClick(element: TElement, event: PointerEvent, drawn: Edge): void {
        const edge = subjectOf(drawn)
        const interaction: GraphInteractionContext = {
            cancelled: false,
            cancel() {
                this.cancelled = true
            }
        }

        this.emit('edgeClick', event, edge, element, interaction)
        if (interaction.cancelled) {
            return
        }

        this.selectEdge(element, edge)
        if (this.callbacks.onEdgeClick && typeof this.callbacks.onEdgeClick === 'function') {
            this.callbacks.onEdgeClick(event, edge, element)
        }
    }

    public edgeDbclick(element: TElement, event: PointerEvent, drawn: Edge): void {
        const edge = subjectOf(drawn)
        const interaction: GraphInteractionContext = {
            cancelled: false,
            cancel() {
                this.cancelled = true
            }
        }

        this.emit('edgeDbclick', event, edge, element, interaction)
        if (interaction.cancelled) {
            return
        }

        if (this.callbacks.onEdgeDbclick && typeof this.callbacks.onEdgeDbclick === 'function') {
            this.callbacks.onEdgeDbclick(event, edge, element)
        }
    }

    public edgeContextmenu(element: TElement, event: PointerEvent, drawn: Edge): void {
        const edge = subjectOf(drawn)
        const interaction: GraphInteractionContext = {
            cancelled: false,
            cancel() {
                this.cancelled = true
            }
        }

        this.emit('edgeContextmenu', event, edge, element, interaction)
        if (interaction.cancelled) {
            return
        }

        if (this.callbacks.onEdgeContextmenu && typeof this.callbacks.onEdgeContextmenu === 'function') {
            this.callbacks.onEdgeContextmenu(event, edge, element)
        }
    }

    public edgeHoverIn(element: TElement, event: PointerEvent, drawn: Edge): void {
        const edge = subjectOf(drawn)
        this.emit('edgeHoverIn', event, edge, element)
        if (this.callbacks.onEdgeHoverIn && typeof this.callbacks.onEdgeHoverIn === 'function') {
            this.callbacks.onEdgeHoverIn(event, edge, element)
        }
    }

    public edgeHoverOut(element: TElement, event: PointerEvent, drawn: Edge): void {
        const edge = subjectOf(drawn)
        this.emit('edgeHoverOut', event, edge, element)
        if (this.callbacks.onEdgeHoverOut && typeof this.callbacks.onEdgeHoverOut === 'function') {
            this.callbacks.onEdgeHoverOut(event, edge, element)
        }
    }

    public noteClick(element: TElement, event: PointerEvent, note: Note): void {
        const interaction: GraphInteractionContext = {
            cancelled: false,
            cancel() {
                this.cancelled = true
            }
        }

        this.emit('noteClick', event, note, element, interaction)
        if (interaction.cancelled) {
            return
        }

        if (this.callbacks.onNoteClick && typeof this.callbacks.onNoteClick === 'function') {
            this.callbacks.onNoteClick(event, note, element)
        }
    }

    public noteDbclick(element: TElement, event: PointerEvent, note: Note): void {
        const interaction: GraphInteractionContext = {
            cancelled: false,
            cancel() {
                this.cancelled = true
            }
        }

        this.emit('noteDbclick', event, note, element, interaction)
        if (interaction.cancelled) {
            return
        }

        if (this.callbacks.onNoteDbclick && typeof this.callbacks.onNoteDbclick === 'function') {
            this.callbacks.onNoteDbclick(event, note, element)
        }
    }

    public noteContextmenu(element: TElement, event: PointerEvent, note: Note): void {
        const interaction: GraphInteractionContext = {
            cancelled: false,
            cancel() {
                this.cancelled = true
            }
        }

        this.emit('noteContextmenu', event, note, element, interaction)
        if (interaction.cancelled) {
            return
        }

        if (this.callbacks.onNoteContextmenu && typeof this.callbacks.onNoteContextmenu === 'function') {
            this.callbacks.onNoteContextmenu(event, note, element)
        }
    }

    public noteHoverIn = (element: TElement, event: PointerEvent, note: Note): void => {
        this.emit('noteHoverIn', event, note, element)
        if (this.callbacks.onNoteHoverIn && typeof this.callbacks.onNoteHoverIn === 'function') {
            this.callbacks.onNoteHoverIn(event, note, element)
        }
    }

    public noteHoverOut = (element: TElement, event: PointerEvent, note: Note): void => {
        this.emit('noteHoverOut', event, note, element)
        if (this.callbacks.onNoteHoverOut && typeof this.callbacks.onNoteHoverOut === 'function') {
            this.callbacks.onNoteHoverOut(event, note, element)
        }
    }

    public notePointerDown = (element: TElement, event: PointerEvent, note: Note): void => {
        this.emit('notePointerDown', event, note, element)
        if (this.callbacks.onNotePointerDown && typeof this.callbacks.onNotePointerDown === 'function') {
            this.callbacks.onNotePointerDown(event, note, element)
        }
    }

    public notePointerUp = (element: TElement, event: PointerEvent, note: Note): void => {
        this.emit('notePointerUp', event, note, element)
        if (this.callbacks.onNotePointerUp && typeof this.callbacks.onNotePointerUp === 'function') {
            this.callbacks.onNotePointerUp(event, note, element)
        }
    }

    public noteHandleClick(handle: HTMLElement, event: PointerEvent, note: Note): void {
        const interaction: GraphInteractionContext = {
            cancelled: false,
            cancel() {
                this.cancelled = true
            }
        }

        this.emit('noteHandleClick', event, note, handle, interaction)
        if (interaction.cancelled) {
            return
        }

        if (this.callbacks.onNoteHandleClick && typeof this.callbacks.onNoteHandleClick === 'function') {
            this.callbacks.onNoteHandleClick(event, note, handle)
        }
    }

    public noteHandlePointerDown = (handle: HTMLElement, event: PointerEvent, note: Note): void => {
        this.emit('noteHandlePointerDown', event, note, handle)
        if (this.callbacks.onNoteHandlePointerDown && typeof this.callbacks.onNoteHandlePointerDown === 'function') {
            this.callbacks.onNoteHandlePointerDown(event, note, handle)
        }
    }

    public noteDragging = (event: PointerEvent, note: Note): void => {
        this.emit('noteDragging', event, note)
        if (this.callbacks.onNoteDragging && typeof this.callbacks.onNoteDragging === 'function') {
            this.callbacks.onNoteDragging(event, note)
        }
    }

    public canvasClick(event: PointerEvent): void {
        const interaction: GraphInteractionContext = {
            cancelled: false,
            cancel() {
                this.cancelled = true
            }
        }

        this.emit('canvasClick', event, interaction)
        if (interaction.cancelled) {
            return
        }

        this.unselectAll()
        if (this.callbacks.onCanvasClick && typeof this.callbacks.onCanvasClick === 'function') {
            this.callbacks.onCanvasClick(event)
        }
    }


    public canvasPointerDown = (event: PointerEvent): void => {
        this.emit('canvasPointerDown', event)
        if (this.callbacks.onCanvasPointerDown && typeof this.callbacks.onCanvasPointerDown === 'function') {
            this.callbacks.onCanvasPointerDown(event)
        }
    }

    public canvasPointerUp = (event: PointerEvent): void => {
        this.emit('canvasPointerUp', event)
        if (this.callbacks.onCanvasPointerUp && typeof this.callbacks.onCanvasPointerUp === 'function') {
            this.callbacks.onCanvasPointerUp(event)
        }
    }

    public canvasBeforeZoom(event: unknown): boolean {
        const interaction: GraphInteractionContext = {
            cancelled: false,
            cancel() {
                this.cancelled = true
            }
        }

        this.emit('canvasBeforeZoom', event, interaction)
        if (interaction.cancelled) {
            return false
        }

        if (this.callbacks.onCanvasBeforeZoom && typeof this.callbacks.onCanvasBeforeZoom === 'function') {
            this.callbacks.onCanvasBeforeZoom(event)
        }
        return true
    }

    public canvasZoom(event: unknown): void {

        this.emit('canvasZoom', event)

        if (this.callbacks.onCanvasZoom && typeof this.callbacks.onCanvasZoom === 'function') {
            this.callbacks.onCanvasZoom(event)
        }
    }

    public canvasContextmenu(event: PointerEvent): void {
        const interaction: GraphInteractionContext = {
            cancelled: false,
            cancel() {
                this.cancelled = true
            }
        }

        this.emit('canvasContextmenu', event, interaction)
        if (interaction.cancelled) {
            return
        }

        if (this.callbacks.onCanvasContextmenu && typeof this.callbacks.onCanvasContextmenu === 'function') {
            this.callbacks.onCanvasContextmenu(event)
        }
    }

    public canvasMousemove(event: MouseEvent): void {
        this.lastPointerEvent = event
        this.emit('canvasMousemove', event)
        if (this.callbacks.onCanvasMousemove && typeof this.callbacks.onCanvasMousemove === 'function') {
            this.callbacks.onCanvasMousemove(event)
        }
    }

    public simulationTick(): void {
        this.emit('simulationTick')
        if (this.callbacks.onSimulationTick && typeof this.callbacks.onSimulationTick === 'function') {
            this.callbacks.onSimulationTick()
        }
    }

    public simulationSlowTick(): void {
        this.emit('simulationSlowTick')
        if (this.callbacks.onSimulationSlowTick && typeof this.callbacks.onSimulationSlowTick === 'function') {
            this.callbacks.onSimulationSlowTick()
        }
    }

    public selectNode(element: TElement, node: Node): void {
        this.unselectAll()
        this.selectedNode = {
            node: node,
            element: element,
        }

        this.selectedNodes = [this.selectedNode]
        this.emit('selectNode', node, element)
        if (this.callbacks.onNodeSelect && typeof this.callbacks.onNodeSelect === 'function') {
            this.callbacks.onNodeSelect(node, element)
        }
        this.refreshRendering()
    }

    public unselectNode(): void {
        if (this.selectedNode === null)
            return

        const oldSelectionNode = this.selectedNode.node
        const oldSelectionElement = this.selectedNode.element
        this.selectedNode = null
        this.selectedNodes = []
        this.emit('unselectNode', oldSelectionNode, oldSelectionElement)
        if (this.callbacks.onNodeBlur && typeof this.callbacks.onNodeBlur === 'function') {
            this.callbacks.onNodeBlur(oldSelectionNode, oldSelectionElement)
        }

        // Instead of doing all of this, maybe try to use a new property
        // _deepest_node_clone :  that link outer nodes to their deepest clone in the subgraph
        // or maybe the ancestor subgraph was exessive?
        // this.unselectFromAncestorSubgraphs(oldSelectionNode)
        this.unselectFromDirectSubgraph(oldSelectionNode)

        this.refreshRendering()
    }

    private unselectFromAncestorSubgraphs(node: Node): void {
        const ancestorStack = this.buildAncestorStack(node)

        let subgraph = this.findOutermostSubgraph(ancestorStack)
        if (!subgraph) return

        let previousSubgraph

        while (ancestorStack.length > 0 && subgraph) {
            const ancestor = ancestorStack.pop()
            previousSubgraph = subgraph
            if (ancestor) {
                subgraph = subgraph.getMutableNode(ancestor.id)?.getSubgraph()
            }
        }

        if (!previousSubgraph) return

        const interaction = previousSubgraph.renderer.getGraphInteraction()
        const selectedId = interaction.getSelectedNode()?.node.id

        if (selectedId === node.id) {
            interaction.unselectNode()
        }
    }

    private unselectFromDirectSubgraph(node: Node): void {
        const subGraph = node.parentNode?.getSubgraph()
        if (subGraph) {
            const subgraphInteraction = subGraph.renderer.getGraphInteraction()
            const subgraphSelectedNodeID = subgraphInteraction.getSelectedNode()?.node.id
            // Avoid unselecting a node that has just been selected in the subgraph
            if (subgraphSelectedNodeID === node.id) {
                subgraphInteraction.unselectNode()
            }
        }

        this.refreshRendering()
    }

    private buildAncestorStack(node: Node): Node[] {
        const stack = []
        let current = node.parentNode

        while (current) {
            stack.push(current)
            current = current.parentNode
        }

        return stack
    }

    private findOutermostSubgraph(stack: Node[]): Graph | undefined {
        for (let i = stack.length - 1; i >= 0; i--) {
            const subgraph = stack[i]?.getSubgraph()
            if (subgraph) return subgraph
        }
        return undefined
    }

    public selectNodes(selection: NodeSelection<TElement>[]): void {
        selection = uniqueNodes(selection)
        if (selection.length === 1) {
            return this.selectNode(selection[0].element, selection[0].node)
        }
        this.unselectAll()
        this.selectedNodes = selection
        this.selectedNode = this.selectedNodes.length === 1 ? this.selectedNodes[0] : null
        this.emit('selectNodes', this.selectedNodes)
        if (this.callbacks.onNodesSelect && typeof this.callbacks.onNodesSelect === 'function') {
            this.callbacks.onNodesSelect(selection)
        }
        this.refreshRendering()
    }

    public addNodesToSelection(addSelection: NodeSelection<TElement>[]): void {
        addSelection = uniqueNodes(addSelection)
        if (addSelection.length == 0) return

        if (this.selectedNodes.length === 0 && addSelection.length === 1) {
            return this.selectNode(addSelection[0].element, addSelection[0].node)
        }
        // remove already selected nodes
        const selectedIDs = this.getSelectedNodeIDs() ?? []
        addSelection = addSelection.filter((addS) => {
            return !selectedIDs.includes(addS.node.id)
        })

        this.selectedNodes = this.selectedNodes.concat(addSelection)
        this.selectedNode = this.selectedNodes.length === 1 ? this.selectedNodes[0] : null
        if (this.callbacks.onNodesSelect && typeof this.callbacks.onNodesSelect === 'function') {
            this.callbacks.onNodesSelect(addSelection)
        }
        this.emit('selectNodes', addSelection)
        this.refreshRendering()
    }

    public removeNodesFromSelection(removeSelection: NodeSelection<TElement>[]): void {
        const newSelectionIDs = removeSelection.map((selection) => selection.node.id)
        this.selectedNodes = this.selectedNodes.filter((selectedNode) => {
            return !newSelectionIDs.includes(selectedNode.node.id)
        })
        this.selectedNode = this.selectedNodes.length === 1 ? this.selectedNodes[0] : null
        removeSelection.forEach(({ node, element }) => {
            if (this.callbacks.onNodeBlur && typeof this.callbacks.onNodeBlur === 'function') {
                this.callbacks.onNodeBlur(node, element)
            }
        })
        this.emit('unselectNodes', removeSelection)
        this.refreshRendering()
    }

    public selectEdge(element: TElement, edge: Edge): void {
        this.unselectAll()
        this.selectedEdge = {
            edge: edge,
            element: element,
        }
        this.emit('selectEdge', edge, element)
        if (this.callbacks.onEdgeSelect && typeof this.callbacks.onEdgeSelect === 'function') {
            this.callbacks.onEdgeSelect(edge, element)
        }
        // edge.markDirty()
        this.refreshRendering()
    }

    public selectEdges(selection: Array<[Edge, TElement]>): void {
        this.unselectAll()
        this.selectedEdges = selection.map((selection) => {
            return {
                edge: selection[0],
                element: selection[1],
            }
        })
        this.selectedEdge = this.selectedEdges.length === 1 ? this.selectedEdges[0] : null
        this.emit('selectEdges', this.selectedEdges)
        this.selectedEdges.forEach(({ edge, element }) => {
            if (this.callbacks.onEdgeSelect && typeof this.callbacks.onEdgeSelect === 'function') {
                this.callbacks.onEdgeSelect(edge, element)
            }
            // edge.markDirty()
        })
        this.refreshRendering()
    }

    public unselectEdge(): void {
        if (this.selectedEdge === null)
            return
        // this.selectedEdge.edge.markDirty()
        const oldSelectionEdge = this.selectedEdge.edge
        const oldSelectionElement = this.selectedEdge.element
        this.selectedEdge = null
        this.emit('unselectEdge', oldSelectionEdge, oldSelectionElement)
        if (this.callbacks.onEdgeBlur && typeof this.callbacks.onEdgeBlur === 'function') {
            this.callbacks.onEdgeBlur(oldSelectionEdge, oldSelectionElement)
        }
        this.refreshRendering()
    }

    public unselectAll(): void {
        this.unselectNode()
        this.unselectEdge()
        this.clearNodeSelectionList()
        this.clearEdgeSelectionList()
        this.refreshRendering()
    }

    public clearNodeSelectionList(): void {
        // Clear the list *before* emitting so a handler that re-reads the live
        // selection (e.g. the sidebar's `unselectNodes` → renderNodeSelection, or
        // the neighbours ego-graph) sees the empty state — matching
        // `removeNodesFromSelection`'s ordering.
        const cleared = this.selectedNodes
        this.selectedNodes = []
        this.selectedNode = null
        this.emit('unselectNodes', cleared)
        cleared.forEach(({ node, element }) => {
            if (this.callbacks.onNodeBlur && typeof this.callbacks.onNodeBlur === 'function') {
                this.callbacks.onNodeBlur(node, element)
            }
        })
        // Repaint so selection rings / focus-mode dimming clear immediately, like
        // every other selection mutator (e.g. selectNode, removeNodesFromSelection).
        if (cleared.length) this.refreshRendering()
    }

    public clearEdgeSelectionList(): void {
        const cleared = this.selectedEdges
        this.selectedEdges = []
        this.selectedEdge = null
        this.emit('unselectEdges', cleared)
        cleared.forEach(({ edge, element }) => {
            if (this.callbacks.onEdgeBlur && typeof this.callbacks.onEdgeBlur === 'function') {
                this.callbacks.onEdgeBlur(edge, element)
            }
        })
        if (cleared.length) this.refreshRendering()
    }

    public hasActiveMultiselection(): boolean {
        return this.selectedNodes.length > 1 || this.selectedEdges.length > 1
    }

    public refreshRendering(): void {
        this.graph.renderer.update(false)
        this.graph.renderer.nextTick()
    }

    public getSelectedNode(): NodeSelection<TElement> | null {
        return this.selectedNode
    }

    public getSelectedEdge(): EdgeSelection<TElement> | null {
        return this.selectedEdge
    }

    public getSelectedNodeIDs(): string[] | null {
        return this.selectedNodes?.map(selection => selection.node.id) ?? null
    }

    public getSelectedNodes(): NodeSelection<TElement>[] {
        return this.selectedNodes
    }

    public getSelectedEdgeIDs(): string[] | null {
        return this.selectedEdges?.map(selection => selection.edge.id) ?? null
    }

    public getSelectedEdges(): EdgeSelection<TElement>[] {
        return this.selectedEdges
    }

    /** Expand or collapse the selected clusters, and open or close the selected groups. */
    public expandNodeSelection() {
        const nodes = this.selectedNodes.map((selection) => selection.node)
        const groups = nodes.filter((node): node is GroupNode => node.isGroup)
        const clusters = nodes.filter((node) => !node.isGroup)
        for (const group of groups) {
            if (group.info.open) this.graph.simplify.close(group)
            else if (this.graph.UIManager) openGroupFromCanvas(this.graph.UIManager, group)
        }
        if (clusters.length > 1) this.graph.toggleExpandNodes(clusters)
        else if (clusters.length === 1) this.graph.toggleExpandNode(clusters[0])
    }

    public getLastPointerEvent(): MouseEvent | null {
        return this.lastPointerEvent
    }
}