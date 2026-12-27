// #region analysis
import { toUndirected, findCliques, connectedComponents, shortestPath } from 'pivotick/algorithms'

// The topology stays fixed, so all three queries can share one snapshot.
export function analyze(graph) {
    const snapshot = toUndirected(graph)
    return {
        cliques: [...findCliques(snapshot)].map(ids => ids.sort()).sort(),
        components: [...connectedComponents(snapshot)].map(ids => ids.sort()),
        path: (from, to) => shortestPath(snapshot, from, to),
    }
}
// #endregion analysis

// #region highlight
export function highlight(graph, ids) {
    if (!ids) {
        graph.clearEmphasis()
        return
    }

    // A shortest path in an unweighted graph cannot have a shortcut between
    // nonconsecutive vertices. All edges within the result belong to the path.
    const members = new Set(ids)
    const nodes = graph.getMutableNodes().filter(node => members.has(node.id))
    const edges = graph.getMutableEdges().filter(edge =>
        members.has(edge.from.id) && members.has(edge.to.id))
    graph.emphasiseElements([...nodes, ...edges])
}
// #endregion highlight

// #region data
const positions = {
    A: [0, 80], B: [100, 0], C: [100, 160], D: [200, 80],
    E: [300, 0], F: [300, 160], G: [400, 80],
    H: [520, 0], I: [520, 160], J: [620, 80],
}

export const data = {
    nodes: Object.entries(positions).map(([id, [fx, fy]]) => ({
        id, fx, fy, style: { text: id },
    })),
    edges: ['AB', 'AC', 'BC', 'BD', 'CD', 'DE', 'DF', 'EF', 'EG', 'FG', 'HI', 'HJ', 'IJ']
        .map(([from, to]) => ({ from, to })),
}

export const options = {
    isDirected: false,
    UI: { mode: 'static' },
    render: {
        minLabelFontSize: 0,
        defaultNodeStyle: {
            shape: 'circle', size: 34, color: '#086b71', strokeColor: '#0d9488',
            textColor: '#fff', textVerticalShift: 0, textFontSize: 26,
        },
        defaultEdgeStyle: { strokeColor: '#0d9488', strokeWidth: 5 },
    },
}
// #endregion data
