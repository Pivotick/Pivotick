// `pivotick` is this package itself, resolved through its exports to dist/types,
// so run `npm run build:types` first.
import type {
    Pivotick, Node, Edge, Note, ColorPaletteMapper, minimap, tableColumns, messagesFr,
    PivotickPlugin, MinimapOptions, GraphBounds, PivotDefinition, SimplifyOptions, I18nOptions,
} from 'pivotick'

// Every assignment below must fail: no export of pivotick is a symbol. An export
// whose import did not resolve is `any` instead, the line type-checks, and tsc
// reports the @ts-expect-error above it as unused.

// @ts-expect-error
export const graph: symbol = null! as typeof Pivotick
// @ts-expect-error
export const node: symbol = null! as typeof Node
// @ts-expect-error
export const edge: symbol = null! as typeof Edge
// @ts-expect-error
export const note: symbol = null! as typeof Note
// @ts-expect-error
export const palette: symbol = null! as typeof ColorPaletteMapper
// Re-exported through directory imports: plugins/minimap, i18n/locales.
// @ts-expect-error
export const minimapPlugin: symbol = null! as typeof minimap
// @ts-expect-error
export const french: symbol = null! as typeof messagesFr
// @ts-expect-error
export const columns: symbol = null! as typeof tableColumns
// @ts-expect-error
export const plugin: symbol = null! as PivotickPlugin
// @ts-expect-error
export const minimapOptions: symbol = null! as MinimapOptions
// @ts-expect-error
export const bounds: symbol = null! as GraphBounds
// @ts-expect-error
export const pivot: symbol = null! as PivotDefinition
// @ts-expect-error
export const simplify: symbol = null! as SimplifyOptions
// @ts-expect-error
export const i18n: symbol = null! as I18nOptions

import {
    toUndirected, findCliques, connectedComponents, shortestPath, pageRank, bridges,
    clustering, singleSourceShortestPathLength, type IterationOptions,
} from 'pivotick/algorithms'

export function analyze(graph: Pivotick) {
    const snapshot = toUndirected(graph)
    const cliques: string[][] = [...findCliques(snapshot)]
    const components: string[][] = [...connectedComponents(snapshot)]
    const path: string[] | null = shortestPath(snapshot, 'a', 'b')
    const options: IterationOptions = { tolerance: 1e-8 }
    const ranks: Map<string, number> = pageRank(snapshot, { ...options, alpha: 0.9 })
    const cuts: [string, string][] = bridges(snapshot)
    const local: number | undefined = clustering(snapshot).get('a')
    const distances: Map<string, number> = singleSourceShortestPathLength(snapshot, 'a')
    return { cliques, components, path, ranks, cuts, local, distances }
}
