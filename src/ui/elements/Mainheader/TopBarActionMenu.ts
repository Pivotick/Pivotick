import type { MenuActionItemOptions } from '../../../interfaces/GraphUI'
import type { UIElement } from '../../UIManager'
import { createActionList } from '../../../utils/ElementCreation'

/**
 * The rows behind a top-bar action's caret. Drawn as a context-menu panel, so the rows,
 * the chrome and the theme are the context menu's stylesheet, and parented to the
 * `.pivotick` root: the header clips its overflow, and the root is what stays on screen
 * in fullscreen.
 *
 * A row may carry one level of {@link MenuActionItemOptions.submenu}, drawn the way the
 * context menu draws its own: beside the row, opened by hovering or clicking it.
 */
export class TopBarActionMenu {
    private panel?: HTMLDivElement
    /** The open submenu, and the row it hangs off. */
    private flyout?: { panel: HTMLDivElement, row: HTMLDivElement }
    /** Handed the promise a row returns, so the pill shows itself busy until it settles. */
    private onBusy?: (work: Promise<unknown>) => void
    private caret?: HTMLButtonElement
    private readonly root: HTMLElement
    private readonly thisContext: UIElement
    /** Called after a row's `onclick`, and again once a promise it returned settles. */
    private readonly onRowRun: () => void

    constructor(root: HTMLElement, thisContext: UIElement, onRowRun: () => void) {
        this.root = root
        this.thisContext = thisContext
        this.onRowRun = onRowRun
    }

    public isOpenFor(caret: HTMLButtonElement): boolean {
        return this.caret === caret
    }

    /** Open below `anchor`, the whole pill, so the panel lines up with it rather than the caret. */
    public open(
        caret: HTMLButtonElement,
        anchor: HTMLElement,
        rows: MenuActionItemOptions[],
        onBusy?: (work: Promise<unknown>) => void,
    ): void {
        this.close()
        if (!rows.length) return
        this.onBusy = onBusy

        const panel = this.buildPanel(rows, (row, action) => {
            row.addEventListener('pointerenter', () => {
                if (action.submenu) this.openFlyout(row, action)
                else this.closeFlyout()
            })
            if (action.submenu) {
                // The row is a door, not an action: it opens its panel and stays open.
                row.addEventListener('click', event => {
                    event.stopPropagation()
                    this.openFlyout(row, action)
                })
            }
        })
        panel.classList.add('pvt-topbar-menu')
        this.root.appendChild(panel)
        this.panel = panel
        this.caret = caret

        this.place(panel, anchor)
        panel.classList.add('shown')
        caret.setAttribute('aria-expanded', 'true')
        document.addEventListener('pointerdown', this.onOutsidePointerDown, true)
        document.addEventListener('keydown', this.onKeydown, true)
    }

    public close(): void {
        if (!this.panel) return
        this.closeFlyout()
        this.panel.remove()
        this.caret?.setAttribute('aria-expanded', 'false')
        this.panel = undefined
        this.caret = undefined
        this.onBusy = undefined
        document.removeEventListener('pointerdown', this.onOutsidePointerDown, true)
        document.removeEventListener('keydown', this.onKeydown, true)
    }

    /**
     * One panel of rows, in the context menu's classes so the chrome, the rows and the
     * theme are its stylesheet. A click on a row that runs something closes the menu.
     */
    private buildPanel(rows: MenuActionItemOptions[], decorate?: (row: HTMLDivElement, action: MenuActionItemOptions) => void): HTMLDivElement {
        const panel = document.createElement('div')
        panel.className = 'pvt-contextmenu pvt-contextmenu-flyout'
        panel.setAttribute('role', 'menu')
        const list = document.createElement('div')
        list.className = 'pvt-contextmenu-mainmenu'
        list.appendChild(createActionList(this.thisContext, rows.map(row => this.wrapRow(row)), null, decorate))
        // After the row's own handler, which is on the row and so runs first; a submenu
        // row stops its click there.
        list.addEventListener('click', event => {
            if ((event.target as Element | null)?.closest('.pvt-action-item')) this.close()
        })
        panel.appendChild(list)
        return panel
    }

    /** Draw `action`'s submenu beside its row, in place of any other. */
    private openFlyout(row: HTMLDivElement, action: MenuActionItemOptions): void {
        if (this.flyout?.row === row) return
        this.closeFlyout()
        const rows = typeof action.submenu === 'function' ? action.submenu(null) : action.submenu ?? []
        if (!rows.length) return

        // Rows of a submenu open nothing further.
        const panel = this.buildPanel(rows.map(item => ({ ...item, submenu: undefined })))
        panel.classList.add('pvt-topbar-submenu')
        this.root.appendChild(panel)
        this.flyout = { panel, row }
        row.classList.add('pvt-submenu-open')
        this.placeBeside(panel, row)
        panel.classList.add('shown')
    }

    private closeFlyout(): void {
        if (!this.flyout) return
        this.flyout.row.classList.remove('pvt-submenu-open')
        this.flyout.panel.remove()
        this.flyout = undefined
    }

    /** The row's `onclick`, reporting back so the pill can show it busy. */
    private wrapRow(row: MenuActionItemOptions): MenuActionItemOptions {
        const onclick = row.onclick
        if (!onclick) return row
        // Read now: the click that runs the row closes the menu, which forgets it.
        const onBusy = this.onBusy
        return {
            ...row,
            onclick: (event) => {
                const result: unknown = onclick.call(this.thisContext, event, null)
                this.onRowRun()
                if (!(result instanceof Promise)) return
                if (onBusy) onBusy(result)
                else result.finally(() => this.onRowRun()).catch(() => undefined)
            },
        }
    }

    /** Below the pill, left edges together, pulled back in rather than off the viewport. */
    private place(panel: HTMLDivElement, anchor: HTMLElement): void {
        const anchorBox = anchor.getBoundingClientRect()
        const box = panel.getBoundingClientRect()
        const margin = 8
        let left = anchorBox.left
        if (left + box.width + margin > window.innerWidth) {
            left = Math.max(margin, anchorBox.right - box.width)
        }
        panel.style.left = `${left}px`
        panel.style.top = `${anchorBox.bottom + 6}px`
    }

    /** Beside its row, flipping to the left rather than off the viewport. */
    private placeBeside(panel: HTMLDivElement, row: HTMLElement): void {
        const rowBox = row.getBoundingClientRect()
        const box = panel.getBoundingClientRect()
        const margin = 8
        // A little overlap, so moving from the row into its panel crosses no gap.
        const overlap = 4
        let left = rowBox.right - overlap
        if (left + box.width + margin > window.innerWidth) {
            left = Math.max(margin, rowBox.left - box.width + overlap)
        }
        const top = Math.max(margin, Math.min(rowBox.top - 4, window.innerHeight - box.height - margin))
        panel.style.left = `${left}px`
        panel.style.top = `${top}px`
    }

    private readonly onOutsidePointerDown = (event: PointerEvent): void => {
        const target = event.target as globalThis.Node | null
        // The caret toggles itself; closing here first would reopen it on the click.
        if (target && (this.panel?.contains(target) || this.flyout?.panel.contains(target) || this.caret?.contains(target))) return
        this.close()
    }

    private readonly onKeydown = (event: KeyboardEvent): void => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        event.preventDefault()
        const caret = this.caret
        this.close()
        caret?.focus()
    }
}
