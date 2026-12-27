# Pivotick

Pivotick is a hackable TypeScript graph visualization library built on top of [D3 force simulations](https://d3js.org/d3-force/simulation). It renders directed or undirected graphs with interactive controls, force simulation, tree layout support, and optional UI elements such as a sidebar, a data table, context menus and tooltips.

It also does the thing it is named for: a **pivot** fetches more graph from wherever your data lives, stages the results as candidates you triage rather than dropping them on the canvas, and can write back what you keep — with an undo history over everything the canvas holds.

![Pivotick Full UI](./docs/pictures/graph-full-ui.png)

## Core Features

- Directed and undirected graph rendering
- Pivots — run an enrichment against what is on the canvas, triage the results in a dock pane, and ingest only what you keep
- Saving a pivot's results back to the system they came from, with a ledger of what has crossed and what has not
- Undo and redo over what the canvas holds — ingests, deletions, hides and hand-drawn elements — as one timeline
- Provenance: every node and edge knows which sources vouch for it, and one source's contribution can be dropped
- Force-based simulation with optional worker support
- Tree/hierarchy layout support, with the hierarchy inferred or declared by the data
- Self-tuning force layout, or hand-tuned from the Physics flyout
- A data table docked under the canvas, sharing one selection with the canvas and the sidebar
- Minimap, a multi-key filtering legend and a declarative filter panel
- Edge layers — edges keyed by kind, styled per kind and switched on and off without moving the graph
- Different UI modes (`full`, `light`, `viewer`, `static`)
- Configurable node/edge styles, labels, rim badges, and callbacks
- Interactive editing — node editing and edge creation (drag or click) with validation and enrichment hooks
- Extensible plugin API for adding custom UI, including your own mode on the left rail


## Projects using Pivotick

Pivotick helps the community explore connected data across threat intelligence,
vulnerability research and security investigations. Discover the projects listed in
[our community showcase](https://github.com/Pivotick/Pivotick/issues/34):

| Project | What it does |
| --- | --- |
| [Rulezet](https://rulezet.org/) | Explore, share and manage cybersecurity detection rules. |
| [CTI Transmute](https://cti-transmute.org/) | Convert cyber threat intelligence between MISP and STIX formats. |
| [CPE Editor](https://cpe.gcve.eu/) · [Source code](https://github.com/gcve-eu/cpe-editor) | Search and edit Common Platform Enumeration (CPE) entries. |
| [Vulnerability-Lookup](https://www.vulnerability-lookup.org/) · [CIRCL instance](https://vulnerability.circl.lu/) | Collect, correlate and share vulnerability information. |
| [AIL Project](https://www.ail-project.org/) | Collect, crawl and analyse unstructured data for threat intelligence. |
| [Threat Actor Explorer](https://github.com/adulau/threat-actor-explorer) | Explore threat actors from the MISP galaxy dataset in your browser. |
| [FlowIntel](https://flowintel.org/) | Organize security investigations, cases and analyst tasks. |
| [CIRCL](https://www.circl.lu/projects/) | Discover open-source cybersecurity projects maintained by CIRCL. |
| [MISP](https://www.misp-project.org/) | Share, store and correlate threat intelligence using open standards. |
| [offensive.agency Graph](https://www.offensive.agency/graph) | Visualize observed relationships between exposed AI agents and internet infrastructure. |

**Building something with Pivotick?** We'd love to feature it here! Share your project's
name, a link and a short description of how you use Pivotick in
[issue #34](https://github.com/Pivotick/Pivotick/issues/34). Projects of all sizes are welcome.

Browse the [project showcase in the documentation](https://pivotick.github.io/Pivotick/projects-using-pivotick).

## Getting Started

### Basic Usage

Pivotick can be used either as a modern JavaScript module or directly in the browser via a script tag.

```js
import { Pivotick } from 'pivotick'
import 'pivotick/dist/pivotick.css'

new Pivotick({
  container: document.getElementById('app'),
  data: {
    nodes: [
      { id: 1, data: { label: 'A' } },
      { id: 2, data: { label: 'B' } }
    ],
    edges: [
      { from: 1, to: 2 }
    ]
  }
})
```

## Installation

```bash
npm install pivotick
```

### 1. Use a GitHub Release (no build required)

If you don’t want to build the project yourself, download the latest release from GitHub.

Steps:

1. Go to the Releases page of the repository
1. Download the latest dist bundle
1. Extract it into your project

You should get files like:
```
pivotick.es.js
pivotick.umd.js
pivotick.iife.js
pivotick.css
```

Then use them depending on your environment:

**ES Module (recommended)**
```js
import { Pivotick } from 'pivotick'
import 'pivotick/dist/pivotick.css'

const app = new Pivotick({
    container: document.getElementById('app'),
    data: {
        nodes: [
            { id: 1, data: { label: 'A' } },
            { id: 2, data: { label: 'B' } }
        ],
        edges: [
            { from: 1, to: 2 }
        ]
    }
})
```

Browser (IIFE / UMD)
```html
<!DOCTYPE html>
<html>
  <head>
    <link rel="stylesheet" href="/assets/pivotick.css" />
    <script src="/assets/pivotick.iife.js"></script>
  </head>
  <body>
    <div id="app"></div>

    <script>
      const app = new Pivotick({
        container: document.getElementById('app'),
        data: {
          nodes: [
            { id: 1, data: { label: 'A' } },
            { id: 2, data: { label: 'B' } }
          ],
          edges: [
            { from: 1, to: 2 }
          ]
        }
      })
    </script>
  </body>
</html>
```

### 2. Build from source (recommended for development)
Use this if you want full control over the library or need to modify it.

```bash
git clone https://github.com/pivotick/pivotick.git
cd pivotick
npm install
npm run build
```

After building, the compiled files will be available in:
```
dist/
```

You can then import them directly depending on your environment:

**ES Module**
```js
import { Pivotick } from './dist/pivotick.es.js'
import './dist/pivotick.css'
```

**Browser build**
```html
<script src="./dist/pivotick.iife.js"></script>
```

## Graph algorithms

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

## Styling

Pivotick comes with default styles included in `pivotick.css`:

You can customize the look in two ways:
- Use Pivotick's [built-in classes](/ui-styling#classes).
- Override styles using [CSS variables](/ui-styling#css-vars).

```css
:root {
  --pvt-node-color: #FDDA24;
  --pvt-node-stroke: #000000;
  --pvt-edge-stroke: #EF3340;
}

.pvt-node circle {
  fill: cyan;
}
```

## Docs & API Reference
- Full documentation: https://pivotick.github.io/Pivotick/
- Typed API reference: https://pivotick.github.io/Pivotick/api/html/classes/Pivotick.html


## Project Scripts
```bash
npm run dev               # Start Vite dev server
npm run build             # Build full project (types + all bundles)
npm run build:es          # Build ES module bundle
npm run build:browser     # Build browser (UMD + IIFE) bundle
npm run build:worker      # Build worker bundle
npm run preview           # Preview production build

npm run lint              # Run ESLint
npm run lint_fix          # Fix lint issues

npm run vitepress:dev     # Run documentation site locally
npm run vitepress:build   # Build documentation site
npm run vitepress:preview # Preview documentation build

npm run typedoc:dev       # Watch TypeDoc output
npm run typedoc:build     # Generate API docs

npm run docs:build        # Build full documentation (typedoc + vitepress)
```

## Contributing
1. Create a branch
1. Run `npm run build` and `npm run lint`
1. Open a pull request with a concise summary of behavior and API changes
1. Keep PRs focused and small
