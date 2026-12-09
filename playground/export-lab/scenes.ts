import type { GraphOptions, RelaxedGraphData } from '../../src/interfaces/GraphOptions'
import type { EdgeFullStyle, EdgeStyle } from '../../src/interfaces/RendererOptions'
import type { Node } from '../../src/Node'
import type { Note, NoteOptions } from '../../src/Note'

/**
 * One graph of the lab: its data, its options, and the class that scopes its own CSS in
 * `lab.css`. Each scene stresses something different an export has to carry over.
 */
export interface Scene {
    id: string
    title: string
    about: string
    /** Scopes the scene's rules in `lab.css`. */
    className?: string
    data: RelaxedGraphData
    options?: GraphOptions
}

const label = (node: Node) => node.getData()?.label as string

/**
 * An edge's own style. The renderer fills what is left out from the defaults, as the test
 * fixtures rely on; the type asks for every field, hence the cast.
 */
const edgeStyle = (edge: Partial<EdgeStyle>) => ({ edge }) as Partial<EdgeFullStyle>

/** Notes as plain options, the way the gallery passes them; the data type names `Note`. */
const notes = (options: NoteOptions[]) => options as unknown as Note[]

/** A ring of `count` nodes around a hub, with labels. */
function hubAndRing(count: number, prefix: string): RelaxedGraphData {
    const nodes = [{ id: 'hub', data: { label: 'Hub' } }]
    const edges = []
    for (let i = 0; i < count; i++) {
        nodes.push({ id: `${prefix}${i}`, data: { label: `${prefix.toUpperCase()}-${i}` } })
        edges.push({ from: 'hub', to: `${prefix}${i}` })
        if (i > 0) edges.push({ from: `${prefix}${i - 1}`, to: `${prefix}${i}` })
    }
    return { nodes, edges }
}

/** A large random graph, to see what an export costs. Seeded, so it is the same each load. */
function largeGraph(size: number): RelaxedGraphData {
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const nodes = Array.from({ length: size }, (_, i) => ({ id: `n${i}`, data: { label: `n${i}`, group: i % 6 } }))
    const edges = nodes.slice(1).map((node, i) => ({ from: node.id, to: `n${Math.floor(random() * (i + 1))}` }))
    return { nodes, edges }
}

const CHECK_BADGE = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="5" fill="#16a34a"/>'
    + '<path d="M6 12l4 4 8-8" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/></svg>')

const PLAY_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#fff" d="M8 5v14l11-7z"/></svg>'

const STAR_PATH = 'M0,-14 L4,-4 L14,-4 L6,3 L9,13 L0,7 L-9,13 L-6,3 L-14,-4 L-4,-4 Z'

export const SCENES: Scene[] = [
    {
        id: 'default',
        title: 'Default look',
        about: 'The library defaults: theme colours from CSS variables, arrows, labels.',
        data: hubAndRing(6, 'a'),
        options: { render: { defaultNodeStyle: { text: label } } },
    },
    {
        id: 'dark',
        title: 'Dark theme',
        about: 'The bundled dark theme, forced with UI.theme.',
        data: hubAndRing(6, 'b'),
        options: { UI: { theme: 'dark' }, render: { defaultNodeStyle: { text: label } } },
    },
    {
        id: 'neon',
        title: 'Custom theme with CSS filters',
        about: 'Theme variables plus drop-shadow filters and dashed edges from a page stylesheet.',
        className: 'lab-neon',
        data: hubAndRing(7, 'c'),
        options: { render: { defaultNodeStyle: { size: 18, text: label } } },
    },
    {
        id: 'shapes',
        title: 'Shapes, sizes, strokes',
        about: 'Every built-in shape, a custom path, text inside nodes, varied sizes and strokes.',
        data: {
            nodes: [
                { id: 'circle', data: { label: 'circle', shape: 'circle' } },
                { id: 'square', data: { label: 'square', shape: 'square' } },
                { id: 'triangle', data: { label: 'triangle', shape: 'triangle' } },
                { id: 'hexagon', data: { label: 'hexagon', shape: 'hexagon' } },
                { id: 'star', data: { label: 'star', shape: 'star' } },
                { id: 'text', data: { label: 'label only', shape: 'none' } },
            ],
            edges: [
                { from: 'circle', to: 'square' }, { from: 'square', to: 'triangle' },
                { from: 'triangle', to: 'hexagon' }, { from: 'hexagon', to: 'star' }, { from: 'star', to: 'text' },
            ],
        },
        options: {
            render: {
                nodeTypeAccessor: (node: Node) => node.getData()?.shape as string,
                nodeStyleMap: {
                    circle: { shape: 'circle', size: 14, color: '#0ea5e9', strokeColor: '#0c4a6e', strokeWidth: 3 },
                    square: { shape: 'square', size: 20, color: '#f97316', strokeColor: '#7c2d12', strokeWidth: 1 },
                    triangle: { shape: 'triangle', size: 24, color: '#22c55e', strokeColor: '#14532d', strokeWidth: 4 },
                    hexagon: { shape: 'hexagon', size: 28, color: '#a855f7', strokeColor: '#ffffff', strokeWidth: 2, text: 'HX', textColor: '#fff' },
                    star: { shape: { d: STAR_PATH }, size: 16, color: '#facc15', strokeColor: '#854d0e', strokeWidth: 1.5 },
                    text: { shape: 'none', text: label, textColor: '#be123c' },
                },
            },
        },
    },
    {
        id: 'cards',
        title: 'HTML cards',
        about: 'Nodes drawn as HTML: gradients, rounded corners, box shadows, a ::before glyph.',
        data: {
            nodes: [
                { id: 'api', data: { label: 'API gateway', status: 'healthy' } },
                { id: 'auth', data: { label: 'Auth service', status: 'healthy' } },
                { id: 'db', data: { label: 'Database', status: 'degraded' } },
                { id: 'queue', data: { label: 'Queue', status: 'healthy' } },
            ],
            edges: [{ from: 'api', to: 'auth' }, { from: 'api', to: 'queue' }, { from: 'auth', to: 'db' }, { from: 'queue', to: 'db' }],
        },
        options: {
            render: {
                defaultNodeStyle: {
                    shape: 'none',
                    html: (node: Node) => {
                        const card = document.createElement('div')
                        const status = node.getData()?.status as string
                        card.className = status === 'healthy' ? 'lab-card' : 'lab-card lab-card-warn'
                        const title = document.createElement('strong')
                        title.textContent = label(node)
                        const tag = document.createElement('span')
                        tag.className = 'lab-card-tag'
                        tag.textContent = status
                        card.append(title, tag)
                        return card
                    },
                },
            },
        },
    },
    {
        id: 'icons',
        title: 'Icons, pictures and badges',
        about: 'iconUnicode, an iconClass glyph, svgIcon, a served picture, a data: picture, rim badges.',
        className: 'lab-icons',
        data: {
            nodes: [
                { id: 'unicode', data: { label: 'iconUnicode', kind: 'unicode' } },
                { id: 'glyph', data: { label: 'iconClass', kind: 'glyph' } },
                { id: 'svg', data: { label: 'svgIcon', kind: 'svg' } },
                { id: 'served', data: { label: 'served image', kind: 'served' } },
                { id: 'inline', data: { label: 'data: image', kind: 'inline' } },
            ],
            edges: [{ from: 'unicode', to: 'glyph' }, { from: 'glyph', to: 'svg' }, { from: 'svg', to: 'served' }, { from: 'served', to: 'inline' }],
        },
        options: {
            render: {
                nodeTypeAccessor: (node: Node) => node.getData()?.kind as string,
                defaultNodeStyle: { size: 22, color: '#334155' },
                nodeStyleMap: {
                    unicode: { iconUnicode: '♥', badges: [{ text: '3', color: '#dc2626' }] },
                    glyph: { iconClass: 'lab-glyph lab-glyph-star' },
                    svg: { svgIcon: PLAY_ICON, badges: [{ text: '!', color: '#f59e0b', position: 'nw' }] },
                    served: { imagePath: '/pivotick.svg', imageFit: 'contain', color: '#ffffff', strokeColor: '#334155' },
                    inline: { imagePath: CHECK_BADGE, imageFit: 'cover', shape: 'square' },
                },
            },
        },
    },
    {
        id: 'edges',
        title: 'Edge styles and labels',
        about: 'Curved, bidirectional and dashed edges, three markers, upright and rotated labels.',
        data: {
            nodes: ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, data: { label: id.toUpperCase() } })),
            edges: [
                { from: 'a', to: 'b', data: { label: 'curved' }, style: edgeStyle({ curveStyle: 'curved' }) },
                { from: 'b', to: 'a', data: { label: 'back' }, style: edgeStyle({ curveStyle: 'curved', strokeColor: '#ef4444' }) },
                { from: 'b', to: 'c', data: { label: 'dashed' }, style: edgeStyle({ dashed: true, markerEnd: 'diamond' }) },
                { from: 'c', to: 'd', data: { label: 'rotated label' }, style: edgeStyle({ rotateLabel: true, strokeWidth: 4, markerEnd: 'circle' }) },
                { from: 'd', to: 'e', data: { label: 'thick' }, style: edgeStyle({ strokeWidth: 6, strokeColor: '#0ea5e9', opacity: 0.6 }) },
                { from: 'e', to: 'e', data: { label: 'self' } },
            ],
        },
        options: {
            render: {
                defaultNodeStyle: { text: label, size: 14 },
                defaultEdgeStyle: { markerEnd: 'arrow' },
                defaultLabelStyle: { fontSize: 11, color: '#0f172a', backgroundColor: '#fde68acc' },
            },
        },
    },
    {
        id: 'notes',
        title: 'Markdown notes',
        about: 'Free notes and an attached one: headings, emphasis, code, lists, colours.',
        data: {
            nodes: [
                { id: 'alice', data: { label: 'Alice' } }, { id: 'bob', data: { label: 'Bob' } },
                { id: 'carol', data: { label: 'Carol' } }, { id: 'dave', data: { label: 'Dave' } },
            ],
            edges: [{ from: 'alice', to: 'bob' }, { from: 'alice', to: 'carol' }, { from: 'carol', to: 'dave' }],
            notes: notes([
                {
                    id: 'release', color: '#FDE68A', x: -460, y: -220, width: 220, height: 150,
                    content: '### Release notes\n\n- **bold** and *italic*\n- `inline code`\n- a [link](https://example.org)',
                },
                {
                    id: 'callout', color: '#93C5FD', x: 220, y: 140, width: 200, height: 110,
                    content: 'Pinned to **Carol**.', attachedElement: { type: 'node', id: 'carol' },
                },
            ]),
        },
        options: { render: { defaultNodeStyle: { text: label } } },
    },
    {
        id: 'clusters',
        title: 'Clusters',
        about: 'One cluster open in its bubble, one collapsed with its dashed cue.',
        data: {
            nodes: [
                { id: 'core', data: { label: 'core' } },
                {
                    id: 'open', data: { label: 'Open group' }, expanded: true,
                    children: [{ id: 'o1', data: { label: 'o1' } }, { id: 'o2', data: { label: 'o2' } }, { id: 'o3', data: { label: 'o3' } }],
                },
                {
                    id: 'closed', data: { label: 'Closed group' }, expanded: false,
                    children: [{ id: 'c1', data: { label: 'c1' } }, { id: 'c2', data: { label: 'c2' } }],
                },
            ],
            edges: [{ from: 'core', to: 'o1' }, { from: 'o1', to: 'o2' }, { from: 'o2', to: 'o3' }, { from: 'core', to: 'c1' }, { from: 'o3', to: 'c2' }],
        },
        options: { render: { defaultNodeStyle: { text: label } } },
    },
    {
        id: 'tree',
        title: 'Tree layout, long labels',
        about: 'A tree layout, with labels long enough to be truncated.',
        data: {
            nodes: [
                { id: 'root', data: { label: 'Organisation root' } },
                ...['Engineering department', 'Sales and marketing', 'Operations'].map((name, i) => ({ id: `d${i}`, data: { label: name } })),
                ...Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, data: { label: `Team number ${i + 1} with a long name` } })),
            ],
            edges: [
                { from: 'root', to: 'd0' }, { from: 'root', to: 'd1' }, { from: 'root', to: 'd2' },
                ...Array.from({ length: 6 }, (_, i) => ({ from: `d${i % 3}`, to: `t${i}` })),
            ],
        },
        options: { layout: { type: 'tree' }, render: { defaultNodeStyle: { text: label } } },
    },
    {
        id: 'page-css',
        title: 'Page stylesheet overrides',
        about: 'A page stylesheet restyling the library classes: serif italics, dashed rims, round caps.',
        className: 'lab-page-css',
        data: hubAndRing(5, 'p'),
        options: { render: { defaultNodeStyle: { text: label } } },
    },
    {
        id: 'webfont',
        title: 'Web font',
        about: 'Labels in a font loaded with @font-face: the SVG has to carry the font itself.',
        className: 'lab-webfont',
        data: {
            ...hubAndRing(4, 'w'),
            edges: [{ from: 'hub', to: 'w0', data: { label: 'embedded font' } }, { from: 'hub', to: 'w1' }, { from: 'w1', to: 'w2' }, { from: 'w2', to: 'w3' }],
        },
        options: { render: { defaultNodeStyle: { text: label } } },
    },
    {
        id: 'large',
        title: 'Large graph (400 nodes)',
        about: 'How long an export of a large graph takes; the caption gives the time and size.',
        data: largeGraph(400),
        options: {
            render: {
                nodeTypeAccessor: (node: Node) => String(node.getData()?.group),
                nodeStyleMap: Object.fromEntries(['#0ea5e9', '#f97316', '#22c55e', '#a855f7', '#e11d48', '#64748b']
                    .map((color, i) => [String(i), { color, size: 8 }])),
            },
        },
    },
]
