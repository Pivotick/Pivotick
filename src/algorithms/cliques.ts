import type { Adjacency } from './index'

function intersect(a: Set<string>, b: ReadonlySet<string>) {
    const result = new Set<string>()
    for (const id of a.size < b.size ? a : b) {
        if (a.has(id) && b.has(id)) result.add(id)
    }
    return result
}

function frame(graph: Adjacency, candidates: Set<string>, excluded: Set<string>) {
    // Every remaining maximal clique contains the pivot or one of its non-neighbors.
    const pivot = candidates.values().next().value as string
    const neighbors = graph.get(pivot)!
    const branches = [...candidates].filter(id => !neighbors.has(id))
    return { candidates, excluded, branches }
}

/** Enumerate maximal (not necessarily maximum) cliques with iterative Bron–Kerbosch. */
export function* findCliques(graph: Adjacency): Generator<string[]> {
    if (!graph.size) return
    const clique: string[] = []
    const stack = [frame(graph, new Set(graph.keys()), new Set())]
    while (stack.length) {
        const { candidates, excluded, branches } = stack[stack.length - 1]
        const id = branches.pop()
        if (id === undefined) {
            stack.pop()
            clique.pop()
            continue
        }
        // Move this branch to the excluded set for its siblings.
        candidates.delete(id)
        excluded.add(id)
        const neighbors = graph.get(id)!
        const next = intersect(candidates, neighbors)
        const previous = intersect(excluded, neighbors)
        if (next.size) {
            clique.push(id)
            stack.push(frame(graph, next, previous))
        } else if (!previous.size) {
            yield [...clique, id]
        }
    }
}
