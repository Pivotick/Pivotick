import type { Graph } from '../../../Graph'
import type { ExportOptions } from '../../../interfaces/Export'
import type { MenuActionItemOptions, TopBarAction } from '../../../interfaces/GraphUI'
import type { MessageKey } from '../../../interfaces/I18n'
import { download } from '../../icons'

/** The built-in action's id: its pill's `data-action`. */
export const EXPORT_ACTION_ID = 'pvt-export'

/** One row of the menu: its words, and the export it runs. */
interface ExportChoice {
    key: MessageKey
    options: ExportOptions
    dividerBefore?: boolean
}

/** What the arrow offers, most asked-for first. The button itself runs the first. */
const CHOICES: ExportChoice[] = [
    { key: 'topBar.export.png', options: { format: 'png' } },
    { key: 'topBar.export.pngLarge', options: { format: 'png', scale: 2 } },
    { key: 'topBar.export.pngTransparent', options: { format: 'png', background: 'transparent' } },
    { key: 'topBar.export.jpeg', options: { format: 'jpeg' } },
    { key: 'topBar.export.svg', options: { format: 'svg' } },
    { key: 'topBar.export.viewport', options: { format: 'png', area: 'viewport' }, dividerBefore: true },
]

/** Whether the browser can put an image on the clipboard at all. */
const canCopyImages = () => typeof ClipboardItem !== 'undefined' && Boolean(navigator.clipboard?.write)

/**
 * The top bar's **Export** button, beside undo and redo: a click downloads a PNG of the
 * whole graph, and the arrow lists the other formats and the clipboard.
 *
 * A {@link TopBarAction} like any host's, drawn by the same code: it goes through the
 * public `graph.exporter`, so it can do nothing a host's own button could not.
 */
export function exportTopBarAction(graph: Graph): TopBarAction {
    const t = (key: MessageKey) => graph.i18n.t(key)

    const notifyFailure = (error: unknown) => {
        console.error('Pivotick: the export failed.', error)
        graph.notifier?.error(t('topBar.export.failed'), error instanceof Error ? error.message : String(error))
    }

    const downloadAs = async (options: ExportOptions) => {
        try {
            // A sandboxed page (the docs gallery embeds examples in iframes) can block the
            // download outright. Say so rather than leaving a button that does nothing.
            if (!await graph.exporter.download(options)) {
                graph.notifier?.warning(t('topBar.export.blocked'), t('topBar.export.blocked.message'))
            }
        } catch (error) {
            notifyFailure(error)
        }
    }

    const copy = async () => {
        try {
            if (await graph.exporter.copyToClipboard()) graph.notifier?.success(t('topBar.export.copied'))
            else graph.notifier?.warning(t('topBar.export.copyFailed'))
        } catch (error) {
            notifyFailure(error)
        }
    }

    const menu = (): MenuActionItemOptions[] => {
        const rows: MenuActionItemOptions[] = CHOICES.map(choice => ({
            text: t(choice.key),
            title: t(`${choice.key}.title` as MessageKey),
            dividerBefore: choice.dividerBefore,
            onclick: () => { void downloadAs(choice.options) },
        }))
        if (canCopyImages()) {
            rows.push({
                text: t('topBar.export.copy'),
                title: t('topBar.export.copy.title'),
                dividerBefore: true,
                onclick: () => { void copy() },
            })
        }
        return rows
    }

    return {
        id: EXPORT_ACTION_ID,
        text: () => t('topBar.export'),
        title: () => t('topBar.export.title'),
        svgIcon: download,
        placement: 'end',
        // The promise keeps the pill disabled while a large graph rasterises.
        onclick: () => downloadAs(CHOICES[0].options),
        menu,
    }
}
