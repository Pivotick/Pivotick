import type { I18n } from '../i18n/I18n'

type Option = {
    value: string
    label: string
    disabled?: boolean
}

type PickerMode = 'single' | 'multi'

interface PickerOptions {
    mode?: PickerMode
    placeholder?: string
    searchable?: boolean
    /** The graph's language, for the picker's own words. */
    i18n: I18n
}

export class PivotickPicker {
    private root: HTMLElement
    private select: HTMLSelectElement
    private options: Option[] = []
    private visibleOptions: Option[] = []
    private selected: Set<string> = new Set()
    private mode: PickerMode
    private searchable: boolean
    private readonly i18n: I18n

    private dropdown!: HTMLDivElement
    private input!: HTMLInputElement
    private chipsContainer!: HTMLDivElement
    private listContainer!: HTMLDivElement
    private clearButton!: HTMLButtonElement
    private singleCloseButton!: HTMLButtonElement
    private inputWrap!: HTMLDivElement
    private searchWrap!: HTMLDivElement
    private searchInput!: HTMLInputElement
    private focusedIndex = -1
    private opened = false
    private anchorWatch = 0

    constructor(select: HTMLSelectElement, options: PickerOptions) {
        this.select = select
        this.i18n = options.i18n
        this.root = document.createElement('div')
        this.root.className = 'pvt-picker'

        this.mode = options.mode ?? (select.multiple ? 'multi' : 'single')
        this.searchable = options.searchable ?? true

        this.parseOptions()
        this.build()
        this.syncFromSelect()
        this.attach()
    }

    /** What the control says while nothing is chosen: the select's own placeholder, else the library's. */
    private placeholderText(): string {
        return this.select.getAttribute('placeholder') || this.i18n.t('picker.placeholder')
    }

    private parseOptions() {
        this.options = Array.from(this.select.options)
            .filter((o) => o.value) // skip placeholder/empty options
            .map((o) => ({
                value: o.value,
                label: o.text,
                disabled: o.disabled
            }))
    }

    private build() {
        this.select.style.display = 'none'
        this.select.parentElement?.insertBefore(this.root, this.select)

        // control bar
        const container = document.createElement('div')
        container.className = 'pvt-picker__control'

        // chips area
        this.chipsContainer = document.createElement('div')
        this.chipsContainer.className = 'pvt-picker__chips'

        // clear button
        this.clearButton = document.createElement('button')
        this.clearButton.className = 'pvt-picker__clear'
        this.clearButton.textContent = '×'
        this.clearButton.tabIndex = -1
        this.clearButton.style.display = 'none'
        this.clearButton.type = 'button'

        // input wrapper (for positioning close button)
        this.inputWrap = document.createElement('div')
        this.inputWrap.className = 'pvt-picker__input-wrap'

        // input
        this.input = document.createElement('input')
        this.input.className = 'pvt-picker__input'
        this.input.placeholder = this.placeholderText()
        this.input.type = 'text'

        // single-select close button
        this.singleCloseButton = document.createElement('button')
        this.singleCloseButton.className = 'pvt-picker__single-close'
        this.singleCloseButton.textContent = '×'
        this.singleCloseButton.type = 'button'
        this.singleCloseButton.style.display = 'none'

        this.inputWrap.appendChild(this.input)
        this.inputWrap.appendChild(this.singleCloseButton)

        // dropdown
        this.dropdown = document.createElement('div')
        this.dropdown.className = 'pvt-picker__dropdown'

        this.listContainer = document.createElement('div')
        this.listContainer.className = 'pvt-picker__list'

        this.dropdown.appendChild(this.listContainer)

        if (this.mode === 'multi') {
            container.appendChild(this.chipsContainer)
            container.appendChild(this.clearButton)
        } else {
            container.appendChild(this.inputWrap)
        }

        // search box inside the dropdown (fixed position, multi-only)
        if (this.mode === 'multi') {
            this.searchWrap = document.createElement('div')
            this.searchWrap.className = 'pvt-picker__search'
            this.searchInput = document.createElement('input')
            this.searchInput.className = 'pvt-picker__search-input'
            this.searchInput.placeholder = this.select.getAttribute('placeholder') || this.i18n.t('picker.search.placeholder')
            this.searchWrap.appendChild(this.searchInput)
            this.dropdown.insertBefore(this.searchWrap, this.listContainer)
        }

        // Only the control goes in the page; the menu enters the document while
        // open, parented elsewhere — see openDropdown().
        this.root.appendChild(container)

        this.renderList()
        this.renderChips()
    }

    /**
     * Show the menu, anchored to the control but parented well above it.
     *
     * A dropdown drawn inside its own control is clipped by every scrolling or
     * hiding ancestor between them — a filter sheet, the pivot panel's list, a
     * modal body — and out of flow it still counts toward those scrollers' height.
     * Parenting it to the widget root instead (`.pivotick`, keeping the theme and
     * its scrollbars; `<body>` for a picker built outside one) leaves nothing in
     * between to clip it, and `position: fixed` ignores the ancestors' `overflow`.
     */
    private openDropdown() {
        if (this.opened) return
        this.opened = true

        const host = this.root.closest('.pivotick') ?? document.body
        host.appendChild(this.dropdown)

        // Positioned before `.open` so the fade-in has a frame to start from.
        this.reposition()
        this.dropdown.classList.add('open')

        // Capture, so a scroll of any ancestor between control and host is seen too.
        window.addEventListener('scroll', this.reposition, true)
        window.addEventListener('resize', this.reposition)
        this.anchorWatch = requestAnimationFrame(this.watchAnchor)
    }

    private closeDropdown() {
        if (!this.opened) return
        this.opened = false

        this.dropdown.classList.remove('open')
        this.dropdown.remove()

        window.removeEventListener('scroll', this.reposition, true)
        window.removeEventListener('resize', this.reposition)
        cancelAnimationFrame(this.anchorWatch)
    }

    /**
     * Close a menu whose control has left the document. The menu no longer hangs
     * off the control, so a panel rebuilt under it — the filter form after a data
     * change, the pivot form after new counts — would otherwise leave it floating
     * over nothing.
     */
    private watchAnchor = () => {
        if (!this.opened) return
        if (!this.root.isConnected) {
            this.closeDropdown()
            return
        }
        this.anchorWatch = requestAnimationFrame(this.watchAnchor)
    }

    /**
     * Anchor the menu under the control in screen space, as wide as it, flipping
     * above when the room below cannot hold the list and there is more room above.
     * Whichever side wins, the list is capped to the room actually there and
     * scrolls within it.
     */
    private reposition = () => {
        if (!this.opened) return

        const rect = this.root.getBoundingClientRect()
        const style = this.dropdown.style
        const gap = 4
        const margin = 8

        style.left = `${rect.left}px`
        style.width = `${rect.width}px`
        style.maxHeight = ''

        const natural = this.dropdown.offsetHeight
        const below = window.innerHeight - rect.bottom - gap - margin
        const above = rect.top - gap - margin
        const flip = natural > below && above > below

        style.maxHeight = `${Math.max(0, Math.min(natural, flip ? above : below))}px`
        style.top = flip
            ? `${rect.top - gap - this.dropdown.offsetHeight}px`
            : `${rect.bottom + gap}px`
    }

    private attach() {
        // control bar
        const control = this.root.querySelector('.pvt-picker__control') as HTMLElement

        control?.addEventListener('click', (e) => {
            if (this.mode === 'single') {
                this.focusedIndex = -1
                if (this.opened) {
                    this.closeDropdown()
                    return
                }
                // Preserve current selection display
                if (this.selected.size === 0) {
                    const placeholder = this.placeholderText()
                    this.input.placeholder = placeholder
                    this.input.value = ''
                }
                // The list is filled before the menu is placed, so it is measured
                // at the height it will actually have.
                this.renderList()
                this.openDropdown()
                // Auto-focus first option for keyboard nav
                this.focusedIndex = 0
                this.updateFocusedOption()
                return
            }
            // multi-select: toggle dropdown
            if ((e.target as HTMLElement).tagName !== 'BUTTON' &&
                !(e.target as HTMLElement).classList.contains('pvt-picker__chip-remove')) {
                this.focusedIndex = -1
                if (this.opened) {
                    this.closeDropdown()
                    return
                }
                // Opened first: the search box cannot take focus while detached.
                this.openDropdown()
                this.searchInput.focus()
                this.focusedIndex = 0
                this.updateFocusedOption()
            }
        })

        // keyboard events for both single and multi select
        const onKeyDown = (e: KeyboardEvent) => this.handleKeyDown(e)

        if (this.searchInput) {
            this.searchInput.addEventListener('input', () => {
                this.focusedIndex = -1
                this.renderList(this.searchInput.value)
            })

            this.searchInput.addEventListener('focus', (e) => {
                e.stopPropagation()
                this.openDropdown()
            })

            this.searchInput.addEventListener('keydown', onKeyDown)
        } else {
            // Single-select: keyboard nav on the main input
            this.input.addEventListener('keydown', onKeyDown)
            this.input.addEventListener('input', () => {
                this.focusedIndex = 0
                this.renderList(this.input.value)
                this.openDropdown()
                this.updateFocusedOption()
            })
            this.input.addEventListener('keydown', (e) => {
                if (e.key === 'Backspace' && this.input.value && this.selected.size === 1) {
                    e.preventDefault()
                    this.selected.clear()
                    this.input.value = ''
                    this.syncToSelect()
                    this.syncFromSelect()
                }
            })
        }

        // close on outside click — the menu is no longer inside the control, so it
        // has to be excluded by hand or clicking an option would close first
        document.addEventListener('pointerdown', (e) => {
            const target = e.target as Node
            if (!this.root.contains(target) && !this.dropdown.contains(target)) {
                this.closeDropdown()
            }
        })

        // clear button
        this.clearButton.addEventListener('click', () => this.clear())

        // single-select close button
        this.singleCloseButton.addEventListener('click', (e) => {
            e.stopPropagation()
            this.selected.clear()
            this.syncToSelect()
            this.syncFromSelect()
            this.closeDropdown()
        })

        // observe DOM changes on original select to auto-sync
        // Only watch for option element additions/removals (not attribute changes)
        const observer = new MutationObserver((mutations) => {
            let changed = false
            for (const m of mutations) {
                for (const node of m.addedNodes as unknown as Element[]) {
                    if (node.tagName === 'OPTION') { changed = true; break }
                }
                for (const node of m.removedNodes as unknown as Element[]) {
                    if (node.tagName === 'OPTION') { changed = true; break }
                }
                if (changed) break
            }
            if (changed) this.syncFromSelect()
        })
        observer.observe(this.select, { childList: true, subtree: true })
    }

    private renderList(filter = '') {
        this.listContainer.innerHTML = ''

        const filtered = this.searchable
            ? this.options.filter((o) =>
                filter ? o.label.toLowerCase().includes(filter.toLowerCase()) : true
            )
            : this.options
        this.visibleOptions = filtered

        if (filtered.length === 0) {
            const msg = document.createElement('div')
            msg.className = 'pvt-picker__no-options'
            msg.textContent = this.i18n.t('picker.empty')
            this.listContainer.appendChild(msg)
        }

        filtered.forEach((opt, idx) => {
            const item = document.createElement('div')
            item.className = 'pvt-picker__option'
            if (opt.disabled) item.classList.add('disabled')
            if (this.selected.has(opt.value)) item.classList.add('selected')
            if (idx === this.focusedIndex) {
                item.classList.add('focused')
                if (this.selected.has(opt.value)) item.classList.add('focused-selected')
            }
            item.textContent = opt.label

            item.addEventListener('click', (e) => {
                e.stopPropagation()
                if (opt.disabled) return
                if (this.mode === 'single') {
                    this.selected.clear()
                    this.selected.add(opt.value)
                    const selectedOpt = this.options.find((o) => o.value === opt.value)
                    this.input.value = selectedOpt ? selectedOpt.label : ''
                    this.input.placeholder = ''
                    this.focusedIndex = -1
                    this.closeDropdown()
                    this.syncToSelect()
                    this.syncFromSelect()
                    return
                } else {
                    if (this.selected.has(opt.value)) {
                        this.selected.delete(opt.value)
                    } else {
                        this.selected.add(opt.value)
                    }
                }
                this.focusedIndex = idx
                this.syncToSelect()
                this.renderList(this.mode === 'multi' ? this.searchInput.value : this.input.value)
                this.renderChips()
            })

            this.listContainer.appendChild(item)
        })

        // The list is what gives the menu its height, so a filtered or re-rendered
        // one has to be placed again.
        this.reposition()
    }

    private handleKeyDown(e: KeyboardEvent) {
        if (!this.opened) return

        const filtered = this.visibleOptions
        const visibleCount = filtered.length

        switch (e.key) {
            case 'ArrowDown':
                e.preventDefault()
                if (this.mode === 'multi') {
                    for (let i = 0; i < visibleCount; i++) {
                        const next = (this.focusedIndex + 1 + i) % visibleCount
                        if (!this.selected.has(filtered[next].value)) {
                            this.focusedIndex = next
                            this.updateFocusedOption()
                            break
                        }
                    }
                } else if (visibleCount) {
                    this.focusedIndex = (this.focusedIndex + 1) % visibleCount
                    this.updateFocusedOption()
                }
                break
            case 'ArrowUp':
                e.preventDefault()
                if (this.mode === 'multi') {
                    for (let i = 0; i < visibleCount; i++) {
                        const next = this.focusedIndex - 1 - i < 0
                            ? visibleCount + this.focusedIndex - 1 - i
                            : this.focusedIndex - 1 - i
                        if (!this.selected.has(filtered[next].value)) {
                            this.focusedIndex = next
                            this.updateFocusedOption()
                            break
                        }
                    }
                } else {
                    this.focusedIndex = this.focusedIndex <= 0 ? visibleCount - 1 : this.focusedIndex - 1
                    this.updateFocusedOption()
                }
                break
            case 'Enter':
                e.preventDefault()
                if (this.focusedIndex >= 0 && this.focusedIndex < visibleCount) {
                    const opt = filtered[this.focusedIndex]
                    if (!opt.disabled) {
                        // Prevent re-selecting same option in multi-select mode
                        if (this.mode === 'multi' && this.selected.has(opt.value)) return
                        // In single-select, if already selected just close
                        if (this.mode === 'single' && this.selected.has(opt.value)) {
                            this.focusedIndex = -1
                            this.closeDropdown()
                            return
                        }
                        if (this.mode === 'single') {
                            this.selected.clear()
                            this.selected.add(opt.value)
                            const selectedOpt = this.options.find((o) => o.value === opt.value)
                            this.input.value = selectedOpt ? selectedOpt.label : ''
                            this.input.placeholder = ''
                            this.focusedIndex = -1
                            this.closeDropdown()
                            this.syncToSelect()
                            this.syncFromSelect()
                        } else {
                            if (this.selected.has(opt.value)) {
                                this.selected.delete(opt.value)
                            } else {
                                this.selected.add(opt.value)
                            }
                            this.focusedIndex = -1
                            this.syncToSelect()
                            this.renderList(this.searchInput?.value || '')
                            this.renderChips()
                        }
                    }
                }
                break
            case 'Escape':
                e.preventDefault()
                this.closeDropdown()
                if (this.mode === 'single') this.syncFromSelect()
                break
        }
    }

    private updateFocusedOption() {
        const items = this.listContainer.querySelectorAll('.pvt-picker__option')
        items.forEach((el, idx) => {
            const isFocused = idx === this.focusedIndex
            el.classList.toggle('focused', isFocused)
            el.classList.toggle('focused-selected', isFocused && el.classList.contains('selected'))
        })

        // Clamp to visible range
        if (this.focusedIndex >= items.length) {
            this.focusedIndex = -1
            return
        }

        // Scroll focused item into view
        if (this.focusedIndex >= 0) {
            const focusedEl = this.listContainer.children[this.focusedIndex] as HTMLElement
            focusedEl?.scrollIntoView({ block: 'nearest' })
        }
    }

    private renderChips() {
        if (this.mode === 'single') return

        this.chipsContainer.innerHTML = ''

        if (this.selected.size > 0) {
            this.selected.forEach((val) => {
                const opt = this.options.find((o) => o.value === val)
                if (!opt) return

                const chip = document.createElement('span')
                chip.className = 'pvt-picker__chip'

                const label = document.createElement('span')
                label.className = 'pvt-picker__chip-label'
                label.textContent = opt.label

                const remove = document.createElement('button')
                remove.className = 'pvt-picker__chip-remove'
                remove.textContent = '×'
                remove.setAttribute('aria-label', this.i18n.t('picker.remove.aria', { option: opt.label }))

                remove.addEventListener('click', (e) => {
                    e.stopPropagation()
                    this.selected.delete(val)
                    this.syncToSelect()
                    this.renderChips()
                    this.renderList(this.searchInput.value)
                })

                chip.appendChild(label)
                chip.appendChild(remove)
                this.chipsContainer.appendChild(chip)
            })
        } else {
            const placeholder = document.createElement('span')
            placeholder.className = 'pvt-picker__placeholder'
            placeholder.textContent = this.placeholderText()
            this.chipsContainer.appendChild(placeholder)
        }

        this.clearButton.style.display = this.selected.size > 0 ? '' : 'none'
    }

    private syncToSelect() {
        if (this.mode === 'single') {
            this.select.value = this.selected.values().next().value ?? ''
        } else {
            Array.from(this.select.options).forEach((opt) => {
                opt.selected = this.selected.has(opt.value)
            })
        }
        this.select.dispatchEvent(new Event('change', { bubbles: true }))
    }

    private syncFromSelect() {
        this.selected.clear()
        Array.from(this.select.selectedOptions).forEach((o) => {
            // skip placeholder/empty options
            if (!o.value) return
            const exists = this.options.find((opt) => opt.value === o.value)
            if (exists) this.selected.add(o.value)
        })
        // Update single-select display when syncing
        if (this.mode === 'single') {
            if (this.selected.size === 1) {
                const val = this.selected.values().next().value
                const opt = this.options.find((o) => o.value === val)
                if (opt) {
                    this.input.value = opt.label
                    this.input.placeholder = ''
                }
            } else {
                const placeholder = this.placeholderText()
                this.input.value = ''
                this.input.placeholder = placeholder
            }
            // Show/hide close button
            if (this.mode === 'single') {
                this.singleCloseButton.style.display = this.selected.size > 0 ? '' : 'none'
            }
        }
        this.renderChips()
        this.renderList(this.input.value)
    }

    /**
     * Manual sync — call after programmatically changing options on the original <select>.
     * Also watches DOM mutations automatically, but this is useful for JS-driven changes
     * that don't touch the DOM (e.g., adding/removing <option> elements via framework).
     */
    public sync() {
        this.syncFromSelect()
    }

    private clear() {
        this.selected.clear()
        this.syncToSelect()
        this.syncFromSelect()
        this.renderList(this.searchInput.value)
        this.closeDropdown()
    }

    /**
     * Get the currently selected values.
     */
    public getValues(): string[] {
        return Array.from(this.selected)
    }

    /**
     * Programmatically set selected values.
     */
    public setValues(values: string[]) {
        this.selected = new Set(values)
        this.syncToSelect()
        if (this.mode === 'single' && this.selected.size === 1) {
            const val = this.selected.values().next().value
            const opt = this.options.find((o) => o.value === val)
            if (opt) {
                this.input.value = opt.label
                this.input.placeholder = ''
            }
        }
        this.renderChips()
        this.renderList(this.input.value)
    }

    /**
     * Access the underlying PivotickPicker from the original <select> element.
     * Usage: (element as HTMLSelectElement)._picker
     */
    public get picker() {
        return this
    }
}
