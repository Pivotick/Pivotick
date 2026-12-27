import type { Adjacency } from './index'

/** Number of distinct triangles containing each vertex. */
export function triangles(graph: Adjacency): Map<string, number> {
    // Orient edges from low to high degree, breaking ties by insertion order.
    // Only the first two vertices of a triangle can share its last as a successor.
    const ordered = [...graph.keys()].sort((a, b) => graph.get(a)!.size - graph.get(b)!.size)
    const forward = new Map<string, Set<string>>()
    const counts = new Map<string, number>()
    for (const id of ordered) {
        counts.set(id, 0)
        forward.set(id, new Set([...graph.get(id)!].filter(n => !forward.has(n))))
    }
    for (const [a, neighbors] of forward) {
        for (const b of neighbors) {
            for (const c of forward.get(b)!) {
                if (!neighbors.has(c)) continue
                for (const id of [a, b, c]) counts.set(id, counts.get(id)! + 1)
            }
        }
    }
    return counts
}

function pairs(degree: number) {
    return degree * (degree - 1) / 2
}

/** Fraction of possible edges present. */
export function density(graph: Adjacency): number {
    if (graph.size < 2) return 0
    let degrees = 0
    for (const neighbors of graph.values()) degrees += neighbors.size
    return degrees / (2 * pairs(graph.size))
}

/** Fraction of connected neighbor pairs per vertex, zero below degree two. */
export function clustering(graph: Adjacency): Map<string, number> {
    const scores = triangles(graph)
    for (const [id, neighbors] of graph) {
        scores.set(id, neighbors.size < 2 ? 0 : scores.get(id)! / pairs(neighbors.size))
    }
    return scores
}

/** Mean local clustering coefficient, including zero scores. */
export function averageClustering(graph: Adjacency): number {
    if (!graph.size) throw new RangeError('Expected a nonempty graph')
    let sum = 0
    for (const value of clustering(graph).values()) sum += value
    return sum / graph.size
}

/** Fraction of all connected triples that close into triangles. */
export function transitivity(graph: Adjacency): number {
    let triples = 0
    let closed = 0
    for (const [id, count] of triangles(graph)) {
        triples += pairs(graph.get(id)!.size)
        closed += count
    }
    return triples ? closed / triples : 0
}
