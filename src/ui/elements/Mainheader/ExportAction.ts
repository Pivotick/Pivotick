import type { Graph } from '../../../Graph'
import type { ExportOptions } from '../../../interfaces/Export'
import type { MenuActionItemOptions, TopBarAction } from '../../../interfaces/GraphUI'
import type { MessageKey } from '../../../interfaces/I18n'
import { copy as copyIcon, dataTable, download, expand, focusElement, image, imageOff, vector } from '../../icons'

/** The built-in action's id: its pill's `data-action`. */
export const EXPORT_ACTION_ID = 'pvt-export'

/** A row of the menu: its words, and the part of the options it decides. */
interface Choice {
    key: MessageKey
    options: ExportOptions
    icon?: string
}

/** The files the arrow offers, each opening the framings below. */
const FORMATS: Choice[] = [
    { key: 'topBar.export.png', options: { format: 'png' }, icon: image },
    { key: 'topBar.export.jpeg', options: { format: 'jpeg' }, icon: image },
    { key: 'topBar.export.svg', options: { format: 'svg' }, icon: vector },
]

/** What each format frames. The button itself runs the first PNG. */
const FRAMINGS: Choice[] = [
    { key: 'topBar.export.graph', options: { area: 'graph' }, icon: expand },
    { key: 'topBar.export.viewport', options: { area: 'viewport' }, icon: focusElement },
]

/** Whether the browser can put an image on the clipboard at all. */
const canCopyImages = () => typeof ClipboardItem !== 'undefined' && Boolean(navigator.clipboard?.write)

/**
 * The top bar's **Export** button, beside undo and redo: a click downloads a PNG of the
 * whole graph, and the arrow lists each format, and the clipboard, with the whole graph or
 * the visible area, and the graph as JSON data. A switch under them, no background, applies to every export, the
 * button's included, and stays as set while the page lives.
 *
 * A {@link TopBarAction} like any host's, drawn by the same code: it goes through the
 * public `graph.exporter`, so it can do nothing a host's own button could not.
 */
export function exportTopBarAction(graph: Graph): TopBarAction {
    const t = (key: MessageKey) => graph.i18n.t(key)
    const switches = { noBackground: false }

    /**
     * `options` with what the switches add. Always twice the screen size: sharp enough to
     * print or zoom into, which a first export at screen size rarely is.
     */
    const withSwitches = (options: ExportOptions): ExportOptions => ({
        ...options,
        scale: 2,
        ...(switches.noBackground && { background: 'transparent' }),
    })

    const notifyFailure = (error: unknown) => {
        console.error('Pivotick: the export failed.', error)
        graph.notifier?.error(t('topBar.export.failed'), error instanceof Error ? error.message : String(error))
    }

    const downloadAs = async (options: ExportOptions) => {
        try {
            // A sandboxed page (the docs gallery embeds examples in iframes) can block the
            // download outright. Say so rather than leaving a button that does nothing.
            if (!await graph.exporter.download(withSwitches(options))) {
                graph.notifier?.warning(t('topBar.export.blocked'), t('topBar.export.blocked.message'))
            }
        } catch (error) {
            notifyFailure(error)
        }
    }

    const copy = async (options: ExportOptions) => {
        try {
            if (await graph.exporter.copyToClipboard(withSwitches(options))) graph.notifier?.success(t('topBar.export.copied'))
            else graph.notifier?.warning(t('topBar.export.copyFailed'))
        } catch (error) {
            notifyFailure(error)
        }
    }

    /** A format's row, its submenu holding one row per framing. */
    const formatRow = (format: Choice, run: (options: ExportOptions) => Promise<void>): MenuActionItemOptions => ({
        text: t(format.key),
        title: t(`${format.key}.title` as MessageKey),
        svgIcon: format.icon,
        submenu: FRAMINGS.map(framing => ({
            text: t(framing.key),
            title: t(`${framing.key}.title` as MessageKey),
            svgIcon: framing.icon,
            // Returned, so the pill stays busy, and disabled, until the file is written.
            onclick: () => run({ ...format.options, ...framing.options }),
        })),
    })

    /**
     * A switch row. Its click flips the switch and stops there, so the menu stays open
     * to pick a format next.
     */
    const switchRow = (name: keyof typeof switches, key: MessageKey, dividerBefore = false): MenuActionItemOptions => {
        const knob = document.createElement('span')
        knob.className = 'pvt-topbar-switch'
        knob.setAttribute('role', 'switch')
        knob.setAttribute('aria-checked', String(switches[name]))
        // The row pads its suffix away from the label; a wrapper takes that padding, so
        // the switch keeps its own size.
        const suffix = document.createElement('span')
        suffix.appendChild(knob)
        return {
            text: t(key),
            title: t(`${key}.title` as MessageKey),
            svgIcon: imageOff,
            suffix,
            dividerBefore,
            onclick: (event) => {
                event.stopPropagation()
                switches[name] = !switches[name]
                knob.setAttribute('aria-checked', String(switches[name]))
            },
        }
    }

    const menu = (): MenuActionItemOptions[] => {
        const rows = FORMATS.map(format => formatRow(format, downloadAs))
        if (canCopyImages()) {
            rows.push(formatRow({ key: 'topBar.export.copy', options: { format: 'png' }, icon: copyIcon }, copy))
        }
        // The graph as data rather than a picture: no framing, no background to choose.
        rows.push({
            text: t('topBar.export.json'),
            title: t('topBar.export.json.title'),
            svgIcon: dataTable,
            dividerBefore: true,
            onclick: () => {
                if (!graph.exporter.downloadJson()) graph.notifier?.warning(t('topBar.export.blocked'), t('topBar.export.blocked.message'))
            },
        })
        rows.push(switchRow('noBackground', 'topBar.export.noBackground', true))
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
