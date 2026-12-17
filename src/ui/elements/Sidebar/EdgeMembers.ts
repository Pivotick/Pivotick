import type { Edge } from '../../../Edge'
import { createHtmlElement } from '../../../utils/ElementCreation'
import { edgeLabelGetter, edgeNameGetter, nodeNameGetter } from '../../../utils/GraphGetters'
import { createEdgeSwatchFor } from '../../components/EdgeSwatch'
import type { UIManager } from '../../UIManager'
import './properties.scss'

/**
 * The real edges behind a line drawn for several, one row each. They have no line of their
 * own to click, so a row does what one would: select the edge, or open its menu.
 */
export function createEdgeMemberList(uiManager: UIManager, line: Edge): HTMLElement {
    const { graph } = uiManager
    const { i18n } = graph
    const mainHeader = uiManager.getOptions().mainHeader

    const rows = (line.representedEdges ?? []).map((edge) => {
        const name = mainHeader.edgeHeaderMap.title ? edgeNameGetter(edge, mainHeader, i18n) : edgeLabelGetter(edge)
        const ends = i18n.t('modal.editEdge.endpoints', {
            from: nodeNameGetter(edge.from, mainHeader, i18n),
            to: nodeNameGetter(edge.to, mainHeader, i18n),
        })
        const children = [
            createEdgeSwatchFor(graph, edge),
            createHtmlElement('span', { class: 'pvt-edge-member-name' }, [name || ends]),
        ]
        // A bundle's edges all join the same two nodes; a folded line's need telling apart.
        if (name && !line.isBundle) children.push(createHtmlElement('span', { class: 'pvt-edge-member-ends' }, [ends]))

        const row = createHtmlElement('button', {
            'type': 'button',
            'class': 'pvt-edge-member',
            'data-edge-id': edge.id,
            'title': name ? `${name} · ${ends}` : ends,
        }, children)
        row.addEventListener('click', () => {
            graph.renderer.getGraphInteraction().selectEdge(line.getGraphElement(), edge)
        })
        row.addEventListener('contextmenu', (event) => {
            const menu = uiManager.contextMenu
            if (!menu) return
            event.preventDefault()
            menu.openFor(event, edge)
        })
        return row
    })
    return createHtmlElement('div', { class: 'pvt-edge-members' }, rows)
}
