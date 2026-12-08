import type { Graph } from '../../../Graph'
import type { ExportOptions } from '../../../interfaces/Export'
import type { MenuActionItemOptions, TopBarAction } from '../../../interfaces/GraphUI'
import type { MessageKey } from '../../../interfaces/I18n'
import { download } from '../../icons'

/** The built-in action's id: its pill's `data-action`. */
export const EXPORT_ACTION_ID = 'pvt-export'

/** A row of the menu: its words, and the part of the options it decides. */
interface Choice {
    key: MessageKey
    options: ExportOptions
}

/** The files the arrow offers, each opening the framings below. */
const FORMATS: Choice[] = [
    { key: 'topBar.export.png', options: { format: 'png' } },
    { key: 'topBar.export.pngLarge', options: { format: 'png', scale: 2 } },
    { key: 'topBar.export.jpeg', options: { format: 'jpeg' } },
    { key: 'topBar.export.svg', options: { format: 'svg' } },
]

/** What each format frames, and on what. The button itself runs the first PNG. */
const FRAMINGS: Choice[] = [
    { key: 'topBar.export.graph', options: { area: 'graph' } },
    { key: 'topBar.export.graphTransparent', options: { area: 'graph', background: 'transparent' } },
    { key: 'topBar.export.viewport', options: { area: 'viewport' } },
    { key: 'topBar.export.viewportTransparent', options: { area: 'viewport', background: 'transparent' } },
]

/** Whether the browser can put an image on the clipboard at all. */
const canCopyImages = () => typeof ClipboardItem !== 'undefined' && Boolean(navigator.clipboard?.write)

/**
 * The top bar's **Export** button, beside undo and redo: a click downloads a PNG of the
 * whole graph, and the arrow lists each format, and the clipboard, with its framings (the
 * whole graph or the visible area, with or without the background).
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

    const copy = async (options: ExportOptions) => {
        try {
            if (await graph.exporter.copyToClipboard(options)) graph.notifier?.success(t('topBar.export.copied'))
            else graph.notifier?.warning(t('topBar.export.copyFailed'))
        } catch (error) {
            notifyFailure(error)
        }
    }

    /** A format's row, its submenu holding one row per framing that suits it. */
    const formatRow = (format: Choice, run: (options: ExportOptions) => Promise<void>): MenuActionItemOptions => ({
        text: t(format.key),
        title: t(`${format.key}.title` as MessageKey),
        submenu: FRAMINGS
            // JPEG has no transparency: a transparent row would quietly give a white one.
            .filter(framing => format.options.format !== 'jpeg' || framing.options.background !== 'transparent')
            .map(framing => ({
                text: t(framing.key),
                title: t(`${framing.key}.title` as MessageKey),
                onclick: () => { void run({ ...format.options, ...framing.options }) },
            })),
    })

    const menu = (): MenuActionItemOptions[] => {
        const rows = FORMATS.map(format => formatRow(format, downloadAs))
        if (canCopyImages()) {
            rows.push({
                ...formatRow({ key: 'topBar.export.copy', options: { format: 'png' } }, copy),
                dividerBefore: true,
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
        onclick: () => downloadAs({ ...FORMATS[0].options, ...FRAMINGS[0].options }),
        menu,
    }
}
