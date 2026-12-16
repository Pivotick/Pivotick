import { generateSafeDomId } from './utils/ElementCreation'
import { isSafeColor } from './utils/colorSafety'
import { randomUUID } from './utils/utils'

/**
 * What a drawing is: a titled frame behind the graph, an arrow between two things, a
 * shape with text, or a line drawn by hand.
 *
 * @category Drawings
 */
export type DrawingKind = 'section' | 'arrow' | 'shape' | 'stroke'

/**
 * The outline of a `shape` drawing. `text` draws no outline, only the text; any other
 * can hold a picture, {@link DrawingOptions.image}.
 *
 * @category Drawings
 */
export type DrawingShape =
    | 'rect' | 'rounded' | 'ellipse' | 'diamond' | 'triangle' | 'hexagon'
    | 'star' | 'cloud' | 'cylinder' | 'callout' | 'parallelogram' | 'trapezoid'
    | 'pentagon' | 'octagon' | 'document' | 'note' | 'text'

/**
 * The way an arrow goes from one end to the other.
 *
 * @category Drawings
 */
export type ArrowRoute = 'straight' | 'curved' | 'elbow'

/**
 * Which ends of an arrow carry a head.
 *
 * @category Drawings
 */
export type ArrowHeads = 'end' | 'start' | 'both' | 'none'

/**
 * What a head at an end of an arrow or a stroke looks like: two open strokes, a filled
 * triangle, a dot, a diamond, or a bar across the line.
 *
 * @category Drawings
 */
export type ArrowHeadShape = 'open' | 'filled' | 'circle' | 'diamond' | 'bar'

/**
 * How a drawing's line is drawn.
 *
 * @category Drawings
 */
export type DrawingLineStyle = 'solid' | 'dashed' | 'dotted'

/**
 * How a box is filled with its `fill`: evenly, or with lines or dots in its line's colour
 * over it.
 *
 * @category Drawings
 */
export type DrawingFillStyle = 'solid' | 'hatched' | 'dotted'

/**
 * The family a drawing's text is set in. `hand` is a handwriting face, for a sketch.
 *
 * @category Drawings
 */
export type DrawingFont = 'sans' | 'serif' | 'mono' | 'hand'

/**
 * Where a drawing's text sits across its room, and, `valign`, down it.
 *
 * @category Drawings
 */
export type DrawingAlign = 'left' | 'center' | 'right'
/** @category Drawings */
export type DrawingVerticalAlign = 'top' | 'middle' | 'bottom'

/**
 * Where an arrow end sits on its target, as a fraction of the target's box: `[0, 0.5]` is
 * the middle of its left side. Left out, the end faces the other end and follows it.
 *
 * @category Drawings
 */
export type ArrowAnchor = [number, number]

/**
 * One end of an arrow: a node, a note, another drawing, or a free point in graph
 * coordinates. An end attached to something follows it when it moves.
 *
 * @category Drawings
 */
export type ArrowEnd =
    | { node: string, at?: ArrowAnchor }
    | { note: string, at?: ArrowAnchor }
    | { drawing: string, at?: ArrowAnchor }
    | { x: number, y: number }

/**
 * A drawing as plain data: what `data.drawings` and {@link Graph.addDrawing} take and
 * {@link Drawing.toJSON} gives back. Which fields count depends on {@link kind}.
 *
 * @category Drawings
 */
export interface DrawingOptions {
    id?: string
    kind: DrawingKind
    /** `section` and `shape`: the box's top-left corner and size, in graph units. */
    x?: number
    y?: number
    width?: number
    height?: number
    /** `shape`: its outline. @default 'rounded' */
    shape?: DrawingShape
    /**
     * `shape`: a picture shown inside the shape, its text then a caption under it. A URL,
     * or a `data:` image picked from a file.
     */
    image?: string
    /**
     * `shape`: how much of the room the picture takes, from `0.1` to `1` — `1` fills it,
     * a smaller one leaves a margin around the picture's middle. @default 1
     */
    imageScale?: number
    /**
     * `shape`: `fit` shows the whole picture inside the shape; `fill` covers the whole
     * shape with it, cut to its outline. @default 'fit'
     */
    imageFit?: 'fit' | 'fill'
    /** `stroke`: the points the hand went through, in graph units. */
    points?: Array<[number, number]>
    /** `arrow`: where it starts and where it ends. */
    from?: ArrowEnd
    to?: ArrowEnd
    /** `arrow`: @default 'straight' */
    route?: ArrowRoute
    /** `arrow` and `stroke`: which ends carry a head. @default 'end' for an arrow, 'none' for a stroke */
    heads?: ArrowHeads
    /** `arrow` and `stroke`: what a head looks like. @default 'open' */
    headShape?: ArrowHeadShape
    /**
     * `arrow`, `section` and `shape`: drawn with a slightly irregular, hand-drawn line, so
     * an arrow is never mistaken for an edge of the graph.
     * @default true for an arrow, false otherwise
     */
    sketchy?: boolean
    /** `arrow`: dashes running along it, from start to end, to show a flow. @default false */
    animated?: boolean
    /** `arrow`: how far its label was moved from the middle of the arrow. */
    labelOffset?: [number, number]
    /**
     * `arrow`: the points it bends at, in graph units, from start to end. With any, it
     * runs straight from bend to bend and its `route` is not used.
     */
    bends?: Array<[number, number]>
    /**
     * What the drawing says: a section's title, a shape's text, an arrow's label. Markdown,
     * as a note's content is, `[[node]]` references included; a new line is a line break.
     */
    text?: string
    /** Text size, in graph units. */
    textSize?: number
    /** The family the text is set in. @default 'sans' */
    font?: DrawingFont
    /**
     * The text's colour. Left out, a shape's text takes the theme's, and the others their
     * line's colour.
     */
    textColor?: string
    /** Where the text sits across its room. @default 'left' for a text and a section's title, 'center' otherwise */
    align?: DrawingAlign
    /** `shape`: where the text sits down its room. @default 'top' for a text, 'middle' otherwise */
    valign?: DrawingVerticalAlign
    /** The line's colour: an arrow, a stroke, a shape's or a section's border. */
    color?: string
    /** What fills a section, a shape or behind a text. `none` for nothing. */
    fill?: string
    /** `section` and `shape`: how the fill is laid. @default 'solid' */
    fillStyle?: DrawingFillStyle
    /** Line width, in graph units. */
    lineWidth?: number
    /** @default 'solid' */
    lineStyle?: DrawingLineStyle
    /** A soft shadow under the drawing, lifting it off the canvas. @default false */
    shadow?: boolean
    /** `section`: show its text as a title band. Off, the section is a bare frame. @default true */
    titled?: boolean
    /** From 0 to 1. @default 1 */
    opacity?: number
    /** Drawn over the graph's nodes and edges rather than behind them. @default false */
    overGraph?: boolean
    /**
     * `section`: what it holds, and carries when moved. Taken from what lies inside it
     * when it is drawn or resized, and kept up as things are dropped in or taken out:
     * moving the section over something does not take it in. Left out, it is read from
     * what lies inside it as it is added.
     */
    holds?: DrawingHolds
}

/** The drawings, nodes and notes a section holds, by id. */
export interface DrawingHolds {
    drawings: string[]
    nodes: string[]
    notes: string[]
}

/** The look a drawing takes for what it was not given, per kind. */
const DEFAULTS: Record<DrawingKind, Partial<DrawingOptions>> = {
    section: { width: 480, height: 320, color: '#64748b', fill: 'rgba(100, 116, 139, 0.06)', lineWidth: 1.5, textSize: 20 },
    arrow: { route: 'straight', heads: 'end', sketchy: true, color: '#e11d74', lineWidth: 2.5, textSize: 14 },
    shape: { width: 160, height: 100, shape: 'rounded', color: '#475569', fill: '#ffffff', lineWidth: 2, textSize: 16 },
    stroke: { color: '#e11d74', lineWidth: 3, heads: 'none' },
}

/** Where a drawing's text sits when it was not told: a text and a title read from the top left. */
export function defaultAlign(kind: DrawingKind, shape: DrawingShape): DrawingAlign {
    return kind === 'section' || (kind === 'shape' && shape === 'text') ? 'left' : 'center'
}

export function defaultVerticalAlign(shape: DrawingShape): DrawingVerticalAlign {
    return shape === 'text' ? 'top' : 'middle'
}

const LINE_STYLES: DrawingLineStyle[] = ['solid', 'dashed', 'dotted']
const FILL_STYLES: DrawingFillStyle[] = ['solid', 'hatched', 'dotted']
const HEAD_SHAPES: ArrowHeadShape[] = ['open', 'filled', 'circle', 'diamond', 'bar']
const FONTS: DrawingFont[] = ['sans', 'serif', 'mono', 'hand']
const ALIGNS: DrawingAlign[] = ['left', 'center', 'right']
const VERTICAL_ALIGNS: DrawingVerticalAlign[] = ['top', 'middle', 'bottom']

/** One of `allowed`, or `fallback`: data comes from outside and is not trusted to be one. */
function oneOf<T extends string>(value: T | undefined, allowed: T[], fallback: T): T {
    return value !== undefined && allowed.includes(value) ? value : fallback
}

/** Colours reach the CSSOM: one that does not parse is dropped for the kind's default. */
function safeColor(value: string | undefined, fallback: string | undefined): string | undefined {
    if (value === 'none') return value
    return value && isSafeColor(value) ? value : fallback
}

/**
 * A drawing on the canvas: a section, an arrow, a shape or a hand-drawn stroke. Drawn in
 * the zoom layer, so it pans and zooms with the graph and goes into an image export.
 *
 * Only drawn while `UI.draw.enabled` is on. Like a note, a drawing is authored content:
 * it is part of the graph's data, and not of the history.
 *
 * @category Drawings
 */
export class Drawing {
    public readonly id: string
    public readonly kind: DrawingKind
    public readonly domID: string

    public x: number
    public y: number
    public width: number
    public height: number
    public shape: DrawingShape
    public image?: string
    public imageScale: number
    public imageFit: 'fit' | 'fill'
    public points: Array<[number, number]>
    public from?: ArrowEnd
    public to?: ArrowEnd
    public route: ArrowRoute
    public heads: ArrowHeads
    public headShape: ArrowHeadShape
    public sketchy: boolean
    public animated: boolean
    public labelOffset?: [number, number]
    public bends: Array<[number, number]>
    public text: string
    public textSize: number
    public font: DrawingFont
    public textColor?: string
    public align: DrawingAlign
    public valign: DrawingVerticalAlign
    public color: string
    public fill: string
    public fillStyle: DrawingFillStyle
    public lineWidth: number
    public lineStyle: DrawingLineStyle
    public shadow: boolean
    public titled: boolean
    public opacity: number
    public overGraph: boolean
    /** `section`: what it holds. Unset until the section is added. */
    public holds?: DrawingHolds
    /** Hidden by the filter: a view state, not part of the drawing. */
    public visible = true

    private dirty = false

    public constructor(options: DrawingOptions, domID: string = generateSafeDomId()) {
        const defaults = DEFAULTS[options.kind]
        if (!defaults) throw new Error(`Unknown drawing kind: ${String(options.kind)}`)
        this.id = options.id ?? randomUUID()
        this.kind = options.kind
        this.domID = domID

        this.x = options.x ?? 0
        this.y = options.y ?? 0
        this.width = options.width ?? defaults.width ?? 0
        this.height = options.height ?? defaults.height ?? 0
        this.shape = options.shape ?? defaults.shape ?? 'rounded'
        this.image = options.image
        this.imageScale = Math.min(1, Math.max(0.1, options.imageScale ?? 1))
        this.imageFit = options.imageFit === 'fill' ? 'fill' : 'fit'
        this.points = options.points?.map(([x, y]) => [x, y]) ?? []
        this.from = options.from && { ...options.from }
        this.to = options.to && { ...options.to }
        this.route = options.route ?? defaults.route ?? 'straight'
        this.heads = options.heads ?? defaults.heads ?? 'end'
        this.headShape = oneOf(options.headShape, HEAD_SHAPES, 'open')
        this.sketchy = options.sketchy ?? defaults.sketchy ?? false
        this.animated = options.animated ?? false
        this.labelOffset = options.labelOffset && [...options.labelOffset]
        this.bends = (options.bends ?? []).map(([x, y]) => [x, y])
        this.text = options.text ?? ''
        this.textSize = options.textSize ?? defaults.textSize ?? 14
        this.font = oneOf(options.font, FONTS, 'sans')
        this.textColor = safeColor(options.textColor, undefined)
        this.align = oneOf(options.align, ALIGNS, defaultAlign(this.kind, this.shape))
        this.valign = oneOf(options.valign, VERTICAL_ALIGNS, defaultVerticalAlign(this.shape))
        this.color = safeColor(options.color, defaults.color) ?? '#000000'
        this.fill = safeColor(options.fill, defaults.fill) ?? 'none'
        this.fillStyle = oneOf(options.fillStyle, FILL_STYLES, 'solid')
        this.lineWidth = options.lineWidth ?? defaults.lineWidth ?? 2
        this.lineStyle = oneOf(options.lineStyle, LINE_STYLES, 'solid')
        this.shadow = options.shadow ?? false
        this.titled = options.titled ?? true
        this.opacity = options.opacity ?? 1
        this.overGraph = options.overGraph ?? false
        this.holds = options.holds && copyHolds(options.holds)
    }

    /** Whether the drawing is a box (a section or a shape) that has a position and a size. */
    public isBox(): boolean {
        return this.kind === 'section' || this.kind === 'shape'
    }

    /**
     * The box the drawing covers, in graph units: a stroke's points, a box's frame. An
     * arrow has none of its own — its ends say where it is.
     */
    public getBox(): { x: number, y: number, width: number, height: number } | null {
        if (this.isBox()) return { x: this.x, y: this.y, width: this.width, height: this.height }
        if (this.kind !== 'stroke' || !this.points.length) return null
        const xs = this.points.map(([x]) => x)
        const ys = this.points.map(([, y]) => y)
        const x = Math.min(...xs)
        const y = Math.min(...ys)
        return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
    }

    /** Whether an end of this arrow is attached to something, and so moves with it. */
    public isAttached(): boolean {
        return arrowEndTarget(this.from) !== null || arrowEndTarget(this.to) !== null
    }

    /** Move it by `dx`, `dy` graph units. An arrow moves with its ends, so only its free points move. */
    public translate(dx: number, dy: number): void {
        if (this.isBox()) {
            this.x += dx
            this.y += dy
        } else if (this.kind === 'stroke') {
            this.points = this.points.map(([x, y]) => [x + dx, y + dy])
        } else {
            for (const end of [this.from, this.to]) {
                if (end && 'x' in end) {
                    end.x += dx
                    end.y += dy
                }
            }
            this.bends = this.bends.map(([x, y]) => [x + dx, y + dy])
        }
        this.markDirty()
    }

    /**
     * The plain options that rebuild this drawing: `graph.addDrawing(drawing.toJSON())`.
     * Only what the kind uses, and visibility left out, as hiding is a view state.
     */
    public toJSON(): DrawingOptions {
        const json: DrawingOptions = { id: this.id, kind: this.kind }
        if (this.isBox()) Object.assign(json, { x: this.x, y: this.y, width: this.width, height: this.height })
        if (this.kind === 'shape') {
            json.shape = this.shape
            if (this.image) json.image = this.image
            if (this.image && this.imageScale !== 1) json.imageScale = this.imageScale
            if (this.image && this.imageFit === 'fill') json.imageFit = 'fill'
        }
        if (this.kind === 'stroke') {
            json.points = this.points.map(([x, y]) => [x, y])
            if (this.heads !== 'none') json.heads = this.heads
        }
        if (this.kind === 'arrow') {
            Object.assign(json, { from: this.from && { ...this.from }, to: this.to && { ...this.to }, route: this.route, heads: this.heads, sketchy: this.sketchy })
            if (this.labelOffset) json.labelOffset = [...this.labelOffset]
            if (this.bends.length) json.bends = this.bends.map(([x, y]) => [x, y])
            if (this.animated) json.animated = true
        }
        if ((this.kind === 'arrow' || this.kind === 'stroke') && this.heads !== 'none' && this.headShape !== 'open') json.headShape = this.headShape
        if (this.isBox() && this.sketchy) json.sketchy = true
        if (this.text) json.text = this.text
        if (this.kind !== 'stroke') {
            json.textSize = this.textSize
            if (this.font !== 'sans') json.font = this.font
            if (this.textColor) json.textColor = this.textColor
            if (this.align !== defaultAlign(this.kind, this.shape)) json.align = this.align
        }
        if (this.kind === 'shape' && this.valign !== defaultVerticalAlign(this.shape)) json.valign = this.valign
        json.color = this.color
        if (this.isBox()) json.fill = this.fill
        if (this.isBox() && this.fillStyle !== 'solid') json.fillStyle = this.fillStyle
        json.lineWidth = this.lineWidth
        if (this.lineStyle !== 'solid') json.lineStyle = this.lineStyle
        if (this.shadow) json.shadow = true
        if (this.kind === 'section' && !this.titled) json.titled = false
        if (this.opacity !== 1) json.opacity = this.opacity
        if (this.overGraph) json.overGraph = true
        if (this.kind === 'section' && this.holds) json.holds = copyHolds(this.holds)
        return json
    }

    public markDirty(): void {
        this.dirty = true
    }

    public clearDirty(): void {
        this.dirty = false
    }

    public isDirty(): boolean {
        return this.dirty
    }
}

/** The target an arrow end is attached to, or `null` for a free point. */
export function arrowEndTarget(end: ArrowEnd | undefined): { type: 'node' | 'note' | 'drawing', id: string } | null {
    if (!end) return null
    if ('node' in end) return { type: 'node', id: end.node }
    if ('note' in end) return { type: 'note', id: end.note }
    if ('drawing' in end) return { type: 'drawing', id: end.drawing }
    return null
}

function copyHolds(holds: DrawingHolds): DrawingHolds {
    return { drawings: [...holds.drawings ?? []], nodes: [...holds.nodes ?? []], notes: [...holds.notes ?? []] }
}
