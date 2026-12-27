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
