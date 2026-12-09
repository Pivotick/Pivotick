import { Pivotick } from '../../src/index'
import type { ExportFormat, ExportOptions } from '../../src/interfaces/Export'
import { SCENES, type Scene } from './scenes'

/**
 * The export lab: every scene of `scenes.ts` as a live graph, with buttons to download it
 * and to preview the three exports under it. A page for looking, not a test: the automated
 * comparison lives in `tests/visual/specs/export.spec.ts`.
 */

const FORMATS: ExportFormat[] = ['svg', 'png', 'jpeg']

const transparent = document.querySelector<HTMLInputElement>('#lab-transparent')!
const area = document.querySelector<HTMLSelectElement>('#lab-area')!

/** The options the page header spells out. */
function headerOptions(): ExportOptions {
    return {
        area: area.value as ExportOptions['area'],
        background: transparent.checked ? 'transparent' : 'canvas',
    }
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag)
    if (className) el.className = className
    if (text) el.textContent = text
    return el
}

/** One scene's card: its header and buttons, the live graph, and the preview row. */
class SceneCard {
    private readonly scene: Scene
    private readonly graph: Pivotick
    private readonly previews: HTMLElement

    constructor(scene: Scene, parent: HTMLElement) {
        this.scene = scene

        const card = element('section', `lab-scene ${scene.className ?? ''}`)
        card.id = `scene-${scene.id}`
        const head = element('div', 'lab-scene-head')
        const text = element('div')
        text.append(element('h2', undefined, scene.title), element('p', undefined, scene.about))
        const actions = element('div', 'lab-scene-actions')
        head.append(text, actions)

        const container = element('div', 'lab-graph')
        this.previews = element('div', 'lab-previews')
        this.previews.hidden = true
        card.append(head, container, this.previews)
        parent.appendChild(card)

        this.graph = new Pivotick(container, scene.data, {
            ...scene.options,
            UI: { mode: 'viewer', ...scene.options?.UI },
        })

        for (const format of FORMATS) {
            const button = element('button', undefined, format.toUpperCase())
            button.title = `Download as ${format.toUpperCase()}`
            button.addEventListener('click', () => this.graph.exporter.download({ ...headerOptions(), format, filename: `pivotick-${scene.id}` }))
            actions.appendChild(button)
        }
        const preview = element('button', undefined, 'Preview')
        preview.addEventListener('click', () => this.preview())
        actions.appendChild(preview)
    }

    /** Export the three formats and show them side by side, with what each cost. */
    public async preview(): Promise<void> {
        this.previews.hidden = false
        this.previews.replaceChildren()
        for (const format of FORMATS) {
            const figure = element('figure', 'lab-preview')
            const caption = element('figcaption', undefined, `${format.toUpperCase()}…`)
            figure.appendChild(caption)
            this.previews.appendChild(figure)

            const started = performance.now()
            try {
                const blob = await this.graph.exporter.toBlob({ ...headerOptions(), format })
                const image = element('img')
                image.alt = `${this.scene.title}, exported as ${format.toUpperCase()}`
                image.src = URL.createObjectURL(blob)
                await image.decode()
                const ms = Math.round(performance.now() - started)
                caption.textContent = `${format.toUpperCase()} · ${image.naturalWidth}×${image.naturalHeight} · ${(blob.size / 1024).toFixed(1)} KB · ${ms} ms`
                figure.prepend(image)
            } catch (error) {
                caption.textContent = `${format.toUpperCase()} failed: ${(error as Error).message}`
                caption.classList.add('lab-error')
            }
        }
    }
}

const root = document.querySelector<HTMLElement>('#lab-scenes')!
const cards = SCENES.map(scene => new SceneCard(scene, root))

document.querySelector('#lab-preview-all')!.addEventListener('click', async () => {
    for (const card of cards) await card.preview()
})
