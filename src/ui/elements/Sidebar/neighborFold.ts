import type { Node } from '../../../Node'
import type { Edge } from '../../../Edge'

/** One way a neighbour is joined to the centre: which way round, and the edge's label. */
export interface NeighborConnection {
    direction: 'out' | 'in' | 'none'
    label: string
}

export interface NeighborFoldInput {
    centre: Node
    /** The neighbours the panel draws, without the centre. */
    neighbours: Node[]
    /** The panel's edges: centre to neighbour, and neighbour to neighbour. */
    edges: Edge[]
    isDirected: (edge: Edge) => boolean
    typeOf: (node: Node) => string | undefined
    labelOf: (edge: Edge) => string
    /** How many links a neighbour has in the whole graph, to rank the dots past the cap. */
    degreeOf: (node: Node) => number
    nameOf: (node: Node) => string
    compare: (a: string, b: string) => number
    /** Fewer neighbours joined one way than this stay dots. */
    minSize: number
    /** Most dots drawn; the rest fold by type. */
    maxDots: number
}

export interface NeighborFold {
    /** Neighbours joined the same way, by id: their shared key. */
    connection: Map<string, string>
    /** The connections each `connection` key stands for. */
    relations: Map<string, NeighborConnection[]>
    /** Dots past the cap, by id: their type's key, or one shared key. */
    overflow: Map<string, string>
}

/** The key past-the-cap dots share when their type has too few of them. */
export const OVERFLOW_REST_KEY = '\u0000rest'

const SEP = '\u0001'

const connectionId = (connection: NeighborConnection) => `${connection.direction}${SEP}${connection.label}`

/**
 * Sort the centre's neighbours into those that fold and those that stay dots.
 *
 * A neighbour linked to another neighbour stays a dot. The others fold with the neighbours of
 * their type joined to the centre by the same edges, when there are at least `minSize` of them.
 * Past `maxDots` dots, ranked by links to other neighbours, then degree, then name, the rest fold
 * by type, and the types with too few into one group.
 */
export function foldNeighbors(input: NeighborFoldInput): NeighborFold {
    const centreId = input.centre.id
    const byId = new Map(input.neighbours.map(node => [node.id, node]))
    const connections = new Map<string, Map<string, NeighborConnection>>()
    const linkedTo = new Map<string, Set<string>>()

    for (const edge of input.edges) {
        const from = edge.from.id
        const to = edge.to.id
        if (from === to) continue
        if (from === centreId || to === centreId) {
            const other = from === centreId ? to : from
            if (!byId.has(other)) continue
            const direction = !input.isDirected(edge) ? 'none' : from === centreId ? 'out' : 'in'
            const connection: NeighborConnection = { direction, label: input.labelOf(edge) }
            const own = connections.get(other) ?? new Map<string, NeighborConnection>()
            own.set(connectionId(connection), connection)
            connections.set(other, own)
            continue
        }
        if (!byId.has(from) || !byId.has(to)) continue
        for (const [a, b] of [[from, to], [to, from]]) {
            const set = linkedTo.get(a) ?? new Set<string>()
            set.add(b)
            linkedTo.set(a, set)
        }
    }

    const buckets = new Map<string, string[]>()
    const relations = new Map<string, NeighborConnection[]>()
    for (const node of input.neighbours) {
        if (linkedTo.has(node.id)) continue
        const own = [...(connections.get(node.id) ?? new Map()).entries()]
            .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
        const type = input.typeOf(node)
        const key = [type ?? '', ...own.map(([id]) => id)].join(SEP.repeat(2))
        if (!relations.has(key)) relations.set(key, own.map(([, connection]) => connection))
        const bucket = buckets.get(key)
        if (bucket) bucket.push(node.id)
        else buckets.set(key, [node.id])
    }

    const connection = new Map<string, string>()
    for (const [key, ids] of buckets) {
        if (ids.length < input.minSize) {
            relations.delete(key)
            continue
        }
        for (const id of ids) connection.set(id, key)
    }

    const overflow = new Map<string, string>()
    const dots = input.neighbours.filter(node => !connection.has(node.id))
    if (dots.length > input.maxDots) {
        const ranked = dots
            .map(node => ({ node, links: linkedTo.get(node.id)?.size ?? 0, degree: input.degreeOf(node), name: input.nameOf(node) }))
            .sort((a, b) => b.links - a.links || b.degree - a.degree || input.compare(a.name, b.name))
        const past = ranked.slice(input.maxDots).map(entry => entry.node)
        const byType = new Map<string, string[]>()
        for (const node of past) {
            const type = input.typeOf(node) ?? ''
            const ids = byType.get(type)
            if (ids) ids.push(node.id)
            else byType.set(type, [node.id])
        }
        for (const [type, ids] of byType) {
            const key = ids.length >= input.minSize ? `type${SEP}${type}` : OVERFLOW_REST_KEY
            for (const id of ids) overflow.set(id, key)
        }
    }

    return { connection, relations, overflow }
}

export interface RingOrder {
    /** Neighbour ids, slot by slot. */
    order: string[]
    /** Members of the groups in the ring's upper half, whose labels go above them. */
    upper: Set<string>
}

/**
 * The neighbours in the order they go round the ring, which follows the order of their edges.
 * A group takes one slot, so its members stay together. Groups are spread evenly between the
 * dots, turned to sit as near the top and bottom as they can: a group's label runs sideways,
 * and there it has the panel's whole width. The largest group gets the best slot.
 */
export function ringOrder(neighbours: Node[], fold: NeighborFold): RingOrder {
    const groups = new Map<string, string[]>()
    const dots: string[] = []
    for (const node of neighbours) {
        const connectionKey = fold.connection.get(node.id)
        const overflowKey = fold.overflow.get(node.id)
        const key = connectionKey !== undefined ? `c${SEP}${connectionKey}` : overflowKey !== undefined ? `o${SEP}${overflowKey}` : undefined
        if (key === undefined) {
            dots.push(node.id)
            continue
        }
        const members = groups.get(key)
        if (members) members.push(node.id)
        else groups.set(key, [node.id])
    }
    const slots = [...groups.values()].sort((a, b) => b.length - a.length)
    const total = slots.length + dots.length
    if (slots.length === 0) return { order: dots, upper: new Set() }

    // The ring places slot i at (i + 0.5) / total of a turn, clockwise from the top.
    const sideways = (i: number) => Math.abs(Math.sin((i + 0.5) * 2 * Math.PI / total))
    let best: number[] = []
    let bestScore = Infinity
    for (let offset = 0; offset < Math.ceil(total / slots.length); offset++) {
        const at = slots.map((_, g) => Math.floor(offset + g * total / slots.length) % total)
        const score = at.reduce((sum, i) => sum + sideways(i), 0)
        if (score < bestScore - 1e-9) {
            best = at
            bestScore = score
        }
    }
    best.sort((a, b) => sideways(a) - sideways(b) || a - b)

    const groupAt = new Map(best.map((slot, g) => [slot, slots[g]]))
    const order: string[] = []
    const upper = new Set<string>()
    let dot = 0
    for (let i = 0; i < total; i++) {
        const group = groupAt.get(i)
        if (!group) {
            order.push(dots[dot++])
            continue
        }
        order.push(...group)
        if (Math.cos((i + 0.5) * 2 * Math.PI / total) > 0) group.forEach(id => upper.add(id))
    }
    return { order, upper }
}
