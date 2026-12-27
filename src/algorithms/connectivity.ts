import type { Adjacency } from './index'

/** Whether every component admits a two-coloring. */
export function isBipartite(graph: Adjacency): boolean {
    const colors = new Map<string, boolean>()
    for (const root of graph.keys()) {
        if (colors.has(root)) continue
        colors.set(root, true)
        const queue = [root]
        for (const id of queue) {
            const color = colors.get(id)!
            for (const neighbor of graph.get(id)!) {
                if (colors.get(neighbor) === color) return false
                if (colors.has(neighbor)) continue
                colors.set(neighbor, !color)
                queue.push(neighbor)
            }
        }
    }
    return true
}

/** Largest k such that the vertex belongs to a subgraph of minimum degree k. */
export function coreNumber(graph: Adjacency): Map<string, number> {
    const degree = new Map<string, number>()
    const buckets: Set<string>[] = []
    for (const [id, neighbors] of graph) {
        degree.set(id, neighbors.size)
        buckets[neighbors.size] ??= new Set()
        buckets[neighbors.size].add(id)
    }
    // Peel in degree order. The current bucket also visits vertices moved
    // into it while peeling. Never reduce a neighbor below the current core.
    for (let k = 0; k < buckets.length; k++) {
        if (!buckets[k]) continue
        for (const id of buckets[k]) {
            for (const neighbor of graph.get(id)!) {
                const d = degree.get(neighbor)!
                if (d <= k) continue
                buckets[d].delete(neighbor)
                buckets[d - 1] ??= new Set()
                buckets[d - 1].add(neighbor)
                degree.set(neighbor, d - 1)
            }
        }
    }
    return degree
}

// Iterative depth-first search. A child's low value is the earliest ancestor
// reachable from its subtree without retracing the tree edge to its parent.
function cuts(graph: Adjacency) {
    const points = new Set<string>()
    const edges: [string, string][] = []
    const discovery = new Map<string, number>()
    function visit(id: string) {
        const time = discovery.size
        discovery.set(id, time)
        return { id, time, low: time, children: 0, neighbors: graph.get(id)!.values() }
    }

    for (const root of graph.keys()) {
        if (discovery.has(root)) continue
        const stack = [visit(root)]
        while (stack.length) {
            const current = stack[stack.length - 1]
            const parent = stack[stack.length - 2]
            const next = current.neighbors.next()
            if (!next.done) {
                if (next.value === parent?.id) continue
                const time = discovery.get(next.value)
                if (time === undefined) {
                    current.children++
                    stack.push(visit(next.value))
                } else {
                    current.low = Math.min(current.low, time)
                }
                continue
            }

            stack.pop()
            if (!parent) {
                if (current.children > 1) points.add(root)
                continue
            }
            parent.low = Math.min(parent.low, current.low)
            if (current.low > parent.time) edges.push([parent.id, current.id])
            if (parent.id !== root && current.low >= parent.time) points.add(parent.id)
        }
    }
    return { points, edges }
}

/** Each edge whose removal increases the number of components, once. */
export function bridges(graph: Adjacency): [string, string][] {
    return cuts(graph).edges
}

/** Vertices whose removal increases the number of components. */
export function articulationPoints(graph: Adjacency): string[] {
    return [...cuts(graph).points]
}
