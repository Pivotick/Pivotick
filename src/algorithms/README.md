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

| NetworkX equivalent | Pivotick result |
| --- | --- |
| [find_cliques](https://networkx.org/documentation/stable/reference/algorithms/clique.html) | `findCliques` yields each maximal clique once, including isolated nodes. A maximal clique cannot grow by adding a node. Other cliques may be larger. |
| connected_components | `connectedComponents` yields one array of IDs per connected component. |
| shortest_path | `shortestPath` returns one minimum-hop path including both endpoints, or `null` for disconnected nodes. Unknown IDs raise `RangeError`. |

Clique enumeration can take exponential time. Stop iterating once you have
enough results. For expensive queries, pass the snapshot to a Web Worker
using structured cloning. The iterators run synchronously.

To add another family such as centrality, implement pure functions in
`src/algorithms/` over the shared adjacency type, export them from its index,
and test the published entry with `npm run build && npm run test:algorithms`.
Use a separate projection for directed or weighted algorithms so those inputs
retain their direction or costs.
