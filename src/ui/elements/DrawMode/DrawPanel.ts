import type { ArrowHeads, ArrowRoute, Drawing, DrawingKind, DrawingShape } from '../../../Drawing'
import { DRAW_MODE } from '../../../renderers/svg/DrawingDrawer'
import type { MessageKey } from '../../../interfaces/I18n'
import { outlinePath } from '../../../utils/DrawingGeometry'
import type { UIManager } from '../../UIManager'
import { trash } from '../../icons'

/** What the panel sets on the next drawing; what is left out takes the kind's default. */
export interface DrawStyle {
    color?: string
    fill?: string
    lineWidth?: number
    textSize?: number
    dashed?: boolean
    sketchy?: boolean
    route?: ArrowRoute
    heads?: ArrowHeads
    shape?: DrawingShape
}

const COLOURS = ['#1e293b', '#e11d74', '#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#0891b2', '#2563eb', '#7c3aed']
const FILLS = ['#ffffff', '#fef3c7', '#fee2e2', '#dcfce7', '#dbeafe', '#ede9fe', 'rgba(100, 116, 139, 0.08)']
const WIDTHS = [1, 2, 3, 5]
const TEXT_SIZES: Array<[string, number]> = [['S', 12], ['M', 16], ['L', 22], ['XL', 32]]
const SHAPES: Array<Exclude<DrawingShape, 'text'>> = ['rect', 'rounded', 'ellipse', 'diamond', 'triangle', 'hexagon', 'star', 'cloud', 'cylinder', 'callout', 'image']
const ROUTES: ArrowRoute[] = ['straight', 'curved', 'elbow']
const HEADS: ArrowHeads[] = ['end', 'start', 'both', 'none']

/** The kind of drawing each tool makes. */
const TOOL_KIND: Record<string, DrawingKind | undefined> = { arrow: 'arrow', pen: 'stroke', section: 'section', shape: 'shape', text: 'shape' }

/**
 * The Draw mode's panel, under its tools: the style of the selected drawing, or of the
 * next one when nothing is selected. Grouped by what a choice is about — what it says,
 * how it looks, how an arrow goes — and showing only what the drawing has.
 */
export class DrawPanel {
    private readonly uiManager: UIManager
    private readonly selected: () => Drawing | null
    private readonly root: HTMLDivElement
    private readonly hint: HTMLDivElement
    private readonly body: HTMLDivElement
    private next: DrawStyle = {}
    /** The drawing the fields were last built for. */
    private shown: Drawing | null = null

    constructor(uiManager: UIManager, selected: () => Drawing | null) {
        this.uiManager = uiManager
        this.selected = selected
        this.root = document.createElement('div')
        this.root.className = 'pvt-draw-panel'
        this.hint = document.createElement('div')
        this.hint.className = 'pvt-draw-hint'
        this.body = document.createElement('div')
        this.root.append(this.hint, this.body)
    }

    private t(key: MessageKey): string {
        return this.uiManager.graph.i18n.t(key)
    }

    public element(): HTMLElement {
        this.refresh()
        return this.root
    }

    public getStyle(): DrawStyle {
        return { ...this.next }
    }

    public setHint(text: string): void {
        this.hint.textContent = text
        this.refresh()
    }

    /** Put the caret in the selected drawing's text: a double-click on it, a new box. */
    public focusText(): void {
        const field = this.root.querySelector<HTMLTextAreaElement>('.pvt-draw-text')
        field?.focus()
        field?.select()
    }

    /** Rebuild for the selection, or for the armed tool's next drawing. */
    public refresh(): void {
        const drawing = this.selected()
        // Typing in the drawing's own text field changes the drawing: rebuilding the field
        // under the caret would throw the typing away.
        const typing = document.activeElement
        if (drawing && (typing instanceof HTMLTextAreaElement || typing instanceof HTMLInputElement) && this.root.contains(typing) && this.shown === drawing) return
        this.shown = drawing
        const kind = drawing?.kind ?? TOOL_KIND[this.uiManager.modeStore.getArmedTool(DRAW_MODE) ?? ''] ?? null
        const shape = drawing?.shape ?? (this.uiManager.modeStore.getArmedTool(DRAW_MODE) === 'text' ? 'text' : this.next.shape ?? 'rounded')
        const value = <K extends keyof DrawStyle>(key: K): DrawStyle[K] => (drawing ? drawing[key] : this.next[key]) as DrawStyle[K]
        const set = <K extends keyof DrawStyle>(key: K, v: DrawStyle[K]) => {
            if (drawing) {
                (drawing as unknown as DrawStyle)[key] = v
                this.uiManager.graph.drawingManager.editDrawing(drawing)
            } else {
                this.next[key] = v
            }
            this.refresh()
        }

        const parts: HTMLElement[] = []
        parts.push(this.label(drawing ? `${this.t('draw.panel.selected')} · ${this.kindName(drawing)}` : this.t('draw.panel.next')))
        if (drawing && drawing.kind !== 'stroke') parts.push(this.textField(drawing))
        if (kind === 'shape' && shape !== 'text') {
            parts.push(this.label(this.t('draw.panel.shape'), true))
            parts.push(this.shapePicker(shape, s => set('shape', s)))
            if (drawing?.shape === 'image') parts.push(this.imageField(drawing))
        }
        parts.push(this.label(this.t('draw.panel.colour'), true))
        parts.push(this.swatches(COLOURS, value('color'), c => set('color', c)))
        if (kind === 'section' || (kind === 'shape' && shape !== 'text' && shape !== 'image')) {
            parts.push(this.label(this.t('draw.panel.fill'), true))
            parts.push(this.swatches(FILLS, value('fill'), c => set('fill', c), true))
        }
        if (shape !== 'text' || kind !== 'shape') {
            parts.push(this.label(this.t('draw.panel.width'), true))
            parts.push(this.group(WIDTHS.map(w => ({ id: String(w), label: `${w}`, pressed: value('lineWidth') === w })), id => set('lineWidth', Number(id))))
        }
        if (kind && kind !== 'stroke') {
            parts.push(this.label(this.t('draw.panel.textSize'), true))
            parts.push(this.group(TEXT_SIZES.map(([label, size]) => ({ id: String(size), label, pressed: value('textSize') === size })), id => set('textSize', Number(id))))
        }
        if (kind === 'arrow') {
            parts.push(this.label(this.t('draw.panel.route'), true))
            parts.push(this.group(ROUTES.map(r => ({ id: r, label: this.t(`draw.panel.route.${r}`), pressed: (value('route') ?? 'straight') === r })), id => set('route', id as ArrowRoute)))
            parts.push(this.label(this.t('draw.panel.heads'), true))
            parts.push(this.group(HEADS.map(h => ({ id: h, label: this.t(`draw.panel.heads.${h}`), pressed: (value('heads') ?? 'end') === h })), id => set('heads', id as ArrowHeads)))
            parts.push(this.toggle(this.t('draw.panel.sketchy'), this.t('draw.panel.sketchy.title'), value('sketchy') ?? true, on => set('sketchy', on)))
        }
        if (shape !== 'text' || kind !== 'shape') {
            parts.push(this.toggle(this.t('draw.panel.dashed'), this.t('draw.panel.dashed.title'), value('dashed') ?? false, on => set('dashed', on)))
        }
        if (drawing) parts.push(this.actions(drawing))
        this.body.replaceChildren(...parts)
    }

    private kindName(drawing: Drawing): string {
        if (drawing.kind === 'shape' && drawing.shape === 'text') return this.t('draw.kind.text')
        return this.t(`draw.kind.${drawing.kind}`)
    }

    /* ---------- controls ---------- */

    private label(text: string, small = false): HTMLDivElement {
        const label = document.createElement('div')
        label.className = small ? 'pvt-viewflyout-swatch-label' : 'pvt-flyout-section-label pvt-draw-heading'
        label.textContent = text
        return label
    }

    private textField(drawing: Drawing): HTMLTextAreaElement {
        const field = document.createElement('textarea')
        field.className = 'pvt-draw-text'
        field.rows = 2
        field.value = drawing.text
        field.placeholder = this.t('draw.panel.text.placeholder')
        field.setAttribute('aria-label', this.t('draw.panel.text'))
        field.addEventListener('input', () => {
            drawing.text = field.value
            this.uiManager.graph.drawingManager.editDrawing(drawing)
        })
        return field
    }

    private imageField(drawing: Drawing): HTMLInputElement {
        const field = document.createElement('input')
        field.type = 'url'
        field.className = 'pvt-draw-image'
        field.value = drawing.image ?? ''
        field.placeholder = this.t('draw.panel.image')
        field.setAttribute('aria-label', this.t('draw.panel.image'))
        field.addEventListener('change', () => {
            drawing.image = field.value.trim() || undefined
            this.uiManager.graph.drawingManager.editDrawing(drawing)
        })
        return field
    }

    private swatches(colours: string[], current: string | undefined, pick: (colour: string) => void, withNone = false): HTMLDivElement {
        const row = document.createElement('div')
        row.className = 'pvt-viewflyout-swatches'
        const entries = withNone ? ['none', ...colours] : colours
        for (const colour of entries) {
            const swatch = document.createElement('button')
            swatch.type = 'button'
            swatch.className = 'pvt-viewflyout-swatch'
            if (colour === 'none') {
                swatch.classList.add('pvt-draw-swatch-none')
                swatch.title = this.t('draw.panel.fill.none')
            } else {
                swatch.style.setProperty('--swatch', colour)
                swatch.title = colour
            }
            swatch.classList.toggle('active', colour === current)
            swatch.addEventListener('click', () => pick(colour))
            row.append(swatch)
        }
        const picker = document.createElement('input')
        picker.type = 'color'
        picker.className = 'pvt-viewflyout-color-picker'
        if (current && /^#[0-9a-f]{6}$/i.test(current)) picker.value = current
        picker.addEventListener('change', () => pick(picker.value))
        row.append(picker)
        return row
    }

    private group(buttons: Array<{ id: string, label: string, pressed: boolean }>, pick: (id: string) => void): HTMLDivElement {
        const group = document.createElement('div')
        group.className = 'pvt-flyout-btn-group'
        for (const { id, label, pressed } of buttons) {
            const button = document.createElement('button')
            button.type = 'button'
            button.className = 'pvt-flyout-btn-group-btn'
            button.textContent = label
            button.setAttribute('aria-pressed', String(pressed))
            button.addEventListener('click', () => pick(id))
            group.append(button)
        }
        return group
    }

    private shapePicker(current: DrawingShape, pick: (shape: DrawingShape) => void): HTMLDivElement {
        const grid = document.createElement('div')
        grid.className = 'pvt-draw-shapes'
        for (const shape of SHAPES) {
            const button = document.createElement('button')
            button.type = 'button'
            button.className = 'pvt-draw-shape'
            button.title = this.t(`draw.shape.${shape}`)
            button.setAttribute('aria-label', button.title)
            button.setAttribute('aria-pressed', String(shape === current))
            const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
            icon.setAttribute('viewBox', '-2 -2 28 22')
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
            path.setAttribute('d', outlinePath(shape, 24, 18))
            icon.append(path)
            button.append(icon)
            button.addEventListener('click', () => pick(shape))
            grid.append(button)
        }
        return grid
    }

    private toggle(label: string, title: string, on: boolean, change: (on: boolean) => void): HTMLButtonElement {
        const row = document.createElement('button')
        row.type = 'button'
        row.className = 'pvt-flyout-toggle'
        row.setAttribute('role', 'switch')
        row.setAttribute('aria-pressed', String(on))
        row.title = title
        row.append(label, Object.assign(document.createElement('span'), { className: 'pvt-flyout-switch' }))
        row.addEventListener('click', () => change(!on))
        return row
    }

    private actions(drawing: Drawing): HTMLDivElement {
        const row = document.createElement('div')
        row.className = 'pvt-draw-actions'
        const front = document.createElement('button')
        front.type = 'button'
        front.className = 'pvt-draw-action'
        front.textContent = this.t('draw.panel.toFront')
        front.addEventListener('click', () => this.uiManager.graph.drawingManager.bringToFront(drawing))
        const remove = document.createElement('button')
        remove.type = 'button'
        remove.className = 'pvt-draw-action pvt-draw-delete'
        remove.innerHTML = trash
        remove.append(this.t('draw.panel.delete'))
        remove.addEventListener('click', () => this.uiManager.graph.removeDrawing(drawing))
        row.append(front, remove)
        return row
    }
}
