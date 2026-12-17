/**
 * Deterministic graph fixtures for visual regression tests.
 *
 * Every node carries an explicit, fixed `(x, y)` position (and matching `fx/fy`
 * so it stays pinned even if a simulation is ever switched on) plus a stable
 * `domID` equal to its id — that makes the rendered element selectable as
 * `#node-<id>` and guarantees the layout is identical on every run.
 *
 * Each fixture is a *builder* (a function), not a shared object: nodes/edges are
 * stateful and get mutated by the graph, so a fresh set must be produced per load.
 */
import { Node, Edge } from '../../../src/index'
import type {
    NodeStyle,
    EdgeStyle,
    LabelStyle,
    EdgeFullStyle,
} from '../../../src/interfaces/RendererOptions'
import { chromeSvgIcon, CSS_BEACON, OFF_ORIGIN_RELATIVE, xssPayload, xssSvgIcon } from '../xssPayloads'

/** A plain, structured-cloneable bag — what a fixture can carry across `page.evaluate`. */
type PlainObject = Record<string, unknown>

/** Note option objects are passed raw; the graph normalises them into `Note`s. */
export interface RawNote {
    id: string
    x: number
    y: number
    width?: number
    height?: number
    content?: string
    color?: string
    surface?: 'jewel' | 'terminal'
    attachedElement?: { type: 'node' | 'edge'; id: string }
}

export interface BuiltFixture {
    nodes: Node[]
    edges: Edge[]
    notes: RawNote[]
}

/** Two leaves of every hub in {@link fixtures.simplifyHubs}: the members of a host's group. */
export const HUB_PICKS = [0, 1, 2, 3].flatMap((h) => [`leaf-${h}-0`, `leaf-${h}-1`])

/** Create a node with a fixed position and a stable, predictable domID. */
function mkNode(id: string, x: number, y: number, data: Record<string, unknown> = {}): Node {
    const node = new Node(id, { label: id.toUpperCase(), ...data }, {}, id)
    node.x = x
    node.y = y
    node.fx = x
    node.fy = y
    return node
}

/**
 * Create a pinned parent (cluster) node from a set of `children` (themselves
 * leaves or nested clusters). Passing the children to the constructor flags the
 * node `isParent`; {@link markCluster} then completes the wiring for deeper levels.
 */
function mkCluster(
    id: string,
    x: number,
    y: number,
    children: Node[],
    data: Record<string, unknown> = {},
    style: Partial<NodeStyle> = {}
): Node {
    const node = new Node(id, { label: id.toUpperCase(), ...data }, style, id, children)
    node.x = x
    node.y = y
    node.fx = x
    node.fy = y
    return node
}

/**
 * Recursively mark every descendant of a cluster as a hidden child.
 *
 * The graph's normaliser only marks the *first* level of children when handed
 * `Node` instances (the form these fixtures use) — deeper descendants are left
 * unmarked, which breaks nested clusters. `_setData` still adds every descendant
 * to the node map, so once they're marked here the whole hierarchy behaves.
 */
function markCluster(parent: Node, depth = 1): void {
    parent.children.forEach((child) => {
        child.markAsChild(parent, depth)
        child.hide()
        markCluster(child, depth + 1)
    })
}

/**
 * An edge carrying the `kind` an edge layer keys on, plus the two dimensions the
 * non-layer facet types need: a `relation` string for a `regex` facet and a
 * fractional `weight` for a `numberRange` one (fractional so it can't be mistaken
 * for the integer bucket the *node* field discovery reserves).
 */
function kindEdge(id: string, from: Node, to: Node, kind: string, weight = 1.5): Edge {
    return new Edge(id, from, to, { kind, relation: `${kind}:${id}`, weight })
}

/** Create a node with a fixed position, baked-in style, and a stable id-equals-domID. */
function mkStyledNode(
    id: string,
    x: number,
    y: number,
    style: Partial<NodeStyle> = {},
    data: Record<string, unknown> = {}
): Node {
    const node = new Node(id, { label: id.toUpperCase(), ...data }, style, id)
    node.x = x
    node.y = y
    node.fx = x
    node.fy = y
    return node
}

/** Create an edge with optional partial edge/label styling (merged with renderer defaults). */
function mkEdge(
    id: string,
    from: Node,
    to: Node,
    data: Record<string, unknown> = {},
    edgeStyle: Partial<EdgeStyle> = {},
    labelStyle: Partial<LabelStyle> = {}
): Edge {
    // The renderer fills missing fields from the defaults, so partial sub-styles are fine.
    const style = { edge: edgeStyle, label: labelStyle } as Partial<EdgeFullStyle>
    return new Edge(id, from, to, data, style)
}

/** SVG path `d` for a regular star centred on the origin — used as a custom node shape. */
function starPath(outerRadius: number, innerRadius: number, points = 5): string {
    const step = Math.PI / points
    let d = ''
    for (let i = 0; i < points * 2; i++) {
        const r = i % 2 === 0 ? outerRadius : innerRadius
        const angle = -Math.PI / 2 + i * step
        const x = (Math.cos(angle) * r).toFixed(2)
        const y = (Math.sin(angle) * r).toFixed(2)
        d += `${i === 0 ? 'M' : 'L'}${x},${y}`
    }
    return `${d}Z`
}

/** A small, self-contained data-URI image (green check badge) for the `imagePath` icon test. */
function checkBadgeDataUri(): string {
    const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24">' +
        '<rect width="24" height="24" rx="5" fill="#16a34a"/>' +
        '<path d="M6 12.5l4 4 8-8.5" stroke="#fff" stroke-width="3" fill="none" ' +
        'stroke-linecap="round" stroke-linejoin="round"/></svg>'
    return `data:image/svg+xml;base64,${btoa(svg)}`
}

/**
 * A self-contained 2:1 **landscape** data-URI image for the picture-node preview test.
 * The landscape aspect is the point: on the canvas a `cover` node crops it to a square,
 * while the hover preview / lightbox must show the whole picture (aspect preserved).
 */
function landscapeImageDataUri(): string {
    const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160">' +
        '<rect width="320" height="160" fill="#1e3a8a"/>' +
        '<rect width="160" height="160" fill="#f97316"/>' +
        '<circle cx="240" cy="80" r="45" fill="#fde047"/></svg>'
    return `data:image/svg+xml;base64,${btoa(svg)}`
}

/** A `cover` picture node (`shot`) flanked by two plain nodes, used by the image-preview tests. */
function imageScene(imagePath: string, name: string): BuiltFixture {
    const shot = mkStyledNode(
        'shot',
        0,
        0,
        { shape: 'square', size: 36, imagePath, imageFit: 'cover', strokeColor: '#94a3b8', strokeWidth: 2 },
        { name }
    )
    const left = mkNode('left', -220, 0)
    const right = mkNode('right', 220, 0)
    return { nodes: [shot, left, right], edges: [new Edge('left-shot', left, shot), new Edge('shot-right', shot, right)], notes: [] }
}

/** Pentagon of 5 nodes around a central hub — centred on the origin. */
const BASIC_POSITIONS: Record<string, [number, number]> = {
    a: [0, -130],
    b: [150, -40],
    c: [95, 130],
    d: [-95, 130],
    e: [-150, -40],
    hub: [0, 25],
}

function basicNodes(): Record<string, Node> {
    const entries = Object.entries(BASIC_POSITIONS).map(
        ([id, [x, y]]) => [id, mkNode(id, x, y)] as const
    )
    return Object.fromEntries(entries)
}

/**
 * The shape of a graph the `Auto` physics preset has to cope with.
 *
 * Unlike every other fixture here, auto fixtures are *not* pinned: the whole point
 * is to let the simulation place the nodes and then measure where they ended up.
 * What is pinned instead is the input — node count, radius and topology — so a run
 * is reproducible even though the positions are not hand-written.
 */
export interface AutoFixtureSpec {
    /** Total nodes, isolated ones included. */
    nodes: number
    /** Circle radius every node gets, in px. */
    radius: number
    /** How many connected components the linked nodes form. @default 1 */
    components?: number
    /** How many nodes are left with no edges at all. @default 0 */
    isolated?: number
    /** Node-id prefix, so a second batch can be added without colliding. @default 'n' */
    prefix?: string
    /**
     * Build hub-and-spoke clusters instead of a random tree: `clusters` stars, each a
     * hub with its share of the nodes as satellites, hubs chained to each other.
     *
     * This is the shape real data tends to have — and the shape that exposes whether a
     * layout keeps its structure, because a star either opens into a legible flower or
     * packs into an anonymous blob. A random tree has no clusters to lose, so it cannot
     * tell the two apart.
     */
    clusters?: number
}

/**
 * Build an auto fixture: `nodes` circles of the given `radius`, seeded in a tight
 * spiral at the origin so every run starts from the same clump — which is the
 * complaint auto answers ("too concentrated"), and makes "did it spread?" a real
 * question rather than an artefact of where the nodes happened to start.
 */
export function buildAutoFixture(spec: AutoFixtureSpec): BuiltFixture {
    const { nodes: count, radius, components = 1, isolated = 0, prefix = 'n' } = spec
    const linkedCount = Math.max(0, count - isolated)

    const nodes: Node[] = []
    for (let i = 0; i < count; i++) {
        // Deterministic seed spiral — a golden-angle placement inside a 60px disc.
        const angle = i * 2.399963
        const distance = 6 * Math.sqrt(i)
        const id = `${prefix}${i}`
        const node = new Node(id, { label: id.toUpperCase() }, { size: radius }, id)
        node.x = Math.cos(angle) * distance
        node.y = Math.sin(angle) * distance
        // The renderer re-measures this after its first frame; seeding it means the
        // opening tune already sees the real size instead of the default r=10.
        node.setCircleRadius(radius)
        nodes.push(node)
    }

    const edges: Edge[] = []

    // Hub-and-spoke: every `stride`-th node is a hub, the rest are its satellites, and
    // the hubs are chained together.
    if (spec.clusters && spec.clusters > 0) {
        const stride = Math.max(2, Math.floor(linkedCount / spec.clusters))
        const hubs: Node[] = []
        for (let i = 0; i < linkedCount; i++) {
            if (i % stride === 0) {
                const hub = nodes[i]
                if (hubs.length) edges.push(new Edge(`${prefix}h${i}`, hubs[hubs.length - 1], hub))
                hubs.push(hub)
                continue
            }
            edges.push(new Edge(`${prefix}e${i}`, hubs[hubs.length - 1], nodes[i]))
        }
        return { nodes, edges, notes: [] }
    }

    // Otherwise a random recursive tree: node `i` attaches to an earlier node picked by
    // a seeded LCG. Deterministic, but branching — a plain path would be a 60-node
    // string 4000px long whatever the physics did, which says nothing about the tuner.
    const perComponent = Math.ceil(linkedCount / Math.max(1, components))
    let seed = 12345
    const nextRandom = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
    for (let i = 0; i < linkedCount; i++) {
        const offsetInComponent = i % perComponent
        if (offsetInComponent === 0) continue // first node of a component starts a new tree
        const parent = i - offsetInComponent + Math.floor(nextRandom() * offsetInComponent)
        edges.push(new Edge(`${prefix}e${i}`, nodes[parent], nodes[i]))
    }

    return { nodes, edges, notes: [] }
}

export const fixtures = {
    /** No node, no edge, no note: the empty canvas. */
    empty(): BuiltFixture {
        return { nodes: [], edges: [], notes: [] }
    },

    /** A small directed graph: pentagon + hub, with a couple of labelled edges. */
    basic(): BuiltFixture {
        const n = basicNodes()
        const edges = [
            new Edge('a-b', n.a, n.b, { label: 'links' }),
            new Edge('b-c', n.b, n.c),
            new Edge('c-d', n.c, n.d),
            new Edge('d-e', n.d, n.e),
            new Edge('e-a', n.e, n.a),
            new Edge('hub-a', n.hub, n.a),
            new Edge('hub-c', n.hub, n.c),
        ]
        return { nodes: Object.values(n), edges, notes: [] }
    },

    /** Two well-separated nodes — ideal for driving edge-creation interactions. */
    pair(): BuiltFixture {
        const a = mkNode('a', -160, 0, { label: 'Source' })
        const b = mkNode('b', 160, 0, { label: 'Target' })
        return { nodes: [a, b], edges: [], notes: [] }
    },

    /**
     * A single rich node for the single-selection PROPERTIES panel: a long id,
     * a plain string `label`/`text`, a nested `style` **object** (rendered as a
     * JSON block) and a `url` (rendered as a link) — one value per renderer.
     */
    nodePanel(): BuiltFixture {
        const domain = mkNode(
            'domain::torsiqlecptj74i5rksxunffxb3it5pitd5lbyemvadmzrxeih7vjuad.onion',
            0,
            0,
            {
                label: 'torsiqlecptj74i5rksxunffxb3it5pitd5lbyemvadmzrxeih7vjuad.onion',
                text: 'torsiqlecptj74i5rksxunffxb3it5pitd5lbyemvadmzrxeih7vjuad.onion',
                style: {
                    color: '#3DA760',
                    icon_class: 'fas',
                    node_color: '#3DA760',
                    node_radius: 5,
                    radius: 5,
                    stroke: '#ffffff',
                    stroke_width: 1.5,
                },
                url: '/crawlers/showDomain?domain=torsiqlecptj74i5rksxunffxb3it5pitd5lbyemvadmzrxeih7vjuad.onion',
            }
        )
        const eve = mkNode('Eve', 180, -60, { label: 'Eve' })
        const frank = mkNode('Frank', 180, 60, { label: 'Frank' })
        const diana = mkNode('Diana', 0, 170, { label: 'Diana' })
        const edges = [
            new Edge('d-eve', domain, eve),
            new Edge('d-frank', domain, frank),
            new Edge('d-diana', domain, diana),
        ]
        return { nodes: [domain, eve, frank, diana], edges, notes: [] }
    },

    /**
     * Nodes whose titles exercise the header's long-title handling:
     *  - `short`  fits at the full 16px,
     *  - `mid`    auto-fits by shrinking the font,
     *  - `onion`  a long identifier (no spaces),
     *  - `hugeId` an identifier too long to fit → monospace middle-ellipsis + copy,
     *  - `prose`  a sentence too long to fit → clean two-line clamp.
     */
    longTitles(): BuiltFixture {
        const short = mkNode('short', -200, 0, { label: 'Web Frontend' })
        const mid = mkNode('mid', 0, -140, { label: 'Administration Console Dashboard — Service Instance 04' })
        const onion = mkNode('onion', 0, 0, { label: 'torsiqlecptj74i5rksxunffxb3it5pitd5lbyemvadmzrxeih7vjuad.onion' })
        const hugeId = mkNode('hugeId', 0, 140, { label: 'a3f9c1e8b7d64f20'.repeat(8) })
        const prose = mkNode('prose', 200, 0, {
            label: 'This is an unusually long human-readable node title that runs well past what the header can show in two lines even at the smallest font size',
        })
        return { nodes: [short, mid, onion, hugeId, prose], edges: [], notes: [] }
    },

    /** The basic graph plus a free-floating Markdown note. */
    withNote(): BuiltFixture {
        const base = fixtures.basic()
        base.notes = [
            {
                id: 'note1',
                x: 210,
                y: -150,
                width: 220,
                height: 130,
                content: '# Release notes\n\nSupports **bold**, _italic_ and `code`.',
            },
        ]
        return base
    },

    /** The basic graph plus a note linked to node `c`. */
    withLinkedNote(): BuiltFixture {
        const base = fixtures.basic()
        base.notes = [
            {
                id: 'linked',
                x: 230,
                y: 120,
                width: 200,
                height: 110,
                content: 'Annotation attached to node C.',
                attachedElement: { type: 'node', id: 'c' },
            },
        ]
        return base
    },

    // ── Area 1 (styling) fixtures — focused, side-by-side scenes ───────────────
    // Each isolates one styling concern so its baseline only moves when that
    // concern regresses. Together they fulfil the P0.1 "styled" prerequisite.

    /** One node per shape: circle / square / triangle / hexagon / custom path (star). */
    nodeShapes(): BuiltFixture {
        const fill = '#4363d8'
        const nodes = [
            mkStyledNode('circle', -240, 0, { shape: 'circle', size: 22, color: fill }),
            mkStyledNode('square', -120, 0, { shape: 'square', size: 20, color: fill }),
            mkStyledNode('triangle', 0, 0, { shape: 'triangle', size: 22, color: fill }),
            mkStyledNode('hexagon', 120, 0, { shape: 'hexagon', size: 22, color: fill }),
            mkStyledNode('custom', 240, 0, { shape: { d: starPath(24, 10) }, size: 24, color: fill }),
        ]
        return { nodes, edges: [], notes: [] }
    },

    /** Nodes varying in size, fill colour, stroke colour and stroke width. */
    nodeStyles(): BuiltFixture {
        const nodes = [
            mkStyledNode('small', -210, 0, { size: 10, color: '#e6194B', strokeColor: '#ffffff', strokeWidth: 2 }),
            mkStyledNode('medium', -70, 0, { size: 20, color: '#3cb44b', strokeColor: '#1b3a1f', strokeWidth: 4 }),
            mkStyledNode('large', 90, 0, { size: 30, color: '#4363d8', strokeColor: '#ffe119', strokeWidth: 6 }),
            mkStyledNode('thin', 250, 0, { size: 18, color: '#f58231', strokeColor: '#911eb4', strokeWidth: 3 }),
        ]
        return { nodes, edges: [], notes: [] }
    },

    /**
     * One node each for the four icon mechanisms: `iconUnicode`, `iconClass`,
     * `svgIcon` and `imagePath` (embedded data-URI). `iconClass` resolves its glyph
     * from the consumer's icon-library CSS (the `--fa` custom property) — Pivotick
     * ships no icon font, so the spec injects a tiny stand-in stylesheet.
     */
    nodeIcons(): BuiltFixture {
        const base: Partial<NodeStyle> = { size: 22, color: '#334155' }
        // A distinct glyph per mechanism (heart / star / triangle / check) so the
        // baseline would catch a regression that swapped one mechanism for another.
        const svgIcon =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
            '<path fill="#fff" d="M8 5v14l11-7z"/></svg>'
        const nodes = [
            mkStyledNode('unicode', -210, 0, { ...base, iconUnicode: '♥' }),
            mkStyledNode('iconclass', -70, 0, { ...base, iconClass: 'test-glyph' }),
            mkStyledNode('svgicon', 90, 0, { ...base, svgIcon }),
            mkStyledNode('image', 230, 0, { ...base, imagePath: checkBadgeDataUri() }),
        ]
        return { nodes, edges: [], notes: [] }
    },

    /**
     * The same glyph centred two ways: by Pivotick through `iconUnicode`, and by the caller
     * as a `<text dominant-baseline="central">` inside an `svgIcon`. The svgIcon viewport
     * spans 1.4 × size and an iconUnicode glyph is 1.2 × size, so a 28-unit viewBox with a
     * 24-unit font draws both at the same size.
     */
    svgIconTextGlyph(): BuiltFixture {
        const base: Partial<NodeStyle> = { size: 30, color: '#334155' }
        const svgIcon =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28">' +
            '<text x="14" y="14" text-anchor="middle" dominant-baseline="central" ' +
            'font-size="24" fill="#fff">♥</text></svg>'
        const nodes = [
            mkStyledNode('unicode', -80, 0, { ...base, iconUnicode: '♥' }),
            mkStyledNode('svgtext', 80, 0, { ...base, svgIcon }),
        ]
        return { nodes, edges: [], notes: [] }
    },

    /**
     * A picture node (`shot`) flanked by two plain nodes. `imageFit: 'cover'` keeps the
     * node compact on the canvas (the 2:1 landscape is cropped to the square); the siblings
     * keep the fit zoom sane so the node stays small on screen. Drives the hover preview,
     * the large in-tooltip picture and the full-resolution lightbox.
     */
    imageNode(): BuiltFixture {
        return imageScene(landscapeImageDataUri(), 'Screenshot capture')
    },

    /**
     * Same scene, with the picture served by the dev server rather than inlined — what an
     * export has to fetch and embed for the file to stand alone.
     */
    imageNodeServed(): BuiltFixture {
        return imageScene('/pivotick.svg', 'Served picture')
    },

    /**
     * Same scene, but the picture's source is a URL that 404s — drives the graceful
     * "image unavailable" fallback in the preview, tooltip and lightbox.
     */
    imageNodeBroken(): BuiltFixture {
        return imageScene('/__pivotick_missing_image__.png', 'Missing screenshot')
    },

    /**
     * Node labels (rendered from the `text` style). Covers a long centred label
     * (truncation/ellipsis), an above-node label (gets a background box via the
     * vertical shift), an east label (horizontal shift), and a rotated label.
     */
    nodeLabels(): BuiltFixture {
        const color = '#0f766e'
        const nodes = [
            mkStyledNode('truncated', -180, -90, { size: 16, color, text: 'Supercalifragilistic node label' }),
            mkStyledNode('above', 150, -90, { size: 16, color, text: 'North', textVerticalShift: 1 }),
            mkStyledNode('right', -180, 90, { size: 16, color, text: 'East', textHorizontalShift: 1 }),
            mkStyledNode('rotated', 150, 90, { size: 16, color, text: 'Tilted', textVerticalShift: 1, textRotateDegree: 45 }),
        ]
        return { nodes, edges: [], notes: [] }
    },

    /**
     * Labels at three sizes, for the zoom the library stops drawing them at.
     *
     * A node's label is derived from the node (`max(12, size x 0.45)`), so the big node's is
     * 18 units and the small node's the floor of 12 — the same 12 the edge label is drawn at.
     * The two therefore cross `render.minLabelFontSize` at different zooms, and hold
     * independently of one another on the way down.
     */
    labelSizes(): BuiltFixture {
        const color = '#0f766e'
        const big = mkStyledNode('big', -200, 0, { size: 40, color, text: 'Big', textVerticalShift: 1 })
        const small = mkStyledNode('small', 200, 0, { size: 10, color, text: 'Small', textVerticalShift: 1 })
        const plain = mkStyledNode('plain', 0, 150, { size: 10, color })
        return {
            nodes: [big, small, plain],
            edges: [
                mkEdge('big-small', big, small, { label: 'named' }),
                mkEdge('small-plain', small, plain),
            ],
            notes: [],
        }
    },

    /**
     * `textTruncate: false` — the same over-long label drawn in full, inside the node
     * and floated above it, with the truncating default on top for contrast. The edge
     * label is there to show edges never truncated in the first place.
     */
    nodeLabelsFull(): BuiltFixture {
        const color = '#0f766e'
        const long = 'Supercalifragilistic node label'
        const truncated = mkStyledNode('truncated', -170, -110, { size: 16, color, text: long })
        const inside = mkStyledNode('full-inside', -170, 0, { size: 16, color, text: long, textTruncate: false })
        const outside = mkStyledNode('full-outside', -170, 110, {
            size: 16, color, text: long, textTruncate: false, textVerticalShift: 1,
        })
        const edgeEnd = mkStyledNode('edge-end', 170, 110, { size: 16, color })
        const edge = mkEdge('outside-end', outside, edgeEnd, { label: 'edge labels are never truncated' })
        return { nodes: [truncated, inside, outside, edgeEnd], edges: [edge], notes: [] }
    },

    /**
     * `textMaxWidth` — labels capped at a width the consumer picks, floated and inside the
     * node, next to one it's ignored on (`textTruncate: false`), a surrogate-pair label, and
     * a function-valued cap read from each node's data.
     */
    nodeLabelsMaxWidth(): BuiltFixture {
        const color = '#7c3aed'
        const ip = '185.130.44.131'
        const blob = Array.from({ length: 50 }, (_, i) => `chunk${String(i).padStart(4, '0')}`).join('')
        const floated = { size: 16, color, textVerticalShift: -1.4, textMaxWidth: 160 }
        const byData = { size: 16, color, textVerticalShift: -1.4, text: blob, textMaxWidth: (n: Node) => n.getData()?.cap as number }
        const nodes = [
            mkStyledNode('cap-ip', -170, -120, { ...floated, text: ip }),
            mkStyledNode('default-ip', -170, -40, { size: 16, color, textVerticalShift: -1.4, text: ip }),
            mkStyledNode('cap-blob', -170, 40, { ...floated, text: blob }),
            mkStyledNode('cap-inside', -170, 120, { size: 16, color, text: blob, textMaxWidth: 160 }),
            mkStyledNode('cap-ignored', 170, -120, {
                size: 16, color, textVerticalShift: -1.4, text: 'Supercalifragilistic', textTruncate: false, textMaxWidth: 40,
            }),
            mkStyledNode('cap-emoji', 170, -40, { ...floated, text: '🦊🐙🦉🐝🦀🐢🦔🐳🦩🐞🦜🐌🦎🐬🦘🐧', textMaxWidth: 60 }),
            mkStyledNode('cap-fn-wide', 170, 40, byData, { cap: 200 }),
            mkStyledNode('cap-fn-narrow', 170, 120, byData, { cap: 60 }),
        ]
        return { nodes, edges: [], notes: [] }
    },

    /**
     * `textFontSize` — an 80-unit node and a 16-unit one labelled at the same declared 12,
     * beside an 80-unit node left on the derived `max(12, size x 0.45)` (36 units).
     */
    nodeLabelsFontSize(): BuiltFixture {
        const color = '#b45309'
        const below = { color, textVerticalShift: -1 }
        const nodes = [
            mkStyledNode('big-declared', -250, -40, { ...below, size: 80, text: 'Screenshot.png', textFontSize: 12 }),
            mkStyledNode('small-declared', 0, -40, { ...below, size: 16, text: 'Attribute', textFontSize: 12 }),
            mkStyledNode('big-derived', 250, -40, { ...below, size: 80, text: 'Screenshot.png' }),
        ]
        return { nodes, edges: [], notes: [] }
    },

    /**
     * `textFontSize` values that aren't a size, next to a function that names one for some
     * nodes only. Every node is 40 units, so a label left on the derived size is 18.
     */
    nodeLabelsFontSizeValues(): BuiltFixture {
        const color = '#b45309'
        const fromData = (n: Node) => n.getData()?.font as number
        const nodes = [
            mkStyledNode('zero', -240, -60, { color, size: 40, text: 'Zero', textFontSize: 0 }),
            mkStyledNode('negative', 0, -60, { color, size: 40, text: 'Negative', textFontSize: -4 }),
            mkStyledNode('nan', 240, -60, { color, size: 40, text: 'NaN', textFontSize: NaN }),
            mkStyledNode('fn-named', -120, 80, { color, size: 40, text: 'Named', textFontSize: fromData }, { font: 12 }),
            mkStyledNode('fn-unnamed', 120, 80, { color, size: 40, text: 'Unnamed', textFontSize: fromData }),
        ]
        return { nodes, edges: [], notes: [] }
    },

    /** Straight, curved, and a reciprocal pair that curves apart under `bidirectional`. */
    edgeCurves(): BuiltFixture {
        const mk = (id: string, x: number, y: number) => mkStyledNode(id, x, y, { size: 14, color: '#64748b' })
        const a = mk('a', -170, -110), b = mk('b', 170, -110)
        const c = mk('c', -170, 0), d = mk('d', 170, 0)
        const e = mk('e', -170, 110), f = mk('f', 170, 110)
        const edges = [
            mkEdge('a-b', a, b, { label: 'straight' }, { curveStyle: 'straight' }),
            mkEdge('c-d', c, d, { label: 'curved' }, { curveStyle: 'curved' }),
            mkEdge('e-f', e, f, {}, { curveStyle: 'bidirectional' }),
            mkEdge('f-e', f, e, {}, { curveStyle: 'bidirectional' }),
        ]
        return { nodes: [a, b, c, d, e, f], edges, notes: [] }
    },

    /** A single node with a self-loop edge (`from === to`) and an offset label. */
    selfLoop(): BuiltFixture {
        const node = mkStyledNode('loop', 0, 0, { size: 18, color: '#be123c' })
        const edge = mkEdge('loop-self', node, node, { label: 'self' })
        return { nodes: [node], edges: [edge], notes: [] }
    },

    /** Four stacked edges, one per end-marker: arrow / circle / diamond / bigcircle. */
    edgeMarkers(): BuiltFixture {
        const rows: Array<[string, string]> = [
            ['arrow', 'arrow'],
            ['circle', 'circle'],
            ['diamond', 'diamond'],
            ['big', 'bigcircle'],
        ]
        const nodes: Node[] = []
        const edges: Edge[] = []
        rows.forEach(([key, marker], i) => {
            const y = (i - 1.5) * 70
            const from = mkStyledNode(`${key}-from`, -150, y, { size: 12, color: '#475569' })
            const to = mkStyledNode(`${key}-to`, 150, y, { size: 12, color: '#475569' })
            nodes.push(from, to)
            edges.push(mkEdge(`${key}-edge`, from, to, { label: marker }, { markerEnd: marker, curveStyle: 'straight' }))
        })
        return { nodes, edges, notes: [] }
    },

    /** A dashed edge. `animateDash:false` keeps it a static frame (no moving dash). */
    edgeDashed(): BuiltFixture {
        const a = mkStyledNode('a', -150, 0, { size: 14, color: '#7c3aed' })
        const b = mkStyledNode('b', 150, 0, { size: 14, color: '#7c3aed' })
        const edge = mkEdge('a-b', a, b, { label: 'dashed' }, { dashed: true, animateDash: false, curveStyle: 'straight' })
        return { nodes: [a, b], edges: [edge], notes: [] }
    },

    // ── Area 3 (layouts) fixtures ──────────────────────────────────────────────

    /**
     * A small **acyclic directed** graph with an obvious root — drives the layout
     * specs (force / tree-vertical / tree-horizontal / tree-radial) and the
     * position assertions. Edges point parent→child so the default root finder
     * (`MaxReachability`) resolves to `root`; tree layouts disable on cyclic
     * graphs, so this must stay a DAG. The seed positions double as a clean,
     * deterministic arrangement for the *pinned* force-layout baseline.
     *
     *            root
     *          /  |  \
     *         a   b   c
     *        / \     / \
     *       d   e   f   g
     */
    tree(): BuiltFixture {
        const pos: Record<string, [number, number]> = {
            root: [0, -120],
            a: [-170, -30],
            b: [-20, 20],
            c: [180, -50],
            d: [-260, 120],
            e: [-90, 170],
            f: [110, 150],
            g: [250, 90],
        }
        const n = Object.fromEntries(
            Object.entries(pos).map(([id, [x, y]]) => [id, mkNode(id, x, y)])
        ) as Record<string, Node>
        const edges = [
            new Edge('root-a', n.root, n.a),
            new Edge('root-b', n.root, n.b),
            new Edge('root-c', n.root, n.c),
            new Edge('a-d', n.a, n.d),
            new Edge('a-e', n.a, n.e),
            new Edge('c-f', n.c, n.f),
            new Edge('c-g', n.c, n.g),
        ]
        return { nodes: Object.values(n), edges, notes: [] }
    },

    /**
     * The mirror of {@link fixtures.tree}: the same three tiers, with every arrow
     * pointing the other way. Twelve leaves each point at one of four hubs, and the
     * hubs point at a single sink — so **every leaf is a source** and no node reaches
     * the graph by following the arrows, which is the shape of provenance data (one
     * real example is 259 messages pointing at 41 chats).
     *
     * A directed spanning walk cannot lay this out: it leaves all twelve leaves as
     * roots of their own and drops most edges out of the hierarchy. Drives the
     * direction-blind fallback in `TreeLayout.buildLevelsStatic`.
     *
     *       l0 l1 l2  l3 l4 l5  l6 l7 l8  l9 l10 l11
     *         \ | /     \ | /     \ | /     \  |  /
     *          h0         h1        h2         h3
     *            \         \        /         /
     *                        sink
     */
    converging(): BuiltFixture {
        const sink = mkNode('sink', 0, 200)
        const hubs = [0, 1, 2, 3].map(i => mkNode(`h${i}`, -240 + i * 160, 60))
        const leaves = hubs.flatMap((_, h) =>
            [0, 1, 2].map(l => mkNode(`l${h * 3 + l}`, -300 + h * 160 + l * 50, -100))
        )
        const edges = [
            ...leaves.map((leaf, i) => new Edge(`leaf-${i}`, leaf, hubs[Math.floor(i / 3)])),
            ...hubs.map((hub, i) => new Edge(`hub-${i}`, hub, sink)),
        ]
        return { nodes: [sink, ...hubs, ...leaves], edges, notes: [] }
    },

    /**
     * Two separate trees, the second of which declares where it starts.
     *
     *      a                          <- row 0
     *     / \
     *   a1   a2        b              <- b declares `level: 2`
     *                 / \
     *               b1   b2
     *
     * With `layout.depthKey: 'level'` the two roots sit on different rows; without it
     * they share one, which is what a forest could only ever do before. Same fixture
     * either way, so one graph covers both halves of the behaviour.
     */
    declaredForest(): BuiltFixture {
        const a = mkNode('a', -200, -100)
        const a1 = mkNode('a1', -280, 40)
        const a2 = mkNode('a2', -120, 40)
        const b = mkNode('b', 200, -100, { level: 2 })
        const b1 = mkNode('b1', 120, 40)
        const b2 = mkNode('b2', 280, 40)
        const edges = [
            new Edge('a-a1', a, a1),
            new Edge('a-a2', a, a2),
            new Edge('b-b1', b, b1),
            new Edge('b-b2', b, b2),
        ]
        return { nodes: [a, a1, a2, b, b1, b2], edges, notes: [] }
    },

    /**
     * One tree carrying every rule a declared hierarchy has to arbitrate.
     *
     *   root                                  row 0
     *     |
     *    mid                                  row 1
     *    / \
     * deep  clash        free                 deep asks row 4 (gap padded)
     *                                         clash asks row 1 (clamped to 2)
     *                                         free has no edge, names `root`
     *
     * `deep` proves an empty row takes real space; `clash` proves a row that is not
     * below its parent's is clamped rather than honoured by detaching the node; `free`
     * proves a declared parent is honoured with no edge to back it, which also keeps it
     * out of the parked wedge.
     */
    declaredHierarchy(): BuiltFixture {
        const root = mkNode('root', 0, -160)
        const mid = mkNode('mid', 0, -40)
        const deep = mkNode('deep', -120, 80, { level: 4 })
        const clash = mkNode('clash', 120, 80, { level: 1 })
        const free = mkNode('free', 240, -40, { parentId: 'root' })
        const edges = [
            new Edge('root-mid', root, mid),
            new Edge('mid-deep', mid, deep),
            new Edge('mid-clash', mid, clash),
        ]
        return { nodes: [root, mid, deep, clash, free], edges, notes: [] }
    },

    /**
     * An ego network: a central node directly connected to every other node.
     * The ego-tree layout only positions the root's *direct* neighbours, so a
     * star guarantees **all** nodes get deterministic positions (a deeper tree
     * would leave non-neighbours unplaced). A couple of neighbour-to-neighbour
     * edges keep it a real graph rather than a pure star (they're ignored by the
     * ego hierarchy but still rendered).
     */
    egoNet(): BuiltFixture {
        const ego = mkNode('ego', 0, 0)
        const count = 6
        const neighbours = Array.from({ length: count }, (_, i) => {
            const angle = (i / count) * 2 * Math.PI - Math.PI / 2
            return mkNode(`n${i + 1}`, Math.round(Math.cos(angle) * 180), Math.round(Math.sin(angle) * 180))
        })
        const edges = neighbours.map((nb) => new Edge(`ego-${nb.id}`, ego, nb))
        edges.push(new Edge('n1-n2', neighbours[0], neighbours[1]))
        edges.push(new Edge('n4-n5', neighbours[3], neighbours[4]))
        return { nodes: [ego, ...neighbours], edges, notes: [] }
    },

    // ── Area 4 (clustering) fixtures ────────────────────────────────────────────

    /**
     * A cluster scene: a parent `group` holding three children — one of which
     * (`c1`) is itself a nested cluster of two leaves — plus two external nodes
     * whose edges point *into* the cluster. Drives the whole of Area 4:
     *
     *  - **collapsed** (default): `group` renders as a dashed parent circle and
     *    the external edges show up as **synthetic** edges pointing at `group`
     *    (the edges to the hidden children are themselves hidden).
     *  - **expanded** (`harness.expand('group')`): the children render inside the
     *    cluster area; `c1` shows as a collapsed sub-cluster.
     *  - **nested** (`harness.expand(['group','c1'])`): `c1` opens too, revealing
     *    its leaves inside a cluster-within-a-cluster.
     *
     * Children carry placeholder positions only — when a cluster is expanded its
     * subgraph lays children out with a (non-deterministic) force pass, so
     * `harness.expand` re-pins them into a deterministic ring instead.
     */
    clustered(): BuiltFixture {
        const c1a = mkNode('c1a', -40, 60)
        const c1b = mkNode('c1b', 40, 60)
        const c1 = mkCluster('c1', -60, 0, [c1a, c1b])
        const c2 = mkNode('c2', 60, -40)
        const c3 = mkNode('c3', 60, 50)
        const group = mkCluster('group', 0, 0, [c1, c2, c3])
        markCluster(group)

        const ext1 = mkNode('ext1', -250, 0)
        const ext2 = mkNode('ext2', 250, 20)

        // Edges into the cluster's children. While it is collapsed the canvas draws them
        // folded onto `group`.
        const intoCluster = [
            new Edge('ext1-c2', ext1, c2),
            new Edge('ext2-c1', ext2, c1),
        ]

        return { nodes: [group, ext1, ext2], edges: intoCluster, notes: [] }
    },

    /**
     * A cluster scene built for the **dock**, not the canvas: enough clusters, enough
     * depth and enough data per node that the three `UI.table.nested` modes actually
     * read differently from each other.
     *
     * Two top-level clusters (`team-a` with four leaves, `team-b` with two leaves and a
     * nested `squad` of two) plus two ordinary nodes — so the default table shows 4 rows
     * and a nested one shows 13, at three depths. Every node carries `role` and
     * `severity`, which gives the columns something to sort and narrow on: the point of
     * comparison between the modes is what a sort and a filter *mean* once rows are
     * nested, and that needs real values to show.
     */
    clusteredTable(): BuiltFixture {
        const leaf = (id: string, x: number, y: number, role: string, severity: number) =>
            mkNode(id, x, y, { role, severity })

        const a = [
            leaf('a1', -40, -40, 'api', 3),
            leaf('a2', 40, -40, 'worker', 7),
            leaf('a3', -40, 40, 'api', 1),
            leaf('a4', 40, 40, 'cache', 9),
        ]
        const teamA = mkCluster('team-a', -180, 0, a, { role: 'team', severity: 5 })
        markCluster(teamA)

        const squadLeaves = [leaf('s1', -30, 40, 'worker', 4), leaf('s2', 30, 40, 'api', 8)]
        const squad = mkCluster('squad', 0, 50, squadLeaves, { role: 'squad', severity: 6 })
        const b = [leaf('b1', -40, -40, 'cache', 2), leaf('b2', 40, -40, 'api', 6), squad]
        const teamB = mkCluster('team-b', 180, 0, b, { role: 'team', severity: 4 })
        markCluster(teamB)

        const gateway = leaf('gateway', 0, -140, 'edge', 8)
        const store = leaf('store', 0, 140, 'store', 2)

        // One edge per shape the dock has to report: between two root nodes, from a root
        // into a cluster's child, and between two clusters' children.
        const edges = [
            new Edge('gateway-store', gateway, store),
            new Edge('gateway-a2', gateway, a[1]),
            new Edge('a4-b1', a[3], b[0]),
        ]

        return { nodes: [teamA, teamB, gateway, store], edges, notes: [] }
    },

    /**
     * Two clusters (`group-a`, `group-b`) plus a `core` node that links to a child
     * of each. Used by the cluster-drag settle test — expanding `group-a` and
     * holding a drag must keep `core` anchored to the cluster.
     */
    linkedClusters(): BuiltFixture {
        const a1 = mkNode('a1', -60, -40)
        const a2 = mkNode('a2', -20, -40)
        const a3 = mkNode('a3', -40, -80)
        const groupA = mkCluster('group-a', -120, 0, [a1, a2, a3])
        markCluster(groupA)
        const b1 = mkNode('b1', 60, -40)
        const b2 = mkNode('b2', 100, -40)
        const b3 = mkNode('b3', 80, -80)
        const groupB = mkCluster('group-b', 120, 0, [b1, b2, b3])
        markCluster(groupB)
        const core = mkNode('core', 0, 120)
        const edges = [
            new Edge('core-a1', core, a1),
            new Edge('a1-a2', a1, a2),
            new Edge('a2-a3', a2, a3),
            new Edge('core-b1', core, b1),
            new Edge('b1-b2', b1, b2),
            new Edge('b2-b3', b2, b3),
            new Edge('a3-b1', a3, b1),
        ]
        return { nodes: [core, groupA, groupB], edges, notes: [] }
    },

    /**
     * Clusters three levels deep, with one edge of every shape an edge can take across
     * them. `A` holds `a1` and `B`; `B` holds `b1` and `C`; `C` holds `c1`. `P` holds
     * `p1`, which holds `q1`. `X` and `Y` sit on the main canvas.
     */
    nestedClusters(): BuiltFixture {
        const c1 = mkNode('c1', 0, 0)
        const C = mkCluster('C', 30, 0, [c1])
        const b1 = mkNode('b1', -30, 0)
        const B = mkCluster('B', 20, 0, [b1, C])
        const a1 = mkNode('a1', -40, 0)
        const A = mkCluster('A', 0, 0, [a1, B])
        markCluster(A)
        const q1 = mkNode('q1', 0, 0)
        const p1 = mkCluster('p1', 0, 0, [q1])
        const P = mkCluster('P', 220, 0, [p1])
        markCluster(P)
        const X = mkNode('X', -220, -80)
        const Y = mkNode('Y', -220, 80)
        const edges = [
            new Edge('X-a1', X, a1),    // outside → child
            new Edge('X-b1', X, b1),    // outside → grandchild
            new Edge('X-c1', X, c1),    // outside → three levels down
            new Edge('X-B', X, B),      // outside → a cluster inside a cluster
            // child → outside; coloured and labelled so the line it folds into can be told apart
            new Edge('a1-X', a1, X, { label: 'a1-x' }, { edge: { strokeColor: '#d62728' } }),
            new Edge('c1-Y', c1, Y),    // three levels down → outside
            new Edge('a1-b1', a1, b1),  // child → a child of its sibling cluster
            new Edge('b1-c1', b1, c1),  // two levels down, across a rim
            new Edge('c1-q1', c1, q1),  // deep in A → deep in P
            new Edge('A-c1', A, c1),    // a cluster → something inside itself
        ]
        return { nodes: [X, Y, A, P], edges, notes: [] }
    },

    // ── Parallel edges ──────────────────────────────────────────────────────────

    /**
     * Pairs joined by several edges, one pair per count: `p2`, `p3`, `p4` and `p6` going one
     * way, `o` one each way, `m` two out and one back, `v` two going straight down, and `s`
     * with two loops. Every edge is labelled, and its kind is in its data.
     */
    parallelEdges(): BuiltFixture {
        const names = ['related-to', 'acquires', 'drops', 'contacts', 'resolves-to', 'uses']
        const nodes: Node[] = []
        const edges: Edge[] = []
        const join = (from: Node, to: Node, names: string[], tag = '') => names.forEach((label, i) => {
            edges.push(new Edge(`${from.id}-${to.id}${tag}-${i}`, from, to, { label, kind: label }))
        })
        const pair = (id: string, x: number, y: number, dx = 180, dy = 0): [Node, Node] => {
            const ends: [Node, Node] = [mkNode(`${id}a`, x, y), mkNode(`${id}b`, x + dx, y + dy)]
            nodes.push(...ends)
            return ends
        }
        join(...pair('p2', -300, -180), names.slice(0, 2))
        join(...pair('p3', -300, -60), names.slice(0, 3))
        join(...pair('p4', -300, 80), names.slice(0, 4))
        join(...pair('p6', -300, 200), names)
        const [oa, ob] = pair('o', 0, -180)
        join(oa, ob, ['knows'])
        join(ob, oa, ['trusts'])
        const [ma, mb] = pair('m', 0, -40)
        join(ma, mb, names.slice(0, 2))
        join(mb, ma, ['trusts'])
        join(...pair('v', 260, -180, 0, 180), names.slice(0, 2))
        const s = mkNode('s', 60, 160)
        nodes.push(s)
        join(s, s, ['calls', 'retries'])
        return { nodes, edges, notes: [] }
    },

    // ── Edge layers ─────────────────────────────────────────────────────────────

    /**
     * A graph whose relations come in **kinds**, so the same canvas carries four
     * layers at once: `object-reference`, `correlation`, `analyst-relationship` and
     * `tag`. The kind lives on the edge's own data, which is what
     * `render.edgeTypeAccessor` reads and what an edge facet and an `edge`-scoped
     * legend section key on.
     *
     * Nodes are pinned, so what a layer toggle changes is only ever which lines are
     * drawn — never where anything sits.
     */
    edgeLayers(): BuiltFixture {
        // `type` is the node dimension a node-scoped legend section keys on, so a mixed
        // card has a short list on both sides.
        const hub = mkNode('hub', 0, 0, { type: 'object' })
        const a = mkNode('a', -120, -80, { type: 'attribute' })
        const b = mkNode('b', 120, -80, { type: 'attribute' })
        const c = mkNode('c', -120, 80, { type: 'attribute' })
        const d = mkNode('d', 120, 80, { type: 'object' })
        const e = mkNode('e', 0, 160, { type: 'tag' })
        const edges = [
            kindEdge('hub-a', hub, a, 'object-reference', 1.5),
            kindEdge('hub-b', hub, b, 'object-reference', 2.5),
            kindEdge('hub-c', hub, c, 'object-reference', 8.5),
            kindEdge('a-b', a, b, 'correlation', 3.5),
            kindEdge('c-d', c, d, 'correlation', 9.5),
            kindEdge('b-d', b, d, 'analyst-relationship', 4.5),
            kindEdge('hub-e', hub, e, 'tag', 1.5),
            kindEdge('d-e', d, e, 'tag', 7.5),
        ]
        return { nodes: [hub, a, b, c, d, e], edges, notes: [] }
    },

    /**
     * Relations in kinds, plus the shapes `hideDisconnected` has to tell apart:
     *
     * - `loner` has no edge at all — the node the rule hides on sight.
     * - `c`/`d` hold each other up with a single `correlation`, so switching that layer
     *   off strands them both.
     * - `a`/`b` are joined by a `tag` *and* by the hub, so switching `tag` off strands
     *   nobody — the negative case that stops the rule looking right by accident.
     */
    disconnectedLayers(): BuiltFixture {
        const hub = mkNode('hub', 0, -40)
        const a = mkNode('a', -140, -140)
        const b = mkNode('b', 140, -140)
        const c = mkNode('c', -140, 120)
        const d = mkNode('d', 140, 120)
        const loner = mkNode('loner', 0, 200)
        const edges = [
            kindEdge('hub-a', hub, a, 'object-reference'),
            kindEdge('hub-b', hub, b, 'object-reference'),
            kindEdge('a-b', a, b, 'tag'),
            kindEdge('c-d', c, d, 'correlation'),
        ]
        return { nodes: [hub, a, b, c, d, loner], edges, notes: [] }
    },

    /**
     * Two collapsed clusters joined by relations of **two different kinds** — the case
     * a cross-cluster stand-in aggregates, because stand-ins are deduped by node pair
     * and not by edge. Collapsed, one line stands for both `a3→b1` (`correlation`) and
     * `a2→b2` (`tag`): switching one kind off must leave it drawn, and switching both
     * off must take it away.
     *
     * `core→a1` and `core→b1` are external→cluster relations instead, whose stand-ins
     * are one per real edge and so carry a single kind each.
     */
    edgeLayerClusters(): BuiltFixture {
        const a1 = mkNode('a1', -60, -40)
        const a2 = mkNode('a2', -20, -40)
        const a3 = mkNode('a3', -40, -80)
        const groupA = mkCluster('group-a', -120, 0, [a1, a2, a3])
        markCluster(groupA)
        const b1 = mkNode('b1', 60, -40)
        const b2 = mkNode('b2', 100, -40)
        const b3 = mkNode('b3', 80, -80)
        const groupB = mkCluster('group-b', 120, 0, [b1, b2, b3])
        markCluster(groupB)
        const core = mkNode('core', 0, 140)
        const edges = [
            kindEdge('core-a1', core, a1, 'object-reference'),
            kindEdge('core-b1', core, b1, 'object-reference'),
            kindEdge('a1-a2', a1, a2, 'object-reference'),
            kindEdge('b1-b2', b1, b2, 'object-reference'),
            kindEdge('b2-b3', b2, b3, 'tag'),
            // The two cross-cluster relations one stand-in has to speak for.
            kindEdge('a3-b1', a3, b1, 'correlation'),
            kindEdge('a2-b2', a2, b2, 'tag'),
        ]
        return { nodes: [core, groupA, groupB], edges, notes: [] }
    },

    // ── Area 5 (filtering) fixture ──────────────────────────────────────────────

    /**
     * A small network whose nodes carry **filterable data fields** — a categorical
     * `type` (`'router' | 'switch' | 'host'`) and a numeric `ports` — so the query
     * engine has something to match. Drives the whole of Area 5:
     *
     *  - **filter** (`setFilter('type', { value:'router', matchMode:'exact' })`): only
     *    the routers remain; the switches/hosts and their edges are *removed* (not
     *    dimmed), leaving the routers' interconnect triangle.
     *  - **reset** (`resetFilters()`): the full graph returns.
     *  - **excludeNode** (`excludeNode('h2')`): one node is removed by hand.
     *  - **panel** (`openFilterPanel()`): the generated filter form lists the data
     *    fields as form controls.
     *
     * Three routers form an interconnected triangle (so the filtered-down graph still
     * shows edges); two switches hang off the triangle, and three hosts off the
     * switches. Layered top→bottom for a legible scene.
     *
     * Note: `ports` is intentionally a **non-integer** number. The filter form's field
     * discovery throws on integer-valued data (it routes integers to a `range` bucket
     * that isn't initialised), and the harness builds that form for every fixture in
     * light mode — so an integer here would crash every load. A fractional value still
     * matches a `{ min, max }` range filter (the query engine only checks `typeof
     * === 'number'`) and renders harmlessly as a categorical option in the form.
     */
    /**
     * Six nodes carrying a mix of attributes that exercise all three facet
     * kinds in the multi-selection sidebar: `group` is shared by every node,
     * `gender`/`is_active` split into small distributions, and `label` is
     * unique per node. Booleans are stored as strings so the falsy-skip in
     * `nodePropertiesGetter` keeps every node's value visible.
     */
    facetSample(): BuiltFixture {
        const person = (
            id: string, x: number, y: number,
            label: string, gender: string, isActive: string
        ) => mkNode(id, x, y, { label, group: 'C', gender, is_active: isActive })
        const nodes = [
            person('C1', -150, -90, 'Mallory', 'female', 'true'),
            person('C2', 150, -90, 'Niaj', 'male', 'true'),
            person('C3', -150, 0, 'Olivia', 'female', 'true'),
            person('C4', 150, 0, 'Peggy', 'female', 'true'),
            person('C5', -150, 90, 'Quentin', 'male', 'false'),
            person('C6', 150, 90, 'Ruth', 'female', 'true'),
        ]
        return { nodes, edges: [], notes: [] }
    },

    /**
     * Three events whose `tags` overlap: `source:feed` is on all three,
     * `tlp:amber` is third on E1 and first on E2. `kind` is single-valued.
     * Load with `loadMultiValuedTags`, which maps each tag to its own `Tag` entry.
     */
    multiTag(): BuiltFixture {
        const event = (id: string, x: number, kind: string, tags: string[]) => mkNode(id, x, 0, { kind, tags })
        const nodes = [
            event('E1', -150, 'event', ['tlp:clear', 'source:feed', 'tlp:amber']),
            event('E2', 0, 'event', ['tlp:amber', 'source:feed']),
            event('E3', 150, 'report', ['source:feed', 'tlp:clear']),
        ]
        return { nodes, edges: [], notes: [] }
    },

    /**
     * A hub node ("API Gateway") wired to a mix of neighbours — used for the
     * Neighbors sidebar: the "List" tab (directions, previews, label chips,
     * long-name truncation) and the "Stats" tab facet (repeated edge labels
     * `requests`×3 / `queries`×2, plus an unlabeled edge, give a clickable
     * distribution). Directions are mixed: the hub calls its services (out) and
     * is called by its clients (in).
     */
    neighbors(): BuiltFixture {
        const hub = mkNode('hub', 0, 0, { label: 'API Gateway' })
        const pg = mkNode('pg', 200, -120, { label: 'Postgres' })
        const redis = mkNode('redis', 200, 0, { label: 'Redis' })
        const auth = mkNode('auth', 200, 120, { label: 'Auth Service' })
        const web = mkNode('web', -200, -120, { label: 'Web Frontend' })
        const mobile = mkNode('mobile', -200, 0, { label: 'Mobile App' })
        const admin = mkNode('admin', -200, 120, { label: 'Administration Console Dashboard' })
        const health = mkNode('health', 0, 180, { label: 'Health Probe' })

        const edges = [
            // Outgoing: the gateway calls its backing services.
            mkEdge('hub-pg', hub, pg, { label: 'queries' }),
            mkEdge('hub-redis', hub, redis, { label: 'queries' }),
            mkEdge('hub-auth', hub, auth, { label: 'authenticates' }),
            // Incoming: clients call the gateway.
            mkEdge('web-hub', web, hub, { label: 'requests' }),
            mkEdge('mobile-hub', mobile, hub, { label: 'requests' }),
            mkEdge('admin-hub', admin, hub, { label: 'requests' }),
            // An unlabeled connection stays quiet (no chip / not filterable).
            mkEdge('health-hub', health, hub),
        ]
        return { nodes: [hub, pg, redis, auth, web, mobile, admin, health], edges, notes: [] }
    },

    /**
     * A network whose every host string is Greek: ids, labels, types, property keys and
     * values, edge labels, the note and the cluster. Under the pseudo-locale the library's
     * own text is accented Latin inside markers, so any plain Latin letter on screen is
     * text that skipped the catalogue. Two routers, two hosts, a domain and a cluster
     * holding two files.
     */
    greek(): BuiltFixture {
        const node = (id: string, x: number, y: number, label: string, type: string, extra: Record<string, unknown> = {}) =>
            mkNode(id, x, y, { label, 'είδος': type, 'περιγραφή': `${label} του δικτύου`, 'θύρες': 48.5, ...extra })
        const n = {
            α: node('α', 0, -120, 'Κεντρικός δρομολογητής', 'δρομολογητής', { 'ετικέτες': ['κρίσιμο', 'δίκτυο'] }),
            β: node('β', -150, -20, 'Δευτερεύων δρομολογητής', 'δρομολογητής'),
            γ: node('γ', 150, -20, 'Σταθμός εργασίας', 'υπολογιστής'),
            δ: node('δ', -150, 110, 'Διακομιστής αρχείων', 'υπολογιστής'),
            ε: node('ε', 150, 110, 'παράδειγμα.ελ', 'τομέας'),
        }
        const ζ = mkCluster('ζ', 0, 200, [
            mkNode('η', -40, 200, { label: 'αναφορά', 'είδος': 'αρχείο' }),
            mkNode('θ', 40, 200, { label: 'σημειώσεις', 'είδος': 'αρχείο' }),
        ], { label: 'Συνημμένα', 'είδος': 'ομάδα' })
        markCluster(ζ)
        const edges = [
            mkEdge('α-β', n.α, n.β, { label: 'συνδέεται' }),
            mkEdge('α-γ', n.α, n.γ, { label: 'συνδέεται' }),
            mkEdge('β-δ', n.β, n.δ, { label: 'εξυπηρετεί' }),
            mkEdge('γ-ε', n.γ, n.ε, { label: 'επιλύει' }),
            mkEdge('δ-ζ', n.δ, ζ),
        ]
        const notes: RawNote[] = [{ id: 'σημείωμα', x: 260, y: -140, content: 'Ελέγξτε τον **δρομολογητή**.' }]
        return { nodes: [...Object.values(n), ζ], edges, notes }
    },

    filterable(): BuiltFixture {
        const node = (id: string, x: number, y: number, type: string, ports: number) =>
            mkNode(id, x, y, { type, ports })
        const n = {
            r1: node('r1', 0, -120, 'router', 48.5),
            r2: node('r2', -110, -40, 'router', 48.5),
            r3: node('r3', 110, -40, 'router', 48.5),
            sw1: node('sw1', -150, 70, 'switch', 24.5),
            sw2: node('sw2', 150, 70, 'switch', 24.5),
            h1: node('h1', -220, 175, 'host', 4.5),
            h2: node('h2', -80, 175, 'host', 4.5),
            h3: node('h3', 150, 175, 'host', 4.5),
        }
        const edges = [
            new Edge('r1-r2', n.r1, n.r2),
            new Edge('r2-r3', n.r2, n.r3),
            new Edge('r3-r1', n.r3, n.r1),
            new Edge('r2-sw1', n.r2, n.sw1),
            new Edge('r3-sw2', n.r3, n.sw2),
            new Edge('sw1-h1', n.sw1, n.h1),
            new Edge('sw1-h2', n.sw1, n.h2),
            new Edge('sw2-h3', n.sw2, n.h3),
        ]
        return { nodes: Object.values(n), edges, notes: [] }
    },

    /**
     * Attribute-shaped nodes for **declared filter facets** (`UI.filter.facets`). Every
     * shape the declaration has to cope with is here:
     *
     *  - `tags` is **array-valued** — the facet kind that was impossible before.
     *    `a2` is tagged `not-malware` on purpose: a `malware` filter must *not*
     *    match it (membership), which a substring match against the stringified
     *    array would.
     *  - `sightings` is an **integer**, so auto-derivation must reach `numberRange`.
     *  - `uuid` is pure noise — the `excludeKeys` case.
     *  - `obj` is a **cluster** whose children carry their own `attr-type`, for the
     *    computed facet ("object contains an attribute of type X") and for facet
     *    propagation into an expanded cluster's subgraph.
     *
     * `tlp:amber` is on `a1`, `a3` and `obj`; `tlp:green` on `a3` and the child
     * `c1` — so any-of and `'all'` semantics give visibly different answers.
     */
    facetShapes(): BuiltFixture {
        const c1 = mkNode('c1', -60, 120, {
            'attr-type': 'md5', category: 'Payload delivery', to_ids: true,
            value: 'd41d8cd98f00b204e9800998ecf8427e', tags: ['tlp:green'], uuid: 'u-c1', sightings: 2,
        })
        const c2 = mkNode('c2', 60, 120, {
            'attr-type': 'filename', category: 'Payload delivery', to_ids: false,
            value: 'invoice.doc', tags: [], uuid: 'u-c2', sightings: 0,
        })
        const obj = mkCluster('obj', 0, 40, [c1, c2], {
            'attr-type': 'object', category: 'Payload delivery', to_ids: false,
            value: 'file', tags: ['tlp:amber'], uuid: 'u-obj', sightings: 1,
        })
        markCluster(obj)

        const a1 = mkNode('a1', -140, -90, {
            'attr-type': 'ip-src', category: 'Network activity', to_ids: true,
            value: '8.8.8.8', tags: ['tlp:amber', 'malware'], uuid: 'u-a1', sightings: 7,
        })
        const a2 = mkNode('a2', 0, -120, {
            'attr-type': 'domain', category: 'Network activity', to_ids: false,
            value: 'evil.example.com', tags: ['not-malware'], uuid: 'u-a2', sightings: 0,
        })
        const a3 = mkNode('a3', 140, -90, {
            'attr-type': 'md5', category: 'Payload delivery', to_ids: true,
            value: 'e99a18c428cb38d5f260853678922e03', tags: ['tlp:amber', 'tlp:green'], uuid: 'u-a3', sightings: 3,
        })

        const edges = [
            mkEdge('a1-obj', a1, obj),
            mkEdge('a2-obj', a2, obj),
            mkEdge('a3-obj', a3, obj),
        ]
        return { nodes: [a1, a2, a3, obj], edges, notes: [] }
    },

    /**
     * Regression fixture for the Graph-Filter null-value crash: node-data
     * fields whose value is `null`/`undefined`. Most real datasets
     * serialise an absent optional attribute as `null`; a single such value used
     * to crash the Graph-Filter facet builder (`v.length` on `null`) during
     * construction — the form is (re)built on every `dataBatchChanged`, which
     * fires synchronously inside `new Graph()`. Here `object_relation` carries a
     * real value on one node, `null` on another, and an explicit `undefined` on a
     * third, so the built facet must list only the real value.
     */
    nullableFields(): BuiltFixture {
        const nodes = [
            mkNode('a', -90, 0, { type: 'attribute', object_relation: null }),
            mkNode('b', 90, 0, { type: 'attribute', object_relation: 'rel' }),
            mkNode('c', 0, 120, { type: 'attribute', object_relation: undefined }),
        ]
        return { nodes, edges: [], notes: [] }
    },

    /** A horizontal label (with background box) and a label rotated to follow its edge. */
    edgeLabels(): BuiltFixture {
        const color = '#0369a1'
        // A *vertical* edge proves the default label stays horizontal regardless of
        // the edge's angle…
        const a = mkStyledNode('a', -150, -140, { size: 14, color })
        const b = mkStyledNode('b', -150, 140, { size: 14, color })
        // …while a diagonal edge with rotateLabel follows the edge angle.
        const c = mkStyledNode('c', 120, 140, { size: 14, color })
        const d = mkStyledNode('d', 240, -140, { size: 14, color })
        const edges = [
            mkEdge('a-b', a, b, { label: 'horizontal label' }, { curveStyle: 'straight' }),
            mkEdge('c-d', c, d, { label: 'rotated to edge' }, { rotateLabel: true, curveStyle: 'straight' }),
        ]
        return { nodes: [a, b, c, d], edges, notes: [] }
    },

    /**
     * Hostile graph data for `specs/security.spec.ts`: every field the renderer or the UI echoes
     * back carries a script payload that reports itself if it is ever parsed as markup.
     */
    xss(): BuiltFixture {
        const label = mkStyledNode('xss-label', -170, -110, {}, {
            label: xssPayload('label'),
            description: xssPayload('description'),
        })
        const prop = mkStyledNode('xss-prop', 170, -110, {}, {
            label: 'Plain label',
            [xssPayload('property-key')]: 'value',
            evil: xssPayload('property-value'),
        })
        const icon = mkStyledNode('xss-icon', 0, 120, {
            size: 30,
            svgIcon: xssSvgIcon('svg-icon'),
        }, { label: 'Icon node' })

        // Payloads that ride in on the *style* bag rather than the data: a colour that is really
        // a request, and an icon carrying the page-wide chrome an icon has no use for.
        const color = mkStyledNode('xss-color', -170, 120, {
            color: CSS_BEACON,
        }, { label: 'Colour node' })
        const chrome = mkStyledNode('xss-chrome', 170, 120, {
            size: 30,
            svgIcon: chromeSvgIcon(),
        }, { label: 'Chrome node' })

        // A property that reads as a relative path but leaves the origin, beside a null one —
        // routine in a feed, and enough to throw the editor's form builder.
        const link = mkStyledNode('xss-link', 0, -110, {}, {
            label: 'Link node',
            url: OFF_ORIGIN_RELATIVE,
            asn: null,
        })

        return { nodes: [label, prop, icon, color, chrome, link], edges: [], notes: [] }
    },

    /**
     * Every shape and size a rim badge has to sit on, well separated so no two nodes'
     * badges can be mistaken for each other.
     *
     * Badges themselves are **not** declared here: `NodeBadge.onClick` and a `badges`
     * function cannot cross `page.evaluate`, so each node carries a plain descriptor list
     * in `data.badges` that {@link HarnessApi.loadBadges} turns into real badges page-side.
     */
    badges(): BuiltFixture {
        const withBadges = (
            id: string,
            x: number,
            y: number,
            style: Partial<NodeStyle>,
            badges: PlainObject[]
        ): Node => mkStyledNode(id, x, y, style, { badges })

        const count = (text: string, extra: PlainObject = {}): PlainObject =>
            ({ text, title: `${text} things`, ...extra })

        // A round node and a square one of the same `size`: the pair that proves the rim
        // maths is shape-aware rather than one circumscribed circle for both.
        // The second badge names a colour: a `fill` attribute would lose to the themed
        // stylesheet rule, so this is what proves the consumer's choice survives.
        const circle = withBadges('circle', -300, -140, { size: 24 },
            [count('3'), count('7', { color: '#16a34a' })])
        const square = withBadges('square', -60, -140, { shape: 'square', size: 24 }, [count('3')])

        // The clamp's two ends.
        const small = withBadges('small', 180, -140, { size: 5 }, [count('1')])
        const big = withBadges('big', 380, -140, { size: 48 }, [count('9')])

        // A custom path is drawn at a guessed radius and only measured a frame later.
        const star = withBadges('star', -300, 60, { shape: { d: starPath(28, 12) }, size: 28 }, [count('2')])

        // A framed picture resizes itself once the image probe resolves.
        const framed = withBadges(
            'framed',
            -60,
            60,
            { shape: 'square', size: 30, imagePath: landscapeImageDataUri(), imageFit: 'frame' },
            [count('4')]
        )

        // Six auto-placed badges on a leaf: four corners, so three show and the rest fold in.
        const overflow = withBadges('overflow', 180, 60, { size: 26 },
            ['1', '2', '3', '4', '5', '6'].map((text) => count(text)))

        // Both asking for the same corner — honoured verbatim, overlap and all.
        const explicit = withBadges('explicit', 380, 60, { size: 26 }, [
            count('A', { position: 'nw' }),
            count('B', { position: 'nw' }),
        ])

        // A clickable badge next to an inert one, on the same node.
        const clickable = withBadges('clickable', -300, 250, { size: 26 }, [
            count('C', { click: true }),
            count('D'),
        ])

        // Four auto badges on an expandable node: the affordance reserves both East corners,
        // leaving one slot for a badge and one for the overflow.
        const kids = [mkNode('kid-1', -40, 240), mkNode('kid-2', 40, 260)]
        const cluster = mkCluster('cluster', 60, 250, kids, {
            badges: ['W', 'X', 'Y', 'Z'].map((text) => count(text)),
        }, { size: 26 })
        markCluster(cluster)

        // A *square* expandable node: the one place the expand affordance's corner maths is
        // visibly wrong when it treats every shape as a circumscribed circle.
        const squareKids = [mkNode('sq-kid-1', 340, 240), mkNode('sq-kid-2', 420, 260)]
        const squareCluster = mkCluster('sqcluster', 380, 250, squareKids,
            { badges: [count('S')] },
            { shape: 'square', size: 26 })
        markCluster(squareCluster)

        return {
            nodes: [
                circle, square, small, big, star, framed, overflow, explicit, clickable,
                cluster, ...kids, squareCluster, ...squareKids,
            ],
            edges: [],
            notes: [],
        }
    },

    /**
     * Roles to fold, typed through `data.type`: two events sharing six IPs and three TTPs,
     * five domains on the left event only, and a hub with seven file leaves, one of them
     * annotated. Plus a lone IP linked to nothing.
     */
    simplify(): BuiltFixture {
        const evA = mkNode('ev-a', -220, 0, { type: 'event' })
        const evB = mkNode('ev-b', 220, 0, { type: 'event' })
        const ips = Array.from({ length: 6 }, (_, i) => mkNode(`ip-${i}`, 0, -125 + i * 50, { type: 'ip' }))
        const ttps = Array.from({ length: 3 }, (_, i) => mkNode(`ttp-${i}`, (i - 1) * 60, 190, { type: 'ttp' }))
        const domains = Array.from({ length: 5 }, (_, i) => mkNode(`dom-${i}`, -400, -120 + i * 60, { type: 'domain' }))
        const hub = mkNode('hub', 330, -250, { type: 'host' })
        const files = Array.from({ length: 7 }, (_, i) => {
            const angle = (i / 7) * 2 * Math.PI
            return mkNode(`file-${i}`, 330 + 110 * Math.cos(angle), -250 + 110 * Math.sin(angle), { type: 'file' })
        })
        const lonely = mkNode('lonely', -400, 250, { type: 'ip' })
        const edges = [
            ...ips.flatMap((ip) => [new Edge(`ev-a-${ip.id}`, evA, ip, { kind: 'sighting' }), new Edge(`ev-b-${ip.id}`, evB, ip, { kind: 'sighting' })]),
            ...ttps.flatMap((ttp) => [new Edge(`ev-a-${ttp.id}`, evA, ttp, { kind: 'uses' }), new Edge(`ev-b-${ttp.id}`, evB, ttp, { kind: 'uses' })]),
            ...domains.map((dom) => new Edge(`ev-a-${dom.id}`, evA, dom, { kind: 'related' })),
            ...files.map((file) => new Edge(`hub-${file.id}`, hub, file, { kind: 'related' })),
            new Edge('ev-b-hub', evB, hub, { kind: 'related' }),
        ]
        return {
            nodes: [evA, evB, ...ips, ...ttps, ...domains, hub, ...files, lonely],
            edges,
            notes: [{ id: 'note-file', x: 470, y: -380, width: 120, height: 50, content: 'Seen twice', attachedElement: { type: 'node', id: 'file-0' } }],
        }
    },

    /**
     * Chains for the chain rule: `ev` holds seven files, each with its own hash, except that
     * `ev` also links `sha-6` directly, so `file-6` leads no private chain. Five isolated
     * pairs `dom-i → pip-i`, and two hosts linked both ways, which is a cycle, not a chain.
     */
    simplifyChains(): BuiltFixture {
        const ev = mkNode('ev', -250, 0, { type: 'event' })
        const files = Array.from({ length: 7 }, (_, i) => {
            const angle = (i / 7) * 2 * Math.PI
            return mkNode(`file-${i}`, -250 + 130 * Math.cos(angle), 130 * Math.sin(angle), { type: 'file' })
        })
        const hashes = Array.from({ length: 7 }, (_, i) => {
            const angle = (i / 7) * 2 * Math.PI
            return mkNode(`sha-${i}`, -250 + 240 * Math.cos(angle), 240 * Math.sin(angle), { type: 'sha256' })
        })
        const domains = Array.from({ length: 5 }, (_, i) => mkNode(`dom-${i}`, 200, -200 + i * 100, { type: 'domain' }))
        const pairIps = Array.from({ length: 5 }, (_, i) => mkNode(`pip-${i}`, 330, -200 + i * 100, { type: 'ip' }))
        const hostA = mkNode('host-a', 450, -150, { type: 'host' })
        const hostB = mkNode('host-b', 450, 150, { type: 'host' })
        const edges = [
            ...files.map((file) => new Edge(`ev-${file.id}`, ev, file)),
            ...files.map((file, i) => new Edge(`${file.id}-sha`, file, hashes[i])),
            new Edge('ev-sha-6', ev, hashes[6]),
            ...domains.map((dom, i) => new Edge(`${dom.id}-pip`, dom, pairIps[i])),
            new Edge('host-a-b', hostA, hostB),
            new Edge('host-b-a', hostB, hostA),
        ]
        return {
            nodes: [ev, ...files, ...hashes, ...domains, ...pairIps, hostA, hostB],
            edges,
            notes: [],
        }
    },

    /**
     * For the threshold rules: a core of four events all linked together; a tree hanging
     * off `k0` (`k0 → t0`, and `t0` holds two files `t1`, `t2`); an IP `b` bridging `k1`
     * and `k2`; a triangle of domains linked to nothing else; and `solo`, linked to nothing.
     */
    simplifyCore(): BuiltFixture {
        const core = Array.from({ length: 4 }, (_, i) => mkNode(`k${i}`, [-60, 60, 60, -60][i], [-60, -60, 60, 60][i], { type: 'event' }))
        const t0 = mkNode('t0', -200, -160, { type: 'host' })
        const t1 = mkNode('t1', -300, -220, { type: 'file' })
        const t2 = mkNode('t2', -300, -120, { type: 'file' })
        const bridge = mkNode('b', 200, 0, { type: 'ip' })
        const triangle = Array.from({ length: 3 }, (_, i) => mkNode(`x${i}`, 300 + [0, 80, 40][i], 200 + [0, 0, 70][i], { type: 'domain' }))
        const solo = mkNode('solo', -300, 200, { type: 'ip' })
        const edges = [
            ...core.flatMap((a, i) => core.slice(i + 1).map((b) => new Edge(`${a.id}-${b.id}`, a, b))),
            new Edge('k0-t0', core[0], t0),
            new Edge('t0-t1', t0, t1),
            new Edge('t0-t2', t0, t2),
            new Edge('k1-b', core[1], bridge),
            new Edge('b-k2', bridge, core[2]),
            new Edge('x0-x1', triangle[0], triangle[1]),
            new Edge('x1-x2', triangle[1], triangle[2]),
            new Edge('x2-x0', triangle[2], triangle[0]),
        ]
        return { nodes: [...core, t0, t1, t2, bridge, ...triangle, solo], edges, notes: [] }
    },

    /**
     * Communities at two scales: four cliques of four, `a` and `c` IPs, `b` and `d` domains.
     * `a`–`b` and `c`–`d` are tied by three links each, `b`–`c` by one, so a fine level
     * finds the four cliques and a coarse one the two pairs. `a3` carries a note; `solo` is
     * linked to nothing.
     */
    simplifyCommunities(): BuiltFixture {
        const cliques = ['a', 'b', 'c', 'd'].map((name, c) => Array.from({ length: 4 }, (_, i) =>
            mkNode(`${name}${i}`, -330 + c * 220 + (i % 2) * 60, -40 + Math.floor(i / 2) * 60, { type: c % 2 ? 'domain' : 'ip' })))
        const [a, b, c, d] = cliques
        const solo = mkNode('solo', 0, 220, { type: 'ip' })
        const edges = [
            ...cliques.flatMap((clique) => clique.flatMap((x, i) => clique.slice(i + 1).map((y) => new Edge(`${x.id}-${y.id}`, x, y)))),
            ...[0, 1, 2].map((i) => new Edge(`a${i}-b${i}`, a[i], b[i])),
            ...[0, 1, 2].map((i) => new Edge(`c${i}-d${i}`, c[i], d[i])),
            new Edge('b3-c3', b[3], c[3]),
        ]
        return {
            nodes: [...cliques.flat(), solo],
            edges,
            notes: [{ id: 'note-a3', x: -300, y: -160, width: 120, height: 50, content: 'Checked', attachedElement: { type: 'node', id: 'a3' } }],
        }
    },

    /**
     * Four chained hubs of six leaves each, with no seeded position, so the opening layout
     * places everything. {@link HUB_PICKS} takes two leaves of every hub, far apart unless held.
     */
    simplifyHubs(): BuiltFixture {
        const nodes: Node[] = []
        const edges: Edge[] = []
        for (let h = 0; h < 4; h++) {
            const hub = new Node(`hub-${h}`, { label: `HUB-${h}`, type: 'hub' }, {}, `hub-${h}`)
            nodes.push(hub)
            if (h) edges.push(new Edge(`hub-${h - 1}-hub-${h}`, nodes.find((n) => n.id === `hub-${h - 1}`)!, hub))
            for (let i = 0; i < 6; i++) {
                const leaf = new Node(`leaf-${h}-${i}`, { label: `LEAF-${h}-${i}`, type: 'leaf' }, {}, `leaf-${h}-${i}`)
                nodes.push(leaf)
                edges.push(new Edge(`hub-${h}-leaf-${h}-${i}`, hub, leaf))
            }
        }
        return { nodes, edges, notes: [] }
    },

    /**
     * A hub linked to six closed clusters of type `host`, each holding two files. The
     * first cluster's child also links to `x`, so its cluster has a neighbour the others lack.
     */
    simplifyClusters(): BuiltFixture {
        const hub = mkNode('hub', 0, 0, { type: 'event' })
        const x = mkNode('x', -300, 0, { type: 'event' })
        const clusters = Array.from({ length: 6 }, (_, i) => {
            const angle = (i / 6) * 2 * Math.PI
            const cx = 200 * Math.cos(angle)
            const cy = 200 * Math.sin(angle)
            const kids = [0, 1].map((k) => mkNode(`c${i}-k${k}`, cx + (k ? 20 : -20), cy, { type: 'file' }))
            const cluster = mkCluster(`c${i}`, cx, cy, kids, { type: 'host' })
            markCluster(cluster)
            return { cluster, kids }
        })
        const edges = [
            ...clusters.map(({ cluster }) => new Edge(`hub-${cluster.id}`, hub, cluster)),
            new Edge('c0-k0-x', clusters[0].kids[0], x),
        ]
        return {
            nodes: [hub, x, ...clusters.flatMap(({ cluster, kids }) => [cluster, ...kids])],
            edges,
            notes: [],
        }
    },

    /**
     * A value and the objects it occurs in, each object in one event: 12 in `ev-1`, 2 in
     * `ev-2`, 5 in `ev-3` and 1 in `ev-4`. Every `value → object` edge is labelled `ip-dst`,
     * except in `ev-3`, where they alternate with `ip-src`. Unplaced, for a tree to lay out.
     */
    neighbourhood(): BuiltFixture {
        const value = new Node('value', { label: 'VALUE', type: 'value' }, {}, 'value')
        const nodes: Node[] = [value]
        const edges: Edge[] = []
        for (const [event, count] of [['ev-1', 12], ['ev-2', 2], ['ev-3', 5], ['ev-4', 1]] as const) {
            const holder = new Node(event, { label: event.toUpperCase(), type: 'event' }, {}, event)
            nodes.push(holder)
            for (let i = 0; i < count; i++) {
                const id = `${event}-obj-${i}`
                const object = new Node(id, { label: id.toUpperCase(), type: 'object' }, {}, id)
                nodes.push(object)
                const label = event === 'ev-3' && i % 2 ? 'ip-src' : 'ip-dst'
                edges.push(new Edge(`value-${id}`, value, object, { kind: 'occurrence', label }))
                edges.push(new Edge(`${id}-${event}`, object, holder, { kind: 'in-event' }))
            }
        }
        return { nodes, edges, notes: [] }
    },

    /**
     * A hub with 20 neighbours for the neighbours panel to fold: 6 IPs resolving to it, 5
     * domains it contains, 4 domains requesting it, 2 files it drops (too few to fold), and 3
     * hosts it manages that are linked to each other (so they stay dots). Typed by `data.type`.
     */
    neighborFold(): BuiltFixture {
        const hub = new Node('hub', { label: 'Gateway', type: 'service' }, {}, 'hub')
        const nodes: Node[] = [hub]
        const edges: Edge[] = []
        const add = (prefix: string, type: string, count: number, label: string, out: boolean) => {
            for (let i = 0; i < count; i++) {
                const id = `${prefix}-${i}`
                const node = new Node(id, { label: id, type }, {}, id)
                nodes.push(node)
                edges.push(out ? new Edge(`hub-${id}`, hub, node, { label }) : new Edge(`${id}-hub`, node, hub, { label }))
            }
        }
        add('ip', 'ip', 6, 'resolves-to', false)
        add('dom-out', 'domain', 5, 'contains', true)
        add('dom-in', 'domain', 4, 'requests', false)
        add('file', 'file', 2, 'drops', true)
        add('host', 'host', 3, 'manages', true)
        const host = (i: number) => nodes.find((node) => node.id === `host-${i}`)!
        edges.push(new Edge('host-0-host-1', host(0), host(1), { label: 'peers' }))
        edges.push(new Edge('host-1-host-2', host(1), host(2), { label: 'peers' }))
        return { nodes, edges, notes: [] }
    },

    /**
     * A hub whose neighbours are all linked to each other, past the panel's cap of 50 dots:
     * 55 hosts in a chain and two routers linked together, every one managed by the hub.
     */
    neighborCap(): BuiltFixture {
        const hub = new Node('hub', { label: 'Controller', type: 'service' }, {}, 'hub')
        const nodes: Node[] = [hub]
        const edges: Edge[] = []
        const add = (id: string, type: string) => {
            const node = new Node(id, { label: id, type }, {}, id)
            nodes.push(node)
            edges.push(new Edge(`hub-${id}`, hub, node, { label: 'manages' }))
            return node
        }
        const hosts = Array.from({ length: 55 }, (_, i) => add(`host-${String(i).padStart(2, '0')}`, 'host'))
        hosts.slice(1).forEach((host, i) => edges.push(new Edge(`${hosts[i].id}-${host.id}`, hosts[i], host, { label: 'peers' })))
        const routers = [add('router-0', 'router'), add('router-1', 'router')]
        edges.push(new Edge('router-0-router-1', routers[0], routers[1], { label: 'peers' }))
        return { nodes, edges, notes: [] }
    },

    /**
     * An event's objects and their references: two detection objects both blocking the
     * same eight URLs, a file with four neighbours (one of them an email it is linked to
     * both ways), and a domain nothing references. Unplaced, for a layout to place.
     */
    objectGraph(): BuiltFixture {
        const node = (id: string, type: string, label: string) => new Node(id, { label, type }, {}, id)
        const urls = ['intgmx', 'axwscw', 'kgodir', 'nvbvod', 'qpdjrn', 'isannt', 'pofkwn', 'xlalfg']
            .map((name) => node(`url-${name}`, 'url', `c2.${name}.deadnxuyla.ru`))
        const suricata = node('suricata', 'suricata', 'suricata')
        const script = node('script', 'script', 'script')
        const email = node('email', 'email', 'Urgent: Bank Account Verification')
        const file = node('file', 'file', 'Account_Verification.docx.exe')
        const dropped = node('dropped-script', 'script', 'script')
        const key = node('registry-key', 'registry-key', 'HKCU\\SOFTWARE\\MSCall PublicKey')
        const crypto = node('crypto-material', 'crypto-material', 'crypto-material')
        const domain = node('domain-ip', 'domain-ip', 'secure-pay.com')
        const edges = [
            ...urls.flatMap((url) => [
                new Edge(`suricata-${url.id}`, suricata, url, { label: 'blocks' }),
                new Edge(`script-${url.id}`, script, url, { label: 'blocks' }),
            ]),
            new Edge('email-file', email, file, { label: 'contains' }),
            new Edge('file-email', file, email, { label: 'contained-by' }),
            new Edge('file-dropped', file, dropped, { label: 'exfiltrates-to' }),
            new Edge('file-key', file, key, { label: 'writes' }),
            new Edge('file-crypto', file, crypto, { label: 'uses' }),
        ]
        return { nodes: [...urls, suricata, script, email, file, dropped, key, crypto, domain], edges, notes: [] }
    },
}

export type FixtureName = keyof typeof fixtures
