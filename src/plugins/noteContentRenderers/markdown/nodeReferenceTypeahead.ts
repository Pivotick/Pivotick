import type { Graph } from '../../../Graph'
import type { Node } from '../../../Node'
import { Typeahead, type TypeaheadItem } from '../../../ui/components/Typeahead'
import { createHtmlElement } from '../../../utils/ElementCreation'
import { nodeNameGetter } from '../../../utils/GraphGetters'
import { createNodePreview } from '../../../utils/NodePreview'

/**
 * `[[…]]` node-name autocomplete on a Markdown field: a note's editor, a drawing's text.
 * Typing `[[` opens a caret-anchored list of graph nodes filtered by the text after it
 * (by display name or id); choosing one inserts the node's name and the closing `]]`,
 * which the Markdown renderer then resolves to a live node reference (see
 * nodeReferenceExtension / markdownResolvers).
 *
 * The typeahead swallows its own navigation keys while open, so ↑/↓/Enter/Esc drive the
 * list rather than the field.
 */
export function nodeReferenceTypeahead(field: HTMLTextAreaElement, graph: Graph): Typeahead {
    return new Typeahead(field, {
        trigger: '[[',
        closing: ']]',
        maxResults: 8,
        source: (query: string): TypeaheadItem[] => {
            const needle = query.trim().toLowerCase()
            const mainHeader = graph.UIManager.getOptions().mainHeader
            const matches: TypeaheadItem[] = []

            for (const node of graph.getMutableNodes()) {
                const label = nodeNameGetter(node, mainHeader, graph.i18n).trim()
                // Nodes without a real title fall back to their id, which `[[…]]` also resolves by.
                const name = label && label !== graph.i18n.t('headerMap.nameFallback') ? label : node.id
                if (needle && !name.toLowerCase().includes(needle) && !node.id.toLowerCase().includes(needle)) {
                    continue
                }
                matches.push({ value: name, label: name, data: node })
                if (matches.length >= 20) break
            }

            return matches
        },
        renderItem: (item: TypeaheadItem): HTMLElement => {
            const node = item.data as Node
            const preview = createHtmlElement('div', { class: 'pvt-typeahead__node-preview' })
            preview.appendChild(createNodePreview(node, { size: 22 }))
            const name = createHtmlElement('div', { class: 'pvt-typeahead__node-name' }, [item.label])
            return createHtmlElement('div', { class: 'pvt-typeahead__node' }, [preview, name])
        },
    })
}
