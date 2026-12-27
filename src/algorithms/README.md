# Graph algorithms

Import the optional ESM entry separately. It runs in JavaScript without Python,
the DOM or a live simulation. For example, to find overlapping groups of
mutually adjacent nodes in an existing Pivotick graph:

```ts
import { toUndirected, findCliques, connectedComponents, shortestPath } from 'pivotick/algorithms'

const snapshot = toUndirected(graph)
for (const ids of findCliques(snapshot)) {
    if (ids.length >= 3) console.log(ids)
}
const components = [...connectedComponents(snapshot)]
const path = shortestPath(snapshot, 'alice', 'bob') // use IDs from your graph
```

`toUndirected` reads `getNodes()` and `getEdges()` once. It ignores direction,
parallel edges, loops and endpoints outside the node set. Rebuild the snapshot
after edits. Treat its map and neighbor sets as read-only during analysis.

## Choosing an algorithm

These 20 functions cover common tasks on simple, unweighted, undirected graphs.
The names below correspond to [NetworkX](https://networkx.org/documentation/stable/reference/algorithms/index.html)
operations with their default normalization. The TypeScript API accepts the
snapshot first. Per-node scores and distances are `Map<string, number>` values.

### Paths and distances

| NetworkX | Pivotick | Result |
| --- | --- | --- |
| shortest_path | `shortestPath(g, source, target)` | One minimum-hop path including both endpoints, or `null` if disconnected. |
| single_source_shortest_path_length | `singleSourceShortestPathLength(g, source)` | Hop counts for reachable nodes, including zero for the source. |
| diameter | `diameter(g)` | Largest distance between two nodes. |
| average_shortest_path_length | `averageShortestPathLength(g)` | Mean distance over distinct pairs. |

Unknown node IDs raise `RangeError`. Diameter and average path length require
a connected, nonempty graph and raise `RangeError` otherwise. Both return zero
for a single node.

### Connectivity and cohesive groups

| NetworkX | Pivotick | Result |
| --- | --- | --- |
| connected_components | `connectedComponents(g)` | Iterator over arrays of connected IDs, including isolates. |
| find_cliques | `findCliques(g)` | Iterator over maximal cliques. No node can join a maximal clique, though a larger clique may exist elsewhere. |
| bridges | `bridges(g)` | Array of endpoint pairs. Removing any one of these edges increases the component count. |
| articulation_points | `articulationPoints(g)` | Array of node IDs whose individual removal increases the component count. |
| is_bipartite | `isBipartite(g)` | Whether every edge can run between two disjoint groups. |
| core_number | `coreNumber(g)` | Largest minimum degree of a subgraph containing each node. |

### Centrality

| NetworkX | Pivotick | Result |
| --- | --- | --- |
| degree_centrality | `degreeCentrality(g)` | Neighbor count divided by the number of other nodes. A lone node scores one. |
| closeness_centrality | `closenessCentrality(g)` | Inverse mean distance to reachable nodes, scaled by the fraction reachable. Isolates score zero. |
| betweenness_centrality | `betweennessCentrality(g)` | Normalized shortest-path credit, split across tied paths and excluding endpoints. |
| pagerank | `pageRank(g, options?)` | Probability scores with uniform teleportation and redistribution from isolates. |
| eigenvector_centrality | `eigenvectorCentrality(g, options?)` | Unit-length vector of scores influenced by neighbors' scores. Requires a nonempty graph. |

PageRank and eigenvector centrality start uniformly and stop when the mean
absolute change falls below `tolerance` (default 1e-6). Both throw if convergence
takes more than `maxIterations` (default 100). PageRank also accepts a damping
factor `alpha` in [0, 1), default 0.85. On disconnected graphs, eigenvector
centrality can concentrate on the dominant component.

```ts
import { pageRank, articulationPoints } from 'pivotick/algorithms'

const scores = pageRank(snapshot, { alpha: 0.85, maxIterations: 200 })
const topFive = [...scores].sort((a, b) => b[1] - a[1]).slice(0, 5)
const cutNodes = new Set(articulationPoints(snapshot))
graph.emphasiseElements(graph.getMutableNodes().filter(node => cutNodes.has(node.id)))
```

### Clustering and density

| NetworkX | Pivotick | Result |
| --- | --- | --- |
| triangles | `triangles(g)` | Triangle count per node. Each triangle contributes to three counts. |
| clustering | `clustering(g)` | Fraction of neighbor pairs linked to one another, zero for degree below two. |
| average_clustering | `averageClustering(g)` | Mean local clustering including zeros. Requires a nonempty graph. |
| transitivity | `transitivity(g)` | Fraction of connected triples that form triangles, zero if no triples exist. |
| density | `density(g)` | Fraction of possible edges present, zero for fewer than two nodes. |

## Performance

All calls run synchronously. Clique enumeration can take exponential time.
Stop iterating once you have enough results. Betweenness, closeness, diameter
and average path length each run a traversal per source. For larger graphs,
pass the snapshot to a Web Worker using structured cloning.

To add another family, implement pure functions in `src/algorithms/` over the
shared adjacency type, export them from its index, and test the published
entry with `npm run build && npm run test:algorithms`. Directed and weighted
algorithms need a separate projection to retain direction or costs.
