import { createHtmlElement, createHtmlTemplate, createIcon } from '../../../utils/ElementCreation'
import { Node, type NodeData } from '../../../Node'
import { Edge } from '../../../Edge'
import type { UIManager } from '../../UIManager'
import { UIComponent } from '../../UIComponent'
import './properties.scss'
import type { EdgeSelection, NodeSelection } from '../../../interfaces/GraphInteractions'
import { AsyncRenderScope } from '../../../utils/AsyncRender'
import type { NeighborsPanel, Tooltip as TooltipOptions } from '../../../interfaces/GraphUI'
import { createTabs } from '../../components/Tabs'
import type { GraphOptions, RawEdge, RawNode, RelaxedGraphData } from '../../../interfaces/GraphOptions'
import { Graph } from '../../../Graph'
import { edgeNameGetter, nodeNameGetter } from '../../../utils/GraphGetters'
import { arrowLeft, arrowRight, dash, edgeIncoming, edgeOutgoing, filterAdd, filterRemove, graphMultiSelectNode } from '../../icons'
import { createTableForAggregatedProperties } from '../../../utils/ElementCreationAggregatedProperties'
import type { GraphRendererOptions, NodeStyle } from '../../../interfaces/RendererOptions'
import { createNodePreview } from '../../../utils/NodePreview'
import { applyMessages, i18nText } from '../../../i18n/dom'
import type { GroupInfo, SimplifyOptions } from '../../../interfaces/Simplify'
import type { GroupNode } from '../../../Simplification/GroupNode'
import { foldNeighbors, ringOrder, OVERFLOW_REST_KEY, type NeighborConnection, type NeighborFold } from './neighborFold'


export class SidebarNeighbors extends UIComponent {

    // Cap the neighbour graph: a very high-degree node otherwise builds an ego
    // graph of thousands of SVG elements that re-lays-out on every main-graph
    // frame (drag/zoom), dominating frame time. Stats/List tabs still show all.
    private static readonly MAX_EGO_NEIGHBORS = 50
    // Past this many neighbours, those joined to the centre the same way fold into groups.
    private static readonly FOLD_ABOVE = 12
    private static readonly FOLD_MIN_SIZE = 3
    private static readonly RADIAL_GAP = 120
    // A group's label size in graph units, as the default group style draws it.
    private static readonly GROUP_LABEL_PX = 12

    private panel?: HTMLDivElement
    private header?: HTMLDivElement
    private body?: HTMLDivElement
    private neighborCount?: HTMLDivElement

    private egographContainer?: HTMLDivElement
    private statContainer?: HTMLDivElement
    private listContainer?: HTMLDivElement
    private tabContainer?: HTMLDivElement

    private egoGraph?: Graph

    private renderCb?: NeighborsPanel['render']

    // Placeholder / staleness for an async `render`; superseded on every selection.
    private readonly renderScope: AsyncRenderScope

    constructor(uiManager: UIManager) {
        super(uiManager)
        this.renderCb = typeof this.uiManager.getOptions().neighborsPanel.render === 'function' ? this.uiManager.getOptions().neighborsPanel.render : undefined
        this.renderScope = new AsyncRenderScope('neighbors', this.uiManager)
        this.track(() => this.renderScope.supersede())
    }

    protected onMount(rootContainer: HTMLElement | undefined) {
        if (!rootContainer) return

        const template = `
<div class="enter-ready">
    <div class="pvt-neighbors-header-panel pvt-sidebar-header-panel"></div>
    <div class="pvt-neighbors-body-panel pvt-sidebar-body-panel"></div>
</div>`
        this.panel = createHtmlTemplate(template) as HTMLDivElement
        this.header = this.panel.querySelector('.pvt-neighbors-header-panel') as HTMLDivElement
        this.body = this.panel.querySelector('.pvt-neighbors-body-panel') as HTMLDivElement
        this.neighborCount = createHtmlElement('div', { class: 'pvt-neighbors-count' })

        rootContainer.appendChild(this.panel)

        this.egographContainer = createHtmlElement('div', {class: 'main-egograph-container'}, ['Egograph here'])
        this.statContainer = createHtmlElement('div', {class: 'main-stats-container'}, ['Stats here'])
        this.listContainer = createHtmlElement('div', {class: 'main-list-container'}, ['List here'])

        this.tabContainer = createTabs([
                {
                    id: 'egograph',
                    label: this.i18n.t('sidebar.neighbors.tab.graph'),
                    content: this.egographContainer,
                    onShown: () => {
                        requestAnimationFrame(async () => {
                            if (this.egoGraph) {
                                await this.egoGraph.simulation.start()
                                await this.egoGraph.simulation.waitForSimulationStop()
                                this.egoGraph.renderer.fitAndCenter()
                                this.fitLabelsIn()
                            }
                        })
                    }
                },
                {
                    id: 'stats',
                    label: this.i18n.t('sidebar.neighbors.tab.stats'),
                    content: this.statContainer,
                },
                {
                    id: 'list',
                    label: this.i18n.t('sidebar.neighbors.tab.list'),
                    content: this.listContainer,
                },
            ],
            undefined,
            this.body,
            this.header
        )

        this.body.insertBefore(this.neighborCount, this.body.firstChild)
    }

    protected onDestroy() {
        // Tear down the nested ego graph (its own UIManager/renderer) too.
        this.egoGraph?.destroy()
        this.egoGraph = undefined
        this.panel?.remove()
        this.panel = undefined
    }

    protected onAfterMount() {
        this.clearNeighbors()
    }

    public clearNeighbors(): void {
        if (!this.body) return

        if (this.renderCb) {
            this.renderCustomContent(null)
            return
        }

        if (this.renderCb) {
            this.body.innerHTML = ''
        } else {
            if (this.egographContainer && this.statContainer && this.listContainer) {
                this.egographContainer.innerHTML = ''
                this.statContainer.innerHTML = ''
                this.listContainer.innerHTML = ''
            }
        }
        this.hidePanel()
    }

    protected onGraphReady(): void { }

    private renderCustomContent(element: Node | Edge | Node[] | Edge[] | null) {
        if (!this.body || !this.renderCb) return

        // Abandon the previous selection's render before its slot is wiped, so a
        // late resolution can't paint over the element now selected.
        this.renderScope.supersede()
        this.body.innerHTML = ''
        const content = this.renderScope.content(this.renderCb, element)
        if (content) {
            this.body?.appendChild(content)
        }
    }

    private showPanel() {
        this.panel!.classList.add('enter-active')
    }

    private hidePanel() {
        this.panel!.classList.remove('enter-active')
    }

    /* Single selection */
    public updateNodeNeighbors(egoNode: Node): void {
        this.showPanel()

        if (!this.neighborCount) return

        if (this.renderCb) {
            this.renderCustomContent(egoNode)
            return
        }

        this.buildEgoGraph(egoNode)
        this.buildList(egoNode)
        this.buildStats(egoNode)

        this.neighborCount.textContent = this.i18n.t('sidebar.neighbors.connections', { count: egoNode.degree() })
    }

    public updateEdgeNeighbors(edge: Edge): void {
        this.showPanel()

        if (this.renderCb) {
            this.renderCustomContent(edge)
            return
        }
    }


    /* Multiple selection */
    public updateNodesNeighbors(nodes: NodeSelection<unknown>[]): void {
        this.showPanel()

        if (!this.neighborCount) return

        if (this.renderCb) {
            this.renderCustomContent(nodes.map((nodeS: NodeSelection<unknown>) => nodeS.node))
            return
        }

        if (nodes.length <= 1) return

        const egoNode = this.mergeNodesIntoNode(nodes.map(n => n.node))
        this.buildEgoGraph(egoNode, false)
        this.buildList(egoNode)
        this.buildStats(egoNode)

        this.neighborCount.textContent = this.i18n.t('sidebar.neighbors.connections', { count: egoNode.degree() })
    }

    public updateEdgesNeighbors(edges: EdgeSelection<unknown>[]): void {
        this.showPanel()

        if (this.renderCb) {
            this.renderCustomContent(edges.map((nodeS: EdgeSelection<unknown>) => nodeS.edge))
            return
        }
    }

    /**
     * The host's per-kind choice holds in the neighbour graph too. A plain `true` or `false`
     * does not: that graph's tooltip is always on.
     */
    private egoTooltipEnabled(): TooltipOptions['enabled'] {
        const enabled = this.uiManager.getOptions().tooltip?.enabled
        return typeof enabled === 'boolean' || enabled === undefined ? true : enabled
    }

    private buildEgoGraph(egoNode: Node, selectEgoNode: boolean = true): void {
        if (!this.egographContainer) return

        this.egographContainer.innerHTML = ''
        if (this.egoGraph) this.egoGraph.destroy()

        this.egographContainer.style.visibility = 'hidden'

        // Might contain duplicates
        const connectedNodes = new Map<string, Node>()
        for (const node of [
            egoNode,
            ...egoNode.getConnectedNodes(),
            ...egoNode.getConnectingNodes(),
        ]) {
            // if (node.parentNode && node.parentNode.id === egoNode.id) { // Ignore nested children
            //     continue
            // }
            connectedNodes.set(node.id.toString(), node)
        }

        const connectedEdges = [
            ...egoNode.getEdgesOut(),
            ...egoNode.getEdgesIn(),
        ]
        const egoEdges = new Map<string, Edge>()
        connectedEdges.forEach((edge) => {
            if (!edge || edge.id == null) return
            egoEdges.set(edge.id.toString(), edge)
        })
        connectedNodes.forEach((cNode) => {
            cNode.getEdgesOut().forEach((edge) => {
                const targetNode: Node = edge.to
                if (connectedNodes.has(targetNode.id.toString()) && targetNode.id !== egoNode.id) {
                    egoEdges.set(edge.id.toString(), edge)
                }
            })
        })

        const test = [...connectedNodes.values()].filter((n) => {
            // n is always the orginialObject thanks to event propagation in cluster nodes
            if (n.getDeepestNodeClone() === undefined) { // not in a cluster
                return true
            }
            return n.getDeepestNodeClone()?.visible ?? false
        })

        const egoIdStr = egoNode.id.toString()
        const visibleNeighbors = test.filter((n) => n.id.toString() !== egoIdStr)
        const hostOverrides = this.uiManager.getOptions().neighborsPanel.graph
        // Folding draws every neighbour: groups take the place of most, and the panel's own
        // rules cap the dots. Unfolded, the first MAX_EGO_NEIGHBORS are kept and the rest go
        // into one "+N more" node, so a hub doesn't build a huge, reflow-heavy graph. The
        // Stats and List tabs still report every connection.
        const fold = hostOverrides?.simplify !== false && visibleNeighbors.length > SidebarNeighbors.FOLD_ABOVE
            ? this.foldFor(egoNode, visibleNeighbors, [...egoEdges.values()])
            : undefined
        const simplify = fold ? this.neighborSimplify(fold) : undefined
        const keptNeighbors = fold ? visibleNeighbors : visibleNeighbors.slice(0, SidebarNeighbors.MAX_EGO_NEIGHBORS)
        const hiddenCount = visibleNeighbors.length - keptNeighbors.length
        const keptIds = new Set<string>([egoIdStr, ...keptNeighbors.map((n) => n.id.toString())])

        const egoNodes: RawNode[] = [egoNode, ...keptNeighbors].map((n) => n.toDict(true) as RawNode)
        const keptEdges = [...egoEdges.values()]
            .filter((e) => keptIds.has(e.from.id.toString()) && keptIds.has(e.to.id.toString()))
        const ring = fold ? ringOrder(visibleNeighbors, fold) : undefined
        const egoEdgeList: RawEdge[] = fold && ring
            ? this.foldedEdges(egoIdStr, keptEdges, ring.order, fold)
            : keptEdges.map((e) => e.toDict() as RawEdge)

        if (hiddenCount > 0) {
            // Reuse the multi-selection aggregate look ("+N Group") for the overflow node.
            const moreId = `__ego_more__${egoIdStr}`
            const moreNode = new Node(moreId, { label: this.i18n.t('sidebar.neighbors.moreNode', { count: hiddenCount }), aggregated_node_count: hiddenCount }, this.aggregatedNodeStyle())
            moreNode.weight = 10
            egoNodes.push(moreNode.toDict(true) as RawNode)
            egoEdgeList.push({ id: `${moreId}__edge`, from: egoIdStr, to: moreId, data: {} })
        }

        // TODO: If cluster node is expanded, also expand it in the ego graph
        const egoGraphData: RelaxedGraphData = {
            nodes: egoNodes,
            edges: egoEdgeList,
        }

        const hostI18n = this.uiManager.graph.getOptions().i18n
        const egoGraphOptions: GraphOptions = {
            isDirected: this.uiManager.graph.getOptions().isDirected,
            // A group here is selected on the main graph, never opened in the panel.
            i18n: { ...hostI18n, messages: { ...hostI18n?.messages, 'tooltip.groupHint': this.i18n.t('sidebar.neighbors.group.hint') } },
            UI: {
                mode: 'viewer',
                simplify,
                tooltip: {
                    enabled: this.egoTooltipEnabled(),
                    allowPinning: false,
                    setPosition: (tooltip: HTMLElement, hoveredBCR: DOMRect, canvasBbox: DOMRect) => {
                        tooltip.style.left = `${canvasBbox.x+canvasBbox.width + 15}px`
                        tooltip.style.top = `${canvasBbox.y}px`
                    }
                },
                contextMenu: {
                    enabled: false,
                },
                navigation: {
                    enabled: false,
                }
            },
            layout: {
                radial: true,
                radialGap: SidebarNeighbors.RADIAL_GAP,
                ...hostOverrides?.layout,
                type: 'egoTree',
                rootId: egoNode.id,
            },
            render: {
                ...this.uiManager.graph.getOptions().render,
                ...hostOverrides?.render,
                ...(ring ? { groupStyle: this.panelGroupStyle(ring.upper) } : {}),
                dragEnabled: false,
                enableFocusMode: false,
                enableNodeExpansion: false,
                interactionEnabled: true,
                zoomEnabled: false,
                zoomAnimationDuration: 100,
            },
            simulation: {
                useWorker: false,
                warmupTicks: 0,
                cooldownTime: 0,
            },
            callbacks: {
                onNodeClick: (_evt, node) => {
                    if (node.isGroup) return this.selectGroupMembers(node as GroupNode)
                    const mainGraphNode = this.uiManager.graph.getMutableNode(node.id)
                    if (mainGraphNode){
                        if (this.uiManager.graph.renderer.getGraphInteraction().getSelectedNode()?.node != mainGraphNode) {
                            this.uiManager.graph.unHighlightElement(mainGraphNode)
                            this.egoGraph?.unHighlightElement(node)
                            this.uiManager.graph.selectElement(mainGraphNode)
                        }
                    }
                },
                onNodeHoverIn: (_evt, node) => {
                    if (node.isGroup) {
                        this.uiManager.graph.emphasiseElements(this.drawnMembers(node as GroupNode))
                        this.egoGraph?.highlightElement(node)
                        this.egoGraph?.UIManager.tooltip?.nodeHovered(_evt, node)
                        return
                    }
                    const mainGraphNode = this.uiManager.graph.getMutableNode(node.id)
                    if (mainGraphNode) {
                        this.uiManager.graph.highlightElement(mainGraphNode)
                        this.egoGraph?.highlightElement(node)
                        this.egoGraph?.UIManager.tooltip?.nodeHovered(_evt, node)
                        
                    }
                },
                onNodeHoverOut: (_evt, node) => {
                    if (node.isGroup) {
                        this.uiManager.graph.clearEmphasis()
                        this.egoGraph?.unHighlightElement(node)
                        return
                    }
                    const mainGraphNode = this.uiManager.graph.getMutableNode(node.id)
                    if (mainGraphNode) {
                        this.uiManager.graph.unHighlightElement(mainGraphNode)
                        this.egoGraph?.unHighlightElement(node)
                    }
                },
            }
        }

        this.egoGraph = new Graph(this.egographContainer, egoGraphData, egoGraphOptions)
        this.egoGraph.on('ready', () => {
            if (fold) this.fitLabelsIn()
            setTimeout(() => {
                this.egographContainer!.style.visibility = 'visible'
            }, 20)
            if (selectEgoNode) {
                this.egoGraph!.selectElement(this.egoGraph!.getMutableNode(egoNode.id)!)
            }
        })

        // Overwrite the canvasclick so that clicking on the small canvas doesn't deselect the node
        this.egoGraph.renderer.getGraphInteraction().canvasClick = () => {}
        // A double-click on a group is two clicks that select its members, not an open.
        this.egoGraph.renderer.getGraphInteraction().on('nodeDbclick', (_evt, node, _element, context) => {
            if (node.isGroup) context.cancel()
        })
    }

    /** Which neighbours fold into which group, keyed as the panel's rules need them. */
    private foldFor(egoNode: Node, neighbours: Node[], edges: Edge[]): NeighborFold {
        const graph = this.uiManager.graph
        const mainHeader = this.uiManager.getOptions().mainHeader
        return foldNeighbors({
            centre: egoNode,
            neighbours,
            edges,
            isDirected: (edge) => Boolean(graph.getOptions().isDirected || edge.directed),
            typeOf: (node) => graph.simplify.typeOf(node),
            labelOf: (edge) => edgeNameGetter(edge, mainHeader, this.i18n) || '',
            degreeOf: (node) => (graph.getMutableNode(node.id) ?? node).degree(),
            nameOf: (node) => nodeNameGetter(node, mainHeader, this.i18n),
            compare: (a, b) => this.i18n.compare(a, b),
            minSize: SidebarNeighbors.FOLD_MIN_SIZE,
            maxDots: SidebarNeighbors.MAX_EGO_NEIGHBORS,
        })
    }

    /**
     * The panel's edges, in ring order: an edge to the centre goes where its neighbour's slot
     * is. A folding neighbour's edge to the centre drops its label: the group's name says it.
     */
    private foldedEdges(centreId: string, edges: Edge[], order: string[], fold: NeighborFold): RawEdge[] {
        const rank = new Map(order.map((id, index) => [id, index]))
        const slotOf = (edge: Edge) => {
            if (edge.from.id === centreId) return rank.get(edge.to.id) ?? Infinity
            if (edge.to.id === centreId) return rank.get(edge.from.id) ?? Infinity
            return Infinity
        }
        return edges
            .map((edge, index) => ({ edge, index, slot: slotOf(edge) }))
            .sort((a, b) => a.slot - b.slot || a.index - b.index)
            .map(({ edge }) => {
                const dict = edge.toDict() as RawEdge
                const other = edge.from.id === centreId ? edge.to.id : edge.to.id === centreId ? edge.from.id : undefined
                if (other !== undefined && fold.connection.has(other) && dict.data && 'label' in dict.data) {
                    const data = { ...dict.data }
                    delete data.label
                    dict.data = data
                }
                return dict
            })
    }

    /**
     * The panel's own folding: one rule for the neighbours joined to the centre the same way,
     * then one for the dots past the cap. Groups count and colour as on the main canvas.
     */
    private neighborSimplify(fold: NeighborFold): SimplifyOptions {
        const host = this.uiManager.getOptions().simplify
        return {
            typeOf: host?.typeOf,
            typeLabel: host?.typeLabel,
            colorOf: host?.colorOf,
            rules: [
                {
                    kind: 'custom',
                    id: 'neighbors-connection',
                    label: this.i18n.t('sidebar.neighbors.rule.connection'),
                    minSize: SidebarNeighbors.FOLD_MIN_SIZE,
                    partition: () => fold.connection,
                    title: (key, group) => this.connectionTitle(fold.relations.get(key), group),
                },
                {
                    kind: 'custom',
                    id: 'neighbors-overflow',
                    label: this.i18n.t('sidebar.neighbors.rule.overflow'),
                    minSize: 2,
                    partition: () => fold.overflow,
                    title: (key, group) => key === OVERFLOW_REST_KEY
                        ? this.i18n.t('sidebar.neighbors.moreNode', { count: group.members.length })
                        : undefined,
                },
            ],
        }
    }

    /**
     * A group's label goes on the side away from the centre, clear of the centre's edges.
     * It runs sideways and the panel is narrow, so past the ring's width it is cut in the
     * middle; the tooltip has it whole. The host's group style still wins.
     */
    private panelGroupStyle(upper: Set<string>): NonNullable<GraphRendererOptions['groupStyle']> {
        const host = this.uiManager.getOptions().neighborsPanel.graph?.render?.groupStyle as GraphRendererOptions['groupStyle']
            ?? this.uiManager.graph.getOptions().render?.groupStyle
        const width = this.uiManager.getOptions().neighborsPanel.graph?.layout?.radialGap ?? SidebarNeighbors.RADIAL_GAP
        return (group, base) => {
            const above = upper.has(group.members[0]?.id)
            const shift = Math.abs(Number(base.textVerticalShift ?? 0))
            return { textTruncate: true, textMaxWidth: 2 * width, ...(above ? { textVerticalShift: shift } : {}), ...host?.(group, base) }
        }
    }

    /**
     * The fit leaves labels out, and in the narrow panel a group's label can run off its side.
     * Centre on the labels too, and zoom out just enough to bring them in, never so far that
     * labels stop being drawn.
     */
    private fitLabelsIn(): void {
        const ego = this.egoGraph
        if (!ego?.simplify.getDrawnGroups().length) return
        const layer = ego.renderer.getZoomGroup() as SVGGElement | null
        const svg = layer?.ownerSVGElement
        const matrix = layer?.transform.baseVal.consolidate()?.matrix
        if (!layer || !matrix || !svg?.clientWidth || !svg.clientHeight) return
        const box = layer.getBBox()
        if (!box.width || !box.height) return
        const { a: scale, e: dx, f: dy } = matrix
        const inside = box.x * scale + dx >= 0 && box.y * scale + dy >= 0
            && (box.x + box.width) * scale + dx <= svg.clientWidth
            && (box.y + box.height) * scale + dy <= svg.clientHeight
        if (inside) return
        const fits = Math.min(svg.clientWidth / box.width, svg.clientHeight / box.height) * 0.95
        const floor = (ego.renderer.getOptions().minLabelFontSize ?? 0) / SidebarNeighbors.GROUP_LABEL_PX
        ego.renderer.setViewport({ x: box.x + box.width / 2, y: box.y + box.height / 2, scale: Math.max(Math.min(scale, fits), floor) })
    }

    /** "42 × ip-dst · → resolves-to": the group's types, then how its members join the centre. */
    private connectionTitle(connections: NeighborConnection[] | undefined, group: GroupInfo): string | undefined {
        const relations = (connections ?? [])
            .map((connection) => this.relationText(connection))
            .filter((text): text is string => text !== undefined)
        if (!relations.length) return undefined
        return this.i18n.t('sidebar.neighbors.group.title', {
            types: this.uiManager.graph.simplify.typesLabelOf(group),
            relation: this.i18n.formatList(relations),
        })
    }

    private relationText(connection: NeighborConnection): string | undefined {
        const { direction, label } = connection
        if (direction === 'none') return label || undefined
        if (!label) return this.i18n.t(direction === 'out' ? 'sidebar.neighbors.relation.outgoing' : 'sidebar.neighbors.relation.incoming')
        return this.i18n.t(direction === 'out' ? 'sidebar.neighbors.relation.out' : 'sidebar.neighbors.relation.in', { label })
    }

    /** A panel group's members as the main canvas draws them. */
    private drawnMembers(group: GroupNode): Node[] {
        const drawn = new Set<Node>()
        for (const node of this.mainMembers(group)) drawn.add(node.canvasRepresentative())
        return [...drawn]
    }

    private mainMembers(group: GroupNode): Node[] {
        return group.info.members
            .map((member) => this.uiManager.graph.getMutableNode(member.id))
            .filter((node): node is Node => node !== undefined)
    }

    /** Clicking a panel group selects its members on the main graph, as a Stats label does. */
    private selectGroupMembers(group: GroupNode): void {
        const members = this.mainMembers(group)
        if (!members.length) return
        this.uiManager.graph.clearEmphasis()
        this.uiManager.graph.selectElements(members)
    }

    private buildList(node: Node) {
        if (!this.listContainer) return

        this.listContainer.innerHTML = ''

        const previewSize = 22
        const mainHeader = this.uiManager.getOptions().mainHeader

        const connectedEdges = [
            ...node.getEdgesOut(),
            ...node.getEdgesIn(),
        ]

        connectedEdges.sort((a, b) => {
            const aTarget = a.from.id === node.id ? a.to : a.from
            const bTarget = b.from.id === node.id ? b.to : b.from

            const aName = nodeNameGetter(aTarget, mainHeader, this.i18n)
            const bName = nodeNameGetter(bTarget, mainHeader, this.i18n)

            return this.i18n.compare(aName, bName)
        })

        const container = createHtmlElement('div', { class: 'pvt-neighbor-list' })
        for (const edge of connectedEdges) {
            const isEdgeOut = edge.from.id === node.id
            const targetNode = isEdgeOut ? edge.to : edge.from
            const edgeName = edgeNameGetter(edge, mainHeader, this.i18n) || ''
            const isDirected = this.uiManager.graph.getOptions().isDirected || edge.directed

            const directionIcon = isDirected
                ? (isEdgeOut ? arrowRight : arrowLeft)
                : dash
            const directionClass = isDirected
                ? (isEdgeOut ? 'edge-out' : 'edge-in')
                : 'edge-undirected'
            const direction = createHtmlElement('span', {
                class: ['pvt-neighbor-row__dir', directionClass],
            }, [createIcon({ svgIcon: directionIcon })])

            const preview = createHtmlElement('span', { class: 'pvt-neighbor-row__preview' })
            preview.appendChild(createNodePreview(targetNode, { size: previewSize }))

            const targetNodeName = nodeNameGetter(targetNode, mainHeader, this.i18n)
            const name = createHtmlElement('span', { class: 'pvt-neighbor-row__name' }, [targetNodeName])

            const rowChildren: HTMLElement[] = [direction, preview, name]
            if (edgeName) {
                // Only real labels get a chip — unlabeled edges stay quiet rather
                // than each showing a loud "— empty —" pill.
                rowChildren.push(createHtmlElement('span', {
                    class: 'pvt-neighbor-row__label',
                    title: edgeName,
                }, [edgeName]))
            }

            const connection = this.i18n.t(
                isDirected ? (isEdgeOut ? 'sidebar.neighbors.row.outgoing' : 'sidebar.neighbors.row.incoming') : 'sidebar.neighbors.row.undirected',
                { node: targetNodeName },
            )
            const rowTitle = edgeName ? `${connection} · ${edgeName}` : connection
            const row = createHtmlElement('div', {
                'class': 'pvt-neighbor-row',
                'data-node-id': targetNode.id,
                'title': rowTitle,
            }, rowChildren)

            // Resolve back to the live main-graph node — in the merged multi-select
            // view `targetNode` is a clone, so look it up by id.
            const resolveMainNode = () => this.uiManager.graph.getMutableNode(targetNode.id)

            row.addEventListener('mouseenter', (evt) => {
                const mainGraphNode = resolveMainNode()
                if (!mainGraphNode) return
                this.uiManager.graph.highlightElement(mainGraphNode)
                this.egoGraph?.highlightElement(node)
                this.egoGraph?.UIManager.tooltip?.nodeHovered(evt, node)
            })
            row.addEventListener('mouseleave', () => {
                const mainGraphNode = resolveMainNode()
                if (!mainGraphNode) return
                this.uiManager.graph.unHighlightElement(mainGraphNode)
                this.egoGraph?.unHighlightElement(node)
            })
            // Click a row to walk to that neighbour: it becomes the selected node
            // and the panel rebuilds around it.
            row.addEventListener('click', () => {
                const mainGraphNode = resolveMainNode()
                if (!mainGraphNode) return
                this.uiManager.graph.unHighlightElement(mainGraphNode)
                this.uiManager.graph.selectElement(mainGraphNode)
            })

            container.appendChild(row)
        }

        this.listContainer.appendChild(container)
    }

    private buildStats(node: Node) {
        if (!this.statContainer) return

        this.statContainer.innerHTML = ''

        const dl = createHtmlElement('dl', { class: 'pvt-property-list' })
        const row = createHtmlElement('dl',
            {
                'class': 'pvt-property-row',
            },
            [
                createHtmlElement('dt', { class: 'pvt-property-name', title: this.i18n.t('sidebar.neighbors.stats.degree.title'), style: 'font-size: 1em;' }, [this.i18n.t('sidebar.neighbors.stats.degree')]),
                createHtmlElement('dd', { class: 'pvt-property-value', style: 'display: flex; align-items: center; font-size: 1em;' }, [
                    createHtmlElement('span', { style: 'margin-right: 8px;' }, [this.i18n.formatNumber(node.degree())]),
                    createHtmlElement('span', {
                        style: 'display: inline-flex; align-items: center; margin-right: 8px; color: var(--pvt-text-color-secondary)',
                        title: this.i18n.t('sidebar.neighbors.stats.outgoing.title'),
                    }, [createIcon({ svgIcon: edgeOutgoing }), this.i18n.formatNumber(node.getEdgesOut().length)]),
                    createHtmlElement('span', {
                        style: 'display: inline-flex; align-items: center; color: var(--pvt-text-color-secondary)',
                        title: this.i18n.t('sidebar.neighbors.stats.incoming.title'),
                    }, [createIcon({ svgIcon: edgeIncoming }), this.i18n.formatNumber(node.getEdgesIn().length)]),
                ]),
            ]
        )
        dl.append(row)
        const coreStatContainer = createHtmlElement('div', {class: 'core-stats'}, [dl])

        const edgeNames: Map<string, number> = new Map()
        const connectedEdges = [
            ...node.getEdgesOut(),
            ...node.getEdgesIn(),
        ]
        connectedEdges.forEach((edge) => {
            const edgeName = edgeNameGetter(edge, this.uiManager.getOptions().mainHeader, this.i18n) || '' 
            const count = edgeNames.get(edgeName) || 0
            edgeNames.set(edgeName, count+1)
        })
        const aggregatedProperties: Map<string, Map<string, number>> = new Map()
        aggregatedProperties.set(this.i18n.t('sidebar.neighbors.stats.label'), edgeNames)
        const aggregatedPropertiesDiv = createTableForAggregatedProperties(
            this.i18n,
            aggregatedProperties,
            node.degree(),
            this.genActionButtonsSingleSelection.bind(this),
            this.applyEdgeLabelFacetFilter.bind(this)
        )
        const aggregatedLabelContainer = createHtmlElement('div', { class: 'aggregated-labels' }, [aggregatedPropertiesDiv])

        this.statContainer.appendChild(coreStatContainer)
        this.statContainer.appendChild(aggregatedLabelContainer)
    }


    /**
     * Reselects the neighbours reached by a single edge label: `keep` selects the
     * nodes linked through that label, `exclude` selects those linked through any
     * other label. Shared by the row icons and by clicking a distribution bar /
     * value chip, mirroring the node-properties facet filter.
     */
    private applyEdgeLabelFacetFilter(_key: string, value: string, mode: 'keep' | 'exclude'): void {
        const matchingNodeSelection = this.getNodesMatchingFilteredEdgeName(value, mode === 'exclude')
        if (!matchingNodeSelection || matchingNodeSelection.length === 0) return

        const interaction = this.uiManager.graph.renderer.getGraphInteraction()
        interaction.clearNodeSelectionList()
        if (matchingNodeSelection.length > 1) {
            interaction.selectNodes(matchingNodeSelection)
        } else {
            interaction.selectNode(matchingNodeSelection[0].element, matchingNodeSelection[0].node)
        }
    }

    private genActionButtonsSingleSelection(key: string, value: string): HTMLDivElement {
        const buttonKeep = createHtmlElement('button', {
            title: this.i18n.t('sidebar.neighbors.stats.select.title'),
            class: 'pvt-facet-action-select',
        }, [createIcon({ svgIcon: filterAdd }) ])
        buttonKeep.addEventListener('click', () => this.applyEdgeLabelFacetFilter(key, value, 'keep'))

        const buttonExclude = createHtmlElement('button', {
            title: this.i18n.t('sidebar.neighbors.stats.exclude.title'),
            class: 'pvt-facet-action-exclude',
        }, [createIcon({ svgIcon: filterRemove }) ])
        buttonExclude.addEventListener('click', () => this.applyEdgeLabelFacetFilter(key, value, 'exclude'))

        const container = createHtmlElement('div', { class: 'pvt-aggregated-property-actions' }, [
            buttonKeep,
            buttonExclude
        ])
        return container
    }

    private getNodesMatchingFilteredEdgeName(edgeName: string, reversed: boolean = false): NodeSelection<unknown>[] | void {
        const egoSelection = this.uiManager.graph.renderer.getGraphInteraction().getSelectedNode()
        if (!egoSelection) return

        const egoNode = egoSelection.node
        const edges: Edge[] = [...egoNode.getEdgesOut(), ...egoNode.getEdgesIn()]
        const matchingNodes = new Map<string, Node>()
        edges
            .filter((edge) => {
                const currentEdgeName = edgeNameGetter(edge, this.uiManager.getOptions().mainHeader, this.i18n)
                return reversed ? currentEdgeName !== edgeName : currentEdgeName === edgeName
            })
            .forEach((edge) => {
                const otherNode = egoNode === edge.from ? edge.to : edge.from
                matchingNodes.set(otherNode.id.toString(), otherNode)
            })

        return [...matchingNodes.values()].map((n) => ({
            node: n,
            element: n.getGraphElement(),
        }))
    }

    /**
     * Style for an aggregate "+N Group" node: a transparent square carrying the
     * multi-select icon and a "+N" / "Group" badge, with the count read from the
     * node's `aggregated_node_count` data field. Shared by the multi-selection
     * merge and the capped ego graph's overflow node so both read identically.
     */
    private aggregatedNodeStyle(): Partial<NodeStyle> {
        return {
            size: 50,
            shape: 'square',
            color: 'transparent',
            strokeColor: 'transparent',
            html: (node: Node) => {
                const nodeData = node.getData() as { aggregated_node_count: number }
                const aggregatedCount = nodeData!.aggregated_node_count
                const icon = createIcon({ svgIcon: graphMultiSelectNode(28) })
                icon.style = 'position: absolute;'
                const card = createHtmlTemplate(`<div style="display: flex; flex-direction: column; position: relative; align-items: center;">
                    ${icon.outerHTML}
                    <div style="
    height: 65%;
    width: 65%;
    margin-top: 18%;
    display: flex;
    align-items: center;
    flex-direction: column;
    justify-content: center;
    background-color: var(--pvt-bg-color-5);">
                        <div style="height: auto; font-weight: 600; font-size: 1.5em;" data-pvt-count></div>
                        <div style="height: auto;" ${i18nText('sidebar.neighbors.aggregate.group')}></div>
                    </div>
                </div>`)
                applyMessages(card, this.i18n)
                const count = card.querySelector('[data-pvt-count]')!
                count.removeAttribute('data-pvt-count')
                count.textContent = this.i18n.t('sidebar.neighbors.aggregate.count', { count: aggregatedCount })
                return card
            }
        }
    }

    private mergeNodesIntoNode(nodes: Node[]): Node {
        const aggregatedNodeStyle: Partial<NodeStyle> = this.aggregatedNodeStyle()
        const aggregatedData: NodeData = { label: this.i18n.t('count.nodes', { count: nodes.length }), aggregated_node_count: nodes.length }
        const aggregatedNodes = new Node('aggregated-node', aggregatedData, aggregatedNodeStyle)
        aggregatedNodes.weight = 10

        const nodeIds = new Set(nodes.map((n) => n.id.toString()))
        const edges: Edge[] = nodes.flatMap((node) => [
            ...node.getEdgesOut(),
            ...node.getEdgesIn(),
        ])

        const outgoing = []
        const incoming = []

        for (const edge of edges) {
            const fromIn = nodeIds.has(edge.from.id)
            const toIn = nodeIds.has(edge.to.id)

            if (fromIn !== toIn) {
                if (fromIn) {
                    outgoing.push(edge)
                } else {
                    incoming.push(edge)
                }
            }
        }

        outgoing.forEach((e, i) => {
            const toNode = e.to.clone()
            new Edge(`outgoing-${i}`, aggregatedNodes, toNode, e.getData(), e.getStyle())
        })

        incoming.forEach((e, i) => {
            const fromNode = e.from.clone()
            new Edge(`incoming-${i}`, fromNode, aggregatedNodes, e.getData(), e.getStyle())
        })

        return aggregatedNodes
    }

}
