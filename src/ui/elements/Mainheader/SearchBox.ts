
import { arrowDown, arrowEnter, arrowUp, magnifyingGlass } from '../../icons'
import type { UIManager } from '../../UIManager'
import { UIComponent } from '../../UIComponent'
import type { Node } from '../../../Node'
import './searchbox.scss'
import { nodeNameGetter } from '../../../utils/GraphGetters'
import { createNodePreview } from '../../../utils/NodePreview'
import type { GroupNode } from '../../../Simplification/GroupNode'
import { applyMessages, i18nAttr, i18nText } from '../../../i18n/dom'

interface Match {
    key: string,
    value: string,
}

export interface SearchBoxOptions {
    /** Offer "Show all on the canvas", which ends the search on every match. */
    showAll?: boolean
    /** Nodes never listed, such as the node a connection starts from. */
    exclude?: (node: Node) => boolean
    /** Nodes listed greyed out and not pickable, with `disabledTitle` as their tooltip. */
    disabled?: (node: Node) => boolean
    disabledTitle?: string
}

export class SearchBox extends UIComponent {
    private title?: string | HTMLElement
    private readonly options: SearchBoxOptions
    private query = ''

    public searchBox?: HTMLDivElement
    public searchInput?: HTMLInputElement
    private searchResultsContainer?: HTMLDivElement
    private searchSummaryContainer?: HTMLDivElement
    private results: [Node, Match][] | undefined
    private highlightedIndex = 0

    private MAX_RESULT_COUNT = 12

    constructor(uiManager: UIManager, title?: string | HTMLElement, options: SearchBoxOptions = {}) {
        super(uiManager)
        this.title = title
        this.options = options
    }

    protected onMount(container: HTMLElement | undefined) {
        if (!container) return

        this.searchBox = this.build()
        container.appendChild(this.searchBox)
    }

    build(): HTMLDivElement {
        /** Searchbox */
        const template = document.createElement('template')
        template.innerHTML = `
  <div id="pvt-searchbox" class="pvt-searchbox">
    <div class="search-container">
        <div class="pvt-title-container"></div>
        <div class="input-container">
            <span class="icon-container">${magnifyingGlass}</span>
            <input id="pvt-search-input" type="text" name="pvt-search" ${i18nAttr('placeholder', 'search.placeholder')} class="search-text" autocomplete="off" />
        </div>
    </div>
    <div class="pvt-search-results"></div>
    <div class="pvt-search-summary"></div>
    <div class="pvt-search-hints">
        <span>
            <span class="pvt-search-icon">${arrowUp}</span>
            <span class="pvt-search-icon">${arrowDown}</span>
            <span class="pvt-search-text" ${i18nText('search.hint.navigate')}></span>
        </span>
        <span>
            <span class="pvt-search-icon">${arrowEnter}</span>
            <span class="pvt-search-text" ${i18nText('search.hint.select')}></span>
        </span>
        <span class="pvt-search-hint-showall">
            <span class="pvt-search-icon">⇧</span>
            <span class="pvt-search-icon">${arrowEnter}</span>
            <span class="pvt-search-text" ${i18nText('search.hint.showAll')}></span>
        </span>
        <span>
            <span class="pvt-search-icon" ${i18nText('keys.escape')}></span>
            <span class="pvt-search-text" ${i18nText('search.hint.close')}></span>
        </span>
    </div>
  </div>
`
        this.searchBox = template.content.firstElementChild as HTMLDivElement
        applyMessages(this.searchBox, this.i18n)
        this.searchInput = this.searchBox.querySelector('#pvt-search-input') ?? undefined
        this.searchResultsContainer = this.searchBox.querySelector('.pvt-search-results') ?? undefined
        this.searchSummaryContainer = this.searchBox.querySelector('.pvt-search-summary') ?? undefined

        if (!this.options.showAll) this.searchBox.querySelector('.pvt-search-hint-showall')?.remove()

        const titleContainer = this.searchBox.querySelector('.pvt-title-container')
        if (this.title && titleContainer) {
            if (this.title instanceof HTMLElement) {
                titleContainer.appendChild(this.title)
            } else {
                titleContainer.textContent = this.title
            }
        }

        this.searchInput?.addEventListener('input', () => {
            this.searchAndShowResults(this.searchInput!.value)
            this.updateHighlight()
        })

        this.searchInput?.addEventListener('keydown', (event) => {
            if (event.key == 'Escape') {
                this.dispatchEvent('pvt-searchbox-close')
                return
            }
            if (!this.results || this.results.length < 1) return

            if (event.key === 'Enter' && event.shiftKey && this.options.showAll) {
                event.preventDefault()
                this.showAll()
                return
            }

            const resultDisplayed = Math.min(this.MAX_RESULT_COUNT, this.results.length)
            switch (event.key) {
                case 'ArrowDown':
                    event.preventDefault() // prevent cursor move
                    this.highlightedIndex = (this.highlightedIndex + 1) % resultDisplayed
                    this.updateHighlight()
                    break
                case 'ArrowUp':
                    event.preventDefault()
                    this.highlightedIndex = (this.highlightedIndex - 1 + resultDisplayed) % resultDisplayed
                    this.updateHighlight()
                    break
                case 'Enter':
                    event.preventDefault()
                    if (this.highlightedIndex >= 0) {
                        const el = this.searchResultsContainer?.children[this.highlightedIndex] as HTMLElement | undefined
                        el?.click()
                    }
                    break
            }
        })

        return this.searchBox
    }

    protected onDestroy() {
        this.searchBox?.remove()
        this.searchBox = undefined
    }

    protected onAfterMount() {
    }

    protected onGraphReady(): void { }

    private buildResult(result: [Node, Match]): HTMLDivElement {
        const fixedPreviewSize = 30

        const template = document.createElement('template')
        template.innerHTML = `
  <div class="pvt-search-result">
    <div>
        <div class="pvt-search-result__nodepreview"></div>
        <div class="pvt-search-result__name"></div>
    </div>
    <div class="pvt-search-result__info">
        <div class="pvt-search-result__info_key"></div>
        <div class="pvt-search-result__info_value"></div>
    </div>
  </div>
`
        const node = result[0]
        const match = result[1]

        const container = template.content.firstElementChild as HTMLDivElement
        const preview = container.querySelector('.pvt-search-result__nodepreview') ?? undefined
        const name = container.querySelector('.pvt-search-result__name') ?? undefined
        const infoKey = container.querySelector('.pvt-search-result__info_key') ?? undefined
        const infoValue = container.querySelector('.pvt-search-result__info_value') ?? undefined

        if (this.options.disabled?.(node)) {
            container.classList.add('pvt-search-result--disabled')
            container.setAttribute('aria-disabled', 'true')
            if (this.options.disabledTitle) container.title = this.options.disabledTitle
        } else {
            container.addEventListener('click', () => { this.clickHandler(node) })
        }

        preview?.appendChild(createNodePreview(node, { size: fixedPreviewSize }))
        name!.textContent = nodeNameGetter(node, this.uiManager.getOptions().mainHeader, this.i18n)
        infoKey!.textContent = `.${match.key}: `
        infoValue!.textContent = match.value

        // A match folded into a group says which, since picking it opens that group.
        const drawn = node.canvasRepresentative()
        if (drawn.isGroup) {
            const chip = document.createElement('span')
            chip.className = 'pvt-search-result__group'
            chip.textContent = this.i18n.t('search.result.inGroup', { group: this.uiManager.graph.simplify.labelOf((drawn as GroupNode).info) })
            container.querySelector('.pvt-search-result__info')?.appendChild(chip)
        }

        return container
    }

    private updateHighlight() {
        if (!this.results || !this.searchResultsContainer) return

        this.results.forEach((_item, index) => {
            const el = this.searchResultsContainer?.children[index]
            if (!el) return
            if (index === this.highlightedIndex) {
                el.classList.add('active')
            } else {
                el.classList.remove('active')
            }
        })
    }

    private search(needle: string): [Node, Match][] | undefined {
        const result: [Node, Match][] = []

        const query = needle.trim().toLowerCase()
        if (!query || query.length < 2) return

        for (const node of this.uiManager.graph.getMutableNodes()) {

            if (this.options.exclude?.(node)) continue
            const data = node.getData()
            for (const key in data) {
                const value = data[key]
                if (value == null) continue 

                const text = String(value).toLowerCase()

                let searchTerm = query.startsWith('"') ? query.slice(1) : query
                const isExactSearch = query.startsWith('"') && query.endsWith('"')
                if (isExactSearch) {
                    searchTerm = searchTerm.slice(0, -1).trim()
                }

                const searchResult = isExactSearch ? text === searchTerm : text.includes(searchTerm)

                if (searchResult) {
                    const match: Match = { key, value: String(value) }
                    result.push([node, match])
                    break
                }

            }
        }

        return result
    }

    private clickHandler(node: Node): void {
        this.dispatchEvent('pvt-searchbox-select', node)
    }

    private searchAndShowResults(needle: string): void {
        if (!this.searchResultsContainer || !this.searchSummaryContainer) return

        this.results = undefined
        this.query = needle.trim()
        this.searchResultsContainer.innerHTML = ''
        this.searchSummaryContainer.innerHTML = ''

        this.results = this.search(needle)
        if (this.results) {
            const resultsHtml = []
            for (const result of this.results) {
                if (resultsHtml.length >= this.MAX_RESULT_COUNT) break
                resultsHtml.push(this.buildResult(result))
            }
            resultsHtml.forEach((result: HTMLDivElement) => {
                this.searchResultsContainer?.appendChild(result)
            })

            this.searchSummaryContainer.appendChild(this.createSummary())
        }
    }

    private createSummary(): HTMLDivElement {
        if (!this.results) return document.createElement('div')

        const count = this.results.length
        const summary = document.createElement('div')
        if (count === 0) summary.textContent = this.i18n.t('search.summary.none')
        else if (count > this.MAX_RESULT_COUNT) summary.textContent = this.i18n.t('search.summary.top', { shown: this.MAX_RESULT_COUNT, count })
        else summary.textContent = this.i18n.t('search.summary.all', { count })
        if (this.options.showAll && this.results.length > 0) {
            const button = document.createElement('button')
            button.type = 'button'
            button.className = 'pvt-search-showall'
            button.textContent = this.i18n.t('search.showAll')
            button.addEventListener('click', () => this.showAll())
            summary.appendChild(button)
        }
        return summary
    }

    /** End the search on every match, not only the ones listed. */
    private showAll(): void {
        if (!this.results?.length || !this.searchBox) return
        this.searchBox.dispatchEvent(new CustomEvent('pvt-searchbox-showall', {
            detail: { nodes: this.results.map(([node]) => node), query: this.query },
            bubbles: true,
            cancelable: true,
        }))
    }


    private dispatchEvent(name: string, node?: Node): void {
        if (!this.searchBox) return

        const evt = new CustomEvent(name, {
            detail: node,
            bubbles: true,
            cancelable: true,
        })
        this.searchBox.dispatchEvent(evt)
    }
}