import {
    Drawing, type ArrowHeads, type ArrowHeadShape, type ArrowRoute, type DrawingAlign, type DrawingFillStyle, type DrawingFont,
    type DrawingKind, type DrawingLineStyle, type DrawingShape, type DrawingVerticalAlign,
} from '../../../Drawing'
import { DRAW_MODE, drawingDrawerOf, FONT_FAMILIES } from '../../../renderers/svg/DrawingDrawer'
import type { MessageKey } from '../../../interfaces/I18n'
import { outlinePath, TEXT_SIZE } from '../../../utils/DrawingGeometry'
import type { UIManager } from '../../UIManager'
import { drawBackward, drawForward, image, trash } from '../../icons'
import { createHtmlElement as el } from '../../../utils/ElementCreation'

/** What the panel sets on the next drawing; what is left out takes the kind's default. */
export interface DrawStyle {
    color?: string
    fill?: string
    fillStyle?: DrawingFillStyle
    lineWidth?: number
    lineStyle?: DrawingLineStyle
    textSize?: number
    font?: DrawingFont
    textColor?: string
    align?: DrawingAlign
    valign?: DrawingVerticalAlign
    titled?: boolean
    opacity?: number
    shadow?: boolean
    sketchy?: boolean
    animated?: boolean
    route?: ArrowRoute
    heads?: ArrowHeads
    headShape?: ArrowHeadShape
    shape?: DrawingShape
}

/** What decides the rows a drawing has a use for. */
type Role = Pick<Drawing, 'kind' | 'shape' | 'titled'>

const COLOURS = ['#1e293b', '#e11d74', '#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#0891b2', '#2563eb', '#7c3aed']
const FILLS = ['#ffffff', '#fef3c7', '#fee2e2', '#dcfce7', '#dbeafe', '#ede9fe', 'rgba(100, 116, 139, 0.08)']
/** A text's colours: fewer, to leave room for the automatic one. */
const INKS = ['#1e293b', '#e11d74', '#dc2626', '#ea580c', '#16a34a', '#2563eb', '#7c3aed']
const WIDTHS = [1, 2, 3, 5]
const SHAPES: Array<Exclude<DrawingShape, 'text'>> = [
    'rect', 'rounded', 'ellipse', 'diamond', 'triangle', 'hexagon', 'pentagon', 'octagon',
    'parallelogram', 'trapezoid', 'star', 'cloud', 'cylinder', 'document', 'note', 'callout',
]
const LINE_STYLES: DrawingLineStyle[] = ['solid', 'dashed', 'dotted']
const FILL_STYLES: DrawingFillStyle[] = ['solid', 'hatched', 'dotted']
const HEAD_SHAPES: ArrowHeadShape[] = ['open', 'filled', 'circle', 'diamond', 'bar']
const FONTS: DrawingFont[] = ['sans', 'serif', 'mono', 'hand']
const ALIGNS: DrawingAlign[] = ['left', 'center', 'right']
const VERTICAL_ALIGNS: DrawingVerticalAlign[] = ['top', 'middle', 'bottom']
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
const SKETCHY_ICON = lineIcon('M3 10C7 5 9 12 13 7S19 5 21 8')
const LINE_STYLE_ICONS: Record<DrawingLineStyle, string> = {
    solid: lineIcon('M3 8H21'),
    dashed: lineIcon('M3 8H21', 'stroke-dasharray="4 3"'),
    dotted: lineIcon('M3 8H21', 'stroke-dasharray="0.1 3.5" stroke-linecap="round" style="stroke-width: 2.2"'),
}
const BOX = 'M5 2h14v12H5z'
const FILL_STYLE_ICONS: Record<DrawingFillStyle, string> = {
    solid: FILL_ICON,
    hatched: lineIcon(`${BOX}M5 9l7-7M7 14 19 2M13 14l6-6`, 'stroke-linejoin="round"'),
    dotted: `<svg viewBox="0 0 24 16" aria-hidden="true"><path d="${BOX}"/><path d="M9 6h.1M15 6h.1M12 10h.1M9 12h.1M15 12h.1" stroke-linecap="round" style="stroke-width: 2.2"/></svg>`,
}
const solidHead = (line: string, head: string) => `<svg viewBox="0 0 24 16" aria-hidden="true"><path d="${line}"/><path d="${head}" fill="currentColor"/></svg>`
const HEAD_SHAPE_ICONS: Record<ArrowHeadShape, string> = {
    open: lineIcon('M3 8H20M15 4 20 8 15 12'),
    filled: solidHead('M3 8H15', 'M14 4 21 8 14 12Z'),
    circle: solidHead('M3 8H15', 'M15 8a3 3 0 1 0 6 0a3 3 0 1 0-6 0Z'),
    diamond: solidHead('M3 8H12', 'M12 8 16.5 4.5 21 8 16.5 11.5Z'),
    bar: lineIcon('M3 8H20M20 3V13'),
}
const ALIGN_ICONS: Record<DrawingAlign | DrawingVerticalAlign, string> = {
    left: lineIcon('M4 3H20M4 8H13M4 13H16'),
    center: lineIcon('M4 3H20M7.5 8H16.5M6 13H18'),
    right: lineIcon('M4 3H20M11 8H20M8 13H20'),
    top: lineIcon('M3 2H21M9 5H15V10H9Z', 'stroke-linejoin="round"'),
    middle: lineIcon('M3 8H21M9 4H15V12H9Z', 'stroke-linejoin="round"'),
    bottom: lineIcon('M3 14H21M9 6H15V11H9Z', 'stroke-linejoin="round"'),
}
const SHADOW_ICON = '<svg viewBox="0 0 24 16" aria-hidden="true"><path d="M8 5h12v9H8z" fill="currentColor" fill-opacity="0.3" stroke="none"/><path d="M4 2h12v9H4z" stroke-linejoin="round"/></svg>'
const FLOW_ICON = lineIcon('M3 8H19M15 4 19 8 15 12', 'stroke-dasharray="3 2.5"')
const fontIcon = (font: DrawingFont) => `<span class="pvt-draw-font" style="font-family: ${FONT_FAMILIES[font].replace(/"/g, '\'')}">Aa</span>`

/**
 * The Draw mode's panel, under its tools: the style of the selected drawing, or of the
 * next one when nothing is selected.
 *
 * Only the rows that drawing has a use for are shown, always in the same order.
 */
export class DrawPanel {
    private readonly uiManager: UIManager
    private readonly selection: () => Drawing[]
    private readonly root: HTMLDivElement
    private readonly hint: HTMLDivElement
    private readonly body: HTMLDivElement
    private next: DrawStyle = {}
    /** The drawings the fields were last built for. */
    private shown: Drawing[] = []

    /** Open a drawing's text on the canvas, to write in it. */
    private readonly write: (drawing: Drawing) => void

    constructor(uiManager: UIManager, selection: () => Drawing[], write: (drawing: Drawing) => void) {
        this.write = write
        this.uiManager = uiManager
        this.selection = selection
        this.hint = el('div', { class: 'pvt-draw-hint' })
        this.body = el('div', { class: 'pvt-draw-style' })
        this.root = el('div', { class: 'pvt-draw-panel' }, [this.hint, this.body])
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

    /**
     * Rebuild for the selection, or for the armed tool's next drawing. With several drawings
     * selected, a row shows when every one of them has a use for it, says their value when
     * they share it, and sets it on all of them at once.
     */
    public refresh(): void {
        const targets = this.selection()
        // Typing in the drawing's own text field changes the drawing: rebuilding the field
        // under the caret would throw the typing away.
        const typing = document.activeElement
        if (targets.length && (typing instanceof HTMLTextAreaElement || typing instanceof HTMLInputElement) && this.root.contains(typing)
            && targets.length === this.shown.length && targets.every((d, i) => d === this.shown[i])) return
        this.shown = targets
        const drawing = targets.length === 1 ? targets[0] : null
        const armed = this.uiManager.modeStore.getArmedTool(DRAW_MODE) ?? ''
        const kind = TOOL_KIND[armed] ?? 'shape'
        const shape = armed === 'text' ? 'text' : this.next.shape ?? 'rounded'
        // The next drawing as it would come out, for what the panel was not told.
        const next = new Drawing({ kind, shape, ...this.next })
        const roles: Role[] = targets.length ? targets : TOOL_KIND[armed] ? [next] : []
        const all = (applies: (role: Role) => boolean) => roles.length > 0 && roles.every(applies)
        const value = <K extends keyof DrawStyle>(key: K): DrawStyle[K] => {
            if (!targets.length) return next[key] as DrawStyle[K]
            const first = targets[0][key]
            return targets.every(d => d[key] === first) ? first as DrawStyle[K] : undefined
        }
        const set = <K extends keyof DrawStyle>(key: K, v: DrawStyle[K]) => {
            if (targets.length) {
                for (const target of targets) {
                    (target as unknown as DrawStyle)[key] = v
                    if (key === 'textSize' || key === 'font') drawingDrawerOf(this.uiManager.graph)?.fitText(target)
                }
                this.uiManager.graph.drawingManager.editDrawings(targets)
            } else {
                this.next[key] = v
            }
            this.refresh()
        }
        const toggle = (key: 'shadow' | 'sketchy' | 'animated') => set(key, !(value(key) ?? false))

        const isText = (r: Role) => r.kind === 'shape' && r.shape === 'text'
        const lined = all(r => !isText(r))
        const filled = all(r => r.kind === 'section' || r.kind === 'shape')
        const patterned = all(r => r.kind === 'section' || (r.kind === 'shape' && !isText(r)))
        const sketchable = all(r => r.kind !== 'stroke' && !isText(r))
        const written = all(r => r.kind !== 'stroke' && !(r.kind === 'section' && !r.titled))
        const headed = all(r => r.kind === 'arrow' || r.kind === 'stroke')
        const arrows = all(r => r.kind === 'arrow')

        // Nothing selected and no tool to make one: no style to show.
        this.body.hidden = !roles.length
        this.body.replaceChildren(...[
            this.header(targets),
            // A section's title can be switched off; its text is kept for when it comes back.
            this.row(this.t('draw.panel.title'), all(r => r.kind === 'section'), this.group([
                { id: 'on', title: this.t('draw.panel.title.on'), icon: TITLE_ICON, pressed: value('titled') === true },
                { id: 'off', title: this.t('draw.panel.title.off'), icon: FRAME_ICON, pressed: value('titled') === false },
            ], id => {
                set('titled', id === 'on')
                // Asking for a title on a section is asking to write it.
                if (id === 'on' && drawing) this.write(drawing)
            })),
            drawing && drawing.kind !== 'stroke' && !(drawing.kind === 'section' && !drawing.titled) ? this.textField(drawing) : null,
            this.row(this.t('draw.panel.colour'), roles.length > 0, this.swatches(COLOURS, value('color'), c => set('color', c))),
            this.row(this.t('draw.panel.fill'), filled, this.swatches(FILLS, value('fill'), c => set('fill', c), this.t('draw.panel.fill.none'))),
            this.row('', patterned, this.group(FILL_STYLES.map(f => ({ id: f, title: this.t(`draw.panel.fillStyle.${f}`), icon: FILL_STYLE_ICONS[f], pressed: value('fillStyle') === f })), id => set('fillStyle', id as DrawingFillStyle))),
            this.row(this.t('draw.panel.width'), lined, this.group(WIDTHS.map(w => ({ id: String(w), title: this.t('draw.panel.width.title', { width: w }), icon: lineIcon('M3 8H21', `style="stroke-width: ${Math.min(w, 4)}"`), pressed: value('lineWidth') === w })), id => set('lineWidth', Number(id)))),
            this.row('', lined, this.group([
                ...LINE_STYLES.map(l => ({ id: l, title: this.t(`draw.panel.lineStyle.${l}`), icon: LINE_STYLE_ICONS[l], pressed: value('lineStyle') === l })),
                ...(sketchable ? [{ id: 'sketchy', title: this.t('draw.panel.sketchy.title'), icon: SKETCHY_ICON, pressed: value('sketchy') ?? false }] : []),
            ], id => id === 'sketchy' ? toggle('sketchy') : set('lineStyle', id as DrawingLineStyle))),
            this.row(this.t('draw.panel.arrow'), arrows, this.group(ROUTES.map(r => ({ id: r, title: this.t(`draw.panel.route.${r}`), icon: ROUTE_ICONS[r], pressed: value('route') === r })), id => set('route', id as ArrowRoute))),
            this.row(arrows ? '' : this.t('draw.panel.heads'), headed, this.group(HEADS.map(h => ({ id: h, title: this.t(`draw.panel.heads.${h}`), icon: HEAD_ICONS[h], pressed: value('heads') === h })), id => set('heads', id as ArrowHeads))),
            this.row('', headed && value('heads') !== 'none', this.group(HEAD_SHAPES.map(h => ({ id: h, title: this.t(`draw.panel.headShape.${h}`), icon: HEAD_SHAPE_ICONS[h], pressed: value('headShape') === h })), id => set('headShape', id as ArrowHeadShape))),
            this.row(this.t('draw.panel.opacity'), roles.length > 0, this.numberField(Math.round((value('opacity') ?? 1) * 100), { min: 10, max: 100, step: 10 }, '%', this.t('draw.panel.opacity.title'), percent => set('opacity', percent / 100))),
            this.row(this.t('draw.panel.effects'), roles.length > 0, this.group([
                { id: 'shadow', title: this.t('draw.panel.shadow'), icon: SHADOW_ICON, pressed: value('shadow') ?? false },
                ...(arrows ? [{ id: 'animated', title: this.t('draw.panel.animated'), icon: FLOW_ICON, pressed: value('animated') ?? false }] : []),
            ], id => toggle(id as 'shadow' | 'animated'))),
            this.row(this.t('draw.panel.textSize'), written, this.numberField(value('textSize') ?? next.textSize, { ...TEXT_SIZE, step: 1 }, 'px', this.t('draw.panel.textSize'), size => set('textSize', size))),
            this.row(this.t('draw.panel.font'), written, this.group(FONTS.map(f => ({ id: f, title: this.t(`draw.panel.font.${f}`), icon: fontIcon(f), pressed: value('font') === f })), id => set('font', id as DrawingFont))),
            this.row(this.t('draw.panel.align'), written, this.group([
                ...ALIGNS.map(a => ({ id: a, title: this.t(`draw.panel.align.${a}`), icon: ALIGN_ICONS[a], pressed: value('align') === a })),
                // Only a shape's text has room to sit higher or lower in.
                ...(all(r => r.kind === 'shape') ? VERTICAL_ALIGNS.map(a => ({ id: a, title: this.t(`draw.panel.align.${a}`), icon: ALIGN_ICONS[a], pressed: value('valign') === a })) : []),
            ], id => ALIGNS.includes(id as DrawingAlign) ? set('align', id as DrawingAlign) : set('valign', id as DrawingVerticalAlign))),
            this.row(this.t('draw.panel.textColour'), written, this.swatches(INKS, value('textColor') ?? 'none', c => set('textColor', c === 'none' ? undefined : c), this.t('draw.panel.textColour.auto'))),
            this.row(this.t('draw.panel.shape'), all(r => r.kind === 'shape' && !isText(r)), this.shapePicker(value('shape'), s => set('shape', s))),
            drawing?.kind === 'shape' && drawing.shape !== 'text' ? this.imageField(drawing) : null,
        ].filter(part => part !== null))
    }

    /** What the rows apply to, and what can be done to it: always one line, so nothing moves. */
    private header(targets: Drawing[]): HTMLDivElement {
        const what = targets.length === 1 ? this.kindName(targets[0]) : this.t('count.drawings', { count: targets.length })
        const header = el('div', { class: 'pvt-draw-target' }, [el('span', {}, [targets.length ? `${this.t('draw.panel.selected')} · ${what}` : this.t('draw.panel.next')])])
        if (targets.length) {
            const manager = this.uiManager.graph.drawingManager
            const order = (where: 'forward' | 'backward') => () => manager.reorder(targets, where)
            const forward = this.iconButton(this.t('draw.order.forward'), drawForward, order('forward'))
            const backward = this.iconButton(this.t('draw.order.backward'), drawBackward, order('backward'))
            const remove = this.iconButton(this.t('draw.panel.delete'), trash, () => manager.removeDrawings(targets))
            remove.classList.add('pvt-draw-delete')
            header.append(forward, backward, remove)
        }
        return header
    }

    /** One labelled row, or nothing when the drawing has no use for it. */
    private row(label: string, applies: boolean, control: HTMLElement): HTMLDivElement | null {
        return applies ? el('div', { class: 'pvt-draw-row' }, [el('span', { class: 'pvt-draw-row-label' }, [label]), control]) : null
    }

    private kindName(drawing: Drawing): string {
        if (drawing.kind === 'shape' && drawing.shape === 'text') return this.t('draw.kind.text')
        return this.t(`draw.kind.${drawing.kind}`)
    }

    /* ---------- controls ---------- */

    private textField(drawing: Drawing): HTMLTextAreaElement {
        const field = el('textarea', { class: 'pvt-draw-text', rows: 2, 'aria-label': this.t('draw.panel.text'), placeholder: this.t('draw.panel.text.placeholder') })
        field.value = drawing.text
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

    /**
     * The shape's picture, as a block of its own under the style: a heading, the picture
     * large enough to read — a click picks another — and how it sits in the shape.
     */
    private imageField(drawing: Drawing): HTMLDivElement {
        const update = (change: Partial<Pick<Drawing, 'image' | 'imageFit' | 'imageScale'>>, rebuild = true) => {
            Object.assign(drawing, change)
            this.uiManager.graph.drawingManager.editDrawing(drawing)
            if (rebuild) this.refresh()
        }
        const file = el('input', { type: 'file', accept: 'image/*', hidden: '' })
        file.addEventListener('change', async () => {
            const picked = file.files?.[0]
            if (picked) update({ image: await pictureData(picked) })
        })
        const pick = el('button', { type: 'button', class: 'pvt-draw-image-pick', title: this.t(drawing.image ? 'draw.panel.image.change' : 'draw.panel.image.pick') },
            drawing.image ? [el('img', { class: 'pvt-draw-image-thumb', src: drawing.image, alt: '' })] : [this.t('draw.panel.image.pick')])
        if (!drawing.image) pick.insertAdjacentHTML('afterbegin', image)
        pick.addEventListener('click', () => file.click())
        const block = el('div', { class: 'pvt-draw-image' }, [el('div', { class: 'pvt-draw-image-heading' }, [this.t('draw.panel.image')]), pick, file])
        if (!drawing.image) return block

        // Fit shows the whole picture; fill covers the whole shape, cut to its outline.
        const controls = el('div', { class: 'pvt-draw-image-controls' }, [this.group((['fit', 'fill'] as const).map(mode => ({
            id: mode,
            title: this.t(`draw.panel.image.${mode}`),
            icon: mode === 'fit' ? FIT_ICON : FILL_ICON,
            pressed: drawing.imageFit === mode,
        })), mode => update({ imageFit: mode as 'fit' | 'fill' }))])
        // 100 % fills the room; less leaves a margin round the picture.
        if (drawing.imageFit === 'fit') {
            controls.append(this.numberField(Math.round(drawing.imageScale * 100), { min: 10, max: 100, step: 10 }, '%', this.t('draw.panel.image.size'), value => update({ imageScale: value / 100 }, false)))
        }
        const remove = this.iconButton(this.t('draw.panel.image.remove'), trash, () => update({ image: undefined }))
        remove.classList.add('pvt-draw-delete', 'pvt-draw-image-remove')
        controls.append(remove)
        block.append(controls)
        return block
    }

    /** Colour swatches and a picker; with `noneTitle`, a first swatch for none, so titled. */
    private swatches(colours: string[], current: string | undefined, pick: (colour: string) => void, noneTitle?: string): HTMLDivElement {
        const row = el('div', { class: 'pvt-viewflyout-swatches' })
        for (const colour of noneTitle ? ['none', ...colours] : colours) {
            const none = colour === 'none'
            const swatch = el('button', {
                type: 'button',
                class: ['pvt-viewflyout-swatch', ...(none ? ['pvt-draw-swatch-none'] : []), ...(colour === current ? ['active'] : [])],
                title: none ? noneTitle ?? '' : colour,
            })
            if (!none) swatch.style.setProperty('--swatch', colour)
            swatch.addEventListener('click', () => pick(colour))
            row.append(swatch)
        }
        const picker = el('input', { type: 'color', class: 'pvt-viewflyout-color-picker' })
        if (current && /^#[0-9a-f]{6}$/i.test(current)) picker.value = current
        picker.addEventListener('change', () => pick(picker.value))
        row.append(picker)
        return row
    }

    private group(buttons: Array<{ id: string, title: string, icon: string, pressed: boolean }>, pick: (id: string) => void): HTMLDivElement {
        const group = el('div', { class: 'pvt-draw-choices' })
        for (const { id, title, icon, pressed } of buttons) {
            const button = this.iconButton(title, icon, () => pick(id))
            button.setAttribute('aria-pressed', String(pressed))
            group.append(button)
        }
        return group
    }

    /**
     * A number typed or stepped, kept within its bounds: − and + either side of the
     * value, its unit inside the field.
     */
    private numberField(current: number, bounds: { min: number, max: number, step: number }, unit: string, label: string, change: (value: number) => void): HTMLDivElement {
        const field = el('input', { type: 'text', inputmode: 'numeric', value: current, 'aria-label': label })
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
            const button = el('button', { type: 'button', class: 'pvt-draw-number-step', tabindex: -1, 'aria-hidden': 'true' }, [sign > 0 ? '+' : '−'])
            button.addEventListener('click', () => set(value + sign * bounds.step))
            return button
        }
        const box = el('label', { class: 'pvt-draw-number-value' }, [field, el('span', { class: 'pvt-draw-number-unit' }, [unit])])
        return el('div', { class: 'pvt-draw-number', role: 'group', 'aria-label': label }, [step(-1), box, step(1)])
    }

    private iconButton(title: string, icon: string, click: () => void): HTMLButtonElement {
        const button = el('button', { type: 'button', class: 'pvt-draw-choice', title, 'aria-label': title })
        button.innerHTML = icon
        button.addEventListener('click', click)
        return button
    }

    private shapePicker(current: DrawingShape | undefined, pick: (shape: DrawingShape) => void): HTMLDivElement {
        return el('div', { class: 'pvt-draw-shapes' }, SHAPES.map(shape => {
            const title = this.t(`draw.shape.${shape}`)
            const button = el('button', { type: 'button', class: 'pvt-draw-shape', title, 'aria-label': title, 'aria-pressed': String(shape === current) })
            button.innerHTML = `<svg viewBox="-2 -2 28 22"><path d="${outlinePath(shape, 24, 18)}"/></svg>`
            button.addEventListener('click', () => pick(shape))
            return button
        }))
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
