export { findCliques } from './cliques'
export { connectedComponents, shortestPath } from './traversal'

export type Adjacency = ReadonlyMap<string, ReadonlySet<string>>

interface Vertex {
    id: string
}

/** Project the public node set onto a simple undirected graph, ignoring edge direction. */
export function toUndirected(graph: {
    getNodes(): readonly Vertex[]
    getEdges(): readonly { from: Vertex, to: Vertex }[]
}): Adjacency {
    const neighbors = new Map<string, Set<string>>()
    for (const { id } of graph.getNodes()) neighbors.set(id, new Set())
    for (const { from, to } of graph.getEdges()) {
        const a = neighbors.get(from.id)
        const b = neighbors.get(to.id)
        if (!a || !b || a === b) continue
        a.add(to.id)
        b.add(from.id)
    }
    return neighbors
}
