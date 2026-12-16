import { select as d3Select, type Selection } from 'd3-selection'
// import 'd3-transition'
import { transition as d3Transition } from 'd3-transition'
import { zoom as d3Zoom, type ZoomBehavior, zoomIdentity as d3ZoomIdentity, zoomTransform, ZoomTransform } from 'd3-zoom'
import { Edge } from '../../Edge'
import { Node } from '../../Node'
import { NodeDrawer } from './NodeDrawer'
import { EdgeDrawer } from './EdgeDrawer'
import { LassoOverlay } from './LassoOverlay'
import { EventHandler } from './EventHandler'
import type { Graph } from '../../Graph'
import merge from 'lodash.merge'
import { GraphInteractions } from '../../GraphInteractions'
import { GraphRenderer, type GraphBounds, type GraphForecast, type ViewportTarget } from '../../GraphRenderer'
import { SelectionBox } from './SelectionBox'
import type { EdgeStyle, GraphRendererOptions, NodeStyle, SelectionBox as SelectionBoxI } from '../../interfaces/RendererOptions'
import { ClusterDrawer } from './ClusterDrawer'
import { NoteDrawer } from './NoteDrawer'
import { DrawingDrawer } from './DrawingDrawer'
import { Note } from '../../Note'
import type { Point } from '../../utils/GeometryHelper'
import { defaultMarkerStyleMap, defaultNodeStyle, defaultEdgeStyle, defaultLabelStyle } from '../../styles/defaults'
import { LabelGate } from './LabelGate'
import { LabelBatch } from './LabelBatch'
import { GroupOutlineDrawer } from './GroupOutlineDrawer'
import { GroupMatchDrawer } from './GroupMatchDrawer'
d3Select.prototype.transition = d3Transition

const DEFAULT_RENDERER_OPTIONS = {
    type: 'svg',
    enableFocusMode: true,
    focusTierTrigger: 'both',
    detailTransition: 160,
    minLabelFontSize: 9,
    enableNodeExpansion: true,
    beforeRender: () => {},
    zoomEnabled: true,
    dragEnabled: true,
    interactionEnabled: true,
    minZoom: 0.05,
    maxZoom: 10,
    zoomAnimation: true,
    zoomAnimationDuration: 300,
    defaultNodeStyle: defaultNodeStyle,
    defaultEdgeStyle: defaultEdgeStyle,
    defaultLabelStyle: defaultLabelStyle,
    markerStyleMap: defaultMarkerStyleMap,
    selectionBox: {
        enabled: true,
    } as SelectionBoxI
} satisfies GraphRendererOptions

/**
 * What a fit looks past: drawings the zoom itself decides whether to draw, and the open
 * groups' chips, whose box is wider than the chip it centres.
 */
const TRANSIENT_DRAWINGS = 'g.pvt-node-focus, g.pvt-detail-ghosts, g.label-container, g.pvt-node-label-group, g.pvt-group-chips'

/**
 * Whether the viewer has asked for less motion. Queried once: it is a user setting, and
 * matching a media query per swap would be a lookup inside the hot loop.
 */
const PREFERS_REDUCED_MOTION = typeof matchMedia === 'function'
    ? matchMedia('(prefers-reduced-motion: reduce)')
    : null

export class GraphSvgRenderer extends GraphRenderer {
    protected options: GraphRendererOptions

    private zoom: ZoomBehavior<SVGSVGElement, unknown>
    private eventHandler: EventHandler
    private selectionBox: SelectionBox | null = null
    
    public graphInteraction: GraphInteractions<SVGGElement | SVGPathElement>
    public nodeDrawer: NodeDrawer
    public edgeDrawer: EdgeDrawer
    /** Which labels are worth drawing at the current zoom. Shared by both drawers. */
    public labelGate: LabelGate
    public noteDrawer: NoteDrawer
    /** The sections, arrows, shapes and strokes; only built while `UI.draw` is on. */
    public drawingDrawer?: DrawingDrawer
    public lassoOverlay: LassoOverlay

    private svgCanvas: SVGSVGElement
    // private progressBar: SVGRectElement

    public svg: Selection<SVGSVGElement, unknown, null, undefined>
    public zoomGroup: Selection<SVGGElement, unknown, null, undefined>
    private edgeGroup: Selection<SVGGElement, unknown, null, undefined>
    private nodeGroup: Selection<SVGGElement, unknown, null, undefined>
    private detailGhostGroup!: Selection<SVGGElement, unknown, null, undefined>
    private noteGroup: Selection<SVGGElement, unknown, null, undefined>
    private noteEdgeGroup: Selection<SVGGElement, unknown, null, undefined>
    private selectionBoxGroup: Selection<SVGGElement, unknown, null, undefined>
    public defs: Selection<SVGDefsElement, unknown, null, undefined>

    private shadowEdgeGroup: Selection<SVGGElement, unknown, null, undefined>
    private shadowEdgePath: Selection<SVGPathElement, unknown, null, undefined>

    private handleLayer: Selection<SVGGElement, unknown, null, undefined>
    private connectionHandle: Selection<SVGGElement, unknown, null, undefined> | null = null
    private connectionHandleNode: Node | null = null

    private nodeGroupSelection!: Selection<SVGGElement, Node, SVGGElement, unknown>
    private edgeGroupSelection!: Selection<SVGPathElement, Edge, SVGGElement, unknown>
    private noteGroupSelection!: Selection<SVGGElement, Note, SVGGElement, unknown>
    private noteEdgeSelection!: Selection<SVGPathElement, { note: Note; target: Node }, SVGGElement, unknown>
    private nodeSelection!: Selection<SVGGElement, Node, SVGGElement, unknown>
    private edgeSelection!: Selection<SVGGElement, Edge, SVGGElement, unknown>
    private noteSelection!: Selection<SVGGElement, Note, SVGGElement, unknown>

    private lassoModeActive = false

    /** The elements {@link emphasiseElements} marked, so clearing costs the set, not the graph. */
    private emphasised: SVGGElement[] = []

    /** Where {@link showForecast} draws its outlines, and the elements it marked. */
    private forecastGroup!: Selection<SVGGElement, unknown, null, undefined>
    private groupOutlineDrawer!: GroupOutlineDrawer
    private groupMatchDrawer!: GroupMatchDrawer
    private forecastMarks: SVGGElement[] = []

    /** Fires when the canvas becomes visible, to re-measure node sizes. */
    private sizeObserver: IntersectionObserver | null = null
    private deferredFit: { forceScale?: number } | null = null
    private fitObserver: ResizeObserver | null = null
    private fitSettleFrame: number | null = null
    /** The canvas's laid-out size, kept current so a zoom frame never has to read it. */
    private canvasSize: { width: number, height: number } | null = null
    private canvasSizeObserver: ResizeObserver | null = null

    /** Pending frame for the coalesced detail pass, if any. */
    private detailFrame: number | null = null

    constructor(graph: Graph, container: HTMLElement, graphInteraction: GraphInteractions<SVGGElement | SVGPathElement>, options: Partial<GraphRendererOptions>) {
        super(graph, container, options)

        this.options = merge({}, DEFAULT_RENDERER_OPTIONS, options)

        this.graphInteraction = graphInteraction
        this.eventHandler = new EventHandler(this.graph)
        this.labelGate = new LabelGate(this.options, this)
        this.nodeDrawer = new NodeDrawer(this.options, this.graph, this)
        this.edgeDrawer = new EdgeDrawer(this.options, this.graph, this)
        this.noteDrawer = new NoteDrawer(this.options, this.graph, this)

        // The focus drawing follows the pointer and the lone selection. Wired here rather
        // than in the drawers' own event handlers so there is one place that decides which
        // node, if any, is currently focused.
        this.graphInteraction.on('nodeHoverIn', (_event, node) => this.nodeDrawer.setHoveredNode(node))
        this.graphInteraction.on('nodeHoverOut', () => this.nodeDrawer.setHoveredNode(null))
        for (const event of ['selectNode', 'unselectNode', 'selectNodes', 'unselectNodes'] as const) {
            this.graphInteraction.on(event, () => this.nodeDrawer.updateFocusTier())
        }
        // A selected edge answers "what is this" with its label and nothing else: an edge has
        // no tooltip and no panel of its own.
        for (const event of ['selectEdge', 'unselectEdge', 'selectEdges', 'unselectEdges'] as const) {
            this.graphInteraction.on(event, () => this.edgeDrawer.updateForcedLabel())
        }

        this.svgCanvas = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
        this.svgCanvas.setAttribute('width', '100%')
        this.svgCanvas.setAttribute('height', '100%')
        this.svgCanvas.setAttribute('fill', 'none')
        this.svgCanvas.setAttribute('class', 'pvt-canvas-element')
        this.svgCanvas.setAttribute('data-renderer-drag-enabled', this.options.dragEnabled ? '1' : '0')

        this.getCanvas().appendChild(this.svgCanvas)
        this.svg = d3Select(this.svgCanvas)

        this.zoomGroup = this.svg.append('g').attr('class', 'zoom-layer hidden')
        // Under everything: an open group's wash must not cover its members' lines.
        const groupWashGroup = this.zoomGroup.append('g')
            .attr('class', 'pvt-group-outlines')
            .style('pointer-events', 'none')
        this.edgeGroup = this.zoomGroup.append('g').attr('class', 'edges')

        this.shadowEdgeGroup = this.zoomGroup.append('g').attr('class', 'shadow-edges').style('pointer-events', 'none')
        this.shadowEdgePath = this.shadowEdgeGroup.append('path').attr('class', 'pvt-shadow-edge').style('display', 'none')

        this.noteEdgeGroup = this.zoomGroup.append('g').attr('class', 'note-edges')

        this.selectionBoxGroup = this.svg.append('g').attr('class', 'selection-box')
        this.nodeGroup = this.zoomGroup.append('g').attr('class', 'nodes')

        // Where a drawing on its way out waits out its fade — a node's previous tier, or a
        // label the zoom has taken away — directly above the nodes so it dissolves off the new
        // drawing rather than from behind it. A layer of its own, not a child of the node
        // group: a ghost inside the node would be wiped by the next redraw and would answer
        // the queries the renderer runs against a node's children.
        this.detailGhostGroup = this.zoomGroup.append('g')
            .attr('class', 'pvt-detail-ghosts')
            .style('pointer-events', 'none')

        // Above the nodes: an outline of what a forecast says is *coming back* would
        // be worthless drawn underneath what is already there.
        this.forecastGroup = this.zoomGroup.append('g')
            .attr('class', 'pvt-forecast')
            .style('pointer-events', 'none')

        // Above the nodes, and outside the node layer the emphasis dims.
        const groupMatchGroup = this.zoomGroup.append('g').attr('class', 'pvt-group-matches')
        this.groupMatchDrawer = new GroupMatchDrawer(this.graph, groupMatchGroup)
        this.graph.simplify.onMatchesChange(() => this.groupMatchDrawer.update())

        // Above the nodes, so the chip that closes an open group can always be clicked.
        const groupChipGroup = this.zoomGroup.append('g').attr('class', 'pvt-group-chips')
        this.groupOutlineDrawer = new GroupOutlineDrawer(this.graph, groupWashGroup, groupChipGroup)

        // Notes sit above the graph — they are annotations meant to stay readable,
        // never obscured by a node. Their connectors stay in the note-edges layer
        // (below the nodes) so a link line doesn't float across unrelated nodes.
        this.noteGroup = this.zoomGroup.append('g').attr('class', 'notes')

        this.handleLayer = this.zoomGroup.append('g').attr('class', 'connection-handle-layer')

        if (this.graph.UIManager?.isFeatureEnabled('draw')) {
            const drawer = new DrawingDrawer(this.graph, this.nodeDrawer, this.zoomGroup.node()!, this.handleLayer.node()!)
            this.drawingDrawer = drawer
            const redraw = () => drawer.render()
            for (const event of ['drawingAdd', 'drawingChange', 'drawingRemove', 'noteChange', 'noteRemove'] as const) this.graph.on(event, redraw)
        }

        this.defs = this.svg.append('defs')
        this.edgeDrawer.renderDefinitions()

        this.lassoOverlay = new LassoOverlay(this.options, this.graph, this)

        this.zoom = d3Zoom<SVGSVGElement, unknown>()
        this.zoom = this.zoom
            .filter((event) => {
                
                if (!this.options.zoomEnabled)
                    return false

                if (event.ctrlKey || event.shiftKey || event.altKey)
                    return false

                const target = event.target as HTMLElement
                if (
                    target.tagName === 'INPUT' ||
                    target.tagName === 'SELECT' ||
                    target.tagName === 'TEXTAREA' ||
                    target.closest('[contenteditable="true"]')
                ) {
                    return false
                }

                // Disable panning while connect mode is active
                if (this.graph.editing.connectManager.isActiveAndNotIdle()) {
                    if (event.type === 'wheel') return true
                    if (event.button === 1) return true
                    return false
                }

                const shouldProceed = this.graphInteraction.canvasBeforeZoom(event)
                if (!shouldProceed) {
                    return false
                }

                return true
            })
            .scaleExtent([this.options.minZoom, this.options.maxZoom])
            .on('zoom', (event) => {
                this.zoomGroup.attr('transform', event.transform)
                // Fires on pan as well as on scale, and is meant to: panning is what brings a
                // node with a stale tier, or a label it has outgrown, into view.
                this.onZoom()
                this.drawingDrawer?.zoomed()
                this.graphInteraction.canvasZoom(event)
            })

        this.svg.call(this.zoom)
        this.svg.on('dblclick.zoom', null)

        if (this.options.selectionBox.enabled) {
            this.selectionBox = new SelectionBox(this, this.svgCanvas, this.selectionBoxGroup.node())
        }

        // Watches changes on the canvas (like sizing and visibility)
        // and recompute actual node size only when visibility changes
        this.sizeObserver = new IntersectionObserver((entries) => {
            if (entries.some(entry => entry.isIntersecting)) {
                this.remeasureVisibleNodes()
            }
        }, { threshold: 0 })
        this.sizeObserver.observe(this.svgCanvas)

        if (typeof ResizeObserver !== 'undefined') {
            this.canvasSizeObserver = new ResizeObserver((entries) => {
                const entry = entries[entries.length - 1]
                const box = entry.borderBoxSize?.[0]
                this.canvasSize = box
                    ? { width: box.inlineSize, height: box.blockSize }
                    : { width: entry.contentRect.width, height: entry.contentRect.height }
            })
            this.canvasSizeObserver.observe(this.svgCanvas)
        }
    }

    /**
     * Re-measure nodes still at the placeholder radius now the canvas is visible.
     * A node rendered while the canvas was hidden has no layout box, so it keeps
     * the default radius (25); once visible we can read its real bbox.
     *
     * No-op until the first render has assigned `nodeSelection` — the visibility
     * observer can fire before any data has been rendered (data-less construction
     * or a failed `init()`), where dereferencing `nodeSelection` would throw.
     */
    private remeasureVisibleNodes(): void {
        if (!this.nodeSelection) return
        this.nodeSelection.each((node: Node, i: number, nodes: ArrayLike<SVGGElement>) => {
            if (node.getCircleRadius() !== 25) return // default width/height that might be innacurate

            const shape = nodes[i].querySelector('.node') as SVGGraphicsElement | null
            if (!shape) return
            const bbox = shape.getBBox()
            node.setCircleRadius(0.5 * Math.max(bbox.width, bbox.height))
        })
    }

    public setupRendering(): void {
        this.createHtmlProgressBar()
    }

    /** Release renderer-owned resources so observers can't fire on a removed canvas. */
    public override destroy(): void {
        // A zoom transition asked for in this frame starts on the next, when d3-zoom reads
        // the size of an SVG the teardown has detached, and throws. Cancel it first.
        this.svg?.interrupt()
        this.sizeObserver?.disconnect()
        this.sizeObserver = null
        this.canvasSizeObserver?.disconnect()
        this.canvasSizeObserver = null
        this.cancelDeferredFit()
        this.drawingDrawer?.destroy()
    }

    /**
     * Hold a fit asked for while the canvas has no size (built in a collapsed sidebar, a
     * hidden tab) and run it once the canvas gets one. It re-fits on every resize, so a
     * container that grows over a transition ends fitted to its final size, and settles
     * once the size holds for a frame.
     */
    private deferFit(forceScale?: number): void {
        this.deferredFit = { forceScale }
        if (this.fitObserver || typeof ResizeObserver === 'undefined') return

        this.fitObserver = new ResizeObserver(() => {
            if (!this.deferredFit) return this.cancelDeferredFit()
            if (this.hasSize()) this.fitAndCenter(this.deferredFit.forceScale)
        })
        this.fitObserver.observe(this.svgCanvas)
    }

    /** End the deferred fit once the size holds for a frame; each resize re-arms it. */
    private settleDeferredFit(): void {
        if (this.fitSettleFrame !== null) cancelAnimationFrame(this.fitSettleFrame)
        this.fitSettleFrame = requestAnimationFrame(() => {
            this.fitSettleFrame = requestAnimationFrame(() => this.cancelDeferredFit())
        })
    }

    private cancelDeferredFit(): void {
        this.deferredFit = null
        this.fitObserver?.disconnect()
        this.fitObserver = null
        if (this.fitSettleFrame !== null) cancelAnimationFrame(this.fitSettleFrame)
        this.fitSettleFrame = null
    }

    /** d3-zoom can only resolve the SVG's relative size once it is attached and laid out. */
    private hasSize(): boolean {
        const svgEl = this.svgCanvas
        return svgEl.isConnected && svgEl.clientWidth > 0 && svgEl.clientHeight > 0
    }

    public getZoomBehavior(): ZoomBehavior<SVGSVGElement, unknown> {
        return this.zoom
    }

    public getZoomTransform(): ZoomTransform {
        return zoomTransform(this.svgCanvas)
    }

    public screenToGraphCoordinates(screenX: number, screenY: number): Point {

        const svgRect = this.svgCanvas.getBoundingClientRect()

        const localX = screenX - svgRect.left
        const localY = screenY - svgRect.top

        const transform = this.getZoomTransform()

        return {
            x: transform.invertX(localX),
            y: transform.invertY(localY),
        } as Point
    }

    public graphToScreenCoordinates(graphX: number, graphY: number): Point {

        const svgRect = this.svgCanvas.getBoundingClientRect()
        const transform = this.getZoomTransform()

        const localX = transform.applyX(graphX)
        const localY = transform.applyY(graphY)

        return {
            x: localX + svgRect.left,
            y: localY + svgRect.top,
        } as Point
    }

    /**
     * The zoom layer's extent, with the drawings that come and go left out of it.
     *
     * A focus drawing is counter-scaled to hold its size on screen, so its size in graph
     * units is whatever the current zoom makes it. Measuring the graph with one open would
     * make "how big is the graph" depend on where the pointer is: a fit while a node at the
     * edge is hovered would zoom out to include a card that is about to disappear.
     *
     * A ghost is the same problem in time rather than space: it is a drawing the graph has
     * already replaced, and framing it would size the view to something that is on its way
     * out.
     *
     * A label is the problem in a circle: it is drawn only above a zoom, so a fit that framed
     * one would zoom in, which takes the label away, which changes the extent the next fit
     * measures. Left out, the fit answers the same however the graph happens to be drawn —
     * the invariant {@link growToFootprints} exists for.
     */
    private measureZoomLayer(zoomLayerEl: SVGGElement): DOMRect {
        const transient = zoomLayerEl.querySelectorAll<SVGGElement>(TRANSIENT_DRAWINGS)
        if (transient.length === 0) return this.growToFootprints(zoomLayerEl.getBBox())

        transient.forEach(el => el.setAttribute('display', 'none'))
        const bounds = zoomLayerEl.getBBox()
        transient.forEach(el => el.removeAttribute('display'))
        return this.growToFootprints(bounds)
    }

    /**
     * Grow `bounds` to cover every node's declared footprint.
     *
     * A node that declares one draws smaller than it at most zooms, so a fit measuring only
     * what is drawn would zoom in — which changes the tier, which changes what is drawn, and
     * the view it settles on is not the one it measured. The footprint does not move with the
     * drawing, so framing that instead makes the fit answer the same however the graph is
     * currently drawn.
     */
    private growToFootprints(bounds: DOMRect): DOMRect {
        let left = bounds.x, top = bounds.y
        let right = bounds.x + bounds.width, bottom = bounds.y + bounds.height
        let grown = false

        for (const node of this.graph.getCanvasNodes()) {
            const footprint = node.getLayoutSize()
            if (footprint === undefined) continue
            const x = node.x ?? 0
            const y = node.y ?? 0
            left = Math.min(left, x - footprint)
            top = Math.min(top, y - footprint)
            right = Math.max(right, x + footprint)
            bottom = Math.max(bottom, y + footprint)
            grown = true
        }
        if (!grown) return bounds
        return new DOMRect(left, top, right - left, bottom - top)
    }

    /**
     * The extent of everything drawn, in graph coordinates. Read off the zoom layer's
     * bbox — so it includes labels, cluster bubbles and notes, not just node centres —
     * and `null` whenever there is nothing measurable: no content, or a canvas that is
     * detached or zero-sized (where d3-zoom would throw on a relative length).
     */
    public getContentBounds(): GraphBounds | null {
        const zoomLayerEl = this.zoomGroup?.node() as SVGGElement | null
        if (!zoomLayerEl || !this.svgCanvas?.isConnected) return null

        const bounds = this.measureZoomLayer(zoomLayerEl)
        if (bounds.width === 0 || bounds.height === 0) return null

        return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
    }

    /**
     * The layer a drawing on its way out fades on, above the nodes themselves.
     */
    public getDetailGhostLayer(): SVGGElement | null {
        return this.detailGhostGroup?.node() ?? null
    }

    /**
     * How long a drawing takes to fade into or out of the graph, in milliseconds.
     *
     * Zero whenever the viewer has asked for less motion: a change the whole canvas performs
     * at once is exactly the kind of movement that setting exists for.
     */
    public detailTransitionMs(): number {
        const declared = this.options.detailTransition ?? 0
        if (declared <= 0) return 0
        return PREFERS_REDUCED_MOTION?.matches ? 0 : declared
    }

    /** Fade `element` between two opacities, and hand back the animation. */
    public fade(element: Element, from: number, to: number, ms: number): Animation {
        // `fill: 'backwards'` and not `'both'`: once the fade is over the element goes back to
        // whatever opacity the stylesheet gives it, so a node dimmed by a highlight or a
        // filter is not pinned at 1 by an animation that has finished.
        return element.animate(
            [{ opacity: from }, { opacity: to }],
            { duration: ms, easing: 'ease-out', fill: 'backwards' },
        )
    }

    /**
     * Lift `element` off the graph and let it fade out on the ghost layer.
     *
     * It leaves its node or edge group at once, so the pass that repositions a label on every
     * tick stops seeing it on the very next tick rather than tracking it for the length of the
     * fade. The ghost carries a copy of the transform the element was drawn under; it lives
     * for one fade, and whatever it hung off moves by less than the fade hides.
     */
    public fadeAwayOnGhostLayer(element: Element, ms: number): void {
        const layer = this.getDetailGhostLayer()
        if (ms <= 0 || !layer) {
            element.remove()
            return
        }

        const ghost = document.createElementNS('http://www.w3.org/2000/svg', 'g')
        const owner = element.parentNode instanceof Element ? element.parentNode.getAttribute('transform') : null
        if (owner) ghost.setAttribute('transform', owner)
        ghost.append(element)
        layer.append(ghost)
        this.fade(element, 1, 0, ms).onfinish = () => ghost.remove()
    }

    /** Called on every zoom event, which d3 also fires on pan. */
    public onZoom(): void {
        this.nodeDrawer.rescaleFocusTier()
        this.edgeDrawer.rescaleForcedLabel()
        this.refreshDetail()
    }

    /**
     * Re-pick what the graph draws at the new zoom: which tier each node is at, and which
     * labels are large enough to be worth drawing.
     *
     * One coalesced pass for both, because both answer the same event and a gesture fires it
     * far more often than a frame can absorb.
     */
    private refreshDetail(): void {
        if (this.detailFrame !== null) return
        if (!this.nodeDrawer.hasTiers() && !this.labelGate.isEnabled()) return
        this.detailFrame = requestAnimationFrame(() => {
            this.detailFrame = null
            // Tiers first: a node it redraws comes back through the draw path, which asks the
            // gate itself, so the label pass then finds it already agreeing.
            this.nodeDrawer.applyTierChanges()
            this.applyLabelChanges()
        })
    }

    /**
     * Show or hide each label the zoom has taken across the threshold, in place.
     *
     * In place, and never through a redraw: rebuilding every node's drawing to change some
     * text would cost more than the pass this feature exists to remove.
     */
    private applyLabelChanges(): void {
        if (!this.labelGate.isEnabled() || !this.nodeSelection || !this.edgeSelection) return

        // Off-screen elements keep the label they have and are reconciled when they scroll
        // in. Safe because the band is keyed to the font size: a missed pass leaves a stale
        // drawing behind, never a decision that disagrees with the rest of the canvas.
        const visible = this.getVisibleBounds()

        // Every label is drawn first and measured after, all at once: a zoom that carries a
        // cluster's labels across the gate then costs one layout, not one per label.
        const batch = new LabelBatch()
        const changedEdges = new Set<string>()
        this.edgeSelection.each((edge: Edge, i: number, groups: ArrayLike<SVGGElement>) => {
            if (this.edgeDrawer.reconcileLabel(groups[i], edge, visible, batch)) changedEdges.add(edge.id)
        })
        this.nodeSelection.each((node: Node, i: number, groups: ArrayLike<SVGGElement>) => {
            this.nodeDrawer.reconcileLabel(groups[i], node, visible, batch)
        })
        batch.flush()

        // A label just built sits at the edge group's origin until something positions it,
        // and on a settled graph nothing ticks to do that. A node's label needs none of this:
        // it is drawn inside a group the node already carries the transform of.
        if (changedEdges.size) {
            this.edgeDrawer.updatePositions(this.edgeSelection.filter((edge: Edge) => changedEdges.has(edge.id)))
        }
    }

    /**
     * The part of graph space currently on screen, in graph coordinates, or `null` when the
     * canvas cannot be measured. The inverse of what {@link getContentBounds} reports: that
     * is what exists, this is what can be seen of it.
     */
    public getVisibleBounds(): GraphBounds | null {
        if (!this.svgCanvas?.isConnected) return null
        const size = this.getCanvasSize()
        if (size.width === 0 || size.height === 0) return null

        const transform = this.getZoomTransform()
        const x = transform.invertX(0)
        const y = transform.invertY(0)
        return {
            x,
            y,
            width: transform.invertX(size.width) - x,
            height: transform.invertY(size.height) - y,
        }
    }

    /**
     * The canvas's size in its own pixels. Read from the observer's last report: reading the
     * element right after a zoom wrote the transform would force a layout every frame. Only
     * the first call, before the observer has reported, reads the element.
     */
    private getCanvasSize(): { width: number, height: number } {
        if (this.canvasSize) return this.canvasSize
        const size = { width: this.svgCanvas.clientWidth, height: this.svgCanvas.clientHeight }
        if (this.canvasSizeObserver) this.canvasSize = size
        return size
    }

    /**
     * Centre the view on a graph-space point, optionally at a new scale. The single
     * place a viewport transform is written — {@link fitAndCenter} computes its own
     * bounds and scale, then ends here.
     */
    public setViewport(target: ViewportTarget): void {
        const zoomBehavior = this.getZoomBehavior()
        const canvas = this.getCanvasSelection()
        const svgEl = canvas.node() as SVGSVGElement | null
        if (!zoomBehavior || !svgEl) return

        // d3-zoom resolves the SVG's relative 100% width/height against its viewport;
        // a detached or zero-size SVG throws "Could not resolve relative length".
        if (!svgEl.isConnected || svgEl.clientWidth === 0 || svgEl.clientHeight === 0) return

        const scale = target.scale ?? this.getZoomTransform().k
        const transform = d3ZoomIdentity
            .translate(svgEl.clientWidth / 2 - scale * target.x, svgEl.clientHeight / 2 - scale * target.y)
            .scale(scale)

        if (target.animate) {
            canvas.transition().duration(this.options.zoomAnimationDuration).call(zoomBehavior.transform, transform)
        } else {
            canvas.call(zoomBehavior.transform, transform)
        }
    }

    public getSelectionBox(): SelectionBox | null {
        return this.selectionBox
    }

    public getOptions(): GraphRendererOptions {
        return this.options
    }

    public getNodeStyle(node: Node, tier?: number): NodeStyle {
        return this.nodeDrawer.getNodeStyle(node, tier)
    }

    public getEdgeStyle(edge: Edge): EdgeStyle {
        return this.edgeDrawer.getEdgeStyle(edge)
    }

    public init(): void {
        if (this.options.beforeRender) {
            this.options.beforeRender(this.graph)
        }
        this.dataUpdate()
        this.eventHandler.init(this, this.graphInteraction)
    }

    public update(dataChanged = false): void {
        this.dataUpdate()
        if (dataChanged) {
            this.eventHandler.update()
        }
    }

    /**
     * `pvt-node-has-children` states a fact; `pvt-node-expandable` carries the collapsed
     * cue, so it follows `enableNodeExpansion` the way the chevron does. Applied on update
     * too, since a node can gain or lose children after it is first drawn.
     */
    private applyContainerClasses(selection: Selection<SVGGElement, Node, SVGGElement, unknown>): void {
        const expansionEnabled = !!this.options.enableNodeExpansion
        selection
            .classed('pvt-node-has-children', (node) => node.hasChildren())
            .classed('pvt-node-expandable', (node) => expansionEnabled && node.hasChildren())
            .classed('pvt-node-expanded', (node) => node.expanded === true)
    }

    public dataUpdate(): void {
        // Before the nodes: opening a cluster inside the join below builds its nested
        // graph, which asks the projection for its pulls straight away.
        this.graph.refreshProjection()
        const nodes: Node[] = this.graph.getCanvasNodes()
        this.nodeDrawer.beginHighlightPass()

        const nodeGroupNode: SVGGElement = this.nodeGroup.node() as SVGGElement
        this.nodeGroupSelection = this.nodeGroup
            .selectAll<SVGGElement, Node>('g.pvt-node')
            .filter(function () {
                return this.parentNode === nodeGroupNode
            })

        this.nodeSelection = this.nodeGroupSelection
            .data(nodes, (node: Node) => node.id)
            .join(
                (enter) => {
                    return enter
                    .append('g')
                    .classed('pvt-node', true)
                    .call(selection => this.applyContainerClasses(selection))
                    .each((node: Node, i: number, nodes: ArrayLike<SVGGElement>) => {
                            node.clearDirty()
                            const selection = d3Select<SVGGElement, Node>(nodes[i])
                            selection.attr('id', `node-${node.domID}`)
                            this.nodeDrawer.render(selection, node)
                            this.nodeDrawer.checkForHighlight(node)
                        })
                },
                (update) => {
                    return update
                        .call(selection => this.applyContainerClasses(selection))
                        .each((node: Node, i: number, nodes: ArrayLike<SVGGElement>) => {
                            const selection = d3Select<SVGGElement, Node>(nodes[i])
                            if (node.isDirty()) {
                                node.clearDirty()
                                if (!node.expanded) { // teardown any created clusters.
                                    ClusterDrawer.collapseAllOpenedClusters(node)
                                    const parentGraph = this.nodeDrawer.graph.getParentGraph()
                                    let currParentGraph = parentGraph
                                    while (currParentGraph) {
                                        currParentGraph.renderer.update(false)
                                        currParentGraph = currParentGraph.getParentGraph()
                                    }
                                    if (parentGraph) { // We're in a subgraph, propagate change to upper graph
                                        ClusterDrawer.updateToNewRadiusCollapsed(node, true, parentGraph)
                                    }
                                }
                                selection.selectChildren().remove()
                                this.nodeDrawer.render(selection, node)
                            }
                            this.nodeDrawer.checkForHighlight(node)
                        })
                },
                exit => exit.remove()
            )
        this.groupOutlineDrawer.update()
        this.groupMatchDrawer.update()

        // Folding and layers are already applied: these are exactly the lines to draw.
        const edges = this.graph.getDrawnEdges()
        this.edgeGroupSelection = this.edgeGroup
            .selectAll<SVGPathElement, Edge>('g.pvt-edge-group')

        this.edgeSelection = this.edgeGroupSelection
            .data(edges, (edge: Edge) => edge.id)
            .join(
                (enter) => enter
                    .append('g')
                    .classed('pvt-edge-group', true)
                    .classed('pvt-edge-synthetic', (edge) => edge.isSynthetic === true)
                    .each((edge: Edge, i: number, edges: ArrayLike<SVGGElement>) => {
                        edge.clearDirty()
                        const selection = d3Select<SVGGElement, Edge>(edges[i])
                        selection.attr('id', `edge-${edge.domID}`)
                        this.edgeDrawer.render(selection, edge)
                        this.edgeDrawer.checkForSelection(selection, edge)
                        this.nodeDrawer.checkEdgeForHighlight(edge)
                    }),
                update => update
                    .each((edge: Edge, i: number, edges: ArrayLike<SVGPathElement>) => {
                        const selection = d3Select<SVGGElement, Edge>(edges[i])
                        if (edge.isDirty()) {
                            edge.clearDirty()
                            selection.selectChildren().remove()
                            this.edgeDrawer.render(selection, edge)
                        }
                        // Outside the dirty branch, like the node pass above: selecting an
                        // edge does not dirty it, so this is the only thing that applies it.
                        this.edgeDrawer.checkForSelection(selection, edge)
                        this.nodeDrawer.checkEdgeForHighlight(edge)
                    }),
                exit => exit.remove()
            )

        const notes = this.graph.noteManager.getVisibleNotes()
        this.noteGroupSelection = this.noteGroup
            .selectAll<SVGGElement, Note>('g.pvt-note')

        this.noteSelection = this.noteGroupSelection
            .data(notes, (note: Note) => note.id)
            .join(
                enter => enter
                    .append('g')
                    .classed('pvt-note', true)
                    .each((note, i, notes) => {
                        const selection = d3Select<SVGGElement, Note>(notes[i])
                        selection.attr('id', `note-${note.domID}`)
                        this.noteDrawer.render(selection, note)
                    }),

                update => update
                    .each((note, i, notes) => {

                        if (!note.isDirty() && !note.isAttachmentDirty()) {
                            return
                        }

                        const selection = d3Select<SVGGElement, Note>(notes[i])

                        if (note.isAttachmentDirty()) {

                            this.noteDrawer.refreshLink(note)

                            note.clearAttachmentDirty()
                        } else if (!note.isEditing()) {

                            // While editing, the colour/surface pills apply their
                            // change to the live DOM directly — rebuilding here
                            // would blow away the editor state and reset the save
                            // button back to the edit icon. Clear the dirty flag
                            // only when we actually rebuild, so a programmatic
                            // setContent() made mid-edit is kept and applied when
                            // the session ends (save/cancelEditMode → dataUpdate()).
                            note.clearDirty()

                            selection.selectChildren().remove()

                            this.noteDrawer.render(selection, note)
                        }

                    }),

                exit => exit.remove()
            )

        // Builds array of note target pairs
        const noteEdges: { note: Note; target: Node }[] = []
        for (const note of this.graph.noteManager.getVisibleNotes()) {
            const attached = note.getAttachedElement()
            if (!attached || attached.type !== 'node') continue
            const target = this.graph.getMutableNode(attached.id)
            if (!target || !target.visible) continue
            noteEdges.push({ note, target })
        }

        this.noteEdgeSelection = this.noteEdgeGroup
            .selectAll<SVGPathElement, { note: Note; target: Node }>('path')
            .data(noteEdges, d => d.note.id)
            .join(
                enter => enter
                    .append('path')
                    .attr('class', 'pvt-note-edge')
                    .attr('d', d => this.noteEdgePath(d.note, d.target)),
                update => update
                    .attr('d', d => this.noteEdgePath(d.note, d.target)),
                exit => exit.remove()
            )
        // Nodes came and went: the arrows attached to them follow.
        this.drawingDrawer?.render()
    }

    public getCanvasSelection(): Selection<SVGSVGElement, unknown, null, undefined> {
        return this.svg
    }

    public getZoomGroup(): SVGGElement | null {
        return this.zoomGroup.node()
    }

    public nextTick(): void {
        this.updateEdgePositions() // Render edges first so nodes are drawn on top of them
        this.updateNoteEdgePositions()
        this.updateNotePositions()
        this.updateNodePositions()
        this.groupOutlineDrawer.tick()
        this.groupMatchDrawer.tick()
        this.drawingDrawer?.tick()
    }

    public nextTickFor(nodes: Node[]): void {
        this.updateEdgePositions(nodes) // Render edges first so nodes are drawn on top of them
        this.updateNodePositions(nodes)
        this.groupOutlineDrawer.tick()
        this.groupMatchDrawer.tick()
        this.drawingDrawer?.tick()
    }

    public zoomIn(): void {
        const zoomBehavior = this.getZoomBehavior()
        const canvas = this.getCanvasSelection()

        if (!zoomBehavior || !canvas) return

        if (this.options.zoomAnimation) {
            canvas.transition().duration(300).call(zoomBehavior.scaleBy, 1.5)
        } else {
            canvas.call(zoomBehavior.scaleBy, 1.5)
        }
    }

    public zoomOut(): void {
        const zoomBehavior = this.getZoomBehavior()
        const canvas = this.getCanvasSelection()

        if (!zoomBehavior || !canvas) return

        if (this.options.zoomAnimation) {
            canvas.transition().duration(300).call(zoomBehavior.scaleBy, 0.667)
        } else {
            canvas.call(zoomBehavior.scaleBy, 0.667)
        }
    }

    public fitAndCenter(forceScale?: number): void {
        const zoomBehavior = this.getZoomBehavior()
        const canvas = this.getCanvasSelection()
        const svgEl = canvas.node() as SVGSVGElement
        const zoomLayerEl = canvas.select('.zoom-layer').node() as SVGGElement

        if (!zoomBehavior || !svgEl || !zoomLayerEl) return

        // d3-zoom resolves the SVG's relative 100% width/height against its
        // viewport; a detached or unrendered (0-size) SVG throws "Could not
        // resolve relative length". Wait for a size instead.
        if (!this.hasSize()) {
            this.deferFit(forceScale)
            return
        }
        // A fit that runs while a deferred one waits takes its place, so the canvas
        // keeps re-fitting until it stops resizing.
        if (this.deferredFit) {
            this.deferredFit = { forceScale }
            this.settleDeferredFit()
        }

        const bounds = this.measureZoomLayer(zoomLayerEl)
        if (bounds.width == 0 || bounds.height == 0) return

        const fullWidth = svgEl.clientWidth
        const fullHeight = svgEl.clientHeight
        const width = bounds.width
        const height = bounds.height

        // Midpoint of content
        let midX = bounds.x + width / 2
        let midY = bounds.y + height / 2

        let scale
        if (forceScale) {
            scale = forceScale
        } else {
            scale = this.fitScale(width, height, fullWidth, fullHeight)

            const floor = this.options.minFitScale
            if (floor !== undefined && floor > 0 && scale < floor) {
                scale = Math.min(floor, this.options.maxZoom)
                const anchor = this.fitAnchorPoint()
                if (anchor) {
                    midX = GraphSvgRenderer.centreWithin(anchor.x, bounds.x, width, fullWidth / scale)
                    midY = GraphSvgRenderer.centreWithin(anchor.y, bounds.y, height, fullHeight / scale)
                }
            }
        }

        // The bounds and scale above are this method's own; the write itself belongs to
        // setViewport, so there is exactly one place a viewport transform is applied.
        this.setViewport({ x: midX, y: midY, scale, animate: this.options.zoomAnimation })
    }

    /** Where the `fitAnchor` node is drawn, or nothing when it is not on the canvas. */
    private fitAnchorPoint(): Point | undefined {
        const id = this.options.fitAnchor
        const node = id === undefined ? undefined : this.graph.getCanvasNode(id)?.canvasRepresentative()
        if (!node?.visible || typeof node.x !== 'number' || typeof node.y !== 'number') return undefined
        return { x: node.x, y: node.y }
    }

    /**
     * The centre of a view `view` wide on one axis: at `at`, but moved in so the view stays
     * over content `extent` wide from `start`. Content narrower than the view is centred.
     */
    private static centreWithin(at: number, start: number, extent: number, view: number): number {
        if (extent <= view) return start + extent / 2
        return Math.min(Math.max(at, start + view / 2), start + extent - view / 2)
    }

    /**
     * Fit-and-centre once the zoom layer has stopped resizing.
     *
     * Some content lays out over several animation frames + d3 transitions
     * *after* the main sim stops (i.e. after `waitForSimulationStop()`
     * resolves) — e.g. an expanded cluster drawing its bubble/badges and its
     * nested subgraph. Fitting right then measures a transient bbox and locks in
     * a wrong, off-centre transform that is never corrected. So poll `getBBox()`
     * until it holds steady for a few frames (hard-capped so it can never hang),
     * then fit. This is cause-agnostic: a static layout is already steady and
     * resolves in a few frames; anything still moving is waited out.
     *
     * Resolves once the fit is applied, or held for a canvas with no size yet.
     */
    /** The scale that fits `width` × `height` on the canvas with room to spare, never past 3× nor `maxZoom`. */
    private fitScale(width: number, height: number, fullWidth: number, fullHeight: number): number {
        return Math.min(Math.min(fullWidth / width, fullHeight / height) * 0.8, 3, this.options.maxZoom)
    }

    /**
     * The view {@link fitAndCenter} would move to, without moving, and without the
     * `minFitScale` floor: the whole graph on screen. `null` when there is nothing to frame,
     * or no canvas to frame it on.
     */
    public getFitViewport(): ViewportTarget | null {
        const zoomLayerEl = this.zoomGroup?.node() as SVGGElement | null
        if (!zoomLayerEl || !this.hasSize()) return null
        const bounds = this.measureZoomLayer(zoomLayerEl)
        if (bounds.width === 0 || bounds.height === 0) return null
        return {
            x: bounds.x + bounds.width / 2,
            y: bounds.y + bounds.height / 2,
            scale: this.fitScale(bounds.width, bounds.height, this.svgCanvas.clientWidth, this.svgCanvas.clientHeight),
        }
    }

    public fitAndCenterWhenSettled(forceScale?: number): Promise<void> {
        const zoomLayerEl = this.zoomGroup.node()
        if (!zoomLayerEl) {
            this.fitAndCenter(forceScale)
            return Promise.resolve()
        }
        let done!: () => void
        const fitted = new Promise<void>(resolve => { done = resolve })

        const maxFrames = 180    // ~3s @60fps: a hard cap, not the usual path
        const stableTarget = 3   // consecutive steady frames before we commit
        const epsilon = 0.5      // px: ignore sub-pixel jitter from late layout
        let prev: DOMRect | null = null
        let stableFrames = 0
        let frame = 0

        const step = (): void => {
            const b = this.measureZoomLayer(zoomLayerEl)
            const steady = prev !== null
                && Math.abs(b.width - prev.width) < epsilon
                && Math.abs(b.height - prev.height) < epsilon
                && Math.abs(b.x - prev.x) < epsilon
                && Math.abs(b.y - prev.y) < epsilon
            stableFrames = steady ? stableFrames + 1 : 0
            prev = b
            frame++
            if (stableFrames >= stableTarget || frame >= maxFrames) {
                this.fitAndCenter(forceScale)
                done()
                return
            }
            requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
        return fitted
    }

    public focusElement(element: Node | Edge | Note): void {
        // A node hidden in a closed group or cluster is shown where its box is drawn.
        if (element instanceof Node) element = element.canvasRepresentative()
        const targetEl: SVGGElement | null = element.getGraphElement()
        const zoomBehavior = this.getZoomBehavior()
        const canvas = this.getCanvasSelection()
        const svgEl = canvas.node() as SVGSVGElement
        const zoomLayerEl = canvas.select('.zoom-layer').node() as SVGGElement

        if (!zoomBehavior || !svgEl || !zoomLayerEl || !targetEl) return
        const svgBounds = this.measureZoomLayer(zoomLayerEl)

        const fullWidth = svgEl.clientWidth
        const fullHeight = svgEl.clientHeight
        const width = svgBounds.width
        const height = svgBounds.height

        // Model coords are authoritative; the SVG transform is stale after a move and undefined for notes.
        let dx = 0, dy = 0
        if (element instanceof Edge) {
            dx = ((element.from.x ?? 0) + (element.to.x ?? 0)) / 2
            dy = ((element.from.y ?? 0) + (element.to.y ?? 0)) / 2
        } else {
            dx = element.x ?? 0
            dy = element.y ?? 0
        }

        const scale = Math.min(
            fullWidth / width,
            fullHeight / height
        ) * 1.5
        const translateX = fullWidth / 2 - scale * dx
        const translateY = fullHeight / 2 - scale * dy

        const transform = d3ZoomIdentity
            .translate(translateX, translateY)
            .scale(scale)

        canvas.transition().duration(300).call(zoomBehavior.transform, transform)
    }

    public highlightElement(element: Node | Edge): void {
        const targetEl: SVGGElement | null = element.getGraphElement()
        if (element instanceof Edge) {
            this.edgeSelection.classed('pvt-edge-highlighted', false)
            targetEl?.classList.add('pvt-edge-highlighted')
        } else if (element instanceof Node) {
            this.nodeSelection.classed('pvt-node-highlighted', false)
            targetEl?.classList.add('pvt-node-highlighted')
        }
    }

    public unHighlightElement(element: Node | Edge): void {
        const targetEl: SVGGElement | null = element.getGraphElement()
        if (element instanceof Edge) {
            targetEl?.classList.remove('pvt-edge-highlighted')
        } else if (element instanceof Node) {
            targetEl?.classList.remove('pvt-node-highlighted')
        }
    }

    public clearHighlightedElements(): void {
        this.edgeSelection.classed('pvt-edge-highlighted', false)
        this.nodeSelection.classed('pvt-node-highlighted', false)
    }

    /**
     * Emphasise a *set* of elements: they keep the look they already have while
     * everything else on the canvas dims. {@link highlightElement} points at one
     * element and holds only that one; this reads a group out of the graph.
     *
     * An element that isn't drawn resolves to no element and is skipped — and with
     * nothing left to light, the canvas is left alone rather than greyed out whole.
     */
    public emphasiseElements(elements: (Node | Edge)[]): void {
        this.clearEmphasis()
        for (const element of elements) {
            const target = element.getGraphElement()
            if (!target) continue
            target.classList.add(element instanceof Edge ? 'pvt-edge-emphasised' : 'pvt-node-emphasised')
            this.emphasised.push(target)
        }
        this.zoomGroup.classed('pvt-emphasis-active', this.emphasised.length > 0)
    }

    public clearEmphasis(): void {
        for (const target of this.emphasised) {
            target.classList.remove('pvt-node-emphasised', 'pvt-edge-emphasised')
        }
        this.emphasised = []
        this.zoomGroup.classed('pvt-emphasis-active', false)
    }

    /**
     * Paint what an action would do, and change nothing else: the elements on their
     * way out drain in place, the ones being hidden with them, and whatever would
     * come back is outlined where it would land. The rest of the canvas is left
     * exactly as it reads now — a forecast is a change to a few elements, not a
     * spotlight on them.
     */
    public showForecast(forecast: GraphForecast): void {
        this.clearForecast()

        this.markForecast(forecast.touching, 'pvt-forecast-touch')
        this.markForecast(forecast.removing, 'pvt-forecast-removing')
        this.markForecast(forecast.hiding, 'pvt-forecast-hiding')

        // Edges first, so an outlined node sits on top of the line reaching it.
        for (const edge of forecast.arriving?.edges ?? []) {
            this.forecastGroup.append('line')
                .attr('class', 'pvt-forecast-edge')
                .attr('data-forecast', edge.id)
                .attr('x1', edge.from.x).attr('y1', edge.from.y)
                .attr('x2', edge.to.x).attr('y2', edge.to.y)
        }
        for (const node of forecast.arriving?.nodes ?? []) {
            this.forecastGroup.append('circle')
                .attr('class', 'pvt-forecast-node')
                .attr('data-forecast', node.id)
                .attr('cx', node.x).attr('cy', node.y).attr('r', node.radius)
        }
    }

    public clearForecast(): void {
        for (const target of this.forecastMarks) {
            target.classList.remove(
                'pvt-forecast-touch', 'pvt-forecast-removing', 'pvt-forecast-hiding',
            )
        }
        this.forecastMarks = []
        this.forecastGroup?.selectAll('*').remove()
    }

    /** Mark the drawn elements of one forecast set; anything undrawn is skipped. */
    private markForecast(elements: (Node | Edge)[] | undefined, className: string): void {
        for (const element of elements ?? []) {
            const target = element.getGraphElement()
            if (!target) continue
            target.classList.add(className)
            this.forecastMarks.push(target)
        }
    }

    private updateNodePositions(nodes?: Node[]): void {
        if (nodes) {
            const nodeIds = new Set(nodes?.map(n => n.id))
            const selectedNodes = this.nodeSelection.filter(d => nodeIds.has(d.id))
            this.nodeDrawer.updatePositions(selectedNodes)
        } else {
            this.nodeDrawer.updatePositions(this.nodeSelection)
        }
    }

    private updateEdgePositions(nodes?: Node[]): void {
        if (nodes) {
            const edgeIds = new Set(this.graph.getDrawnEdgesTouching(nodes).map(e => e.id))
            const selectedEdges = this.edgeSelection.filter(d => edgeIds.has(d.id))
            this.edgeDrawer.updatePositions(selectedEdges)
        } else {
            this.edgeDrawer.updatePositions(this.edgeSelection)
        }
    }

    public updateNoteEdgePositions(): void {
        if (!this.noteEdgeSelection) return
        this.noteEdgeSelection.attr('d', d => this.noteEdgePath(d.note, d.target))
    }

    private noteEdgePath(note: Note, target: Node): string | null {
        const centerX = note.x + note.width / 2
        const centerY = note.y + note.height / 2

        const targetX = target.x ?? 0
        const targetY = target.y ?? 0

        const dx = targetX - centerX
        const dy = targetY - centerY
        const dist = Math.hypot(dx, dy)

        if (dist === 0) return null

        const nx = dx / dist
        const ny = dy / dist

        const drawOffsetStart = 4
        const startX = centerX + nx * drawOffsetStart
        const startY = centerY + ny * drawOffsetStart

        // The connector arrives from the note's side, so measure the node's border there.
        const toReach = this.nodeDrawer.borderReach(target, -nx, -ny, 8)
        const endX = targetX - nx * toReach
        const endY = targetY - ny * toReach

        return `M ${startX},${startY} L ${endX},${endY}`
    }

    private updateNotePositions(): void {
        this.noteDrawer.updatePositions(this.noteSelection)
    }

    public getNodeSelection(): Selection<SVGGElement, Node, SVGGElement, unknown> {
        return this.nodeSelection
    }

    public getEdgeSelection(): Selection<SVGGElement, Edge, SVGGElement, unknown> {
        return this.edgeSelection
    }

    public getNoteSelection(): Selection<SVGGElement, Note, SVGGElement, unknown> {
        return this.noteSelection
    }

    // @ts-expect-error fixme: Don't really understand the typescript error below
    public getGraphInteraction(): GraphInteractions<SVGGElement | SVGPathElement> {
        return this.graphInteraction
    }

    public getEventHandler(): EventHandler {
        return this.eventHandler
    }

    public toggleLassoMode(enabled: boolean) {
        this.lassoModeActive = enabled
        this.lassoOverlay.setEnabled(enabled)
    }

    public enterNoteEditMode(note: Note): void {
        this.noteDrawer.enterEditMode(note)
    }

    public getNodeClosestToCursor(maxDistance?: number): Node | null {
        maxDistance = maxDistance ?? Infinity
        const pointerEvent = this.graphInteraction.getLastPointerEvent()

        if (!pointerEvent) {
            return null
        }

        const svgRect = this.svgCanvas.getBoundingClientRect()

        // Cursor position in SVG viewport coordinates
        const screenX = pointerEvent.clientX - svgRect.left
        const screenY = pointerEvent.clientY - svgRect.top

        // Convert screen coordinates into graph/world coordinates
        const transform = this.getZoomTransform()
        
        const graphX = transform.invertX(screenX)
        const graphY = transform.invertY(screenY)

        let closestNode: Node | null = null
        let closestDistance = Infinity

        const nodes: Node[] = this.graph.getCanvasNodes()
        for (const node of nodes) {
            const dx = (node.x ?? 0) - graphX
            const dy = (node.y ?? 0) - graphY

            const distance = Math.sqrt(dx * dx + dy * dy)

            if (distance < closestDistance && distance <= maxDistance) {
                closestDistance = distance
                closestNode = node
            }
        }

        return closestNode
    }

    public getClosestElementToCursor(maxDistance?: number): Node | Edge | Note | null {

        maxDistance = maxDistance ?? Infinity
        const pointerEvent = this.graphInteraction.getLastPointerEvent()

        if (!pointerEvent) {
            return null
        }

        const svgRect = this.svgCanvas.getBoundingClientRect()

        // Cursor position in SVG viewport coordinates
        const screenX = pointerEvent.clientX - svgRect.left
        const screenY = pointerEvent.clientY - svgRect.top

        // Convert screen coordinates into graph/world coordinates
        const transform = this.getZoomTransform()

        const graphX = transform.invertX(screenX)
        const graphY = transform.invertY(screenY)

        let closestElement: Node | Edge | Note | null = null
        let closestDistance = Infinity

        const checkElement = (element: Node | Edge | Note, x: number, y: number) => {
            const dx = x - graphX
            const dy = y - graphY

            // const distance = Math.sqrt(dx * dx + dy * dy)
            const distance = element instanceof Note
                ? this.getDistanceToNote(element, graphX, graphY)
                : Math.sqrt(dx * dx + dy * dy)

            if (distance < closestDistance && distance <= maxDistance) {
                closestDistance = distance
                closestElement = element
            }
        }

        for (const node of this.graph.getCanvasNodes()) {
            checkElement(node, node.x ?? 0, node.y ?? 0)
        }

        for (const note of this.graph.getNotes()) {
            if (!note.visible) continue

            checkElement(note, note.x ?? 0, note.y ?? 0)
        }

        return closestElement
    }

    private getDistanceToNote(note: Note, x: number, y: number): number {

        const left = note.x
        const right = note.x + note.width
        const top = note.y
        const bottom = note.y + note.height

        // Cursor is inside note
        if (
            x >= left &&
            x <= right &&
            y >= top &&
            y <= bottom
        ) {
            return 0
        }

        // Distance to closest point on rectangle
        const closestX = Math.max(left, Math.min(x, right))

        const closestY = Math.max(top, Math.min(y, bottom))

        return Math.hypot(x - closestX, y - closestY)
    }

    public showShadowEdge(params: {
        source: Node | Note,
        targetNode?: Node,
        targetPosition?: { x: number, y: number },
        invalid?: boolean
    }): void {

        const { source, targetNode, targetPosition, invalid = false } = params

        if (source.x == null || source.y == null) {
            return
        }

        let targetX: number
        let targetY: number

        if (targetNode) {

            if (targetNode.x == null || targetNode.y == null) {
                return
            }

            targetX = targetNode.x
            targetY = targetNode.y

        } else if (targetPosition) {

            targetX = targetPosition.x
            targetY = targetPosition.y

        } else {
            return
        }

        let wantedSourceX = source.x
        let wantedSourceY = source.y

        if (source instanceof Note) {
            wantedSourceX += source.width / 2
            wantedSourceY += source.height / 2
        }

        const dx = targetX - wantedSourceX
        const dy = targetY - wantedSourceY

        const distance = Math.sqrt(dx * dx + dy * dy)

        if (distance === 0) {
            return
        }

        const nx = dx / distance
        const ny = dy / distance

        // The preview meets each end on its real border, like a finished edge does.
        let sourceRadius: number
        if (source instanceof Node) {
            sourceRadius = this.nodeDrawer.borderReach(source, nx, ny)
        } else if (source instanceof Note) {
            sourceRadius = 0
        } else {
            sourceRadius = 12
        }
        const targetRadius = targetNode ? this.nodeDrawer.borderReach(targetNode, -nx, -ny) : 0

        const startReach = source instanceof Node ? this.nodeDrawer.borderReach(source, nx, ny, 4) : sourceRadius + 4
        const endReach = targetNode ? this.nodeDrawer.borderReach(targetNode, -nx, -ny, 8) : targetRadius + 8

        const startX = wantedSourceX + nx * startReach
        const startY = wantedSourceY + ny * startReach

        const endX = targetX - nx * endReach
        const endY = targetY - ny * endReach

        let path: string | null

        if (targetNode) {

            path = this.edgeDrawer.buildArcPath({
                fromX: wantedSourceX,
                fromY: wantedSourceY,
                toX: targetX,
                toY: targetY,
                fromRadius: sourceRadius,
                toRadius: targetRadius,
                fromBox: source instanceof Node ? source.getBorderBox(4) : undefined,
                toBox: targetNode.getBorderBox(8),
                drawOffsetStart: 4,
                drawOffsetEnd: 8,
            })

        } else {

            path = `M ${startX},${startY} L ${endX},${endY}`
        }

        this.shadowEdgePath
            .attr('d', path)
            .attr('marker-end', invalid ? null : `url(#${this.edgeDrawer.markerDomId('arrow')})`)
            .classed('pvt-shadow-edge--invalid', invalid)
            .style('display', null)
    }

    public hideShadowEdge(): void {
        this.shadowEdgePath.style('display', 'none')
    }

    public getShadowEdgeEnd(): Point | null {
        const path = this.shadowEdgePath.node()
        if (!path || path.style.display === 'none') return null
        const end = path.getPointAtLength(path.getTotalLength())
        return { x: end.x, y: end.y }
    }
}
