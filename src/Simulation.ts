import {
    forceSimulation as d3ForceSimulation,
    forceLink as d3ForceLink,
    forceManyBody as d3ForceManyBody,
    forceCollide as d3ForceCollide,
    type ForceLink as d3ForceLinkType,
    type ForceManyBody as d3ForceManyBodyType,
    type ForceCollide as d3ForceCollideType,
    type SimulationNodeDatum,
} from 'd3-force'
import { type Simulation as d3Simulation } from 'd3-force'
import { ForceGravity } from './plugins/d3Forces/ForceGravity'
import { drag as d3Drag } from 'd3-drag'
import { forceGroupCohesion } from './plugins/d3Forces/ForceGroupCohesion'
import type { Graph } from './Graph'
import type { Node } from './Node'
import { Edge } from './Edge'
import { runSimulationInWorker } from './SimulationWorkerWrapper'
import merge from 'lodash.merge'
import { TreeLayout, type TreeLayoutAlgorithm } from './plugins/layout/Tree'
import { EgoTreeLayout } from './plugins/layout/EgoTree'
import { StructuredLayout, type LabelSide } from './plugins/layout/Structured'
import { edgeLabelGetter } from './utils/GraphGetters'
import type { DeepPartial } from './utils/utils'
import type { SimulationCallbacks, SimulationForces, SimulationOptions } from './interfaces/SimulationOptions'
import type { LayoutType, StructuredLayoutOptions, TreeLayoutOptions } from './interfaces/LayoutOptions'
import type { GraphInteractions } from './GraphInteractions'
import { ForceClusterRadial } from './plugins/d3Forces/ForceClusterRadial'
import { analyseComponents, tunePhysics, type AutoContext } from './AutoPhysics'


export const DEFAULT_SIMULATION_OPTIONS: SimulationOptions = {
    d3Alpha: 1.0,
    d3AlphaMin: 0.001,
    d3AlphaDecay: 0.05,
    d3AlphaTarget: 0.0,
    d3VelocityDecay: 0.45,
    d3LinkDistance: 40,
    d3LinkStrength: null,
    d3ManyBodyStrength: -150,
    d3ManyBodyTheta: 0.9,
    d3CollideRadius: 12,
    d3CollideRadiusMultiplier: 1.2,
    d3CollideStrength: 1,
    d3CollideIterations: 1,
    d3GravityStrength: 0.1,
    d3GravityStrengthConnected: 0.001,

    enabled: true,
    cooldownTime: 2000,
    useWorker: true,
    warmupTicks: 'auto',
    freezeNodesOnDrag: true,
    gridSnappingEnabled: false,
    gridSize: 50,
    fitViewOnExpandCollapse: false,

    layout: {
        type: 'force',
    },
    callbacks: {
        onInit: () => {},
        onStart: () => {},
        onStop: () => {},
        onTick: () => {},
    },
}

/**
 * The abstract physics knobs surfaced by the Physics flyout. Each is a plain number in
 * its own {@link PHYSICS_KNOB_RANGES | range}; the {@link Simulation} setters map them
 * onto the underlying d3-force domains. Also the complete vocabulary the `Auto` preset
 * speaks — auto only ever moves a knob the user can see.
 */
export interface PhysicsKnobs {
    /** Push-apart force. Higher spreads the graph out. */
    repulsion: number
    /** Preferred edge length, in px. */
    linkDistance: number
    /** Node spacing (collision radius). Higher keeps nodes further apart. */
    collisionRadius: number
    /** Motion damping. Higher settles the layout faster (calmer). */
    friction: number
    /**
     * Pull toward the canvas centre. Higher keeps separate components — which
     * otherwise only ever repel — inside the frame.
     */
    centering: number
    /** How long the layout is given to settle, in seconds. */
    settleTime: number
}

/** Inclusive `[min, max]` slider range for each {@link PhysicsKnobs} value. */
export const PHYSICS_KNOB_RANGES: Record<keyof PhysicsKnobs, readonly [number, number]> = {
    repulsion: [0, 100],
    linkDistance: [40, 600],
    collisionRadius: [4, 60],
    friction: [0, 100],
    centering: [0, 100],
    settleTime: [0.5, 8],
}

/**
 * The tree-spacing multipliers surfaced by the Physics flyout — the one thing left to
 * turn once the physics knobs grey out under a `tree` / `egoTree` layout.
 *
 * Multipliers rather than pixel gaps because a tree is laid out to *fit* the canvas:
 * "half again as far apart as the fitted layout" survives a resize; a pixel gap does not.
 */
export interface TreeSpacing {
    /** Distance between levels — rings, in `radial` mode. */
    levelSpacing: number
    /** Distance between nodes within a level. Ignored in `radial` mode, where a level always spans the full circle. */
    siblingSpacing: number
}

/**
 * Inclusive `[min, max]` slider range for both {@link TreeSpacing} multipliers.
 *
 * The ceiling stops at 10 rather than following what the largest trees ask for, because
 * past it the extra room buys nothing readable: the view is fitted, so a tree 20× wider
 * than the canvas draws its nodes at a twentieth of their size. Beyond this a graph is
 * explored by panning, and the slider sitting at its maximum says so.
 */
export const TREE_SPACING_RANGE: readonly [number, number] = [0.5, 10]

/**
 * Where a tree layout hangs from, as the Physics flyout's Root card offers it: a node
 * the tree is pinned to, or — with nothing pinned — the finder that picks one.
 *
 * The two are exclusive: pinning a node retires the finder until the pin is dropped.
 */
export interface TreeRoot {
    /** The node the tree is pinned to; `undefined` while the finder decides. */
    rootId?: string
    /** The finder that chooses the root while nothing is pinned. */
    algorithm: TreeLayoutAlgorithm
}

/** What a tree with no pinned root and nothing said about it uses; see `DEFAULT_TREE_LAYOUT_OPTIONS`. */
const DEFAULT_ROOT_FINDER: TreeLayoutAlgorithm = 'MaxReachability'

/** `1×` on both axes: the fitted layout, and what the force layout reports. */
const FITTED_TREE_SPACING: TreeSpacing = { levelSpacing: 1, siblingSpacing: 1 }

/** Named physics presets — a fixed character to pick, as opposed to letting `Auto` decide. */
export type PhysicsPresetName = 'tight' | 'loose'

/**
 * Knob bundles applied by {@link Simulation.applyPhysicsPreset}. `tight`'s friction is
 * lighter than its name suggests on purpose: contracting a graph has to push past
 * `forceCollide`, which never scales with alpha, so heavier damping just stalls the run
 * short of the preset's own equilibrium.
 */
export const PHYSICS_PRESETS: Record<PhysicsPresetName, PhysicsKnobs> = {
    tight: { repulsion: 32, linkDistance: 70, collisionRadius: 16, friction: 45, centering: 7, settleTime: 3 },
    loose: { repulsion: 70, linkDistance: 150, collisionRadius: 26, friction: 28, centering: 7, settleTime: 2.25 },
}

/** One pass of the auto tuner. */
export interface AutoRun {
    context: AutoContext
    knobs: PhysicsKnobs
    /** `true` when every knob landed inside the deadband and nothing was applied. */
    skipped: boolean
}

interface dragSelectionNode {
    node: Node,
    dx: number,
    dy: number,
}

export class Simulation {
    private simulation: d3Simulation<Node, undefined>
    private graph: Graph
    private container: HTMLElement | undefined
    private graphInteraction: GraphInteractions
    private layout?: TreeLayout | StructuredLayout
    /**
     * The area the physics tunes itself against: the **root container**, never the canvas.
     * Chrome opening or closing (a sidebar, the data dock) resizes the canvas, and a layout
     * has to come out the same either way. Every site reads this one snapshot, kept in step
     * with real container resizes by {@link observeContainer}.
     */
    private containerBCR: DOMRect
    private containerObserver?: ResizeObserver

    private animationFrameId: number | null = null
    private startSimulationTime: number = 0
    private engineRunning: boolean = false
    private slowTickThresholdReached: boolean = false
    private avgTickDuration = 0
    private readonly SLOW_TICK_THRESHOLD = 33 // ms of tick compute+render (≈30fps budget)

    private dragInProgress: boolean = false
    private dragSelection: dragSelectionNode[] = []
    private totalTickCount: number = 0
    /** Ticks since the current run started ({@link restart}); the cooldown budget. */
    private runTickCount: number = 0

    private options: SimulationOptions
    private callbacks: Partial<SimulationCallbacks>

    private simulationForces: SimulationForces
    private scaledForces: Record<string, number> = {
        d3ManyBodyStrength: DEFAULT_SIMULATION_OPTIONS.d3ManyBodyStrength,
        d3CollideStrength: DEFAULT_SIMULATION_OPTIONS.d3CollideStrength,
    }

    /** Current abstract physics-knob values (what the View flyout renders). */
    private physicsKnobs: PhysicsKnobs

    // d3-force domains each knob maps onto; the knob's own range is in PHYSICS_KNOB_RANGES.
    private static readonly REPULSION_STRENGTH_RANGE = [0, -400] as const   // repulsion 0..100 (more negative = stronger)
    private static readonly LINK_DISTANCE_RANGE = [40, 600] as const        // linkDistance 40..600 (identity, px)
    private static readonly COLLIDE_MULTIPLIER_RANGE = [0.6, 2.4] as const  // collisionRadius 4..60
    private static readonly FRICTION_DECAY_RANGE = [0, 1] as const          // friction 0..100 → velocityDecay

    // `centering` is the odd one out: measured against real layouts, gravity does
    // nothing below ~0.005 and crushes the graph above ~0.2, so a linear knob would
    // spend most of its travel on values that make no difference. The map is
    // quadratic instead, so the useful band sits mid-slider.
    private static readonly CENTERING_STRENGTH_MAX = 0.2
    /** Isolated nodes get a fixed multiple of the connected strength… */
    private static readonly CENTERING_ISOLATED_MULTIPLE = 4
    /** …clamped, so they never fly off at `centering: 0` nor snap to a point at 100. */
    private static readonly CENTERING_ISOLATED_RANGE = [0.1, 0.3] as const

    // ─── Auto tuner ─────────────────────────────────────────────────────────
    /** Whether the `Auto` preset is driving the knobs (see the constructor for how this is decided). */
    private autoEnabled: boolean
    private autoTuneTimer: ReturnType<typeof setTimeout> | null = null
    /** Set while auto writes knobs, so its own setter calls don't read as a manual edit. */
    private applyingAutoKnobs = false
    /** Set while auto writes knobs, so six setters produce one reheat rather than six. */
    private suppressReheat = false
    /** Last context + knobs auto computed. */
    private autoLastRun: AutoRun | null = null
    /**
     * Opened with `warmupTicks: 0`: the canvas the host vouched the positions for. Until
     * it changes, a background tune writes its knobs without reheating.
     */
    private heldCanvas: string | undefined

    /** Simulation options auto derives; setting any of them opts a graph out of auto. */
    private static readonly AUTO_OWNED_OPTIONS = [
        'd3LinkDistance', 'd3ManyBodyStrength', 'd3CollideRadiusMultiplier', 'd3VelocityDecay',
        'd3GravityStrength', 'd3GravityStrengthConnected', 'd3AlphaDecay', 'cooldownTime',
    ] as const

    /** Triggers inside this window collapse into a single tune. */
    private static readonly AUTO_DEBOUNCE_MS = 150
    /** A knob has to move by this fraction of its range before auto bothers applying it. */
    private static readonly AUTO_DEADBAND = 0.04
    /** Auto relaxes the layout from where it is; it never restarts it. */
    private static readonly AUTO_REHEAT_ALPHA = 0.3
    /**
     * Heat for an *explicit* preset or `Auto` click. A click means "lay this graph
     * out like that", so it gets what a fresh layout gets — a slider drag keeps the
     * gentler {@link reheatIfEnabled} default, and auto's own background re-tune
     * keeps {@link AUTO_REHEAT_ALPHA}.
     */
    private static readonly CLICK_REHEAT_ALPHA = 1
    /** Ticks per second the alpha schedule is written against (rAF at full speed). */
    private static readonly NOMINAL_FPS = 60
    /**
     * How far past `cooldownTime` the wall-clock backstop lets a run go. Only ever
     * binding on a throttled tab; see {@link cooledDown}.
     */
    private static readonly COOLDOWN_WALL_GRACE = 4

    constructor(graph: Graph, options: Partial<SimulationOptions> = {}) {
        this.graph = graph
        // Decided from the *raw* partial, before the merge buries it under the
        // defaults: auto is the default only for graphs that never configured
        // their physics, so no existing consumer's tuning is silently overridden.
        this.autoEnabled = Simulation.shouldAutoTune(options)
        this.options = merge({}, DEFAULT_SIMULATION_OPTIONS, options)
        this.callbacks = this.options.callbacks ?? {}
        this.physicsKnobs = Simulation.knobsFromOptions(this.options)

        this.container = this.graph.renderer.getRootContainer()
        if (!this.container) throw new Error('Root container is not defined in the graph renderer.')
        this.containerBCR = Simulation.measureContainer(this.container)

        this.graphInteraction = this.graph.renderer.getGraphInteraction()
        if (!this.graphInteraction) throw new Error('Graph interaction is not available.')


        const simulationForces = Simulation.initSimulationForces(this.options, this.containerBCR)
        this.simulation = simulationForces.simulation
        this.simulationForces = simulationForces.simulationForces
        this.simulation.force('groupCohesion', forceGroupCohesion(() => this.graph.simplify.getOpenGroupNodes()))
        this.scaledForces.d3ManyBodyStrength = this.options.d3ManyBodyStrength || DEFAULT_SIMULATION_OPTIONS.d3ManyBodyStrength
        this.scaledForces.d3CollideStrength = this.options.d3CollideStrength || DEFAULT_SIMULATION_OPTIONS.d3CollideStrength

        if (this.options.layout.type === 'tree') {
            this.layout = new TreeLayout(
                this.graph,
                this.simulation,
                this.simulationForces,
                this.options.layout
            )
        } else if (this.options.layout.type === 'egoTree') {
            this.layout = new EgoTreeLayout(
                this.graph,
                this.simulation,
                this.simulationForces,
                this.options.layout
            )
        } else if (this.options.layout.type === 'structured') {
            this.layout = this.createStructuredLayout(this.options.layout)
        }
        if (this.treeLayout) Object.assign(this.options.layout, this.treeLayout.getSpacing())

        // Last, so a callback firing on the very next frame finds the forces in place.
        this.observeContainer()

        if (this.callbacks.onInit) {
            this.callbacks.onInit(this)
        }
    }

    /**
     * Stand-in size used until the container has a real one. A graph can be built while
     * hidden, where `getBoundingClientRect()` reads 0×0 — and a zero area would have the
     * auto tuner fit the layout into no space at all, collapsing every node onto the
     * gravity point.
     */
    private static readonly FALLBACK_CONTAINER_SIZE = { width: 1000, height: 800 }

    /** Measure a container, substituting {@link FALLBACK_CONTAINER_SIZE} for a zero area. */
    private static measureContainer(element: HTMLElement): DOMRect {
        const rect = element.getBoundingClientRect()
        if (rect.width > 0 && rect.height > 0) return rect
        const { width, height } = Simulation.FALLBACK_CONTAINER_SIZE
        return new DOMRect(rect.x, rect.y, width, height)
    }

    /**
     * Keep {@link containerBCR} in step with genuine container resizes — a window resize,
     * a responsive parent, or the container getting its first real size after being built
     * hidden — and re-aim the forces derived from it. Chrome resizes the *canvas*, not the
     * container, so opening the data dock or collapsing the sidebar never reaches here.
     */
    private observeContainer(): void {
        if (!this.container || typeof ResizeObserver === 'undefined') return

        this.containerObserver = new ResizeObserver(() => {
            if (!this.container) return
            const next = Simulation.measureContainer(this.container)
            if (next.width === this.containerBCR.width && next.height === this.containerBCR.height) return

            this.containerBCR = next
            Simulation.initSimulationForceGravity(this.simulationForces.gravity, this.options, next)
            // The other thing the area feeds is auto's tuning — debounced, and a no-op
            // when auto is off.
            this.scheduleTune()
        })
        this.containerObserver.observe(this.container)
    }

    /** Stop the engine and release the container observer. */
    public destroy(): void {
        this.stop()
        this.containerObserver?.disconnect()
        this.containerObserver = undefined
        this.container = undefined
    }

    /** @private */
    public static initSimulationForces(options: SimulationOptions, containerBCR: DOMRect): {
        simulation: d3Simulation<Node, undefined>,
        simulationForces: {
            link: d3ForceLinkType<Node, Edge>,
            charge: d3ForceManyBodyType<Node>,
            collide: d3ForceCollideType<Node>,
            gravity: ForceGravity<Node>,
        }
    } {
        const simulationForces = {
            link: d3ForceLink() as d3ForceLinkType<Node, Edge>,
            charge: d3ForceManyBody(),
            collide: d3ForceCollide(),
            gravity: ForceGravity(),
            // clusterRadialConstraint: ForceClusterRadial(),
        }

        const simulation = d3ForceSimulation<Node>()
            .force('link', simulationForces.link)
            .force('charge', simulationForces.charge)
            .force('collide', simulationForces.collide)
            .force('gravity', simulationForces.gravity)
            // .force('clusterRadialConstraint', simulationForces.clusterRadialConstraint)

        // this.initSimulationForceCenter(simulationForces.center, options)
        this.initSimulationForceGravity(simulationForces.gravity, options, containerBCR)
        this.initSimulationForceLink(simulationForces.link, options)
        this.initSimulationForceCharge(simulationForces.charge, options)
        this.initSimulationForceCollide(simulationForces.collide, options)
        // this.initSimulationForceClusterRadialConstraint(simulationForces.clusterRadialConstraint, options)

        // d3 starts its own timer on creation; ticks are driven here, so a graph with the
        // simulation off must not have unpinned nodes drifting between redraws.
        simulation.stop()
        simulation.alphaMin(options.d3AlphaMin)
        simulation.alphaDecay(options.d3AlphaDecay)
        simulation.alphaTarget(0)
        simulation.velocityDecay(options.d3VelocityDecay)

        return {
            simulation: simulation,
            simulationForces: simulationForces,
        }
    }

    private static initSimulationForceGravity(force: ForceGravity<Node>, options: SimulationOptions, containerBCR: DOMRect) {
        force.x(containerBCR.width / 2)
            .y(containerBCR.height / 2)
            .strength((node) => {
                const degree = (node as Node).degree() ?? 0
                // Isolated nodes get full pull to counter charge repulsion; connected nodes get a low (configurable) floor so link forces + charge find equilibrium
                return degree === 0 ? options.d3GravityStrength : options.d3GravityStrengthConnected
            })
    }

    private static initSimulationForceLink(force: d3ForceLinkType<Node, Edge>, options: SimulationOptions) {
        force.distance((edge) => {
            // A pull reaching into an open cluster rests outside the bubble; its distance
            // is precomputed off the cluster radius (see clusterLink).
            const anchorDistance = (edge as unknown as { __clusterAnchorDistance?: number }).__clusterAnchorDistance
            if (anchorDistance != null) return anchorDistance

            return Math.max(options.d3LinkDistance, Simulation.labelRoom(edge))
        })
        if (options.d3LinkStrength) {
            force.strength(options.d3LinkStrength)
        }
    }

    /** The length an edge's label asks of it, a guess from its text. */
    private static labelRoom(edge: Edge): number {
        return edgeLabelGetter(edge).length * 10
    }

    private static initSimulationForceCharge(force: d3ForceManyBodyType<Node>, options: SimulationOptions) {
        force.theta(options.d3ManyBodyTheta)
            .strength((node: SimulationNodeDatum) => {
                const n = node as Node
                // if (n.isChild) return 0
                const baseStrength = options.d3ManyBodyStrength

                // Charge off the collapsed radius for expanded clusters: their large bubble radius
                // would over-repel (×parent weight below) and the sim never settles.
                const radius = n.expanded ? n.getCircleRadiusCollapsed() : n.getLayoutRadius()
                const dampedRadius = 10 + Math.sqrt(Math.max(0, radius - 10)) // Slowly push other nodes if radius increases; clamp so radius < 10 doesn't yield NaN

                let weight = n.weight ?? 1
                weight *= n.isParent ? 10 : 1

                return baseStrength * (dampedRadius * dampedRadius) / 100 * weight
            })
    }

    private static initSimulationForceCollide(force: d3ForceCollideType<Node>, options: SimulationOptions) {
        // The collision radius is the node's circle radius scaled by d3CollideRadiusMultiplier
        // (the "collision radius" knob).
        const mult = options.d3CollideRadiusMultiplier
        force.radius((node: SimulationNodeDatum) => {
            const n = node as Node
            if (n.expanded) {
                return mult * n.getCircleRadius() + 20
            }
            const radius = n.getLayoutRadius()
            return radius ? mult * radius : options.d3CollideRadius
        })
            .strength(options.d3CollideStrength)
    }

    private static initSimulationForceClusterRadialConstraint(force: ForceClusterRadial<Node>, options: SimulationOptions) {
        force
            .strength(options.d3CollideStrength)
    }

    public update() {
        // Feed data to force-directed layout

        if (this.layout instanceof StructuredLayout) {
            this.relayoutStructured()
        } else if (this.layout) {
            this.layout.update()
            // Auto spacing decides inside the layout, so read its answer back: the options
            // are what `graph.getOptions()` reports and what the worker path is handed.
            Object.assign(this.options.layout, this.layout.getSpacing())
        } else {
            // Graph.onChange() is the funnel every visible-graph change passes through
            // — add/remove, filter, cluster expand/collapse — so this one hook covers
            // auto's "re-tune on the fly" promise. Debounced: a pivot fires it per node.
            this.scheduleTune()
        }

        // const visibleNodes = this.graph.getMutableVisibleNodes()
        const visibleNodes = this.graph.getCanvasNodes()
        const activeEdges = this.getActiveEdges()
        // By content, not by caller: the opening's own regrouping and layout pass land here too.
        if (this.heldCanvas !== undefined && this.heldCanvas !== Simulation.canvasKey(visibleNodes, activeEdges)) {
            this.heldCanvas = undefined
        }

        this.simulation
            .nodes(visibleNodes)

        const linkForce = this.simulation.force('link')
        if (linkForce) {
            (linkForce as d3ForceLinkType<Node, Edge>)
                .id((node: Node) => node.id)
                .links(activeEdges)
        }

        this.restart()
    }

    /**
     * @private
     * The links between this graph's own nodes: the projection's pulls, one per pair of
     * nodes the canvas connects, on the innermost canvas holding both ends.
     */
    public getActiveEdges(): Edge[] {
        const links: Edge[] = []
        for (const pull of this.graph.getClusterPulls()) {
            // A nested graph's nodes are copies of the real ones the projection works on.
            const source = this.graph.getCanvasNode(pull.source.id)
            const target = this.graph.getCanvasNode(pull.target.id)
            if (!source?.onCanvas || !target?.onCanvas) continue
            const reaches = pull.reachesInto[0] || pull.reachesInto[1]
            if (pull.edge && !reaches && pull.edge.from === source && pull.edge.to === target) {
                links.push(pull.edge)
                continue
            }
            links.push(this.clusterLink(source, target, pull.reachesInto, pull.direct))
        }
        return links
    }

    /**
     * A force-only link for a pull that is not one real edge between its own ends. Never
     * rendered, never registered on the nodes: just the `{source, target}` the link force
     * needs, with its distance precomputed. A pull reaching inside an open cluster rests
     * outside its bubble, so its distance adds that cluster's radius; one for several edges
     * leaves room for the widest of their labels.
     * @private
     */
    private clusterLink(source: Node, target: Node, reachesInto: [boolean, boolean], direct: Edge[]): Edge {
        const reach = (reachesInto[0] ? source.getCircleRadius() : 0) + (reachesInto[1] ? target.getCircleRadius() : 0)
        return {
            id: `cluster-pull-${source.id}-${target.id}`,
            source,
            target,
            __clusterAnchorDistance: reach + Math.max(this.options.d3LinkDistance, ...direct.map(Simulation.labelRoom)),
        } as unknown as Edge
    }

    public enable() {
        this.avgTickDuration = 0
        this.options.enabled = true
        this.start(false)
    }

    public disable() {
        this.options.enabled = false
        this.stop()
    }

    /**
     * Pause the simulation
     */
    public pause() {
        this.engineRunning = false
        this.slowTickThresholdReached = false
    }

    /**
     * Restart the simulation with rendering on each animation frame.
     */
    public restart() {
        this.startSimulationTime = (new Date()).getTime()
        this.runTickCount = 0
        this.engineRunning = true
        this.slowTickThresholdReached = false
    }

    /**
     * Start the simulation with rendering on each animation frame.
     */
    public async start(recomputeLayout:boolean=true) {
        // Tune *before* the layout pass, so the worker is handed the tuned options and
        // the opening frame is already right rather than corrected a moment later.
        if (recomputeLayout) {
            // Before the await: a tune already scheduled reads this when it fires.
            this.heldCanvas = this.options.warmupTicks === 0
                ? Simulation.canvasKey(this.graph.getCanvasNodes(), this.getActiveEdges())
                : undefined
            // A microtask later, so what the host does right after `new Graph()` (groups set,
            // opened, pulled out) is in the layout rather than corrected after it.
            await Promise.resolve()
            this.tuneNow({ reheat: false })
            await this.runSimulationWorkerRouter()
        }

        if (!this.options.enabled) {
            this.engineRunning = false
            return
        }

        this.engineRunning = true
        this.slowTickThresholdReached = false
        if (this.callbacks.onStart) {
            this.callbacks.onStart(this)
        }
        if (this.animationFrameId === null) {
            this.startAnimationLoop()
        }
    }

    /**
     * Manually stop the simulation and cancel animation frame.
     */
    public stop() {
        this.engineRunning = false
        if (this.autoTuneTimer !== null) {
            clearTimeout(this.autoTuneTimer)
            this.autoTuneTimer = null
        }
        if (this.animationFrameId !== null) {
            cancelAnimationFrame(this.animationFrameId)
            this.animationFrameId = null
        }
        this.simulation.stop()
        if (this.callbacks.onStop) {
            this.callbacks.onStop(this)
        }
    }

    /**
     * Start the simulation loop with rendering on each animation frame.
     */
    private startAnimationLoop() {
        const animate = () => {
            this.animationFrameId = requestAnimationFrame(animate)
            this.simulationTick()
        }

        this.engineRunning = true
        this.simulation.alpha(0.01).restart()
        this.animationFrameId = requestAnimationFrame(animate)
    }

    /**
     * Evaluate at each tick to update the simulation state and request rendering
     */
    private simulationTick() {
        if (this.engineRunning) {
            if (!this.dragInProgress && this.cooledDown()) {
                this.engineRunning = false
                this.simulation.stop()
                if (this.callbacks.onStop) {
                    this.callbacks.onStop(this)
                }
            }
            this.totalTickCount++
            this.runTickCount++
            const tickStart = performance.now()
            this.simulation.tick()
            this.graph.nextTick()
            this.updateTickMetrics(performance.now() - tickStart)
            if (this.callbacks.onTick) {
                this.callbacks.onTick(this)
            }
            this.graphInteraction.simulationTick()
            if (this.totalTickCount % 10 === 0) {
                this.graphInteraction.simulationSlowTick()
            }
        }
    }

    /**
     * Is the current run finished? The tick budget is the real wall: `d3AlphaDecay` is
     * per *tick*, so a wall-clock budget would truncate every graph ticking below 60fps —
     * the heavy ones, which need the settling most.
     *
     * The ms budget stays as a backstop, times {@link COOLDOWN_WALL_GRACE}, for a hidden
     * tab where rAF drops to ~1fps and a pure tick budget would run on for minutes.
     *
     * A run where every node is fixed has nothing to move: it ends at its first frame,
     * which still ticks once and draws the nodes on their pins.
     */
    private cooledDown(): boolean {
        if (this.everyNodeFixed()) return true
        const tickBudget = this.options.cooldownTime / 1000 * Simulation.NOMINAL_FPS
        if (this.runTickCount >= tickBudget) return true
        if (this.options.d3AlphaMin > 0 && this.simulation.alpha() < this.options.d3AlphaMin) return true
        const elapsed = (new Date()).getTime() - this.startSimulationTime
        return elapsed > this.options.cooldownTime * Simulation.COOLDOWN_WALL_GRACE
    }

    /**
     * Is every node the live simulation holds pinned on both axes? Checked each frame of a
     * run, so a host pinning the last free node mid-run ends it too; a tick is O(n) anyway.
     */
    private everyNodeFixed(): boolean {
        const nodes = this.simulation.nodes()
        if (nodes.length === 0) return false
        for (const node of nodes) {
            if (typeof node.fx !== 'number' || typeof node.fy !== 'number') return false
        }
        return true
    }

    private updateTickMetrics(tickDuration: number) {
        // tickDuration is compute+render time, not frame gap: immune to rAF throttling on hidden tabs.
        this.avgTickDuration = this.avgTickDuration * 0.9 + tickDuration * 0.1

        if (this.avgTickDuration > this.SLOW_TICK_THRESHOLD) {
            this.slowTickThresholdReached = true
            this.disable()
            this.graph.UIManager.showNotification({
                level: 'warning',
                title: this.graph.i18n.t('simulation.slow.title'),
                message: this.graph.i18n.t('simulation.slow.message'),
            })
            // Physics was disabled behind the user's back — resync the run/pause button.
            this.graph.UIManager.physicsFlyout?.syncRunState()
        }
    }

    /**
     * Returns a promise that resolves when the simulation stops naturally.
     * Useful for performing actions (like fitAndCenter) after stabilization.
     */
    public async waitForSimulationStop(): Promise<void> {

        if (!this.engineRunning) return

        return new Promise(resolve => {
            const originalOnStop = this.callbacks.onStop
            this.callbacks.onStop = (sim: Simulation) => {
                originalOnStop?.(sim)
                this.callbacks.onStop = originalOnStop
                resolve()
            }
        })
    }

    public isEnabled(): boolean {
        return this.options.enabled
    }

    // Match computed positions to live nodes by id: the layout is handed a
    // different (and differently ordered) node set than the full node map, so
    // they can't be aligned by array index.
    private applyComputedPositions(updatedNodes: Node[]): void {
        const byId = new Map(updatedNodes.map(n => [n.id, n]))
        for (const node of [...this.graph.getMutableNodes(), ...this.graph.simplify.getDrawnGroups()]) {
            const updated = byId.get(node.id)
            if (!updated) continue
            node.x = updated.x
            node.y = updated.y
            node.fx = typeof updated.fx === 'number' ? updated.fx : undefined
            node.fy = typeof updated.fy === 'number' ? updated.fy : undefined
        }
    }

    private async computeGraph(optionOverride: Partial<SimulationOptions> = {}) {
        const { runSimulation } = await import('./workers/SimulationWorker')
        // The container snapshot, never a fresh canvas reading: a layout pass has to
        // produce the same result whether or not chrome happens to be open.
        const containerBCR = this.containerBCR

        const nodes = this.graph.getMutableNodes()
        // Keep caller-set fixed positions (fx/fy) so pinned nodes stay put through the layout.
        const nodesCopy = [
            ...this.graph.getNodes().filter((n: Node) => !this.graph.getMutableNode(n.id)?.foldedInto),
            ...this.graph.simplify.getDrawnGroups(),
        ]
        const edgesCopy = [...this.graph.getEdges(), ...this.graph.getDrawnEdges().filter((e: Edge) => e.isSynthetic)]

        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { callbacks, ...optionsWithoutCBs } = this.options
        Object.assign(optionsWithoutCBs, optionOverride)

        const { nodes: updatedNodes } = runSimulation(nodesCopy,
            edgesCopy,
            optionsWithoutCBs,
            containerBCR,
            this.openGroupMemberIds())

        this.applyComputedPositions(updatedNodes)
        this.graph.updateData(nodes, undefined, false)
    }

    private async runSimulationWorkerRouter(optionOverride: Partial<SimulationOptions> = {}) {
        // Computed, not simulated, and its pins would be overwritten by a force pass. Redone
        // here because the nodes have been drawn since, so their sizes are known.
        if (this.layout instanceof StructuredLayout) {
            this.relayoutStructured()
            this.graph.updateLayoutProgress(100, 0, 'done')
            return
        }
        if (this.options.useWorker) {
            try {
                await this.runSimulationWorker(optionOverride)
                return
            } catch (error) {
                // Worker may be blocked (e.g. CSP `worker-src 'none'`). Fall back
                // to the main thread and stop retrying on later layout passes.
                this.options.useWorker = false
                console.warn(
                    '[Pivotick] Simulation Web Worker unavailable (often a CSP blocking blob workers); ' +
                    'falling back to the main thread. Set `simulation.useWorker: false` to silence this.',
                    error
                )
            }
        }
        await this.computeGraph(optionOverride)
        this.graph.updateLayoutProgress(100, 0, 'done')
    }

    private async runSimulationWorker(optionOverride: Partial<SimulationOptions> = {}) {
        // Same snapshot the live forces use — see computeGraph.
        const containerBCR = this.containerBCR

        const nodes = this.graph.getMutableNodes()
        // Send serialization-safe DTOs, not live Node/Edge clones: a clone's
        // parentNode/from/to can transitively reach an expanded cluster's
        // subgraph DOM, which postMessage cannot structured-clone (DataCloneError).
        // Keep caller-set fixed positions (fx/fy) so pinned nodes stay put through the layout.
        // Folded members stay put under their group, which is laid out in their place.
        const nodesCopy = [
            ...this.graph.getNodes().filter((n: Node) => !this.graph.getMutableNode(n.id)?.foldedInto),
            ...this.graph.simplify.getDrawnGroups(),
        ].map((n: Node) => n.toSimulationDTO())
        // The stand-ins too: they are what ties a closed cluster to the edges folded onto it.
        const standIns = this.graph.getDrawnEdges().filter((e: Edge) => e.isSynthetic)
        const edgesCopy = [...this.graph.getEdges(), ...standIns].map((e: Edge) => e.toSimulationDTO())

        const onWorkerProgress = (progress: number, elapsedTime: number) => {
            this.graph.updateLayoutProgress(progress, elapsedTime, 'simulation')
        }

        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { callbacks, ...optionsWithoutCBs } = this.options
        Object.assign(optionsWithoutCBs, optionOverride)

        const { nodes: updatedNodes } = await runSimulationInWorker(
            nodesCopy,
            edgesCopy,
            optionsWithoutCBs,
            containerBCR,
            onWorkerProgress,
            this.openGroupMemberIds()
        )
        this.graph.updateLayoutProgress(100, 0, 'rendering')
        this.applyComputedPositions(updatedNodes)
        this.graph.updateData(nodes, undefined, false)
        this.graph.updateLayoutProgress(100, 0, 'done')
    }

    /** The on-canvas members of each open group, by id, for a layout pass off the live forces. */
    private openGroupMemberIds(): string[][] {
        return this.graph.simplify.getOpenGroupNodes().map(group => group.parts
            .filter(part => part.canvasRepresentative() === part && part.onCanvas)
            .map(part => part.id))
    }

    /**
     * Restart the simulation with a bit of heat
     */
    public reheat(alpha = 0.7): void {
        this.restart()
        this.simulation
            .alpha(alpha)
            .restart()
    }

    /**
     * Re-read the node-dependent force accessors and reheat. d3-force caches per-node
     * radius/strength when a force is initialised, not per tick, so a radius mutated mid-run
     * has no effect until the nodes are re-set. For a custom node that measures itself after
     * the opening layout has cooled. No-op when disabled.
     */
    public refreshForcesAndReheat(alpha = 0.5): void {
        // A structured layout spaced by the old size is redone, physics or not: it pins.
        if (this.layout instanceof StructuredLayout) {
            this.relayoutStructured()
            this.graph.nextTick()
        }
        if (!this.options.enabled) return
        // Radii may only just have been measured by a custom node, so re-tune off the
        // real sizes; the reheat below covers both changes at once.
        this.tuneNow({ reheat: false })
        const visibleNodes = this.graph.getCanvasNodes()
        this.simulation.nodes(visibleNodes) // re-initialises every force → re-reads node radii
        this.reheat(alpha)
    }

    // ─── Physics knobs (Physics flyout) ─────────────────────────────────────────
    // Each setter maps an abstract knob (range in PHYSICS_KNOB_RANGES) onto a d3-force
    // domain, re-initialises that force so d3 re-reads its cached per-node array, then
    // reheats. While physics is disabled the value is stored but not reheated.
    //
    // Also auto's only way of expressing itself: a call that does *not* come from auto
    // switches auto off, so a re-tune cannot overwrite a deliberate choice.

    /** Push-apart strength. Knob 0–100 → d3ManyBodyStrength. */
    public setRepulsion(knob: number): void {
        const v = Simulation.clamp(knob, PHYSICS_KNOB_RANGES.repulsion)
        this.physicsKnobs.repulsion = v
        this.options.d3ManyBodyStrength = Simulation.mapLinear(v, PHYSICS_KNOB_RANGES.repulsion, Simulation.REPULSION_STRENGTH_RANGE)
        this.scaledForces.d3ManyBodyStrength = this.options.d3ManyBodyStrength
        Simulation.initSimulationForceCharge(this.simulationForces.charge, this.options)
        this.noteManualKnobEdit()
        this.reheatIfEnabled()
    }

    /** Preferred edge length. Knob 40–600 (px) → d3LinkDistance. */
    public setLinkDistance(knob: number): void {
        const v = Simulation.clamp(knob, PHYSICS_KNOB_RANGES.linkDistance)
        this.physicsKnobs.linkDistance = v
        this.options.d3LinkDistance = Simulation.mapLinear(v, PHYSICS_KNOB_RANGES.linkDistance, Simulation.LINK_DISTANCE_RANGE)
        Simulation.initSimulationForceLink(this.simulationForces.link, this.options)
        this.noteManualKnobEdit()
        this.reheatIfEnabled()
    }

    /** Node spacing. Knob 4–60 → d3CollideRadiusMultiplier (scales each node's collision radius). */
    public setCollisionRadius(knob: number): void {
        const v = Simulation.clamp(knob, PHYSICS_KNOB_RANGES.collisionRadius)
        this.physicsKnobs.collisionRadius = v
        this.options.d3CollideRadiusMultiplier = Simulation.mapLinear(v, PHYSICS_KNOB_RANGES.collisionRadius, Simulation.COLLIDE_MULTIPLIER_RANGE)
        Simulation.initSimulationForceCollide(this.simulationForces.collide, this.options)
        this.noteManualKnobEdit()
        this.reheatIfEnabled()
    }

    /** Motion damping. Knob 0–100 → d3VelocityDecay (÷100). Applied live each tick — no reheat. */
    public setFriction(knob: number): void {
        const v = Simulation.clamp(knob, PHYSICS_KNOB_RANGES.friction)
        this.physicsKnobs.friction = v
        this.options.d3VelocityDecay = Simulation.mapLinear(v, PHYSICS_KNOB_RANGES.friction, Simulation.FRICTION_DECAY_RANGE)
        this.simulation.velocityDecay(this.options.d3VelocityDecay)
        this.noteManualKnobEdit()
    }

    /**
     * Pull toward the canvas centre. Knob 0–100 → d3GravityStrengthConnected, with
     * d3GravityStrength (isolated nodes) following as a fixed multiple. Separate components
     * only repel each other, so this is the only thing keeping them in frame.
     */
    public setCentering(knob: number): void {
        const v = Simulation.clamp(knob, PHYSICS_KNOB_RANGES.centering)
        this.physicsKnobs.centering = v
        this.options.d3GravityStrengthConnected = Simulation.gravityForCentering(v)
        this.options.d3GravityStrength = Simulation.isolatedGravityFor(this.options.d3GravityStrengthConnected)
        Simulation.initSimulationForceGravity(this.simulationForces.gravity, this.options, this.containerBCR)
        this.noteManualKnobEdit()
        this.reheatIfEnabled()
    }

    /**
     * How long the layout is given to settle, in seconds. Knob 0.5–8 → d3AlphaDecay
     * *and* cooldownTime together: alpha decay sets how fast the sim cools, cooldown
     * is the wall-clock wall that stops it. Moving either alone does nothing — raise
     * the cooldown and the sim is already cold; slow the decay and the wall truncates it.
     */
    public setSettleTime(knob: number): void {
        const v = Simulation.clamp(knob, PHYSICS_KNOB_RANGES.settleTime)
        this.physicsKnobs.settleTime = v
        this.options.d3AlphaDecay = Simulation.alphaDecayForSettleTime(v, this.options.d3AlphaMin)
        this.options.cooldownTime = v * 1000
        this.simulation.alphaDecay(this.options.d3AlphaDecay)
        this.noteManualKnobEdit()
    }

    /**
     * Apply a named preset ({@link PHYSICS_PRESETS}): sets every knob and reheats once, at
     * {@link CLICK_REHEAT_ALPHA} rather than the slider default — a preset describes a whole
     * layout, and reaching it from a settled graph takes a fresh layout's worth of travel.
     */
    public applyPhysicsPreset(name: PhysicsPresetName): void {
        this.disableAutoPhysics()
        this.writeKnobs(PHYSICS_PRESETS[name])
        this.reheatIfEnabled(Simulation.CLICK_REHEAT_ALPHA)
    }

    /**
     * Write a whole knob bundle onto the options + forces, without reheating.
     * Shared by {@link applyPhysicsPreset} and the auto tuner, which each decide
     * their own reheat: one setter per knob would re-init six forces and reheat
     * six times for what is a single logical change.
     */
    private writeKnobs(knobs: PhysicsKnobs): void {
        this.physicsKnobs = { ...knobs }
        this.options.d3ManyBodyStrength = Simulation.mapLinear(knobs.repulsion, PHYSICS_KNOB_RANGES.repulsion, Simulation.REPULSION_STRENGTH_RANGE)
        this.scaledForces.d3ManyBodyStrength = this.options.d3ManyBodyStrength
        this.options.d3LinkDistance = Simulation.mapLinear(knobs.linkDistance, PHYSICS_KNOB_RANGES.linkDistance, Simulation.LINK_DISTANCE_RANGE)
        this.options.d3CollideRadiusMultiplier = Simulation.mapLinear(knobs.collisionRadius, PHYSICS_KNOB_RANGES.collisionRadius, Simulation.COLLIDE_MULTIPLIER_RANGE)
        this.options.d3VelocityDecay = Simulation.mapLinear(knobs.friction, PHYSICS_KNOB_RANGES.friction, Simulation.FRICTION_DECAY_RANGE)
        this.options.d3GravityStrengthConnected = Simulation.gravityForCentering(knobs.centering)
        this.options.d3GravityStrength = Simulation.isolatedGravityFor(this.options.d3GravityStrengthConnected)
        this.options.d3AlphaDecay = Simulation.alphaDecayForSettleTime(knobs.settleTime, this.options.d3AlphaMin)
        this.options.cooldownTime = knobs.settleTime * 1000

        Simulation.initSimulationForceCharge(this.simulationForces.charge, this.options)
        Simulation.initSimulationForceLink(this.simulationForces.link, this.options)
        Simulation.initSimulationForceCollide(this.simulationForces.collide, this.options)
        Simulation.initSimulationForceGravity(this.simulationForces.gravity, this.options, this.containerBCR)
        this.simulation.velocityDecay(this.options.d3VelocityDecay)
        this.simulation.alphaDecay(this.options.d3AlphaDecay)
    }

    /** Current knob values, for seeding the Physics-flyout sliders. */
    public getPhysicsKnobs(): PhysicsKnobs {
        return { ...this.physicsKnobs }
    }

    /** The active layout type — the Physics flyout greys out physics under non-`force` layouts. */
    public getLayoutType(): LayoutType {
        return this.options.layout.type
    }

    /** The active tree layout, if the layout is a tree. */
    private get treeLayout(): TreeLayout | undefined {
        return this.layout instanceof TreeLayout ? this.layout : undefined
    }

    /**
     * Run the structured layout again, and redraw the nodes already drawn whose label it
     * moved to another side.
     */
    private relayoutStructured(): void {
        if (!(this.layout instanceof StructuredLayout)) return
        const moved = this.layout.update().filter(node => node.getGraphElement())
        if (!moved.length) return
        moved.forEach(node => node.markDirty())
        this.graph.renderer.update(false)
    }

    private createStructuredLayout(options: Partial<StructuredLayoutOptions>): StructuredLayout {
        return new StructuredLayout(this.graph, this.simulation, this.simulationForces, options, () => this.getActiveEdges())
    }

    /**
     * Which side of its node a node's floated label goes on, when the layout chose one —
     * only the `structured` layout does.
     */
    public getLabelSide(id: string): LabelSide | undefined {
        return this.layout instanceof StructuredLayout ? this.layout.getLabelSide(id) : undefined
    }

    /** The active tree layout's spacing multipliers; `1×` under the force layout. */
    public getTreeSpacing(): TreeSpacing {
        return this.treeLayout?.getSpacing() ?? { ...FITTED_TREE_SPACING }
    }

    /**
     * Re-lay-out the tree at new spacing multipliers ({@link TREE_SPACING_RANGE}). No-op
     * under the force layout, where spacing is the physics knobs' job.
     *
     * A redraw *and* a reheat: the pinned axis moves immediately, so the change shows even
     * with physics paused, while the free axis still settles into its new sibling slots.
     */
    public setTreeSpacing(spacing: Partial<TreeSpacing>): void {
        const tree = this.treeLayout
        if (!tree) return
        const clamped: Partial<TreeSpacing> = {}
        if (spacing.levelSpacing !== undefined) {
            clamped.levelSpacing = Simulation.clamp(spacing.levelSpacing, TREE_SPACING_RANGE)
        }
        if (spacing.siblingSpacing !== undefined) {
            clamped.siblingSpacing = Simulation.clamp(spacing.siblingSpacing, TREE_SPACING_RANGE)
        }
        tree.setSpacing(clamped)
        // Keep the options the graph reports in step with what is actually laid out.
        Object.assign(this.options.layout, clamped, { spacing: 'manual' })
        this.graph.nextTick()
        this.reheatIfEnabled()
    }

    /**
     * Where the active tree hangs from. Under the force layout there is no tree, so this
     * reports the finder a tree would start with and no pin.
     */
    public getTreeRoot(): TreeRoot {
        return this.treeLayout?.getRoot() ?? { algorithm: DEFAULT_ROOT_FINDER }
    }

    /**
     * Re-hang the tree from another root: `{ rootId }` pins it to that node, `{ algorithm }`
     * drops the pin and lets the finder choose. No-op under the force layout, which has no
     * hierarchy to root.
     *
     * A pinned root is walked ignoring edge direction, so any node — a leaf included — gives
     * a whole tree rather than a stump beside the old one. See {@link TreeLayout.setRoot}.
     */
    public setTreeRoot(root: { rootId: string } | { algorithm: TreeLayoutAlgorithm }): void {
        const tree = this.treeLayout
        if (!tree) return
        tree.setRoot(root)
        // Keep the options the graph reports — and the worker path is handed — in step with
        // what is actually laid out.
        const applied = tree.getRoot()
        Object.assign(this.options.layout, { rootId: applied.rootId, rootIdAlgorithmFinder: applied.algorithm })
        this.graph.nextTick()
        this.reheatIfEnabled()
    }

    /** Is the tree spacing tuning itself? `false` under the force layout. */
    public isAutoTreeSpacingEnabled(): boolean {
        return this.treeLayout?.isAutoSpacing() ?? false
    }

    /**
     * Hand the tree spacing back to the tuner, which re-derives both multipliers from the
     * node sizes and tree shape and keeps doing so as the graph changes. The counterpart of
     * {@link setTreeSpacing}. No-op under the force layout, where `Auto` is
     * {@link enableAutoPhysics}.
     */
    public enableAutoTreeSpacing(): void {
        const tree = this.treeLayout
        if (!tree) return
        tree.enableAutoSpacing()
        Object.assign(this.options.layout, { spacing: 'auto' })
        this.graph.nextTick()
        this.reheatIfEnabled()
    }

    private reheatIfEnabled(alpha = 0.5): void {
        if (this.suppressReheat) return
        if (this.options.enabled) this.reheat(alpha)
    }

    private static clamp(value: number, [lo, hi]: readonly [number, number]): number {
        return Math.max(lo, Math.min(hi, value))
    }

    private static mapLinear(value: number, from: readonly [number, number], to: readonly [number, number]): number {
        const t = (value - from[0]) / (from[1] - from[0])
        return to[0] + t * (to[1] - to[0])
    }

    /** Recover the abstract knob values from a set of d3-force options (inverse of the setters). */
    private static knobsFromOptions(options: SimulationOptions): PhysicsKnobs {
        const knob = (value: number, from: readonly [number, number], key: keyof PhysicsKnobs) =>
            Math.round(Simulation.clamp(Simulation.mapLinear(value, from, PHYSICS_KNOB_RANGES[key]), PHYSICS_KNOB_RANGES[key]))
        const settleTime = Simulation.settleTimeFromAlphaDecay(options.d3AlphaDecay, options.d3AlphaMin)
        return {
            repulsion: knob(options.d3ManyBodyStrength, Simulation.REPULSION_STRENGTH_RANGE, 'repulsion'),
            linkDistance: knob(options.d3LinkDistance, Simulation.LINK_DISTANCE_RANGE, 'linkDistance'),
            collisionRadius: knob(options.d3CollideRadiusMultiplier, Simulation.COLLIDE_MULTIPLIER_RANGE, 'collisionRadius'),
            friction: knob(options.d3VelocityDecay, Simulation.FRICTION_DECAY_RANGE, 'friction'),
            centering: Math.round(Simulation.clamp(
                Simulation.centeringFromGravity(options.d3GravityStrengthConnected), PHYSICS_KNOB_RANGES.centering)),
            settleTime: Math.round(Simulation.clamp(settleTime, PHYSICS_KNOB_RANGES.settleTime) * 10) / 10,
        }
    }

    /** `centering` knob → connected-node gravity strength. Quadratic; see CENTERING_STRENGTH_MAX. */
    private static gravityForCentering(knob: number): number {
        const t = knob / PHYSICS_KNOB_RANGES.centering[1]
        return Simulation.CENTERING_STRENGTH_MAX * t * t
    }

    private static centeringFromGravity(strength: number): number {
        const t = Math.sqrt(Math.max(0, strength) / Simulation.CENTERING_STRENGTH_MAX)
        return PHYSICS_KNOB_RANGES.centering[1] * t
    }

    /**
     * Isolated (degree-0) nodes have no links holding them, only charge pushing them
     * away, so they need a much firmer pull than connected ones — and they need *some*
     * pull even at `centering: 0`, or they leave the canvas entirely.
     */
    private static isolatedGravityFor(connectedStrength: number): number {
        const [lo, hi] = Simulation.CENTERING_ISOLATED_RANGE
        return Math.max(lo, Math.min(hi, connectedStrength * Simulation.CENTERING_ISOLATED_MULTIPLE))
    }

    /**
     * `settleTime` (s) → the per-tick alpha decay that lands alpha on `alphaMin` after roughly
     * `t · 60` ticks.
     */
    private static alphaDecayForSettleTime(settleTime: number, alphaMin: number): number {
        const ticks = Math.max(1, settleTime * Simulation.NOMINAL_FPS)
        const floor = Math.min(0.999, Math.max(1e-6, alphaMin))
        return 1 - Math.pow(floor, 1 / ticks)
    }

    private static settleTimeFromAlphaDecay(alphaDecay: number, alphaMin: number): number {
        const floor = Math.min(0.999, Math.max(1e-6, alphaMin))
        const decay = Math.min(0.999, Math.max(1e-6, alphaDecay))
        return Math.log(floor) / Math.log(1 - decay) / Simulation.NOMINAL_FPS
    }

    // ─── Auto physics ───────────────────────────────────────────────────────────

    /**
     * Whether a graph gets the `Auto` preset. `simulation.physics` forces it either way;
     * otherwise auto is on unless the consumer configured something auto drives, so existing
     * tuning is never quietly taken over. `physics: 'auto'` alongside explicit d3 options is
     * legal — they seed the opening frame and auto takes it from there.
     */
    private static shouldAutoTune(options: Partial<SimulationOptions>): boolean {
        if (options.physics === 'auto') return true
        if (options.physics === 'manual') return false
        return !Simulation.AUTO_OWNED_OPTIONS.some(key => options[key] !== undefined)
    }

    /** Is the `Auto` preset currently driving the knobs? */
    public isAutoPhysicsEnabled(): boolean {
        return this.autoEnabled
    }

    /**
     * Turn `Auto` on and tune immediately. `force` because this is the Auto *button*: an
     * answer inside the deadband would otherwise make the click do nothing visible.
     */
    public enableAutoPhysics(): void {
        this.autoEnabled = true
        this.tuneNow({ alpha: Simulation.CLICK_REHEAT_ALPHA, force: true })
    }

    /** Turn `Auto` off, leaving the knobs wherever they currently sit. */
    public disableAutoPhysics(): void {
        this.autoEnabled = false
        if (this.autoTuneTimer !== null) {
            clearTimeout(this.autoTuneTimer)
            this.autoTuneTimer = null
        }
    }

    /** The last tuning pass — what auto saw and what it decided. @private */
    public getAutoRun(): AutoRun | null {
        return this.autoLastRun
    }

    /** A user (or a consumer) turning a knob themselves takes auto out of the loop. */
    private noteManualKnobEdit(): void {
        if (this.applyingAutoKnobs) return
        this.disableAutoPhysics()
    }

    /** Collapse the triggers that arrive together — a pivot fires one per node. */
    private scheduleTune(): void {
        if (!this.autoEnabled) return
        if (this.autoTuneTimer !== null) clearTimeout(this.autoTuneTimer)
        this.autoTuneTimer = setTimeout(() => {
            this.autoTuneTimer = null
            // The knobs are for what comes next, not a reason to move a vouched-for layout.
            this.tuneNow({ reheat: this.heldCanvas === undefined })
        }, Simulation.AUTO_DEBOUNCE_MS)
    }

    /** What is on the canvas, for telling a real change from an update that changed nothing. */
    private static canvasKey(nodes: Node[], edges: Edge[]): string {
        return `${nodes.map(node => node.id).join('\n')}\n|\n${edges.map(edge => edge.id).join('\n')}`
    }

    /**
     * Run the active strategy and apply what it decided. `reheat: false` is for callers
     * about to reheat anyway, so one logical change stays one reheat; `alpha` and `force`
     * are for the Auto button — see {@link enableAutoPhysics}.
     */
    private tuneNow(options: { reheat?: boolean, alpha?: number, force?: boolean } = {}): void {
        const { reheat = true, alpha = Simulation.AUTO_REHEAT_ALPHA, force = false } = options
        if (!this.autoEnabled || this.options.layout.type !== 'force') return

        const context = this.buildAutoContext()
        if (context.nodeCount === 0) return
        const next = tunePhysics(context)

        // Deadband: below it the layout would not visibly change, and every apply
        // costs a reheat. Without this, pivoting reheats once per node added. A
        // forced tune ignores it — a button press has to answer.
        const withinDeadband = (Object.keys(next) as Array<keyof PhysicsKnobs>).every(key => {
            const [lo, hi] = PHYSICS_KNOB_RANGES[key]
            return Math.abs(next[key] - this.physicsKnobs[key]) <= (hi - lo) * Simulation.AUTO_DEADBAND
        })
        const skipped = withinDeadband && !force
        this.autoLastRun = { context, knobs: skipped ? this.getPhysicsKnobs() : next, skipped }
        if (skipped) return

        this.applyingAutoKnobs = true
        this.suppressReheat = true
        try {
            this.writeKnobs(next)
        } finally {
            this.suppressReheat = false
            this.applyingAutoKnobs = false
        }
        // Gentle by default: relax the layout from where it is instead of restarting it.
        if (reheat) this.reheatIfEnabled(alpha)
        this.graph.UIManager.physicsFlyout?.syncAutoKnobs(this.getPhysicsKnobs())
    }

    /**
     * What auto is allowed to see: the container at zoom 1, the nodes the sim holds and their
     * radii. The zoom transform is never read — the *zoomed* viewport would loop against
     * `fitAndCenter` (zoom out → more apparent space → spread → re-fit). The container rather
     * than the canvas, for the reason {@link containerBCR} gives.
     */
    private buildAutoContext(): AutoContext {
        const containerBCR = this.containerBCR
        const nodes = this.graph.getCanvasNodes()
        const edges = this.getActiveEdges()

        let radiusSum = 0
        let maxRadius = 0
        let totalArea = 0
        for (const node of nodes) {
            const radius = node.expanded ? node.getCircleRadiusCollapsed() : node.getLayoutRadius()
            radiusSum += radius
            maxRadius = Math.max(maxRadius, radius)
            totalArea += Math.PI * radius * radius
        }

        const components = analyseComponents(
            nodes.map(node => node.id),
            edges.map(edge => [(edge.source as Node).id, (edge.target as Node).id] as [string, string])
        )

        return {
            canvas: { width: containerBCR.width, height: containerBCR.height },
            nodeCount: nodes.length,
            radii: { mean: nodes.length ? radiusSum / nodes.length : 0, max: maxRadius, totalArea },
            edgeCount: edges.length,
            componentCount: components.count,
            looseNodeFraction: components.looseNodeFraction,
            current: this.getPhysicsKnobs(),
        }
    }

    /**
     * @private
     */
    public createDragBehavior() {
        return d3Drag<SVGGElement, Node>()
            .filter(() => {

                // Disable node dragging while connect mode is active
                if (this.graph.editing.connectManager.isActiveAndNotIdle()) {
                    return false
                }

                return true
            })

            .on('start.draggedelement', (_event, d) => {
                if (this.graphInteraction.hasActiveMultiselection()) {
                    this.dragSelection = this.graphInteraction.getSelectedNodes().map((nodeSelection) => {
                        const { node } = nodeSelection
                        node.freeze()
                        return {
                            node,
                            dx: node.x! - d.x!,
                            dy: node.y! - d.y!,
                        }
                    })
                } else {
                    this.dragSelection = []
                    d.freeze()
                }
            })
            .on('drag.draggedelement', (event, d) => {
                this.reheatForDrag()
                if (this.graphInteraction.hasActiveMultiselection()) {
                    this.moveDragSelection(event.x, event.y)
                } else {
                    const gx = this.applySnap(event.x)
                    const gy = this.applySnap(event.y)

                    d.fx = gx
                    d.fy = gy
                    d.x = gx
                    d.y = gy
                }
                this.graphInteraction.dragging(event.sourceEvent, event.subject)
                
                if (!this.engineRunning || !this.isEnabled()) {
                    const subjects = this.graphInteraction.hasActiveMultiselection() ? this.dragSelection.map(d => d.node) : [d]
                    this.graph.nextTickFor(subjects) // force node updates since simulation won't do on next tick
                }
            })
            .on('end.draggedelement', (event, d) => {
                this.coolAfterDrag(event.active)
                if (!this.options.freezeNodesOnDrag) {
                    if (this.graphInteraction.hasActiveMultiselection()) {
                        this.dragSelection.forEach(({ node }) => node.unfreeze())
                        this.dragSelection = []
                    } else {
                        d.unfreeze()
                    }
                }
                this.graphInteraction.dragended(event.sourceEvent, event.subject)
            })
    }

    /**
     * Drag a set of nodes together from a handle that is none of them, as a
     * multi-selection drags: an open group's chip moves its members.
     *
     * @param members - Read when the drag starts; the first one is the drag's subject.
     * @private
     */
    public createMembersDragBehavior<E extends Element>(members: () => Node[]) {
        let anchor: Node | undefined
        return d3Drag<E, unknown>()
            .filter((event: MouseEvent) => !event.button && !this.graph.editing.connectManager.isActiveAndNotIdle())
            .subject(() => {
                anchor = members()[0]
                return { x: anchor?.x ?? 0, y: anchor?.y ?? 0 }
            })
            .on('start', (event) => {
                this.dragSelection = members().map((node) => {
                    node.freeze()
                    return { node, dx: node.x! - event.subject.x, dy: node.y! - event.subject.y }
                })
            })
            .on('drag', (event) => {
                if (!anchor) return
                this.reheatForDrag()
                this.moveDragSelection(event.x, event.y)
                this.graphInteraction.dragging(event.sourceEvent, anchor)
                if (!this.engineRunning || !this.isEnabled()) this.graph.nextTickFor(this.dragSelection.map(({ node }) => node))
            })
            .on('end', (event) => {
                this.coolAfterDrag(event.active)
                if (!this.options.freezeNodesOnDrag) this.dragSelection.forEach(({ node }) => node.unfreeze())
                this.dragSelection = []
                if (anchor) this.graphInteraction.dragended(event.sourceEvent, anchor)
                anchor = undefined
            })
    }

    /** Warm the simulation for the first move of a drag. */
    private reheatForDrag(): void {
        if (this.dragInProgress || !this.isEnabled()) return
        this.dragInProgress = true
        this.restart()
        this.simulation
            .alphaTarget(0.3)
            .restart()
    }

    /** Let the simulation settle once the last drag ends. */
    private coolAfterDrag(active: number): void {
        if (active || !this.dragInProgress) return
        this.dragInProgress = false
        this.restart()
        this.simulation
            .alphaTarget(this.options.d3AlphaTarget)
            .restart()
    }

    /** Move every node of the drag selection, keeping its offset from the pointer's node. */
    private moveDragSelection(x: number, y: number): void {
        this.dragSelection.forEach(({ node, dx, dy }) => {
            const nx = this.applySnap(x + dx)
            const ny = this.applySnap(y + dy)

            node.fx = nx
            node.fy = ny
            node.x = nx
            node.y = ny
        })
    }

    public isDragging(): boolean {
        return this.dragInProgress
    }

    public toggleGridSnapping() {
        this.options.gridSnappingEnabled = !this.options.gridSnappingEnabled
    }

    public toggleFreezeNodesOnDrag() {
        this.options.freezeNodesOnDrag = !this.options.freezeNodesOnDrag
    }

    public isFreezeNodesOnDrag(): boolean {
        return this.options.freezeNodesOnDrag
    }

    public isGridSnappingEnabled(): boolean {
        return this.options.gridSnappingEnabled
    }

    public toggleFitViewOnExpandCollapse() {
        this.options.fitViewOnExpandCollapse = !this.options.fitViewOnExpandCollapse
    }

    public isFitViewOnExpandCollapse(): boolean {
        return this.options.fitViewOnExpandCollapse
    }

    private applySnap(value: number): number {
        if (!this.options.gridSnappingEnabled) return value

        return Math.round(value / this.options.gridSize) * this.options.gridSize
    }

    /**
     * Snap a graph-space coordinate to the grid when grid-snapping is enabled
     * (a no-op otherwise). Public so non-simulation draggables (e.g. notes) can
     * snap on the same grid as nodes.
     */
    public snapToGrid(value: number): number {
        return this.applySnap(value)
    }

    public getForceSimulation(): typeof this.simulationForces {
        return this.simulationForces
    }

    public getSimulation(): typeof this.simulation {
        return this.simulation
    }

    /**
     * Allows to change the layout of the graph
     * 
     * @example
     * ```ts
     * changeLayout('tree', {
     *     layout: {
     *          horizontal: false,
     *          rootIdAlgorithmFinder: 'FirstZeroInDegree'
     *     }
     * })
     * ```
     */
    public async changeLayout(type: LayoutType, simulationOptions: DeepPartial<SimulationOptions> = {}) {
        if (this.layout) {
            this.layout?.unregisterLayout()
            this.layout = undefined
        }

        simulationOptions = simulationOptions ?? {}
        simulationOptions.layout = simulationOptions.layout ?? {}
        simulationOptions.layout.type = type

        if (type === 'force') {
            // Re-init the node-dependent forces so d3 re-reads radii after the tree
            // layout let go of them; auto (if on) re-tunes on the update() below.
            Simulation.initSimulationForceCharge(this.simulationForces.charge, this.options)
            Simulation.initSimulationForceCollide(this.simulationForces.collide, this.options)
        } else if (type === 'tree') {
            this.layout = new TreeLayout(this.graph, this.simulation, this.simulationForces, simulationOptions.layout as TreeLayoutOptions)
        } else if (type === 'structured') {
            this.layout = this.createStructuredLayout(simulationOptions.layout as Partial<StructuredLayoutOptions>)
        }
        this.options.layout.type = type
        this.update()
        this.pause()
        await this.runSimulationWorkerRouter(simulationOptions as SimulationOptions)
        if (this.options.enabled) {
            this.restart()
            await this.waitForSimulationStop()
        } else {
            // Nothing ticks with physics off: waiting for a stop would wait forever, and
            // the new places have to be drawn here.
            this.graph.nextTick()
        }
        this.graph.renderer.fitAndCenterWhenSettled()
    }
}
