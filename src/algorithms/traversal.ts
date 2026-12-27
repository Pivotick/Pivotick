import type { Adjacency } from './index'

/** Breadth-first traversal, yielding each newly discovered vertex and its parent. */
function* walk(graph: Adjacency, start: string, seen: Set<string>) {
    const queue = [start]
    seen.add(start)
    for (const parent of queue) {
        for (const id of graph.get(parent)!) {
            if (seen.has(id)) continue
            seen.add(id)
            queue.push(id)
            yield { id, parent }
        }
    }
}

/** Yield each component once, including isolated vertices. */
export function* connectedComponents(graph: Adjacency): Generator<string[]> {
    const seen = new Set<string>()
    for (const start of graph.keys()) {
        if (seen.has(start)) continue
        const component = [start]
        for (const { id } of walk(graph, start, seen)) component.push(id)
        yield component
    }
}

/** Return one minimum-hop path, or null if the endpoints are disconnected. */
export function shortestPath(graph: Adjacency, source: string, target: string): string[] | null {
    if (!graph.has(source) || !graph.has(target)) throw new RangeError('Unknown path endpoint')
    if (source === target) return [source]
    const parents = new Map<string, string>()
    for (const { id, parent } of walk(graph, source, new Set())) {
        parents.set(id, parent)
        if (id !== target) continue
        const path = [target]
        let current = target
        while (current !== source) {
            current = parents.get(current)!
            path.push(current)
        }
        return path.reverse()
    }
    return null
}

/** Minimum hop counts from source, omitting unreachable vertices. */
export function singleSourceShortestPathLength(graph: Adjacency, source: string): Map<string, number> {
    if (!graph.has(source)) throw new RangeError('Unknown source')
    const distances = new Map([[source, 0]])
    for (const { id, parent } of walk(graph, source, new Set())) {
        distances.set(id, distances.get(parent)! + 1)
    }
    return distances
}

function distanceStats(graph: Adjacency) {
    if (!graph.size) throw new RangeError('Expected a nonempty graph')
    let sum = 0
    let max = 0
    for (const source of graph.keys()) {
        const distances = singleSourceShortestPathLength(graph, source)
        if (distances.size !== graph.size) throw new RangeError('Expected a connected graph')
        for (const distance of distances.values()) {
            sum += distance
            max = Math.max(max, distance)
        }
    }
    return { sum, max }
}

/** Longest shortest path in a nonempty connected graph, in hops. */
export function diameter(graph: Adjacency): number {
    return distanceStats(graph).max
}

/** Mean hop count over distinct pairs in a nonempty connected graph. */
export function averageShortestPathLength(graph: Adjacency): number {
    if (graph.size === 1) return 0
    return distanceStats(graph).sum / (graph.size * (graph.size - 1))
}
