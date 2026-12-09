import { Drawing, type ArrowHeads, type ArrowRoute, type DrawingKind, type DrawingShape } from '../../../Drawing'
import { DRAW_MODE } from '../../../renderers/svg/DrawingDrawer'
import type { MessageKey } from '../../../interfaces/I18n'
import { outlinePath } from '../../../utils/DrawingGeometry'
import type { UIManager } from '../../UIManager'
import { drawBackward, drawForward, image, trash } from '../../icons'

/** What the panel sets on the next drawing; what is left out takes the kind's default. */
export interface DrawStyle {
    color?: string
    fill?: string
    lineWidth?: number
    textSize?: number
    dashed?: boolean
    titled?: boolean
    opacity?: number
    sketchy?: boolean
    route?: ArrowRoute
    heads?: ArrowHeads
    shape?: DrawingShape
}

const COLOURS = ['#1e293b', '#e11d74', '#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#0891b2', '#2563eb', '#7c3aed']
const FILLS = ['#ffffff', '#fef3c7', '#fee2e2', '#dcfce7', '#dbeafe', '#ede9fe', 'rgba(100, 116, 139, 0.08)']
const WIDTHS = [1, 2, 3, 5]
const TEXT_SIZE = { min: 8, max: 120 }
const SHAPES: Array<Exclude<DrawingShape, 'text'>> = ['rect', 'rounded', 'ellipse', 'diamond', 'triangle', 'hexagon', 'star', 'cloud', 'cylinder', 'callout']
const ROUTES: ArrowRoute[] = ['straight', 'curved', 'elbow']
const HEADS: ArrowHeads[] = ['end', 'start', 'both', 'none']

/** The kind of drawing each tool makes. */
const TOOL_KIND: Record<string, DrawingKind | undefined> = { arrow: 'arrow', pen: 'stroke', section: 'section', shape: 'shape', text: 'shape' }

/** A 24×16 line icon: the choices read as what they draw, not as words. */
const lineIcon = (d: string, extra = '') => `<svg viewBox="0 0 24 16" aria-hidden="true"><path d="${d}" ${extra}/></svg>`
const ROUTE_ICONS: Record<ArrowRoute, string> = {
    straight: lineIcon('M3 13 21 3'),
    curved: lineIcon('M3 13C6 2 16 14 21 3'),
    elbow: lineIcon('M3 13H12V3H21'),
}
const HEAD_ICONS: Record<ArrowHeads, string> = {
    end: lineIcon('M3 8H21M16 4 21 8 16 12'),
    start: lineIcon('M3 8H21M8 4 3 8 8 12'),
    both: lineIcon('M3 8H21M16 4 21 8 16 12M8 4 3 8 8 12'),
    none: lineIcon('M3 8H21'),
}
const FIT_ICON = lineIcon('M5 2h14v12H5zM9 6h6v4H9z', 'stroke-linejoin="round"')
const FILL_ICON = '<svg viewBox="0 0 24 16" aria-hidden="true"><path d="M5 2h14v12H5z" fill="currentColor" fill-opacity="0.45" stroke="currentColor"/></svg>'
const TITLE_ICON = lineIcon('M3 2h18v12H3zM6 6h8', 'stroke-linejoin="round"')
const FRAME_ICON = lineIcon('M3 2h18v12H3z', 'stroke-linejoin="round"')
const DASHED_ICON = lineIcon('M3 8H21', 'stroke-dasharray="4 3"')
const SKETCHY_ICON = lineIcon('M3 10C7 5 9 12 13 7S19 5 21 8')

/**
 * The Draw mode's panel, under its tools: the style of the selected drawing, or of the
 * next one when nothing is selected.
 *
 * Only the rows that drawing has a use for are shown, always in the same order.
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

    /** Open a drawing's text on the canvas, to write in it. */
    private readonly write: (drawing: Drawing) => void

    constructor(uiManager: UIManager, selected: () => Drawing | null, write: (drawing: Drawing) => void) {
        this.write = write
        this.uiManager = uiManager
        this.selected = selected
        this.root = document.createElement('div')
        this.root.className = 'pvt-draw-panel'
        this.hint = document.createElement('div')
        this.hint.className = 'pvt-draw-hint'
        this.body = document.createElement('div')
        this.body.className = 'pvt-draw-style'
        this.root.append(this.hint, this.body)
    }

    private t(key: MessageKey, values?: Record<string, string | number>): string {
        return this.uiManager.graph.i18n.t(key, values)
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

    /** Rebuild for the selection, or for the armed tool's next drawing. */
    public refresh(): void {
        const drawing = this.selected()
        // Typing in the drawing's own text field changes the drawing: rebuilding the field
        // under the caret would throw the typing away.
        const typing = document.activeElement
        if (drawing && (typing instanceof HTMLTextAreaElement || typing instanceof HTMLInputElement) && this.root.contains(typing) && this.shown === drawing) return
        this.shown = drawing
        const armed = this.uiManager.modeStore.getArmedTool(DRAW_MODE) ?? ''
        const kind = drawing?.kind ?? TOOL_KIND[armed] ?? null
        const shape = drawing?.shape ?? (armed === 'text' ? 'text' : this.next.shape ?? 'rounded')
        const isText = kind === 'shape' && shape === 'text'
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

        const lined = !isText
        const filled = kind === 'section' || (kind === 'shape' && !isText)
        const shapes = kind === 'shape' && !isText

        this.body.replaceChildren(...[
            this.header(drawing),
            // A section's title can be switched off; its text is kept for when it comes back.
            kind === 'section' ? this.row(this.t('draw.panel.title'), true, this.group([
                { id: 'on', title: this.t('draw.panel.title.on'), icon: TITLE_ICON, pressed: value('titled') ?? true },
                { id: 'off', title: this.t('draw.panel.title.off'), icon: FRAME_ICON, pressed: !(value('titled') ?? true) },
            ], id => {
                set('titled', id === 'on')
                // Asking for a title on a section is asking to write it.
                if (id === 'on' && drawing) this.write(drawing)
            })) : null,
            drawing && drawing.kind !== 'stroke' && !(drawing.kind === 'section' && !drawing.titled) ? this.textField(drawing) : null,
            this.row(this.t('draw.panel.colour'), true, this.swatches(COLOURS, value('color'), c => set('color', c))),
            this.row(this.t('draw.panel.fill'), filled, this.swatches(FILLS, value('fill'), c => set('fill', c), true)),
            this.row(this.t('draw.panel.width'), lined, this.group([
                ...WIDTHS.map(w => ({ id: String(w), title: this.t('draw.panel.width.title', { width: w }), icon: lineIcon('M3 8H21', `style="stroke-width: ${Math.min(w, 4)}"`), pressed: value('lineWidth') === w })),
                { id: 'dashed', title: this.t('draw.panel.dashed'), icon: DASHED_ICON, pressed: value('dashed') ?? false },
            ], id => id === 'dashed' ? set('dashed', !(value('dashed') ?? false)) : set('lineWidth', Number(id)))),
            this.row(this.t('draw.panel.opacity'), filled, this.numberField(Math.round((value('opacity') ?? 1) * 100), { min: 10, max: 100, step: 10 }, '%', this.t('draw.panel.opacity.title'), percent => set('opacity', percent / 100))),
            this.row(this.t('draw.panel.textSize'), kind !== 'stroke' && !(kind === 'section' && !(value('titled') ?? true)), this.sizeField(value('textSize') ?? new Drawing({ kind: kind ?? 'shape' }).textSize, size => set('textSize', size))),
            this.row(this.t('draw.panel.arrow'), kind === 'arrow', this.group([
                ...ROUTES.map(r => ({ id: r, title: this.t(`draw.panel.route.${r}`), icon: ROUTE_ICONS[r], pressed: (value('route') ?? 'straight') === r })),
                { id: 'sketchy', title: this.t('draw.panel.sketchy.title'), icon: SKETCHY_ICON, pressed: value('sketchy') ?? true },
            ], id => id === 'sketchy' ? set('sketchy', !(value('sketchy') ?? true)) : set('route', id as ArrowRoute))),
            this.row('', kind === 'arrow', this.group(HEADS.map(h => ({ id: h, title: this.t(`draw.panel.heads.${h}`), icon: HEAD_ICONS[h], pressed: (value('heads') ?? 'end') === h })), id => set('heads', id as ArrowHeads))),
            this.row(this.t('draw.panel.shape'), shapes, this.shapePicker(shape, s => set('shape', s))),
            drawing?.kind === 'shape' && drawing.shape !== 'text' ? this.imageField(drawing) : null,
        ].filter(part => part !== null))
    }

    /** What the rows apply to, and what can be done to it: always one line, so nothing moves. */
    private header(drawing: Drawing | null): HTMLDivElement {
        const header = document.createElement('div')
        header.className = 'pvt-draw-target'
        const title = document.createElement('span')
        title.textContent = drawing ? `${this.t('draw.panel.selected')} · ${this.kindName(drawing)}` : this.t('draw.panel.next')
        header.append(title)
        if (drawing) {
            const order = (where: 'forward' | 'backward') => () => this.uiManager.graph.drawingManager.reorder([drawing], where)
            const forward = this.iconButton(this.t('draw.order.forward'), drawForward, order('forward'))
            const backward = this.iconButton(this.t('draw.order.backward'), drawBackward, order('backward'))
            const remove = this.iconButton(this.t('draw.panel.delete'), trash, () => this.uiManager.graph.removeDrawing(drawing))
            remove.classList.add('pvt-draw-delete')
            header.append(forward, backward, remove)
        }
        return header
    }

    /** One labelled row, or nothing when the drawing has no use for it. */
    private row(label: string, applies: boolean, control: HTMLElement): HTMLDivElement | null {
        if (!applies) return null
        const row = document.createElement('div')
        row.className = 'pvt-draw-row'
        const name = document.createElement('span')
        name.className = 'pvt-draw-row-label'
        name.textContent = label
        row.append(name, control)
        return row
    }

    private kindName(drawing: Drawing): string {
        if (drawing.kind === 'shape' && drawing.shape === 'text') return this.t('draw.kind.text')
        return this.t(`draw.kind.${drawing.kind}`)
    }

    /* ---------- controls ---------- */

    private textField(drawing: Drawing): HTMLTextAreaElement {
        const field = document.createElement('textarea')
        field.className = 'pvt-draw-text'
        field.rows = 2
        field.setAttribute('aria-label', this.t('draw.panel.text'))
        field.value = drawing.text
        field.placeholder = this.t('draw.panel.text.placeholder')
        // As tall as its lines, up to the stylesheet's cap; then it scrolls.
        const fit = () => {
            field.style.height = 'auto'
            field.style.height = `${field.scrollHeight + 2}px`
        }
        field.addEventListener('input', () => {
            drawing.text = field.value
            this.uiManager.graph.drawingManager.editDrawing(drawing)
            fit()
        })
        requestAnimationFrame(fit)
        return field
    }

    /** Pick a picture from a file for the shape: a button, and the picture once chosen. */
    /**
     * The shape's picture, as a block of its own under the style: a heading, the picture
     * large enough to read — a click picks another — and how it sits in the shape.
     */
    private imageField(drawing: Drawing): HTMLDivElement {
        const block = document.createElement('div')
        block.className = 'pvt-draw-image'
        const heading = document.createElement('div')
        heading.className = 'pvt-draw-image-heading'
        heading.textContent = this.t('draw.panel.image')
        const file = document.createElement('input')
        file.type = 'file'
        file.accept = 'image/*'
        file.hidden = true
        file.addEventListener('change', async () => {
            const picked = file.files?.[0]
            if (!picked) return
            drawing.image = await pictureData(picked)
            this.uiManager.graph.drawingManager.editDrawing(drawing)
            this.refresh()
        })
        const pick = document.createElement('button')
        pick.type = 'button'
        pick.className = 'pvt-draw-image-pick'
        pick.title = this.t(drawing.image ? 'draw.panel.image.change' : 'draw.panel.image.pick')
        pick.addEventListener('click', () => file.click())
        if (drawing.image) {
            const thumb = document.createElement('img')
            thumb.className = 'pvt-draw-image-thumb'
            thumb.src = drawing.image
            thumb.alt = ''
            pick.append(thumb)
        } else {
            pick.innerHTML = image
            pick.append(this.t('draw.panel.image.pick'))
        }
        block.append(heading, pick, file)
        if (!drawing.image) return block

        const controls = document.createElement('div')
        controls.className = 'pvt-draw-image-controls'
        // Fit shows the whole picture; fill covers the whole shape, cut to its outline.
        const fit = this.group((['fit', 'fill'] as const).map(mode => ({
            id: mode,
            title: this.t(`draw.panel.image.${mode}`),
            icon: mode === 'fit' ? FIT_ICON : FILL_ICON,
            pressed: drawing.imageFit === mode,
        })), mode => {
            drawing.imageFit = mode as 'fit' | 'fill'
            this.uiManager.graph.drawingManager.editDrawing(drawing)
            this.refresh()
        })
        controls.append(fit)
        // 100 % fills the room; less leaves a margin round the picture.
        if (drawing.imageFit === 'fit') {
            controls.append(this.numberField(Math.round(drawing.imageScale * 100), { min: 10, max: 100, step: 10 }, '%', this.t('draw.panel.image.size'), value => {
                drawing.imageScale = value / 100
                this.uiManager.graph.drawingManager.editDrawing(drawing)
            }))
        }
        const remove = this.iconButton(this.t('draw.panel.image.remove'), trash, () => {
            drawing.image = undefined
            this.uiManager.graph.drawingManager.editDrawing(drawing)
            this.refresh()
        })
        remove.classList.add('pvt-draw-delete', 'pvt-draw-image-remove')
        controls.append(remove)
        block.append(controls)
        return block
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

    private group(buttons: Array<{ id: string, title: string, icon: string, pressed: boolean }>, pick: (id: string) => void): HTMLDivElement {
        const group = document.createElement('div')
        group.className = 'pvt-draw-choices'
        for (const { id, title, icon, pressed } of buttons) {
            const button = this.iconButton(title, icon, () => pick(id))
            button.setAttribute('aria-pressed', String(pressed))
            group.append(button)
        }
        return group
    }

    /** The text size in px, typed or stepped with the arrows. */
    private sizeField(current: number, change: (size: number) => void): HTMLDivElement {
        return this.numberField(current, { ...TEXT_SIZE, step: 1 }, 'px', this.t('draw.panel.textSize'), change)
    }

    /**
     * A number typed or stepped, kept within its bounds: − and + either side of the
     * value, its unit inside the field.
     */
    private numberField(current: number, bounds: { min: number, max: number, step: number }, unit: string, label: string, change: (value: number) => void): HTMLDivElement {
        const wrap = document.createElement('div')
        wrap.className = 'pvt-draw-number'
        wrap.setAttribute('role', 'group')
        wrap.setAttribute('aria-label', label)
        const field = document.createElement('input')
        field.type = 'text'
        field.inputMode = 'numeric'
        field.value = String(current)
        field.setAttribute('aria-label', label)
        let value = current
        const set = (next: number) => {
            if (!Number.isFinite(next)) return void (field.value = String(value))
            value = Math.min(bounds.max, Math.max(bounds.min, Math.round(next)))
            field.value = String(value)
            change(value)
        }
        field.addEventListener('change', () => set(Number(field.value)))
        field.addEventListener('keydown', event => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
            event.preventDefault()
            set(value + (event.key === 'ArrowUp' ? bounds.step : -bounds.step))
        })
        const step = (sign: 1 | -1) => {
            const button = document.createElement('button')
            button.type = 'button'
            button.className = 'pvt-draw-number-step'
            button.textContent = sign > 0 ? '+' : '−'
            button.tabIndex = -1
            button.setAttribute('aria-hidden', 'true')
            button.addEventListener('click', () => set(value + sign * bounds.step))
            return button
        }
        const suffix = document.createElement('span')
        suffix.className = 'pvt-draw-number-unit'
        suffix.textContent = unit
        const box = document.createElement('label')
        box.className = 'pvt-draw-number-value'
        box.append(field, suffix)
        wrap.append(step(-1), box, step(1))
        return wrap
    }

    private iconButton(title: string, icon: string, click: () => void): HTMLButtonElement {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'pvt-draw-choice'
        button.title = title
        button.setAttribute('aria-label', title)
        button.innerHTML = icon
        button.addEventListener('click', click)
        return button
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
}

/** The longest side a picked picture keeps: enough for a shape, small enough for the history. */
const PICTURE_SIZE = 480

/** A picked image file as a `data:` URL, scaled down to {@link PICTURE_SIZE}. */
function pictureData(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(reader.error)
        reader.onload = () => {
            const source = String(reader.result)
            const img = new Image()
            img.onerror = () => resolve(source)
            img.onload = () => {
                const scale = Math.min(1, PICTURE_SIZE / Math.max(img.width, img.height))
                // An SVG, or one already small enough, is kept as it came.
                if (scale === 1 || file.type === 'image/svg+xml') return resolve(source)
                const canvas = document.createElement('canvas')
                canvas.width = Math.round(img.width * scale)
                canvas.height = Math.round(img.height * scale)
                canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height)
                resolve(canvas.toDataURL('image/png'))
            }
            img.src = source
        }
        reader.readAsDataURL(file)
    })
}
