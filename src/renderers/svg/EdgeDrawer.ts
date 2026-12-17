import { type Selection, select as d3Select } from 'd3-selection'
import { Edge } from '../../Edge'
import { ARC_BEND, arcForBend, degToRad, getApproximateArcLengthAndMidpoint, getApproximateCircleArcLengthAndMidpoint, getArcIntersectionWithBox, getArcIntersectionWithCircle, getSegmentLengthAndMidpoint, type ArcParams, type Circle } from '../../utils/GeometryHelper'
import type { Node, NodeBorderBox } from '../../Node'
import type { Graph } from '../../Graph'
import type { Lane } from '../../ClusterProjection'
import type { GraphSvgRenderer } from './GraphSvgRenderer'
import { tryResolveBoolean, tryResolveNumber, tryResolveString } from '../../utils/Getters'
import { edgeLabelGetter, edgeTypeGetter } from '../../utils/GraphGetters'
import { isInvisiblePaint } from '../../utils/utils'
import type { CurveStyle, EdgeStyle, GraphRendererOptions, LabelStyle, MarkerStyle } from '../../interfaces/RendererOptions'
import { labelStyleFontSize } from './LabelGate'
import { measureLabel, type LabelBatch } from './LabelBatch'
import type { GraphBounds } from '../../GraphRenderer'

export class EdgeDrawer {

    private graph: Graph
    private rendererOptions: GraphRendererOptions
    private graphSvgRenderer: GraphSvgRenderer
    private renderLabelCB?: GraphRendererOptions['renderLabel']
    /**
     * What each labelled edge's label resolved to last time it was drawn, so the per-zoom
     * pass can answer for it without re-running the style chain. An edge with no label is
     * absent from it and is never looked at again.
     */
    private labelState = new WeakMap<Edge, EdgeLabelState>()
    /**
     * The edge whose label is drawn whatever the zoom says, because it is the lone selection.
     * There is only ever one: a box-select of fifty would be a wall of overlapping labels.
     */
    private forcedEdge: Edge | null = null
    /** The `markerStyleMap` keys each edge's path points at, for the selected-variant swap. */
    private markerKeys = new WeakMap<Edge, { start?: string, end?: string }>()

    public constructor(rendererOptions: GraphRendererOptions, graph: Graph, graphSvgRenderer: GraphSvgRenderer) {
        this.graphSvgRenderer = graphSvgRenderer
        this.graph = graph
        this.rendererOptions = rendererOptions
        this.renderLabelCB = this.rendererOptions?.renderLabel
    }

    public render(theEdgeSelection: Selection<SVGGElement, Edge, null, undefined>, edge: Edge): void {
        this.defaultEdgeRender(theEdgeSelection, edge)
        // A freshly appended path has no `d`, and `d` is otherwise only written on a
        // simulation tick. An edge re-rendered on a settled graph would never get one, so
        // the graph would draw as unconnected nodes with arrowheads floating in space.
        this.updatePositions(theEdgeSelection as unknown as Selection<SVGGElement, Edge, SVGGElement, unknown>)
    }

    private defaultEdgeRender(edgeSelection: Selection<SVGGElement, Edge, null, undefined>, edge: Edge): void {
        const style = this.getEdgeStyle(edge)
        const labelStyle = this.getLabelStyle(edge)

        const pathSelection = this.genericEdgeRender(edgeSelection, style)
        if (this.graph.getOptions().isDirected || edge.directed) {
            this.drawEdgeMarker(pathSelection, style, edge)
        }

        this.renderLabel(edgeSelection, edge, labelStyle)
    }

    /**
     * Draw this edge's label, unless the current zoom has made it too small to read.
     *
     * What the gate measures is the resolved {@link LabelStyle.fontSize} either way, custom
     * HTML included: a card's own height says nothing about whether its text is legible — a
     * 100px card at a tenth of the zoom is 10px tall with 1px text — and measuring it would
     * mean rendering the thing the gate is there to avoid rendering.
     */
    private renderLabel(edgeSelection: Selection<SVGGElement, Edge, null, undefined>, edge: Edge, labelStyle: LabelStyle): void {
        // An edge the library has no text for is not a label the gate has anything to say
        // about, and a state entry for it would put it back in the per-zoom pass.
        if (!this.hasCustomLabel(edge) && !edgeLabelGetter(edge)) {
            this.labelState.delete(edge)
            return
        }

        const state: EdgeLabelState = {
            fontSize: labelStyleFontSize(labelStyle.fontSize),
            style: labelStyle,
            showing: false,
            counterScaled: false,
        }
        this.labelState.set(edge, state)
        this.drawLabelIfWanted(edgeSelection, edge, state)
    }

    /** Whether `render.renderLabel` draws this label. A bundle's is the count, which only the library knows. */
    private hasCustomLabel(edge: Edge): boolean {
        return this.renderLabelCB !== undefined && !edge.isBundle
    }

    /**
     * Whether `edge`'s label is drawn at the current zoom, and whether it is drawn only
     * because the edge is selected — in which case it is held at a readable size rather than
     * left at the size it was hidden at, which would say a label exists without saying what
     * it reads.
     */
    private wantedLabel(edge: Edge, state: EdgeLabelState): { showing: boolean, counterScaled: boolean } {
        // Asked either way, never short-circuited: the band is shared, and an edge that
        // skipped its turn would leave the answer for its font size a step behind.
        const gated = this.graphSvgRenderer.labelGate.shows(state.fontSize)
        const forced = this.forcedEdge === edge
        return { showing: gated || forced, counterScaled: forced && !gated }
    }

    /** Draw `edge`'s label if it is wanted, and record what was drawn. */
    private drawLabelIfWanted(edgeSelection: Selection<SVGGElement, Edge, null, undefined>, edge: Edge, state: EdgeLabelState, batch?: LabelBatch): void {
        const wanted = this.wantedLabel(edge, state)
        state.showing = wanted.showing
        state.counterScaled = wanted.counterScaled
        if (!wanted.showing) return

        if (this.hasCustomLabel(edge)) {
            this.customLabelRender(edgeSelection, edge)
        } else {
            const text = edgeLabelGetter(edge)
            if (text) this.defaultLabelRender(edgeSelection, text, state.style, batch)
        }
        if (wanted.counterScaled) this.counterScaleLabel(edgeSelection.node())
    }

    /**
     * Hold a forced label at a constant size on screen, by counter-scaling the zoom inside
     * the container the position is written on.
     *
     * A group of its own rather than a second transform on the container: the container's is
     * rewritten on every tick, and composing the two there would mean recomputing the
     * midpoint on every zoom event to write a scale.
     */
    private counterScaleLabel(element: SVGGElement | null): void {
        const container = element?.querySelector(':scope > g.label-container')
        if (!container) return
        const wrapper = document.createElementNS('http://www.w3.org/2000/svg', 'g')
        wrapper.setAttribute('class', COUNTER_SCALE_CLASS)
        wrapper.append(...container.childNodes)
        container.append(wrapper)
        this.rescaleForcedLabel()
    }

    /** Hold the forced label's screen size across a zoom. One transform write, at most. */
    public rescaleForcedLabel(): void {
        if (!this.forcedEdge) return
        const wrapper = this.forcedEdge.getGraphElement()
            ?.querySelector(`:scope > g.label-container > g.${COUNTER_SCALE_CLASS}`)
        wrapper?.setAttribute('transform', `scale(${1 / this.graphSvgRenderer.getZoomTransform().k})`)
    }

    /**
     * Promote the lone-selected edge's label and demote the one that was.
     *
     * This is what rescues edge creation: you type a label, commit it, and can read what you
     * typed at the zoom you typed it at. Only ever the lone selection, and only while the
     * gate is on — with it off every label is drawn at its own size already, which is the
     * behaviour turning it off asks for.
     */
    public updateForcedLabel(): void {
        const selected = this.graphSvgRenderer.labelGate.isEnabled()
            ? this.graphSvgRenderer.getGraphInteraction().getSelectedEdge()?.edge ?? null
            : null
        if (selected === this.forcedEdge) return

        const previous = this.forcedEdge
        this.forcedEdge = selected
        for (const edge of [previous, selected]) {
            const element = edge?.getGraphElement()
            if (!edge || !element) continue
            // A label built here has no transform yet, and on a settled graph nothing ticks
            // to give it one.
            if (this.reconcileLabel(element, edge, null)) {
                this.updatePositions(d3Select(element) as unknown as Selection<SVGGElement, Edge, SVGGElement, unknown>)
            }
        }
    }

    /**
     * Draw or take away `edge`'s label if the zoom has carried it across the threshold.
     *
     * Reports whether anything changed, because a label built here has no transform yet and
     * the caller is what positions it. With a `batch`, the pill waits for the batch's measure.
     */
    public reconcileLabel(element: SVGGElement | null, edge: Edge, visible: GraphBounds | null, batch?: LabelBatch): boolean {
        const state = this.labelState.get(edge)
        if (!element || !state) return false
        if (visible && !labelInBounds(edge, this.graph.getLane(edge), visible)) return false

        const wanted = this.wantedLabel(edge, state)
        if (wanted.showing === state.showing && wanted.counterScaled === state.counterScaled) return false

        const ms = this.graphSvgRenderer.detailTransitionMs()
        // Whatever is there goes, even when a label stays: a forced label and a gated one are
        // drawn at different sizes, and the crossing between them is a new drawing.
        const previous = element.querySelector(':scope > g.label-container')
        if (previous) this.graphSvgRenderer.fadeAwayOnGhostLayer(previous, state.showing && !wanted.showing ? ms : 0)

        this.drawLabelIfWanted(d3Select<SVGGElement, Edge>(element), edge, state, batch)
        const container = element.querySelector(':scope > g.label-container')
        if (ms > 0 && container) this.graphSvgRenderer.fade(container, 0, 1, ms)
        return true
    }

    /**
     * Draw whatever `render.renderLabel` returns for this edge, in a foreign object sized to
     * it.
     *
     * The callback runs before anything is appended: a callback that labels some edges and
     * leaves the rest alone used to give every unlabelled edge a 200x100 foreign object and
     * a measuring frame, which is the most expensive thing an edge can carry.
     */
    private customLabelRender(edgeSelection: Selection<SVGGElement, Edge, null, undefined>, edge: Edge): void {
        const rendered = this.renderLabelCB?.(edge)
        if (rendered === undefined || rendered === null || rendered === '') return

        const fo = edgeSelection
            .append('g').classed('label-container', true)
            .append('foreignObject')
        fo.attr('width', 200)
            .attr('height', 100)

        if (typeof rendered === 'string') {
            fo.text(rendered)
        } else if (rendered instanceof HTMLElement) {
            fo.node()?.append(rendered)
        }

        // In here, we could add support of other lightweight framework such as jQuery, Vue.js, ..

        requestAnimationFrame(() => {
            const foNode = fo.node() as SVGForeignObjectElement
            if (!foNode) return

            const content = foNode.firstElementChild as HTMLElement | null
            if (!content) return

            const bcr = content.getBoundingClientRect()
            const width = Math.ceil(bcr.width)
            const height = Math.ceil(bcr.height)

            fo.attr('width', width)
                .attr('height', height)

            // Offset the position so it's centered
            fo.attr('x', -width / 2)
                .attr('y', -height / 2)
        })
    }

    private getLabelStyle(edge: Edge): LabelStyle {
        let styleFromLabel
        const labelStyle = edge.getLabelStyle()

        if (labelStyle && labelStyle.styleCb) {
            styleFromLabel = labelStyle.styleCb(edge)
        } else {
            styleFromLabel = {
                backgroundColor: edge.getLabelStyle()?.backgroundColor,
                fontSize: edge.getLabelStyle()?.fontSize,
                fontFamily: edge.getLabelStyle()?.fontFamily,
                color: edge.getLabelStyle()?.color,
            }
        }
        return this.mergeLabelStylingOptions(styleFromLabel, edge)
    }


    /** As {@link mergeEdgeStylingOptions}, for the edge's label. */
    private mergeLabelStylingOptions(style: Partial<LabelStyle>, edge: Edge): LabelStyle {
        const defaults = this.rendererOptions.defaultLabelStyle
        const fromDefaultCb = defaults.styleCb?.(edge) ?? {}
        const mergedStyle = {
            backgroundColor: style?.backgroundColor ?? fromDefaultCb.backgroundColor ?? defaults.backgroundColor,
            fontSize: style?.fontSize ?? fromDefaultCb.fontSize ?? defaults.fontSize,
            fontFamily: style?.fontFamily ?? fromDefaultCb.fontFamily ?? defaults.fontFamily,
            color: style?.color ?? fromDefaultCb.color ?? defaults.color,
        }
        return mergedStyle
    }

    /**
     * The style this renderer actually paints an edge with, every property resolved.
     * Public so the legend can key on it — it is descriptive, and never assigns a style.
     */
    public getEdgeStyle(edge: Edge): EdgeStyle {
        let styleFromEdge
        const edgeStyle = edge.getEdgeStyle()
        const fromStyleMap = this.styleFromKindMap(edge)

        if (edgeStyle && edgeStyle.styleCb) {
            styleFromEdge = edgeStyle.styleCb(edge)
        } else {
            styleFromEdge = {
                strokeColor: edgeStyle?.strokeColor ?? fromStyleMap.strokeColor,
                strokeWidth: edgeStyle?.strokeWidth ?? fromStyleMap.strokeWidth,
                opacity: edgeStyle?.opacity ?? fromStyleMap.opacity,
                curveStyle: edgeStyle?.curveStyle ?? fromStyleMap.curveStyle,
                dashed: edgeStyle?.dashed ?? fromStyleMap.dashed,
                animateDash: edgeStyle?.animateDash ?? fromStyleMap.animateDash,
                rotateLabel: edgeStyle?.rotateLabel ?? fromStyleMap.rotateLabel,
                markerEnd: edgeStyle?.markerEnd ?? fromStyleMap.markerEnd,
                markerStart: edgeStyle?.markerStart ?? fromStyleMap.markerStart,
            }
        }
        const mergedStyle = this.mergeEdgeStylingOptions(styleFromEdge, edge)

        mergedStyle.strokeColor = mergedStyle.strokeColor !== undefined ? (tryResolveString(mergedStyle.strokeColor, edge) ?? 'var(--pvt-edge-stroke, #999)') : 'var(--pvt-edge-stroke, #999)'
        mergedStyle.strokeWidth = mergedStyle.strokeWidth !== undefined ? (tryResolveNumber(mergedStyle.strokeWidth, edge) ?? 2) : 2
        mergedStyle.opacity = mergedStyle.opacity !== undefined ? (tryResolveNumber(mergedStyle.opacity, edge) ?? 1.0) : 1.0
        mergedStyle.curveStyle = mergedStyle.curveStyle !== undefined ? tryResolveString(mergedStyle.curveStyle, edge) as CurveStyle : 'bidirectional'
        mergedStyle.markerEnd = mergedStyle.markerEnd !== undefined ? tryResolveString(mergedStyle.markerEnd, edge) : undefined
        mergedStyle.markerStart = mergedStyle.markerStart !== undefined ? tryResolveString(mergedStyle.markerStart, edge) : undefined
        mergedStyle.dashed = mergedStyle.dashed !== undefined ? tryResolveBoolean(mergedStyle.dashed, edge) : undefined
        mergedStyle.animateDash = mergedStyle.animateDash !== undefined ? tryResolveBoolean(mergedStyle.animateDash, edge) : undefined

        // Edge going from a cluster's bubble to something inside it
        if (edge.to.ancestorChain().includes(edge.from)) {
            mergedStyle.curveStyle = 'straight'
            // The cluster may be drawn inside another cluster's nested graph
            const fromNode = this.graph.getDrawnCopy(edge.from)
            const nodeElement = fromNode.getGraphElement()?.querySelector('.node')
            const parentFill = nodeElement ? getComputedStyle(nodeElement).fill : undefined
            // A shapeless parent's box is painted in nothing, so there is no colour to
            // borrow — tinting the edge from it would draw an invisible edge.
            if (parentFill && !isInvisiblePaint(parentFill)) {
                mergedStyle.strokeColor = parentFill
                mergedStyle.markerStart = 'bigcircle'
                mergedStyle.markerEnd = 'arrow'
            }
        }

        return mergedStyle
    }

    /** `render.edgeStyleMap`'s entry for this edge's kind, empty when it declares none. */
    private styleFromKindMap(edge: Edge): Partial<EdgeStyle> {
        const { edgeStyleMap, edgeTypeAccessor } = this.rendererOptions
        if (!edgeStyleMap) return {}
        const kind = edgeTypeGetter(edge, edgeTypeAccessor)
        return kind !== undefined ? edgeStyleMap[kind] ?? {} : {}
    }

    /**
     * Fill whatever the edge and the style map left unset from `defaultEdgeStyle` —
     * from its `styleCb` first, then its literals. The default callback is the computed
     * form of the default slot, so it yields to anything that names this edge more
     * narrowly and fills what a per-edge `styleCb` left out.
     */
    private mergeEdgeStylingOptions(style: Partial<EdgeStyle>, edge: Edge): EdgeStyle {
        const defaults = this.rendererOptions.defaultEdgeStyle
        const fromDefaultCb = defaults.styleCb?.(edge) ?? {}
        const mergedStyle = {
            strokeColor: style?.strokeColor ?? fromDefaultCb.strokeColor ?? defaults.strokeColor,
            strokeWidth: style?.strokeWidth ?? fromDefaultCb.strokeWidth ?? defaults.strokeWidth,
            opacity: style?.opacity ?? fromDefaultCb.opacity ?? defaults.opacity,
            curveStyle: style?.curveStyle ?? fromDefaultCb.curveStyle ?? defaults.curveStyle,
            dashed: style?.dashed ?? fromDefaultCb.dashed ?? defaults.dashed,
            animateDash: style?.animateDash ?? fromDefaultCb.animateDash ?? defaults.animateDash,
            rotateLabel: style?.rotateLabel ?? fromDefaultCb.rotateLabel ?? defaults.rotateLabel,
            markerEnd: style?.markerEnd ?? fromDefaultCb.markerEnd ?? defaults.markerEnd,
            markerStart: style?.markerStart ?? fromDefaultCb.markerStart ?? defaults.markerStart,
        }
        return mergedStyle
    }

    private genericEdgeRender(edgeSelection: Selection<SVGGElement, Edge, null, undefined>, style: EdgeStyle): Selection<SVGPathElement, Edge, null, undefined> {
        const pathSelection = edgeSelection
            .append('path')
            .attr('stroke', style.strokeColor ?? 'var(--pvt-edge-stroke)')
            .attr('stroke-width', style.strokeWidth ?? 'var(--pvt-edge-stroke-width)')
            // Published so the selected and highlighted strokes can be drawn relative to it:
            // they replace this width, and a fixed one would render a thick edge thinner.
            .style('--pvt-edge-own-stroke-width', String(style.strokeWidth ?? 'var(--pvt-edge-stroke-width)'))
            .attr('stroke-opacity', style.opacity)

        if (style.dashed) {
            pathSelection
                .classed('dashed', true)

            if (style.animateDash) {
                pathSelection
                    .classed('animated', true)
            }
        }

        return pathSelection
    }

    private drawEdgeMarker(edgeSelection: Selection<SVGPathElement, Edge, null, undefined>, style: EdgeStyle, edge: Edge): void {
        if (!this.rendererOptions.markerStyleMap)
            return

        const markerEnd = style.markerEnd as string | undefined
        const markerStart = style.markerStart as string | undefined
        const keys: { start?: string, end?: string } = {}

        if (markerEnd && this.rendererOptions.markerStyleMap[markerEnd]) {
            edgeSelection.attr('marker-end', `url(#${this.markerDomId(markerEnd)})`)
            keys.end = markerEnd
        }
        if (markerStart && this.rendererOptions.markerStyleMap[markerStart]) {
            edgeSelection.attr('marker-start', `url(#${this.markerDomId(markerStart)})`)
            keys.start = markerStart
        }
        this.markerKeys.set(edge, keys)
    }

    /**
     * The DOM id of a `markerStyleMap` entry's `<marker>`, scoped to this graph.
     *
     * `url(#id)` resolves to the first element in the document with that id, so a bare key
     * would make every other graph on the page borrow the first one's markers.
     */
    public markerDomId(key: string, selected = false): string {
        return `${this.graph.getAppID()}-marker-${key}${selected ? '-selected' : ''}`
    }

    public updatePositions(edgeGroupSelection: Selection<SVGGElement, Edge, SVGGElement, unknown>): void {
        const edgePathSelection = edgeGroupSelection.selectAll<SVGPathElement, Edge>('path')
        const edgeLabelSelection = edgeGroupSelection.selectAll<SVGGElement, Edge>('g.label-container')

        edgePathSelection.attr('d', (edge: Edge): string | null => {
            return this.linkPathRouter(edge)
        })

        edgeLabelSelection.attr('transform', (edge: Edge, i, labels) => {
            const { from, to } = edge
            const style = this.getEdgeStyle(edge)

            const labelGroup = labels[i].parentNode
            let pathEl: SVGPathElement | null = null
            if (labelGroup && labelGroup instanceof Element) {
                pathEl = d3Select(labelGroup as Element).select('path').node() as SVGPathElement
            }

            let midX, midY
            let midpoint = { x: 0, y: 0 }
            let pathTotalLength = 0
            if (from === to) { // self-loop
                const arcApprox = pathEl ? getApproximateCircleArcLengthAndMidpoint(pathEl) : undefined
                const { length: arcLength = 0, midpoint: arcMidpoint = { x: 0, y: 0 } } = arcApprox ?? {}
                pathTotalLength = arcLength
                midpoint = arcMidpoint
            } else if (this.bendOf(edge, style) === 0) {
                const segmentLengthAndMidpoint = pathEl ? getSegmentLengthAndMidpoint(pathEl) : undefined
                const { length: segmentLength = 0, midpoint: segmentMidpoint = { x: 0, y: 0 } } = segmentLengthAndMidpoint ?? {}
                pathTotalLength = segmentLength
                midpoint = segmentMidpoint
            } else {
                const arcApprox = pathEl ? getApproximateArcLengthAndMidpoint(pathEl) : undefined
                const { length: arcLength = 0, midpoint: arcMidpoint = { x: 0, y: 0 } } = arcApprox ?? {}
                pathTotalLength = arcLength
                midpoint = arcMidpoint
            }
            if (pathEl && pathTotalLength > 0) {
                midX = midpoint.x
                midY = midpoint.y
                if (from === to) { // self-loop
                    midX += 12
                    midY -= 4
                }
            } else {
                const x1 = edge.source.x ?? 0
                const y1 = edge.source.y ?? 0
                const x2 = edge.target.x ?? 0
                const y2 = edge.target.y ?? 0
                midX = (x1 + x2) / 2
                midY = (y1 + y2) / 2
            }

            midX = isFinite(midX) ? midX : 0
            midY = isFinite(midY) ? midY : 0
            if (style.rotateLabel) {
                const dx = (edge.target.x ?? 0) - (edge.source.x ?? 0)
                const dy = (edge.target.y ?? 0) - (edge.source.y ?? 0)
                const angle = Math.atan2(dy, dx) * 180 / Math.PI
                const correctedAngle = angle > 90 || angle < -90 ? angle + 180 : angle
                return `translate(${midX}, ${midY}) rotate(${correctedAngle})`
            } else {
                return `translate(${midX}, ${midY})`
            }
        })
    }

    private linkPathRouter(edge: Edge): string | null {
        const { from, to } = edge

        if (from.x === undefined || from.y === undefined || to.x === undefined || to.y === undefined)
            return null

        if (from === to) // self-loop
            return this.linkSelfLoop(edge)

        const edgeStyle = this.getEdgeStyle(edge)
        const bend = this.bendOf(edge, edgeStyle)
        // An open cluster and something inside it: an arc between the centres would miss the rim.
        if (bend === 0 || from.ancestorChain().includes(to) || to.ancestorChain().includes(from)) {
            return this.linkStraight(edge, edgeStyle, bend)
        }
        return this.linkArc(edge, edgeStyle, bend)
    }

    /**
     * How far this edge bows from the straight line, as a fraction of its length; 0 is straight.
     *
     * Edges going the same way between two nodes fan out whatever their `curveStyle`, since
     * drawn alike they would hide one another.
     */
    private bendOf(edge: Edge, style: EdgeStyle): number {
        const lane = this.graph.getLane(edge)
        if (lane.count > 1) return fanBend(lane, edge)
        if (style.curveStyle === 'straight') return 0
        return style.curveStyle === 'curved' || lane.opposed ? ARC_BEND : 0
    }

    private linkSelfLoop(edge: Edge): string | null {
        const { from, to } = edge
        const isEdgeSelected = this.graphSvgRenderer.getGraphInteraction().getSelectedEdge()?.edge.id === edge.id

        if (from.x === undefined || from.y === undefined || to.x === undefined || to.y === undefined)
            return null

        const drawOffsetStart = 4 + (isEdgeSelected ? 2 : 0) // Distance from which to start the edge
        const drawOffsetEnd = 4 + (isEdgeSelected ? 2 : 0) // Distance from which to end the edge

        const x = from.x ?? 0
        const y = from.y ?? 0
        // The loop sits NE, so size it from the node's reach in that direction.
        const nodeRadius = this.borderReach(from, Math.SQRT1_2, -Math.SQRT1_2)
        const loneSpread = Math.max(10, 110 / Math.sqrt(nodeRadius)) // degrees, shrinks with size
        // Parallel loops nest, each one wider than the last and its tip a fixed step further out.
        const { index } = this.graph.getLane(edge)
        const spread = Math.max(loneSpread, Math.min(LOOP_MAX_SPREAD, loneSpread + index * LOOP_SPREAD))
        const control_point_radius = ((nodeRadius + 16 * Math.log(nodeRadius + 1)) * Math.cos(degToRad(loneSpread)) + index * LOOP_GAP) / Math.cos(degToRad(spread))

        const angleMid = 45 // center direction, e.g. NE
        
        // NNE
        const angle1 = ((angleMid + spread) * Math.PI) / 180
        const cx1 = x + control_point_radius * Math.cos(angle1)
        const cy1 = y - control_point_radius * Math.sin(angle1)
        
        // NEE
        const angle2 = ((angleMid - spread) * Math.PI) / 180
        const cx2 = x + control_point_radius * Math.cos(angle2)
        const cy2 = y - control_point_radius * Math.sin(angle2)

        // Start point offset past the border in angle1 direction
        const startReach = this.borderReach(from, Math.cos(angle1), -Math.sin(angle1), drawOffsetStart)
        const startX = x + startReach * Math.cos(angle1)
        const startY = y - startReach * Math.sin(angle1)

        // End point offset past the border in angle2 direction
        const endReach = this.borderReach(from, Math.cos(angle2), -Math.sin(angle2), drawOffsetEnd)
        const endX = x + endReach * Math.cos(angle2)
        const endY = y - endReach * Math.sin(angle2)

        return `M ${startX} ${startY} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${endX} ${endY}`
    }

    /** See {@link NodeDrawer.borderReach} — where an edge should meet this node. */
    private borderReach(node: Node, dirX: number, dirY: number, outset = 0): number {
        return this.graphSvgRenderer.nodeDrawer.borderReach(node, dirX, dirY, outset)
    }

    /** A straight edge, or with a `bend` an arc between the same two points. */
    private linkStraight(edge: Edge, edgeStyle: EdgeStyle, bend = 0): string | null {
        const { from, to } = edge
        const isEdgeSelected = this.graphSvgRenderer.getGraphInteraction().getSelectedEdge()?.edge.id === edge.id

        if (from.x === undefined || from.y === undefined || to.x === undefined || to.y === undefined)
            return null

        const isDirected = this.graph.getOptions().isDirected || edge.directed
        const shouldOffsetEndMarker = isDirected && edgeStyle.markerEnd !== undefined 
        const shouldOffsetStartMarker = isDirected && edgeStyle.markerStart !== undefined 

        const drawOffsetStart = 4 + (shouldOffsetStartMarker ? 0 : 0) + (isEdgeSelected ? 0 : 0) // Distance from which to start the edge
        const drawOffsetEnd = 4 + (shouldOffsetEndMarker ? 4 : 0) + (isEdgeSelected ? 2 : 0) // Distance from which to end the edge

        // Direction angle from source to target
        let dx = to.x - from.x
        let dy = to.y - from.y
        let distance = Math.sqrt(dx * dx + dy * dy)

        // From coordinate are taken from the center of the cluster node
        // If from and to overlap, take the translated node as origin
        const normX = distance === 0 ? -Math.SQRT1_2 : dx / distance
        const normY = distance === 0 ? -Math.SQRT1_2 : dy / distance

        const toNode = this.graph.getDrawnCopy(edge.to)
        const rFrom = this.borderReach(from, normX, normY)

        if (distance === 0) {
            dx = normX * rFrom
            dy = normY * rFrom
            distance = rFrom
        }

        const isInsideParent = distance <= rFrom

        // The edge reaches `to` from the far side normally, but from the same side
        // when `to` sits inside `from` (an expanded cluster).
        const toDirX = isInsideParent ? normX : -normX
        const toDirY = isInsideParent ? normY : -normY

        // Offset both ends of the line, each along its own outgoing direction
        const fromReach = isInsideParent ? rFrom : this.borderReach(from, normX, normY, drawOffsetStart)
        const toReach = this.borderReach(toNode, toDirX, toDirY, drawOffsetEnd)

        const startX = from.x + fromReach * normX
        const startY = from.y + fromReach * normY
        const endX = isInsideParent ? to.x + toReach * normX : to.x - toReach * normX
        const endY = isInsideParent ? to.y + toReach * normY : to.y - toReach * normY

        if (bend !== 0) {
            const { radius, sweepFlag } = arcForBend(Math.hypot(endX - startX, endY - startY), bend)
            return `M${startX},${startY} A${radius},${radius} 0 0,${sweepFlag ? 1 : 0} ${endX},${endY}`
        }
        return `M ${startX},${startY} L ${endX},${endY}`
    }

    private linkArc(edge: Edge, edgeStyle: EdgeStyle, bend: number): string | null {
        const { from, to } = edge
        const isEdgeSelected = this.graphSvgRenderer.getGraphInteraction().getSelectedEdge()?.edge.id === edge.id

        if (from.x === undefined || from.y === undefined || to.x === undefined || to.y === undefined)
            return null

        const drawOffsetStart = 4 + (edgeStyle.markerStart !== undefined ? 0 : 0) + (isEdgeSelected ? 2 : 0) // Distance from which to start the edge
        const drawOffsetEnd = 4 + (edgeStyle.markerStart !== undefined ? 2 : 0) + (isEdgeSelected ? 2 : 0) // Distance from which to end the edge

        // Radii along the chord: they anchor a circular node, and stand in when a
        // measured node's border is missed by the arc.
        const chordLength = Math.hypot(to.x - from.x, to.y - from.y) || 1
        const chordX = (to.x - from.x) / chordLength
        const chordY = (to.y - from.y) / chordLength
        const rFrom = this.borderReach(from, chordX, chordY)
        const rTo = this.borderReach(to, -chordX, -chordY)

        return this.buildArcPath({
            fromX: from.x,
            fromY: from.y,
            toX: to.x,
            toY: to.y,
            fromRadius: rFrom,
            toRadius: rTo,
            fromBox: from.getBorderBox(drawOffsetStart),
            toBox: to.getBorderBox(drawOffsetEnd),
            drawOffsetStart,
            drawOffsetEnd,
            bend,
        })
    }

    public buildArcPath(params: {
        fromX: number
        fromY: number
        toX: number
        toY: number
        fromRadius: number
        toRadius: number
        /** Rectangular border of the source node, already grown by `drawOffsetStart`. */
        fromBox?: NodeBorderBox
        /** Rectangular border of the target node, already grown by `drawOffsetEnd`. */
        toBox?: NodeBorderBox
        drawOffsetStart?: number
        drawOffsetEnd?: number
        /** How far the arc bows, see {@link arcForBend}. */
        bend?: number
    }): string | null {

        const {
            fromX,
            fromY,
            toX,
            toY,
            fromRadius,
            toRadius,
            fromBox,
            toBox,
            drawOffsetStart = 4,
            drawOffsetEnd = 8,
            bend = ARC_BEND,
        } = params

        const { radius: r, sweepFlag } = arcForBend(Math.hypot(toX - fromX, toY - fromY), bend)

        const arcParams: ArcParams = {
            from: { x: fromX, y: fromY },
            to: { x: toX, y: toY },
            rx: r,
            ry: r,
            xAxisRotation: 0,
            largeArcFlag: false,
            sweepFlag,
        }

        const circleFrom: Circle = {
            cx: fromX,
            cy: fromY,
            r: fromRadius + drawOffsetStart,
        }

        const circleTo: Circle = {
            cx: toX,
            cy: toY,
            r: toRadius + drawOffsetEnd,
        }

        // A measured node is a rectangle, so cross the arc with that border; the
        // circle is the fallback for round nodes and for an arc that misses the box.
        const intersectionFrom =
            (fromBox && getArcIntersectionWithBox(arcParams, { x: fromX, y: fromY }, fromBox.halfWidth, fromBox.halfHeight, 'from'))
            || getArcIntersectionWithCircle(arcParams, circleFrom)

        const intersectionTo =
            (toBox && getArcIntersectionWithBox(arcParams, { x: toX, y: toY }, toBox.halfWidth, toBox.halfHeight, 'to'))
            || getArcIntersectionWithCircle(arcParams, circleTo)

        if (intersectionFrom && intersectionTo) {

            return `
            M${intersectionFrom.x},${intersectionFrom.y}
            A${r},${r} 0 0,${sweepFlag ? 1 : 0}
            ${intersectionTo.x},${intersectionTo.y}
        `
        }

        return null
    }

    private defaultLabelRender(edgeSelection: Selection<SVGGElement, Edge, null, undefined>, labelContent: string, style: LabelStyle, batch?: LabelBatch): void {
        const labelContainer = edgeSelection
            .append('g')
            .classed('label-container', true)

        const text = labelContainer.append('text')
            .text(labelContent)
            .attr('class', 'pvt-edge-label')
            .attr('text-anchor', 'middle')
            .attr('alignment-baseline', 'middle')
            .style('font-size', style.fontSize)
            .style('font-family', style.fontFamily)
            .style('pointer-events', 'none')
            .style('fill', style.color)

        measureLabel(text.node(), (bbox) => {
            if (!bbox) return
            const paddingX = 4
            const paddingY = 2
            labelContainer.insert('rect', 'text')
                .attr('x', bbox.x - paddingX)
                .attr('y', bbox.y - paddingY)
                .attr('width', bbox.width + 2 * paddingX)
                .attr('height', bbox.height + 2 * paddingY)
                .attr('fill', style.backgroundColor)
                .attr('rx', 2)
                .attr('ry', 2)
        }, batch)
    }
    public renderDefinitions(): void {
        this.renderMarkers()
    }

    private renderMarkers(): void {
        if (this.rendererOptions.markerStyleMap) {
            for (const key in this.rendererOptions.markerStyleMap) {
                this.renderMarker(this.rendererOptions.markerStyleMap[key], key)
            }
        }
    }

    private renderMarker(config: MarkerStyle, key: string) {
        const defsContainer: Selection<SVGDefsElement, unknown, null, undefined> = this.graphSvgRenderer.defs
        const markerId = this.markerDomId(key)

        // If marker already exists, do nothing
        if (!defsContainer.select(`#${CSS.escape(markerId)}`).empty()) return

        const marker = defsContainer.append('marker')
            .attr('id', markerId)
            .attr('viewBox', config.viewBox)
            .attr('refX', config.refX)
            .attr('refY', config.refY)
            .attr('markerWidth', config.markerWidth)
            .attr('markerHeight', config.markerHeight)
            .attr('markerUnits', config.markerUnits || 'userSpaceOnUse')
            .attr('orient', config.orient ?? 'auto')

        marker.append('path')
            .attr('d', config.pathD)
            .attr('fill', config.fill ?? 'context-stroke')

        const selectedId = this.markerDomId(key, true)
        if (!defsContainer.select(`#${CSS.escape(selectedId)}`).empty()) return

        const selectedMarker = defsContainer.append('marker')
            .attr('id', selectedId)
            .attr('viewBox', config.selected?.viewBox ?? config.viewBox)
            .attr('refX', config.selected?.refX ?? config.refX)
            .attr('refY', config.selected?.refY ?? config.refY)
            .attr('markerWidth', config.selected?.markerWidth ?? config.markerWidth)
            .attr('markerHeight', config.selected?.markerHeight ?? config.markerHeight)
            .attr('markerUnits', (config.selected?.markerUnits ?? config.markerUnits) || 'userSpaceOnUse')
            .attr('orient', (config.selected?.orient ?? config.orient) ?? 'auto')

        selectedMarker.append('path')
            .attr('d', config.selected?.pathD ?? config.pathD)
            .attr('fill', config.selected?.fill ?? (config.fill ?? 'context-stroke'))
    }

    /**
     * Put the selected look on an edge, or take it off again.
     *
     * Called on every render pass rather than only when the edge is redrawn: selecting an
     * edge does not mark it dirty (a full redraw recreates the label and loses the listeners
     * hung off it), so nothing else would ever add or remove the class. This is the edge's
     * counterpart to `NodeDrawer.checkForHighlight`, and like it, it only touches attributes.
     */
    public checkForSelection(edgeSelection: Selection<SVGGElement, Edge, null, undefined>, edge: Edge): void {
        const interaction = this.graphSvgRenderer.getGraphInteraction()
        // A lone selection and a multi-selection are tracked separately, and an edge in a
        // multi-selection is not in `getSelectedEdge()`.
        const selectedIds = new Set(interaction.getSelectedEdges().map(({ edge: selectedEdge }) => selectedEdge.id))
        const lone = interaction.getSelectedEdge()
        if (lone) selectedIds.add(lone.edge.id)
        // A stand-in lights up for any real edge it speaks for.
        const selected = selectedIds.has(edge.id)
            || (edge.representedEdges?.some((member) => selectedIds.has(member.id)) ?? false)

        edgeSelection.classed('selected', selected)
        this.pointMarkersAtSelectedVariant(edgeSelection, edge, selected)
    }

    /**
     * Swap an edge's end markers between their plain and selected variants.
     *
     * Resolved from the marker key the edge was drawn with rather than from whatever the
     * attribute holds: this runs on every pass, so it must land on the same id each time.
     */
    private pointMarkersAtSelectedVariant(
        edgeSelection: Selection<SVGGElement, Edge, null, undefined>,
        edge: Edge,
        selected: boolean,
    ): void {
        const keys = this.markerKeys.get(edge)
        if (!keys) return
        const paths = edgeSelection.selectAll<SVGPathElement, Edge>('path')
        for (const [attribute, key] of [['marker-start', keys.start], ['marker-end', keys.end]] as const) {
            if (!key || !paths.attr(attribute)) continue
            paths.attr(attribute, `url(#${this.markerDomId(key, selected)})`)
        }
    }
}

/** What the per-zoom pass needs to put an edge's label back without re-running its style. */
interface EdgeLabelState {
    fontSize: number
    /** Whether a label is in the DOM for this edge right now. */
    showing: boolean
    /** Whether the one that is there is held at a constant screen size (see {@link updateForcedLabel}). */
    counterScaled: boolean
    style: LabelStyle
}

/** The group a forced label's counter-scale is written on. */
const COUNTER_SCALE_CLASS = 'pvt-edge-label-fixed'

/** How much further out, and how many degrees wider, each parallel self-loop is than the one inside it. */
const LOOP_GAP = 46
const LOOP_SPREAD = 12
const LOOP_MAX_SPREAD = 62
/** A guess at a label's drawn size, close enough to keep parallel edges' labels apart. */
const LABEL_HEIGHT = 22
const LABEL_CHAR_WIDTH = 7

/**
 * The bend of one of several parallel edges. They spread evenly around the straight line, or
 * stack outwards on their own side of it when an edge comes back the other way: the first of
 * them then curves as it would alone.
 */
function fanBend({ index, count, opposed, widestLabel }: Lane, edge: Edge): number {
    const dx = Math.abs((edge.to.x ?? 0) - (edge.from.x ?? 0))
    const dy = Math.abs((edge.to.y ?? 0) - (edge.from.y ?? 0))
    // Labels step across the edge, so they clear one another by their height when it runs
    // sideways and by their width when it runs up or down. Already a fraction of the length.
    const labelGap = widestLabel === 0 ? 0 : Math.min(LABEL_HEIGHT / dx, (widestLabel + 1) * LABEL_CHAR_WIDTH / dy)
    if (opposed) return ARC_BEND + index * Math.min(Math.max(0.17, labelGap), 0.35 / (count - 1))
    return ((count - 1) / 2 - index) * Math.min(Math.max(2 * ARC_BEND, labelGap), 0.6 / (count - 1))
}

/**
 * Whether this edge's label is somewhere on screen.
 *
 * The label sits at the edge's midpoint, so that is what is tested — a long edge crossing the
 * view with both ends outside it carries its label outside too.
 */
function labelInBounds(edge: Edge, lane: Lane, bounds: GraphBounds): boolean {
    const bend = lane.count > 1 ? fanBend(lane, edge) : 0
    const dx = (edge.to.x ?? 0) - (edge.from.x ?? 0)
    const dy = (edge.to.y ?? 0) - (edge.from.y ?? 0)
    const x = (edge.from.x ?? 0) + dx / 2 + bend * dy
    const y = (edge.from.y ?? 0) + dy / 2 - bend * dx
    return x >= bounds.x && x <= bounds.x + bounds.width
        && y >= bounds.y && y <= bounds.y + bounds.height
}
