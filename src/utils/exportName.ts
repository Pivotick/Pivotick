import type { Graph } from '../Graph'

/** Longest name kept, in characters. The extension goes on after it. */
const MAX_LENGTH = 120

/**
 * What a file saved from `graph` is called, without its extension: `filename` when the call
 * gave one, then the graph's `exportName`, then its app id. A name that cleans down to
 * nothing counts as not given.
 */
export function exportName(graph: Graph, filename?: string): string {
    return cleanFileName(filename) || cleanFileName(hostName(graph)) || graph.getAppID()
}

/** `exportName` as the host set it. A function that throws costs the name, not the file. */
function hostName(graph: Graph): string | undefined {
    const name = graph.getOptions().exportName
    if (typeof name !== 'function') return name
    try {
        return name(graph)
    } catch (error) {
        console.warn('Pivotick: exportName threw, so the file is named after the app id.', error)
        return undefined
    }
}

/** `name` as every file system takes it, or `''` when nothing of it is left. */
function cleanFileName(name: unknown): string {
    if (typeof name !== 'string') return ''
    const safe = name
        // Text-direction controls can display a name with another extension than it has.
        .replace(/\p{Bidi_Control}/gu, '')
        .replace(/[/\\:*?"<>|\p{Cc}]+/gu, '-')
        .replace(/^[\s.-]+/, '')
    // Cut by code point, so a surrogate pair stays whole. The end is trimmed after the cut,
    // which can leave a space or a dot there.
    return Array.from(safe).slice(0, MAX_LENGTH).join('').replace(/[\s.-]+$/, '')
}
