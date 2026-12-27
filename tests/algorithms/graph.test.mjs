import test from 'node:test'
import assert from 'node:assert/strict'
import { toUndirected, findCliques, connectedComponents, shortestPath } from 'pivotick/algorithms'

function snapshot(ids, pairs) {
    return toUndirected({
        getNodes: () => ids.map(id => ({ id })),
        getEdges: () => pairs.map(([a, b]) => ({ from: { id: a }, to: { id: b } }))
    })
}

test('projection removes loops, parallel edges and missing endpoints, preserving isolates', () => {
    const graph = snapshot(['a', 'b', 'c'], ['aa', 'ab', 'ba', 'bc', 'cd', 'ac'])
    assert.deepEqual([...graph.get('a')], ['b', 'c'])
    assert.deepEqual([...findCliques(graph)].map(c => c.sort()), [['a', 'b', 'c']])
    assert.deepEqual([...findCliques(snapshot([], []))], [])
    assert.deepEqual([...findCliques(snapshot([''], []))], [['']])
})

test('components and unweighted shortest paths handle disconnected graphs', () => {
    const graph = snapshot(['a', 'b', 'c', 'd', 'e', 'f'], ['ab', 'bc', 'cd', 'ae', 'ed'])
    assert.deepEqual([...connectedComponents(graph)], [['a', 'b', 'e', 'c', 'd'], ['f']])
    assert.deepEqual(shortestPath(graph, 'd', 'a'), ['d', 'e', 'a'])
    assert.deepEqual(shortestPath(graph, 'a', 'a'), ['a'])
    assert.equal(shortestPath(graph, 'a', 'f'), null)
    assert.throws(() => shortestPath(graph, 'a', 'z'), RangeError)
})

test('maximal cliques match exhaustive subset search on all 1024 five-vertex graphs', () => {
    const ids = [...'abcde']
    const edges = ids.flatMap((a, i) => ids.slice(i + 1).map(b => [a, b]))
    const subset = (items, mask) => items.filter((_, i) => mask & (1 << i))
    for (let mask = 0; mask < 2 ** edges.length; mask++) {
        const graph = snapshot(ids, subset(edges, mask))
        const expected = []
        for (let bits = 1; bits < 2 ** ids.length; bits++) {
            const group = subset(ids, bits)
            const fits = id => group.every(other => id === other || graph.get(id).has(other))
            if (group.every(fits) && !ids.some(id => !group.includes(id) && fits(id))) {
                expected.push(group.join(''))
            }
        }
        const actual = [...findCliques(graph)].map(group => group.sort().join(''))
        assert.deepEqual(actual.sort(), expected.sort(), 'edge mask ' + mask)
    }
})
