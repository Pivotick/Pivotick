import test from 'node:test'
import assert from 'node:assert/strict'
import {
    toUndirected, findCliques, connectedComponents, shortestPath,
    singleSourceShortestPathLength, diameter, averageShortestPathLength,
    degreeCentrality, closenessCentrality, betweennessCentrality, eigenvectorCentrality, pageRank,
    triangles, clustering, averageClustering, transitivity, density,
    bridges, articulationPoints, coreNumber, isBipartite,
} from 'pivotick/algorithms'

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

// Two triangles joined by one bridge, plus an isolated vertex.
// Reference values use NetworkX 3.7 defaults for an unweighted Graph.
const joined = snapshot([...'abcdefg'], ['ab', 'ac', 'bc', 'cd', 'de', 'df', 'ef'])

function checkScores(actual, expected, tolerance = 1e-12) {
    assert.equal(actual.size, expected.length)
    expected.forEach((value, index) => {
        const id = 'abcdefg'[index]
        assert.ok(Math.abs(actual.get(id) - value) < tolerance, `${id}: ${actual.get(id)} vs ${value}`)
    })
}

test('centrality uses the full graph for normalization and splits ties', () => {
    checkScores(degreeCentrality(joined), [1/3, 1/3, 1/2, 1/2, 1/3, 1/3, 0])
    checkScores(closenessCentrality(joined), [5/12, 5/12, 25/42, 25/42, 5/12, 5/12, 0])
    checkScores(betweennessCentrality(joined), [0, 0, 0.4, 0.4, 0, 0, 0])
    const square = snapshot([...'abcd'], ['ab', 'bc', 'cd', 'da'])
    checkScores(betweennessCentrality(square), [1/6, 1/6, 1/6, 1/6])
})

test('power iteration handles dangling nodes, convergence limits and invalid options', () => {
    const low = 0.14242482985865576
    const high = 0.2029550284457344
    checkScores(pageRank(joined), [low, low, high, high, low, low, 0.024390623673908044])
    checkScores(pageRank(joined, { alpha: 0 }), Array(7).fill(1/7))
    const side = Math.sqrt(1/8)
    checkScores(eigenvectorCentrality(joined, { tolerance: 1e-11 }),
        [side, side, 0.5, 0.5, side, side, 0], 1e-9)
    for (const algorithm of [pageRank, eigenvectorCentrality]) {
        assert.throws(() => algorithm(joined, { maxIterations: 1 }), /did not converge/)
        assert.throws(() => algorithm(joined, { tolerance: 0 }), RangeError)
        assert.throws(() => algorithm(joined, { maxIterations: 1.5 }), RangeError)
    }
    assert.throws(() => pageRank(joined, { alpha: 1 }), RangeError)
})

test('local clustering, global transitivity and density use different denominators', () => {
    checkScores(triangles(joined), [1, 1, 1, 1, 1, 1, 0])
    checkScores(clustering(joined), [1, 1, 1/3, 1/3, 1, 1, 0])
    assert.ok(Math.abs(averageClustering(joined) - 2/3) < 1e-12)
    assert.equal(transitivity(joined), 0.6)
    assert.equal(density(joined), 1/3)
})

test('hop counts omit unreachable nodes and global distances require connectivity', () => {
    assert.deepEqual(Object.fromEntries(singleSourceShortestPathLength(joined, 'a')),
        { a: 0, b: 1, c: 1, d: 2, e: 3, f: 3 })
    assert.throws(() => singleSourceShortestPathLength(joined, 'unknown'), RangeError)
    const chain = snapshot([...'abcd'], ['ab', 'bc', 'cd'])
    assert.equal(diameter(chain), 3)
    assert.equal(averageShortestPathLength(chain), 5/3)
    for (const algorithm of [diameter, averageShortestPathLength]) {
        assert.throws(() => algorithm(joined), RangeError)
        assert.throws(() => algorithm(new Map()), RangeError)
        assert.equal(algorithm(snapshot(['a'], [])), 0)
    }
})

test('cuts distinguish DFS roots, cycle edges, and disconnected components', () => {
    assert.deepEqual(bridges(joined), [['c', 'd']])
    assert.deepEqual(articulationPoints(joined).sort(), ['c', 'd'])
    const forest = snapshot(['', 'a', 'b', 'c', 'd'], [['', 'a'], ['', 'b'], 'cd'])
    assert.deepEqual(articulationPoints(forest), [''])
    assert.equal(bridges(forest).length, 3)
    assert.equal(isBipartite(forest), true)
    assert.equal(isBipartite(snapshot([...'abcd'], ['bc', 'cd', 'db'])), false)
})

test('core peeling cascades down a tail without removing the triangle', () => {
    const graph = snapshot([...'abcdefg'], ['ab', 'bc', 'ca', 'cd', 'de', 'ef'])
    checkScores(coreNumber(graph), [2, 2, 2, 1, 1, 1, 0])
    checkScores(coreNumber(joined), [2, 2, 2, 2, 2, 2, 0])
})

test('degenerate graphs have explicit conventions', () => {
    const empty = new Map()
    assert.equal(density(empty), 0)
    assert.equal(transitivity(empty), 0)
    assert.equal(isBipartite(empty), true)
    assert.deepEqual(pageRank(empty), empty)
    assert.throws(() => eigenvectorCentrality(empty), RangeError)
    assert.throws(() => averageClustering(empty), RangeError)
    checkScores(degreeCentrality(snapshot(['a'], [])), [1])
})
