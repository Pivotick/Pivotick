import type { Adjacency } from './index'
import { singleSourceShortestPathLength } from './traversal'

/** Fraction of other vertices adjacent to each vertex. A lone vertex scores one. */
export function degreeCentrality(graph: Adjacency): Map<string, number> {
    const scores = new Map<string, number>()
    for (const [id, neighbors] of graph) {
        scores.set(id, graph.size === 1 ? 1 : neighbors.size / (graph.size - 1))
    }
    return scores
}

/** Reciprocal mean distance scaled by the fraction of vertices reachable. */
export function closenessCentrality(graph: Adjacency): Map<string, number> {
    const scores = new Map<string, number>()
    for (const id of graph.keys()) {
        const distances = singleSourceShortestPathLength(graph, id)
        let sum = 0
        for (const distance of distances.values()) sum += distance
        const reachable = distances.size - 1
        scores.set(id, sum ? (reachable / sum) * (reachable / (graph.size - 1)) : 0)
    }
    return scores
}

/** Normalized Brandes betweenness, splitting credit across tied shortest paths. */
export function betweennessCentrality(graph: Adjacency): Map<string, number> {
    const scores = new Map<string, number>()
    for (const id of graph.keys()) scores.set(id, 0)
    if (graph.size < 3) return scores

    // Both orientations of every pair contribute to the sum.
    const scale = 1 / ((graph.size - 1) * (graph.size - 2))
    for (const source of graph.keys()) {
        const order = [source]
        const distance = new Map([[source, 0]])
        const paths = new Map([[source, 1]])
        const parents = new Map<string, string[]>()
        for (const id of order) {
            const next = distance.get(id)! + 1
            for (const neighbor of graph.get(id)!) {
                if (!distance.has(neighbor)) {
                    order.push(neighbor)
                    distance.set(neighbor, next)
                    paths.set(neighbor, 0)
                    parents.set(neighbor, [])
                }
                if (distance.get(neighbor) !== next) continue
                parents.get(neighbor)!.push(id)
                paths.set(neighbor, paths.get(neighbor)! + paths.get(id)!)
            }
        }

        // Propagate dependency back through the shortest-path DAG.
        const dependency = new Map<string, number>()
        for (const id of order.reverse()) {
            if (id === source) break
            const credit = dependency.get(id) ?? 0
            scores.set(id, scores.get(id)! + credit * scale)
            for (const parent of parents.get(id)!) {
                const share = paths.get(parent)! / paths.get(id)!
                dependency.set(parent, (dependency.get(parent) ?? 0) + share * (1 + credit))
            }
        }
    }
    return scores
}

export interface IterationOptions {
    /** Stop when the mean absolute change falls below this value. Default 1e-6. */
    tolerance?: number
    /** Limit on power iterations. Default 100. */
    maxIterations?: number
}

function iterate(graph: Adjacency, options: IterationOptions,
    step: (scores: Map<string, number>) => Map<string, number>) {
    const { tolerance = 1e-6, maxIterations = 100 } = options
    if (!Number.isFinite(tolerance) || tolerance <= 0 ||
        !Number.isSafeInteger(maxIterations) || maxIterations < 1) {
        throw new RangeError('Expected a positive tolerance and a positive integer iteration limit')
    }
    let scores = new Map<string, number>()
    for (const id of graph.keys()) scores.set(id, 1 / graph.size)
    if (!graph.size) return scores
    for (let i = 0; i < maxIterations; i++) {
        const next = step(scores)
        let change = 0
        for (const [id, value] of next) change += Math.abs(value - scores.get(id)!)
        if (change < graph.size * tolerance) return next
        scores = next
    }
    throw new Error(`Power iteration did not converge in ${maxIterations} iterations`)
}

/** Uniform teleportation and uniform redistribution of dangling node mass. */
export function pageRank(graph: Adjacency, options: IterationOptions & { alpha?: number } = {}): Map<string, number> {
    const { alpha = 0.85 } = options
    if (!(alpha >= 0 && alpha < 1)) throw new RangeError('Expected alpha in [0, 1)')
    return iterate(graph, options, scores => {
        let dangling = 0
        for (const [id, neighbors] of graph) {
            if (!neighbors.size) dangling += scores.get(id)!
        }
        const base = (1 - alpha + alpha * dangling) / graph.size
        const next = new Map<string, number>()
        for (const [id, neighbors] of graph) {
            let value = base
            for (const neighbor of neighbors) {
                value += alpha * scores.get(neighbor)! / graph.get(neighbor)!.size
            }
            next.set(id, value)
        }
        return next
    })
}

/** Unit-length principal eigenvector, using A + I to avoid bipartite oscillation. */
export function eigenvectorCentrality(graph: Adjacency, options: IterationOptions = {}): Map<string, number> {
    if (!graph.size) throw new RangeError('Expected a nonempty graph')
    return iterate(graph, options, scores => {
        const next = new Map<string, number>()
        let squaredNorm = 0
        for (const [id, neighbors] of graph) {
            let value = scores.get(id)!
            for (const neighbor of neighbors) value += scores.get(neighbor)!
            squaredNorm += value * value
            next.set(id, value)
        }
        const norm = Math.sqrt(squaredNorm)
        for (const [id, value] of next) next.set(id, value / norm)
        return next
    })
}
