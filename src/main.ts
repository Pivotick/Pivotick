/* eslint-disable */
// @ts-nocheck
import { Pivotick, Node, Edge, ColorPaletteMapper } from './index'
import { compass, addCircle, focusElement } from './ui/icons'

import {graph as vtGraph} from './vt-graph'
import { graph as ailGraph } from './ail-graph'
import { graph as ail2Graph } from './ail-graph2'
import { Simulation } from './Simulation'
import type { SimulationOptions } from './interfaces/SimulationOptions'


/**
 * Example of creating a graph instance and adding nodes/edges.
 * This is just a simple demo usage; your users will build on this.
 */
export function createSampleGraph(): Pivotick {
    const container = document.getElementById('app')!

    // const N = 10
    // const nodes = [...Array(N).keys()].map(i => (
    //     new Node(i.toString(),
    //         {
    //             label: `Node ${i}`,
    //             type: Math.random() < 0.8 ? 'leaf' : 'hub'
    //         },
    //         {
    //         }
    //     )
    // ))
    // const edges = [...Array(N).keys()]
    //     .filter(id => id)
    //     .map(id => {
    //         const source = nodes[id]
    //         const target = nodes[Math.round(Math.random() * (id - 1))]
    //         return new Edge(`${id}-${target.id}`, source, target, { relation: 'connects to' })
    //     })
    // const edges = []
    // edges.push(new Edge('0-0', nodes[0], nodes[0], { relation : 'self-loop'}))
    // edges.push(new Edge('a-b', nodes[3], nodes[2], { relation : 'a'}))
    // edges.push(new Edge('b-a', nodes[2], nodes[3], { relation : 'b'}))
    // edges.push(new Edge('0-1', nodes[0], nodes[1], { relation : 'a'}))
    // edges.push(new Edge('1-0', nodes[1], nodes[0], { relation : 'b'}))


    const N = 64
    // const N = 1000
    const createNodes = (n=N): Node[] => {
        return Array.from({ length: n }, (_, i) => new Node(`n${i + 1}`, { label: `Node ${i}`, type: `${i % Math.floor(n / 10) }`}))
    }
    const topologies = {
        custom: (() => {
            const nodes = [...Array(N).keys()].map(i => (
                new Node(i.toString(),
                    {
                        label: `Node ${i}`,
                        type: Math.random() < 0.8 ? 'leaf' : 'hub',
                    },
                    {
                        // iconUnicode: `\uf007`,
                        // iconClass: `fa-solid fa-user`,
                        svgIcon: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"><path fill="currentColor" d="M16.5 14h1v-1.5H19v-1h-1.5V10h-1v1.5H15v1h1.5zM11 15h1.5v-2.25L14.25 15h1.825l-2.325-3l2.325-3H14.25l-1.75 2.25V9H11zm-5 0h4v-3.5H7.5v-1H10V9H6v3.5h2.5v1H6zm-3 6V3h18v18zm2-2h14V5H5zm0 0V5z" /></svg>',
                        // imagePath: '/vite.svg'
                    }
                )
            ))
            const edges = [...Array(N).keys()]
                .filter(id => id)
                .map(id => {
                    const source = nodes[id]
                    const target = nodes[Math.round(Math.random() * (id - 1))]
                    return new Edge(`${id}-${target.id}`, source, target, { label: 'connected-to', mstart: Math.random() < 0.5 ? 'circle' : 'diamond', mend: Math.random() < 0.5 ? 'arrow' : 'circle', data: '' }, { edge: { dashed: Math.random() < 0.5 }})
                })
            if (!nodes[0] || !nodes[1] || !nodes[2]) {
                return { nodes, edges }
            }
            // edges = []
            edges.push(new Edge('0-0', nodes[0], nodes[0], { label : 'self-loop'}))
            // edges.push(new Edge('a-b', nodes[3], nodes[2], { label : 'a'}))
            // edges.push(new Edge('b-a', nodes[2], nodes[3], { label : 'b'}))
            edges.push(new Edge('0-1', nodes[0], nodes[1], { label : 'A'}, {label: {backgroundColor: '#ff0044', color: '#fff'}}))
            edges.push(new Edge('1-2', nodes[1], nodes[2], { label: 'a' }, {label: {backgroundColor: '#ff0044', color: '#fff'}}))
            // edges.push(new Edge('1-0', nodes[1], nodes[0], { label : 'b'}))

            return { nodes, edges }
        })(),
        tree: (() => {
            const nodes = createNodes()
            const edges: Edge[] = []

            for (let i = 0; i < nodes.length/2; i++) {
                const left = 2 * i + 1
                const right = 2 * i + 2
                if (left < nodes.length) edges.push(new Edge(`e${edges.length}`, nodes[i], nodes[left], { label: 'foobaz' }, {}, true))
                if (right < nodes.length) edges.push(new Edge(`e${edges.length}`, nodes[i], nodes[right], {label: 'foobar'}, {}, true))
            }

            return { nodes, edges }
        })(),

        ring: (() => {
            const nodes = createNodes()
            const edges: Edge[] = []

            for (let i = 0; i < nodes.length; i++) {
                const next = (i + 1) % nodes.length
                edges.push(new Edge(`e${i}`, nodes[i], nodes[next], {}, {}, true))
            }

            return { nodes, edges }
        })(),

        star: (() => {
            const nodes = createNodes()
            const edges: Edge[] = []

            const center = nodes[0]
            for (let i = 1; i < nodes.length; i++) {
                edges.push(new Edge(`e${i}`, center, nodes[i], {}, {}, true))
            }

            return { nodes, edges }
        })(),

        mesh: (() => {
            const nodes = createNodes()
            const edges: Edge[] = []

            let edgeId = 0
            for (let i = 0; i < nodes.length; i++) {
                for (let j = i + 1; j < nodes.length; j++) {
                    edges.push(new Edge(`e${edgeId++}`, nodes[i], nodes[j], {}, {}, true))
                    edges.push(new Edge(`e${edgeId++}`, nodes[j], nodes[i], {}, {}, true))
                }
            }

            return { nodes, edges }
        })(),

        line: (() => {
            const nodes = createNodes()
            const edges: Edge[] = []

            for (let i = 0; i < nodes.length - 1; i++) {
                edges.push(new Edge(`e${i}`, nodes[i], nodes[i + 1], {}, {}, true))
            }

            return { nodes, edges }
        })(),

        random: (() => {
            const nodes = createNodes()
            const edges: Edge[] = []
            const edgeSet = new Set<string>()

            const getEdgeKey = (a: number, b: number) => `${Math.min(a, b)}-${Math.max(a, b)}`

            while (edges.length < nodes.length*2) {
            // while (edges.length < nodes.length/2) {
                const from = Math.floor(Math.random() * nodes.length)
                const to = Math.floor(Math.random() * nodes.length)
                if (from === to) continue

                const key = getEdgeKey(from, to)
                if (!edgeSet.has(key)) {
                    edgeSet.add(key)
                    edges.push(new Edge(`e${edges.length}`, nodes[from], nodes[to], {}, {}, true))
                }
            }

            return { nodes, edges }
        })(),

        bigrandom: (() => {
            const nodes = createNodes(4000)
            // const nodes = createNodes(3)
            const edges: Edge[] = []
            const edgeSet = new Set<string>()

            const getEdgeKey = (a: number, b: number) => `${Math.min(a, b)}-${Math.max(a, b)}`

            while (edges.length < nodes.length) {
                const from = Math.floor(Math.random() * nodes.length)
                const to = Math.floor(Math.random() * nodes.length)
                if (from === to) continue

                const key = getEdgeKey(from, to)
                if (!edgeSet.has(key)) {
                    edgeSet.add(key)
                    edges.push(new Edge(`e${edges.length}`, nodes[from], nodes[to], {}, {}, true))
                }
            }

            return { nodes, edges }
        })(),

        vt: (() => {
            const nodes = vtGraph.nodes.map(n => new Node(n.entity_id, {
                label: n.text,
                type: n.type,
                ...n.entity_attributes
            }))
            const edges = []
            for (let i = 0; i < vtGraph.links.length - 1; i++) {
                const e = vtGraph.links[i]
                edges.push(new Edge(`e${i}`, nodes.find(n => n.id === e.source)!, nodes.find(n => n.id === e.target)!, {
                    label: e.connection_type || '?'
                }, {}))
            }
            return { nodes, edges }
        })(),

        ail: (() => {
            const nodes = ailGraph.nodes.map(n => new Node(n.id, {
                label: n.text,
                custom_field: Math.random() < 0.5 ? 'fusion' : 'fission',
                useless_field: '',
                ...n
            }, {
                ...n.style,
                textColor: '#000',
                iconClass: n.style.icon_class,
                iconUnicode: n.style.icon,
            }))
            const edges = []
            for (let i = 0; i < ailGraph.links.length - 1; i++) {
                const e = ailGraph.links[i]
                edges.push(new Edge(`e${i}`, nodes.find(n => n.id === e.source)!, nodes.find(n => n.id === e.target)!, {
                    label: e.relationship || '?'
                }, {}))
            }
            return { nodes, edges }
        })(),

        ail_reversed: (() => {
            const nodes = ailGraph.nodes.map(n => new Node(n.id, {
                label: n.text,
                custom_field: Math.random() < 0.5 ? 'fusion' : 'fission',
                useless_field: '',
                ...n
            }, {
                ...n.style,
                textColor: '#000',
                iconClass: n.style.icon_class,
                iconUnicode: n.style.icon,
            }))
            const edges = []
            for (let i = 0; i < ailGraph.links.length - 1; i++) {
                const e = ailGraph.links[i]
                edges.push(new Edge(`e${i}`, nodes.find(n => n.id === e.target)!, nodes.find(n => n.id === e.source)!, {
                    label: e.relationship || '?'
                }, {}))
            }
            return { nodes, edges }
        })(),

        ail2: (() => {
            const nodes = ail2Graph.nodes.map(n => new Node(n.id, {
                label: n.text,
                ...n
            }, {
                ...n.style,
                textColor: '#000',
                iconClass: n.style.icon_class,
                iconUnicode: n.style.icon,
            }))
            const edges = []
            for (let i = 0; i < ail2Graph.links.length - 1; i++) {
                const e = ail2Graph.links[i]
                edges.push(new Edge(`e${i}`, nodes.find(n => n.id === e.source)!, nodes.find(n => n.id === e.target)!, {
                    // label: e.relationship || '?'
                }, {}))
            }
            return { nodes, edges }
        })(),

    }

    const topo = 'ail'

    const colorPaletteMapper = new ColorPaletteMapper('pivotick')
    const graph = new Pivotick(container, {nodes: topologies[topo].nodes, edges: topologies[topo].edges}, {
        // isDirected: false,
        simulation: {
            // warmupTicks: 5000,
            // d3ManyBodyStrength: -500,
            // d3LinkStrength: 0.1,
            //d3LinkDistance: 90,
        },
        layout: {
            // type: 'tree',
            // radial: true
        },
        callbacks: {
            // onNodeClick: (e, node) => console.log(`onNodeClick: ${node.id}`),
            // onNodeDbclick: (e, node) => console.log(`onNodeDbclick: ${node.id}`),
            // onNodeSelect: (node) => console.log(`onNodeSelect: ${node.id}`),
            // onNodeBlur: (node) => console.log(`onNodeBlur: ${node.id}`),
            // onEdgeSelect: (edge) => console.log(`onEdgeSelect: ${edge.id}`),
            // onEdgeBlur: (edge) => console.log(`onEdgeBlur: ${edge.id}`),
            // onNodeHoverIn: (e, node) => console.log(`nodeHoverIn: ${node.id}`),
            // onNodeHoverOut: (e, node) => console.log(`nodeHoverOut: ${node.id}`),
            // onEdgeClick: (e, edge) => console.log(`onEdgeClick: ${edge.id}`),
        },
        render: {
            type: 'svg',
            nodeTypeAccessor: (node: Node) => node.getData()?.type,
            nodeStyleMap: {
                'hub': { shape: 'hexagon', color: '#aaa', size: 30 },
                // 'leaf': { shape: 'triangle', color: '#f00' },
            },
            defaultNodeStyle: {
                // shape: 'hexagon',
                // color: '#aa33aa33',
                color: (node: Node) => { return colorPaletteMapper.getColor(node.getData()?.type) }
                // strokeColor: '#ffffff33',
                // size: 20,
            },
            // defaultEdgeStyle: {
            //     markerStart: (edge: Edge) => edge.getData().mstart,
            //     // markerEnd: (edge: Edge) => edge.getData().mend,
            //     // curveStyle: 'bidirectional',
            //     dashed: (e) => { return e.getData().cool },
            //     strokeWidth: (e) => { return Math.floor(Math.random() * 10) },
            // },
            markerStyleMap: {
                'diamond': {
                    fill: '#44c77f',
                }
            },
            // renderNode: (node: Node): HTMLElement | string | void => {
            //     const size = 12
            //     const style = [
            //         'display:block',
            //         `width:${size}px`,
            //         `height:${size}px`,
            //         'background-color:#907acc',
            //         'border: 2px solid #fff',
            //         'border-radius:50%',
            //         'opacity: 1',
            //     ].join(';')

            //     return `<span style="${style}"></span>`
            // }
            // renderLabel: (edge: Edge): HTMLElement | string | void => {
            //         const style = [
            //             'display:inline-block',
            //             'background-color:#907acc',
            //             'border: 2px solid #fff',
            //             'border-radius:50%',
            //             'opacity: 1',
            //         ].join(';')
            //         const text = edge.getData().label

            //         // return `<span style="${style}">${text}</span>`
            // },
            // renderLabel: () => {},
        },
        UI: {
            mode: 'full',
            // mainHeader: {
            //     // nodeHeaderMap: {
            //     //     subtitle: (node: Node | Edge) => node.getData().type,
            //     // },
            //     render: (element) => {
            //         const div = document.createElement('div')
            //         div.textContent = 'Main Header Container'
            //         div.style.fontWeight = 'bold'
            //         return div 
            //     }
            // },
            // propertiesPanel: {
            //     render: (element) => {
            //         const div = document.createElement('div')
            //         div.textContent = 'Properties Panel Container'
            //         div.style.fontWeight = 'bold'
            //         return div
            //     }
            // },
            // extraPanels: [
            //     {
            //         title: "Extra panel #1",
            //         render: (node: Node): HTMLElement => {
            //             const div = document.createElement('div')
            //             div.textContent = 'Extra Panel Container'
            //             div.style.fontWeight = 'bold'
            //             return div
            //         },
            //     }
            // ]
        }
    })
    return graph
}

function addRandomNode(counter: number, graph: Pivotick) {
    const newNode = new Node(`N${Date.now()}ID${counter}`, { label: `Node ${counter}` })

    const existingNodes = graph.getNodes()
    const randomNode = existingNodes[Math.floor(Math.random() * existingNodes.length)]

    const newEdge = new Edge(`E${Date.now()}ID${counter}`, randomNode, newNode, { relation: 'auto-linked' })

    graph.addNode(newNode)
    graph.addEdge(newEdge)
}

// const graph = createSampleGraph()
// window.pivotick = graph

const data = {
  'notes': [
        { 'id': 'note-1', content: 'Note _#1_', color: '#FDE68A', x: -325, y: 712, attachedElement: { type: 'node', id: 'C3' }},
        { 'id': 'note-2', content: 'Note **#2**', color: '#FCA5A5', x: 131, y: 842},
        { 'id': 'note-3', content: '# Note #3', color: '#93C5FD', x: -217, y: 1050},
        { 'id': 'note-x', content: '[[Victor]] [[A1]] and [[Jane]]', color: '#FDE68A', x: 245, y: 1230},
  ],
  drawings: [
        // Draw mode showcase: every kind of drawing and every option, right of the graph.
        { id: 'section-a', kind: 'section', text: 'Team A', x: -700, y: -500, width: 620, height: 460, color: '#2563eb', fill: 'rgba(37, 99, 235, 0.05)' },
        { id: 'show-shapes', kind: 'section', text: 'Shapes', x: 900, y: -700, width: 860, height: 470, color: '#7c3aed', fill: 'rgba(124, 58, 237, 0.04)', dashed: true },
        { id: 'shape-rect', kind: 'shape', shape: 'rect', text: 'Rect', x: 940, y: -610, width: 130, height: 100, color: '#1e293b', fill: '#ffffff' },
        { id: 'shape-rounded', kind: 'shape', shape: 'rounded', text: 'Rounded', x: 1100, y: -610, width: 130, height: 100, color: '#ca8a04', fill: '#fef3c7' },
        { id: 'shape-ellipse', kind: 'shape', shape: 'ellipse', text: 'Ellipse', x: 1260, y: -610, width: 130, height: 100, color: '#dc2626', fill: '#fee2e2' },
        { id: 'shape-diamond', kind: 'shape', shape: 'diamond', text: 'Diamond', x: 1420, y: -610, width: 130, height: 100, color: '#16a34a', fill: '#dcfce7' },
        { id: 'shape-triangle', kind: 'shape', shape: 'triangle', text: 'Triangle', x: 1580, y: -610, width: 130, height: 100, color: '#2563eb', fill: '#dbeafe' },
        { id: 'shape-hexagon', kind: 'shape', shape: 'hexagon', text: 'Hexagon', x: 940, y: -420, width: 130, height: 100, color: '#7c3aed', fill: '#ede9fe' },
        { id: 'shape-star', kind: 'shape', shape: 'star', text: 'Star', x: 1100, y: -420, width: 130, height: 100, color: '#ea580c', fill: '#fef3c7' },
        { id: 'shape-cloud', kind: 'shape', shape: 'cloud', text: 'Cloud', x: 1260, y: -420, width: 130, height: 100, color: '#7c3aed', fill: '#f5f3ff' },
        { id: 'shape-cylinder', kind: 'shape', shape: 'cylinder', text: 'Cylinder', x: 1420, y: -420, width: 130, height: 100, color: '#0891b2', fill: '#e0f2fe' },
        { id: 'shape-callout', kind: 'shape', shape: 'callout', text: 'Callout', x: 1580, y: -420, width: 130, height: 100, color: '#ea580c', fill: '#fff7ed' },
        { id: 'shape-image', kind: 'shape', shape: 'image', image: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><circle cx='32' cy='32' r='30' fill='%232563eb'/><path d='M18 34l9 9 19-20' stroke='white' stroke-width='6' fill='none'/></svg>", text: 'Picture with a caption', x: 1800, y: -640, width: 110, height: 110 },
        { id: 'show-arrows', kind: 'section', text: 'Arrows', x: 900, y: -160, width: 860, height: 420, color: '#e11d74', fill: 'rgba(225, 29, 116, 0.03)' },
        { id: 'arrow-0', kind: 'arrow', from: { x: 940, y: -80 }, to: { x: 1240, y: -50 }, route: 'straight', heads: 'end', sketchy: true, dashed: false, color: '#e11d74', lineWidth: 2.5, text: 'Straight, hand-drawn' },
        { id: 'arrow-1', kind: 'arrow', from: { x: 940, y: -10 }, to: { x: 1240, y: 20 }, route: 'curved', heads: 'both', sketchy: true, dashed: false, color: '#2563eb', lineWidth: 2, text: 'Curved, both heads' },
        { id: 'arrow-2', kind: 'arrow', from: { x: 940, y: 60 }, to: { x: 1240, y: 90 }, route: 'elbow', heads: 'end', sketchy: false, dashed: false, color: '#16a34a', lineWidth: 3, text: 'Elbow, clean' },
        { id: 'arrow-3', kind: 'arrow', from: { x: 940, y: 130 }, to: { x: 1240, y: 160 }, route: 'straight', heads: 'start', sketchy: false, dashed: true, color: '#ea580c', lineWidth: 2, text: 'Dashed, start head' },
        { id: 'arrow-4', kind: 'arrow', from: { x: 940, y: 200 }, to: { x: 1240, y: 230 }, route: 'curved', heads: 'none', sketchy: true, dashed: false, color: '#1e293b', lineWidth: 5, text: 'No head' },
        { id: 'box-from', kind: 'shape', shape: 'rounded', text: 'Attached ends', x: 1340, y: -90, width: 150, height: 70, color: '#0891b2', fill: '#e0f2fe' },
        { id: 'box-to', kind: 'shape', shape: 'diamond', text: 'follow', x: 1560, y: 70, width: 140, height: 110, color: '#0891b2', fill: '#e0f2fe' },
        { id: 'arrow-boxes', kind: 'arrow', from: { drawing: 'box-from' }, to: { drawing: 'box-to' }, route: 'elbow', color: '#0891b2', text: 'moves with them' },
        { id: 'arrow-to-node', kind: 'arrow', from: { drawing: 'box-to' }, to: { node: 'B1' }, route: 'curved', color: '#ca8a04', text: 'to a node' },
        { id: 'show-text', kind: 'section', text: 'Text & pen', x: 1800, y: -160, width: 520, height: 420, color: '#16a34a' },
        { id: 'text-12', kind: 'shape', shape: 'text', text: 'Text 12 px', x: 1840, y: -90, width: 300, height: 24, textSize: 12, color: '#64748b' },
        { id: 'text-18', kind: 'shape', shape: 'text', text: 'Text 18 px', x: 1840, y: -28, width: 300, height: 36, textSize: 18, color: '#1e293b' },
        { id: 'text-28', kind: 'shape', shape: 'text', text: 'Text 28 px', x: 1840, y: 34, width: 300, height: 56, textSize: 28, color: '#16a34a' },
        { id: 'text-44', kind: 'shape', shape: 'text', text: 'Text 44 px', x: 1840, y: 96, width: 300, height: 88, textSize: 44, color: '#e11d74' },
        { id: 'pen-wave', kind: 'stroke', points: [[1850, 200], [1859, 209], [1868, 217], [1877, 224], [1886, 227], [1895, 228], [1904, 225], [1913, 220], [1922, 213], [1931, 204], [1940, 195], [1949, 186], [1958, 179], [1967, 174], [1976, 172], [1985, 173], [1994, 177], [2003, 184], [2012, 192], [2021, 201], [2030, 210], [2039, 218], [2048, 224], [2057, 228], [2066, 228], [2075, 225], [2084, 219], [2093, 212], [2102, 203], [2111, 193], [2120, 185], [2129, 178], [2138, 174], [2147, 172], [2156, 174], [2165, 178], [2174, 185], [2183, 194], [2192, 203], [2201, 212], [2210, 219], [2219, 225], [2228, 228], [2237, 227], [2246, 224], [2255, 218], [2264, 210], [2273, 201]], color: '#7c3aed', lineWidth: 3 },
        { id: 'shape-idea', kind: 'shape', shape: 'cloud', text: 'Where the leak started?', x: 420, y: -420, width: 220, height: 130, color: '#7c3aed', fill: '#f5f3ff' },
        { id: 'arrow-idea', kind: 'arrow', from: { drawing: 'shape-idea' }, to: { node: 'A1' }, text: 'suspect', route: 'curved' },
        { id: 'arrow-note', kind: 'arrow', from: { note: 'note-2' }, to: { drawing: 'section-a' }, heads: 'both', sketchy: false, color: '#0f766e' },
  ],
  'nodes': [
    { 'id': 'A1', 'data': {'label': 'Alice', 'group': 'A', 'gender': 'female', 'is_active': true, 'nested1': {'nested2': [1,2,3]}}},
    { 'id': 'A2', 'data': {'label': 'Bob', 'group': 'A', 'gender': 'male', 'is_active': true}},
    { 'id': 'A3', 'data': {'label': 'CharlieCharlieCharlie', 'group': 'A', 'gender': 'male', 'is_active': true}},
    { 'id': 'A4', 'data': {'label': 'Diana', 'group': 'A', 'gender': 'female', 'is_active': true}},
    { 'id': 'A5', 'data': {'label': 'Eve', 'group': 'A', 'gender': 'female', 'is_active': true}},
    { 'id': 'A6', 'data': {'label': 'Frank', 'group': 'A', 'gender': 'male'}},
    { 'id': 'B1', 'data': {'label': 'Grace', 'group': 'B', 'gender': 'female', 'icon': '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path fill="#fff" d="M7 4h2v2h6V4h2V2h2v4h-2v2h2v2h4v6h-2v-4h-1v6h-3v2h2v2h-4v-4H9v4H5v-2h2v-2H4v-6H3v4H1v-6h4V8h2V6H5V2h2zm2 6H7v2H6v4h12v-4h-1v-2h-2V8H9zm2 4H9v-3h2zm4 0h-2v-3h2z"/></svg>' }},
    { 'id': 'B2', 'data': {'label': 'Heidi', 'group': 'B', 'gender': 'female', 'icon': '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path fill="#fff" d="M7 4h2v2h6V4h2V2h2v4h-2v2h2v2h4v6h-2v-4h-1v6h-3v2h2v2h-4v-4H9v4H5v-2h2v-2H4v-6H3v4H1v-6h4V8h2V6H5V2h2zm2 6H7v2H6v4h12v-4h-1v-2h-2V8H9zm2 4H9v-3h2zm4 0h-2v-3h2z"/></svg>' }},
    { 'id': 'B3', 'data': {'label': 'Ivan', 'group': 'B', 'gender': 'male', 'icon': '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path fill="#fff" d="M7 4h2v2h6V4h2V2h2v4h-2v2h2v2h4v6h-2v-4h-1v6h-3v2h2v2h-4v-4H9v4H5v-2h2v-2H4v-6H3v4H1v-6h4V8h2V6H5V2h2zm2 6H7v2H6v4h12v-4h-1v-2h-2V8H9zm2 4H9v-3h2zm4 0h-2v-3h2z"/></svg>' }},
    { 'id': 'B4', 'data': {'label': 'Judy', 'group': 'B', 'gender': 'female', 'icon': '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path fill="#fff" d="M7 4h2v2h6V4h2V2h2v4h-2v2h2v2h4v6h-2v-4h-1v6h-3v2h2v2h-4v-4H9v4H5v-2h2v-2H4v-6H3v4H1v-6h4V8h2V6H5V2h2zm2 6H7v2H6v4h12v-4h-1v-2h-2V8H9zm2 4H9v-3h2zm4 0h-2v-3h2z"/></svg>' }},
    { 'id': 'B5', 'data': {'label': 'Karl', 'group': 'B', 'gender': 'male', 'icon': '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path fill="#fff" d="M7 4h2v2h6V4h2V2h2v4h-2v2h2v2h4v6h-2v-4h-1v6h-3v2h2v2h-4v-4H9v4H5v-2h2v-2H4v-6H3v4H1v-6h4V8h2V6H5V2h2zm2 6H7v2H6v4h12v-4h-1v-2h-2V8H9zm2 4H9v-3h2zm4 0h-2v-3h2z"/></svg>' }},
    { 'id': 'B6', 'data': {'label': 'Leo', 'group': 'B', 'gender': 'male', 'icon': '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path fill="#fff" d="M7 4h2v2h6V4h2V2h2v4h-2v2h2v2h4v6h-2v-4h-1v6h-3v2h2v2h-4v-4H9v4H5v-2h2v-2H4v-6H3v4H1v-6h4V8h2V6H5V2h2zm2 6H7v2H6v4h12v-4h-1v-2h-2V8H9zm2 4H9v-3h2zm4 0h-2v-3h2z"/></svg>' }},
    { 'id': 'C1', 'data': {'label': 'Mallory', 'group': 'C', 'gender': 'female'}},
    { 'id': 'C2', 'data': {'label': 'Niaj', 'group': 'C', 'gender': 'male'}},
    { 'id': 'C3', 'data': {'label': 'Olivia', 'group': 'C', 'gender': 'female'}},
    { 'id': 'C4', 'data': {'label': 'Peggy', 'group': 'C', 'gender': 'female'}},
    { 'id': 'C5', 'data': {'label': 'Quentin', 'group': 'C', 'gender': 'male'}},
    { 'id': 'C6', 'data': {'label': 'Ruth', 'group': 'C', 'gender': 'female'}},
    { 'id': 'D1', 'data': {'label': 'Sybil', 'group': 'D', 'gender': 'female'}},
    { 'id': 'D2', 'data': {'label': 'Trent', 'group': 'D', 'gender': 'male'}},
    { 'id': 'D3', 'data': {'label': 'Uma', 'group': 'D', 'gender': 'female'}},
    { 'id': 'D4', 'data': {'label': 'Victor', 'group': 'D', 'gender': 'male'}},
    { 'id': 'D5', 'data': {'label': 'Walter', 'group': 'D', 'gender': 'male'}},
    { 'id': 'D6', 'data': {'label': 'Xavier', 'group': 'D', 'gender': 'male'}, children: [
        {
            'id': 'children-1',
            'data': { 'label': 'Children 1', 'gender': 'male' },
            children: [
                { 'id': 'children-A', 'data': { 'label': 'Children A', 'group': 'C', 'gender': 'female' } },
                {
                    'id': 'children-B', 'data': { 'label': 'Children B', 'group': 'C', 'gender': 'male' },
                    // children: [
                    //     { 'id': 'children-X', 'data': { 'label': 'Children X' } },
                    //     {
                    //         'id': 'children-Z', 'data': { 'label': 'Children Z' },
                    //         children: [
                    //             { 'id': '11111', 'data': { 'label': '11111' } },
                    //             { 'id': '22222', 'data': { 'label': '22222' } },
                    //         ]
                    //     },
                    // ]
                },
                { 'id': 'children-C', 'data': { 'label': 'Children C', 'group': 'C', 'gender': 'female' } },
            ]
        },
        { 'id': 'children-2', 'data': { 'label': 'Children 2', 'gender': 'female' } },
        { 'id': 'children-3', 'data': { 'label': 'Children 3', 'gender': 'male' } },
    ]}
   ],
  'edges': [
    { 'from': 'A1', 'to': 'A2' },
    { 'from': 'A2', 'to': 'A3' },
    { 'from': 'A3', 'to': 'A4' },
    { 'from': 'A4', 'to': 'A5' },
    { 'from': 'A5', 'to': 'A6' },
    { 'from': 'A6', 'to': 'A1' },

    { 'from': 'B1', 'to': 'B2', 'data': { 'cool': true } },
    { 'from': 'B2', 'to': 'B3', 'data': { 'cool': true } },
    { 'from': 'B3', 'to': 'B4', 'data': { 'cool': true } },
    { 'from': 'B4', 'to': 'B5', 'data': { 'cool': true } },
    { 'from': 'B5', 'to': 'B6', 'data': { 'cool': true } },
    { 'from': 'B6', 'to': 'B1', 'data': { 'cool': true } },

    { 'from': 'C1', 'to': 'C2', 'data': { 'label': 'Connected' } },
    { 'from': 'C2', 'to': 'C3' },
    { 'from': 'C3', 'to': 'C4' },
    { 'from': 'C4', 'to': 'C5' },
    { 'from': 'C5', 'to': 'C6' },
    { 'from': 'C6', 'to': 'C1' },
    { 'from': 'C1', 'to': 'A5' }, // makes uly

    { 'from': 'D1', 'to': 'D2', 'data': { 'score': 12 } },
    { 'from': 'D2', 'to': 'D3', 'data': { 'score': 12 } },
    { 'from': 'D3', 'to': 'D4', 'data': { 'score': 12 } },
    { 'from': 'D4', 'to': 'D5', 'data': { 'score': 12 } },
    { 'from': 'D5', 'to': 'D6', 'data': { 'score': 12 } },
    { 'from': 'D6', 'to': 'D1', 'data': { 'score': 12 } },

    { 'from': 'A2', 'to': 'B3' },
    { 'from': 'A4', 'to': 'C1' },
    { 'from': 'B5', 'to': 'C4' },
    { 'from': 'C3', 'to': 'D2' },
    { 'from': 'D4', 'to': 'A6' },

    // { 'from': 'children-1', 'to': 'children-2', 'data': { 'label': 'c1-c2' } },
    //   { 'from': 'children-2', 'to': 'children-3', 'data': { 'label': 'c2-c3' } },
    //   { 'from': 'children-3', 'to': 'children-1', 'data': { 'label': 'c3-c1' } },
    //   { 'from': 'A1', 'to': 'children-2', 'data': { 'label': 'a1-c2' } },
    //   { 'from': 'children-2', 'to': 'children-A', 'data': { 'label': 'c2-ca' } },
    //   { 'from': 'children-1', 'to': 'children-A', 'data': { 'label': 'c1-ca' } },
    //   { 'from': 'children-1', 'to': 'children-X', 'data': { 'label': 'c1-cx' } }, // This doesn't work. A refactor or simplification is needed before trying to fix it. The node copy, subgraphes references, .. is a mess. This should either be totally redone or abstracted somehow.
      { 'from': 'D6', 'to': 'children-3', 'data': { 'label': 'd6-c3' } },
    //   { 'from': 'D6', 'to': 'children-A', 'data': { 'label': 'd6-ca' } },
    //   { 'from': 'A2', 'to': 'children-B', 'data': { 'label': 'a2-cb' } },
    //   { 'from': 'A2', 'to': 'children-X', 'data': { 'label': 'a2-cx' } },
    //   { 'from': 'A2', 'to': '11111', 'data': { 'label': 'a2-111' } },
    //   { 'from': 'children-B', 'to': 'children-X', 'data': { 'label': 'cb-cx' } },
  ]
}

// #endregion data

// #region options
const options = {
    render: {
        nodeTypeAccessor: (node) => node.getData()?.group,
        nodeStyleMap: {
            'A': { shape: 'hexagon', color: 'var(--pvt-theme-secondary)', size: 38, text: (node) => node.getData()?.label, textVerticalShift: -1 },
            'B': { shape: 'circle', color: 'var(--pvt-vibrant-blue)', svgIcon: (node) => node.getData()?.icon, text: (node) => node.getData()?.label, textVerticalShift: 1 },
            'C': { shape: 'square', color: 'var(--pvt-vibrant-indigo)', size: 18 },
            'D': { color: 'var(--pvt-vibrant-green)', size: 22 },
        },
        defaultEdgeStyle: {
            dashed: (e) => { return e.getData().cool },
            strokeWidth: (e) => { return e.getData().score ?? 2 },
            markerEnd: (e) => { return e.getData().score ? undefined : 'arrow' },
        }
    },
    UI: {
      tooltip: {
        // enabled: false
      },
      mode: 'full',
      // Open the dock on load. The shipped default is folded to its bar.
      dock: { open: true },
      draw: { enabled: true },
    },
    callbacks: {
        // onNodeEdit: (session) => {
        //     const label = prompt(
        //         'Edit label',
        //         session.draft.label
        //     )

        //     if (label == null) {
        //         session.cancel()
        //         return
        //     }

        //     session.setDraft({
        //         ...session.draft,
        //         label,
        //     })

        //     session.commit()
        // }
    }
}

if (!window.pivotick)
window.pivotick = new Pivotick(document.getElementById('app')!, data, options)

// A registered rail mode, so the demo page shows what `addRailMode` gives an
// integrator. `?hero` skips it, keeping the README shot to the rail a new user gets.
if (!new URLSearchParams(location.search).has('hero')) {
    window.pivotick.use({
        name: 'demo-explore-mode',
        install(ctx) {
            const selected = () => ctx.graph.renderer.getGraphInteraction().getSelectedNode()?.node
            ctx.addRailMode({
                id: 'explore',
                label: 'Explore',
                icon: compass,
                shortcut: 'E',
                tools: [
                    {
                        id: 'relations',
                        label: 'Count relations',
                        icon: addCircle,
                        kind: 'action',
                        enabled: () => !!selected(),
                        run: () => {
                            const node = selected()
                            if (!node) return
                            const degree = ctx.graph.getEdges()
                                .filter(edge => edge.from.id === node.id || edge.to.id === node.id).length
                            ctx.graph.notifier.info('Explore', `${node.id} has ${degree} relation(s)`)
                        },
                    },
                    {
                        id: 'fit',
                        label: 'Fit view',
                        icon: focusElement,
                        kind: 'action',
                        run: () => ctx.graph.renderer.fitAndCenter(),
                    },
                ],
            })
        },
    })
}

// let counter = 0
// setInterval(() => {
//     addRandomNode(counter, graph)
//     counter++
// }, 1000)

// setInterval(() => {
//     const randomNode = graph.getNodes()[Math.floor(Math.random() * graph.getNodes().length)]
//     randomNode.setData({type: 'circle'})
//     graph.updateData([randomNode])

//     // const firstNode = graph.getNodes()[0]
//     // firstNode.setData({ type: 'circle' })
//     // graph.updateData([firstNode])
//     // console.log(graph.getNodes()[0].getData())
    
// }, 1000)
