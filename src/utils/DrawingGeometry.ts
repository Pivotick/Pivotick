import type { ArrowHeads, ArrowHeadShape, DrawingShape } from '../Drawing'

/**
 * The geometry of what is drawn on the canvas: shape outlines, the room their text has,
 * hand-drawn strokes, and where an arrow meets what it points at. Pure functions, in
 * graph units.
 */

export interface Point { x: number, y: number }
export interface Box { x: number, y: number, width: number, height: number }

const round = (n: number) => Math.round(n * 10) / 10
const xy = (x: number, y: number) => `${round(x)},${round(y)}`

/** The outline of a shape in a `w` × `h` box with its top-left at 0, 0, as an SVG path. */
export function outlinePath(shape: DrawingShape, w: number, h: number): string {
    switch (shape) {
        case 'rect':
            return `M0,0H${round(w)}V${round(h)}H0Z`
        case 'ellipse':
            return `M0,${round(h / 2)}A${round(w / 2)},${round(h / 2)} 0 1 0 ${xy(w, h / 2)}A${round(w / 2)},${round(h / 2)} 0 1 0 ${xy(0, h / 2)}Z`
        case 'diamond':
            return `M${xy(w / 2, 0)}L${xy(w, h / 2)}L${xy(w / 2, h)}L${xy(0, h / 2)}Z`
        case 'triangle':
            return `M${xy(w / 2, 0)}L${xy(w, h)}L${xy(0, h)}Z`
        case 'hexagon': {
            const d = Math.min(w / 4, h / 2)
            return `M${xy(d, 0)}L${xy(w - d, 0)}L${xy(w, h / 2)}L${xy(w - d, h)}L${xy(d, h)}L${xy(0, h / 2)}Z`
        }
        case 'star': {
            const points: string[] = []
            for (let i = 0; i < 10; i++) {
                const angle = -Math.PI / 2 + (i * Math.PI) / 5
                const k = i % 2 ? 0.42 : 1
                points.push(xy(w / 2 + Math.cos(angle) * (w / 2) * k, h * 0.53 + Math.sin(angle) * (h * 0.53) * k))
            }
            return `M${points.join('L')}Z`
        }
        case 'cloud': {
            // Bumps along an ellipse: a cloud at any proportions.
            const bumps = 9
            const rx = w / 2 * 0.86
            const ry = h / 2 * 0.78
            let d = ''
            for (let i = 0; i < bumps; i++) {
                const a = (2 * Math.PI * i) / bumps
                const b = (2 * Math.PI * (i + 1)) / bumps
                const mid = (a + b) / 2
                if (i === 0) d += `M${xy(w / 2 + Math.cos(a) * rx, h / 2 + Math.sin(a) * ry)}`
                // The bump's top, pushed outwards from the centre.
                d += `Q${xy(w / 2 + Math.cos(mid) * rx * 1.32, h / 2 + Math.sin(mid) * ry * 1.32)} ${xy(w / 2 + Math.cos(b) * rx, h / 2 + Math.sin(b) * ry)}`
            }
            return `${d}Z`
        }
        case 'cylinder': {
            const ry = Math.min(h * 0.15, 22)
            return `M0,${round(ry)}A${round(w / 2)},${round(ry)} 0 0 1 ${xy(w, ry)}V${round(h - ry)}A${round(w / 2)},${round(ry)} 0 0 1 ${xy(0, h - ry)}Z`
                + `M0,${round(ry)}A${round(w / 2)},${round(ry)} 0 0 0 ${xy(w, ry)}`
        }
        case 'callout': {
            // A speech bubble: the box takes the top 80 %, the tail points down-left.
            const b = h * 0.8
            const k = Math.min(12, w / 6, b / 3)
            return `M${xy(k, 0)}H${round(w - k)}Q${xy(w, 0)} ${xy(w, k)}V${round(b - k)}Q${xy(w, b)} ${xy(w - k, b)}`
                + `H${round(w * 0.38)}L${xy(w * 0.2, h)}L${xy(w * 0.24, b)}H${round(k)}Q${xy(0, b)} ${xy(0, b - k)}V${round(k)}Q${xy(0, 0)} ${xy(k, 0)}Z`
        }
        case 'parallelogram': {
            const k = Math.min(w * 0.2, h * 0.6)
            return `M${xy(k, 0)}H${round(w)}L${xy(w - k, h)}H0Z`
        }
        case 'trapezoid': {
            const k = Math.min(w * 0.2, h * 0.6)
            return `M${xy(k, 0)}H${round(w - k)}L${xy(w, h)}H0Z`
        }
        case 'pentagon':
            return `M${xy(w / 2, 0)}L${xy(w, h * 0.38)}L${xy(w * 0.81, h)}L${xy(w * 0.19, h)}L${xy(0, h * 0.38)}Z`
        case 'octagon': {
            const k = Math.min(w, h) * 0.29
            return `M${xy(k, 0)}H${round(w - k)}L${xy(w, k)}V${round(h - k)}L${xy(w - k, h)}H${round(k)}L${xy(0, h - k)}V${round(k)}Z`
        }
        case 'document':
            // A page whose foot waves, down then up.
            return `M0,0H${round(w)}V${round(h * 0.86)}Q${xy(w * 0.75, h * 0.72)} ${xy(w / 2, h * 0.86)}T${xy(0, h * 0.86)}Z`
        case 'note': {
            // A sticky note, its top-right corner folded down.
            const f = Math.min(w, h) * 0.2
            return `M0,0H${round(w - f)}L${xy(w, f)}V${round(h)}H0Z M${xy(w - f, 0)}V${round(f)}H${round(w)}`
        }
        case 'text':
            return ''
        case 'rounded':
        default: {
            const k = Math.min(16, w / 4, h / 4)
            return `M${xy(k, 0)}H${round(w - k)}Q${xy(w, 0)} ${xy(w, k)}V${round(h - k)}Q${xy(w, h)} ${xy(w - k, h)}H${round(k)}Q${xy(0, h)} ${xy(0, h - k)}V${round(k)}Q${xy(0, 0)} ${xy(k, 0)}Z`
        }
    }
}

/** Where the text goes inside a shape: the part of its box the text fits in. */
export function textBox(shape: DrawingShape, w: number, h: number): Box {
    const insets: Partial<Record<DrawingShape, [number, number]>> = {
        diamond: [0.22, 0.22], triangle: [0.25, 0.42], star: [0.3, 0.38], ellipse: [0.13, 0.13],
        cloud: [0.18, 0.2], hexagon: [0.18, 0.06], parallelogram: [0.2, 0.08], trapezoid: [0.2, 0.08],
        pentagon: [0.2, 0.12], octagon: [0.1, 0.1], text: [0, 0],
    }
    const inset = insets[shape] ?? [0.04, 0.06]
    const top = shape === 'triangle' ? h * 0.42 : shape === 'cylinder' ? Math.min(h * 0.3, 44) : shape === 'pentagon' ? h * 0.3 : h * inset[1]
    const bottom = shape === 'callout' ? h * 0.24 : shape === 'triangle' ? h * 0.04 : shape === 'document' ? h * 0.2 : h * inset[1]
    return { x: w * inset[0], y: top, width: Math.max(1, w * (1 - 2 * inset[0])), height: Math.max(1, h - top - bottom) }
}

/**
 * Fewer points along the same line (Ramer–Douglas–Peucker): a hand-drawn stroke keeps its
 * shape and loses its jitter.
 */
export function simplify(points: Array<[number, number]>, tolerance: number): Array<[number, number]> {
    if (points.length < 3) return points.slice()
    const [ax, ay] = points[0]
    const [bx, by] = points[points.length - 1]
    const length = Math.hypot(bx - ax, by - ay)
    let worst = 0
    let index = 0
    for (let i = 1; i < points.length - 1; i++) {
        const [px, py] = points[i]
        const d = length
            ? Math.abs((by - ay) * px - (bx - ax) * py + bx * ay - by * ax) / length
            : Math.hypot(px - ax, py - ay)
        if (d > worst) {
            worst = d
            index = i
        }
    }
    if (worst <= tolerance) return [points[0], points[points.length - 1]]
    return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)]
}

/** A smooth path through the points: curves through the midpoints, the ends kept. */
export function smoothPath(points: Array<[number, number]>): string {
    if (!points.length) return ''
    const p = ([x, y]: [number, number]) => xy(x, y)
    if (points.length < 3) return `M${points.map(p).join('L')}`
    let d = `M${p(points[0])}`
    for (let i = 1; i < points.length - 1; i++) {
        const last = i === points.length - 2
        const next: [number, number] = last ? points[i + 1] : [(points[i][0] + points[i + 1][0]) / 2, (points[i][1] + points[i + 1][1]) / 2]
        d += `Q${p(points[i])} ${p(next)}`
    }
    return d
}

export function center(box: Box): Point {
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** The text sizes a drawing can take, in graph units. */
export const TEXT_SIZE = { min: 8, max: 120 }

/** A text size grown or shrunk with its box's height, from the size it has at height `from`. */
export function scaledText(size: number, from: number, to: number): number {
    return Math.round(Math.min(TEXT_SIZE.max, Math.max(TEXT_SIZE.min, size * to / (from || 1))))
}

export function contains(box: Box, p: Point, margin = 0): boolean {
    return p.x >= box.x - margin && p.x <= box.x + box.width + margin && p.y >= box.y - margin && p.y <= box.y + box.height + margin
}

/** Where the line from the box's centre to `target` crosses the box's border. */
export function boxBorder(box: Box, target: Point): Point {
    const c = center(box)
    const dx = target.x - c.x
    const dy = target.y - c.y
    if (!dx && !dy) return c
    const scale = Math.min(dx ? box.width / 2 / Math.abs(dx) : Infinity, dy ? box.height / 2 / Math.abs(dy) : Infinity)
    return { x: c.x + dx * Math.min(scale, 1), y: c.y + dy * Math.min(scale, 1) }
}

/**
 * Where an arrow towards `target` leaves a large box, a section: straight up or down when
 * the target is above or below it, sideways when it is beside it.
 */
export function facingBorder(box: Box, target: Point): Point {
    const inX = target.x >= box.x && target.x <= box.x + box.width
    const inY = target.y >= box.y && target.y <= box.y + box.height
    if (inX && !inY) return { x: target.x, y: target.y < box.y ? box.y : box.y + box.height }
    if (inY && !inX) return { x: target.x < box.x ? box.x : box.x + box.width, y: target.y }
    return boxBorder(box, target)
}

/**
 * The corners of a shape whose outline is all straight lines — a triangle, a star — in a
 * `w` × `h` box: read off its outline. `null` for a shape with a curve in it.
 */
function polygon(shape: DrawingShape, w: number, h: number): Point[] | null {
    // Only the first figure: a sticky note's fold is drawn as a second one.
    const d = outlinePath(shape, w, h).split(/(?=M)/)[0]
    if (!d || /[^MLHVZ\d.,\s-]/i.test(d)) return null
    const points: Point[] = []
    let at: Point = { x: 0, y: 0 }
    for (const [, command, args] of d.matchAll(/([MLHVZ])([^MLHVZ]*)/g)) {
        const n = args.split(/[\s,]+/).filter(Boolean).map(Number)
        if (command === 'H') at = { x: n[0], y: at.y }
        else if (command === 'V') at = { x: at.x, y: n[0] }
        else if (command === 'M' || command === 'L') at = { x: n[0], y: n[1] }
        else continue
        points.push(at)
    }
    return points.length > 2 ? points : null
}

/**
 * Where the line from a shape's centre to `target` meets its outline: exactly on a shape of
 * straight sides, on the ellipse of the round shapes, on the box otherwise. A target inside
 * the outline is its own point.
 */
export function shapeBorder(shape: DrawingShape, box: Box, target: Point): Point {
    const c = center(box)
    const dx = target.x - c.x
    const dy = target.y - c.y
    if (!dx && !dy) return c
    const corners = polygon(shape, box.width, box.height)
    let t: number
    if (corners) {
        // The farthest crossing of the ray with the sides: a star's centre sees one.
        t = 0
        corners.forEach((p, i) => {
            const q = corners[(i + 1) % corners.length]
            const [ax, ay] = [box.x + p.x - c.x, box.y + p.y - c.y]
            const [ex, ey] = [q.x - p.x, q.y - p.y]
            const denom = dx * ey - dy * ex
            if (Math.abs(denom) < 1e-9) return
            const along = (ax * ey - ay * ex) / denom
            const on = (ax * dy - ay * dx) / denom
            if (along > 0 && on >= -1e-6 && on <= 1 + 1e-6) t = Math.max(t, along)
        })
        if (!t) return boxBorder(box, target)
    } else if (shape === 'ellipse' || shape === 'cloud') {
        t = 1 / Math.hypot(dx / (box.width / 2), dy / (box.height / 2))
        // A cloud's outline lies a little inside the ellipse, where its bumps mostly are.
        if (shape === 'cloud') t *= 0.95
    } else {
        return boxBorder(box, target)
    }
    return { x: c.x + dx * Math.min(t, 1), y: c.y + dy * Math.min(t, 1) }
}

/**
 * One end of an elbow arrow: where it leaves what it is attached to, the way it leaves
 * (a unit step: `{ x: 1, y: 0 }` is to the right), and how far it goes straight on before
 * it may turn.
 */
export interface ElbowEnd {
    point: Point
    out: Point
    lead: number
}

const level = (p: Point, q: Point) => Math.abs(p.y - q.y) < 1
const upright = (p: Point, q: Point) => Math.abs(p.x - q.x) < 1

/**
 * Where a square route leaves a box toward `aim`: from the middle of the side that faces
 * it, or straight across from a side the aim is level with. `round` keeps to the
 * middles, where a round node's rim is.
 */
export function squareExit(box: Box, aim: Point, round: boolean): { point: Point, out: Point } {
    const c = center(box)
    const within = (lo: number, size: number, v: number) => !round && v >= lo && v <= lo + size
    const up = aim.y < c.y
    const left = aim.x < c.x
    if (within(box.x, box.width, aim.x)) return { point: { x: aim.x, y: up ? box.y : box.y + box.height }, out: { x: 0, y: up ? -1 : 1 } }
    if (within(box.y, box.height, aim.y)) return { point: { x: left ? box.x : box.x + box.width, y: aim.y }, out: { x: left ? -1 : 1, y: 0 } }
    const vertical = Math.abs(aim.y - c.y) / box.height > Math.abs(aim.x - c.x) / box.width
    return vertical
        ? { point: { x: c.x, y: up ? box.y : box.y + box.height }, out: { x: 0, y: up ? -1 : 1 } }
        : { point: { x: left ? box.x : box.x + box.width, y: c.y }, out: { x: left ? -1 : 1, y: 0 } }
}

/** The way out of a box from a point on its border: square off the side it is on. */
export function borderOut(box: Box, p: Point): Point {
    const distances = [p.x - box.x, box.x + box.width - p.x, p.y - box.y, box.y + box.height - p.y].map(Math.abs)
    const side = distances.indexOf(Math.min(...distances))
    return [{ x: -1, y: 0 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: 0, y: 1 }][side]
}

/**
 * A route of level and upright legs only, through every point given, as draw.io draws
 * a connector. Between two points that do not line up it turns once: the first leg goes
 * on the way the route was going, the last comes in along `endVertical`.
 */
function orthogonalRoute(points: Point[], startVertical: boolean, endVertical: boolean): Point[] {
    const route = [points[0]]
    let vertical = startVertical
    for (let i = 1; i < points.length; i++) {
        const p = route[route.length - 1]
        const q = points[i]
        if (upright(p, q) || level(p, q)) {
            route.push(q)
            // On top of the last point, the way goes on as it was.
            if (!(upright(p, q) && level(p, q))) vertical = upright(p, q)
            continue
        }
        const first = i === points.length - 1 ? !endVertical : vertical
        route.push(first ? { x: p.x, y: q.y } : { x: q.x, y: p.y }, q)
        vertical = !first
    }
    return route
}

/** The turns an elbow arrow takes on its own, between its two lead-outs. */
function autoTurns(a: Point, outA: Point, b: Point, outB: Point): Point[] {
    const flatA = outA.y === 0
    const flatB = outB.y === 0
    if (flatA && flatB) {
        // Ahead: across halfway; behind: round by halfway down.
        if ((b.x - a.x) * outA.x > 0) {
            const x = (a.x + b.x) / 2
            return [{ x, y: a.y }, { x, y: b.y }]
        }
        const y = (a.y + b.y) / 2
        return [{ x: a.x, y }, { x: b.x, y }]
    }
    if (!flatA && !flatB) {
        if ((b.y - a.y) * outA.y > 0) {
            const y = (a.y + b.y) / 2
            return [{ x: a.x, y }, { x: b.x, y }]
        }
        const x = (a.x + b.x) / 2
        return [{ x, y: a.y }, { x, y: b.y }]
    }
    // One turn, on the corner both ends go toward if there is one.
    const corner = flatA ? { x: b.x, y: a.y } : { x: a.x, y: b.y }
    const ahead = (from: Point, out: Point, to: Point) => (to.x - from.x) * out.x + (to.y - from.y) * out.y >= 0
    return ahead(a, outA, corner) && ahead(b, outB, corner) ? [corner] : [flatA ? { x: a.x, y: b.y } : { x: b.x, y: a.y }]
}

/** The points without repeats, nor points in the middle of a straight run — except those `kept`. */
function tidy(points: Point[], kept: (i: number) => boolean = () => false): Point[] {
    const out: Point[] = []
    const keep: boolean[] = []
    points.forEach((p, i) => {
        const last = out[out.length - 1]
        // A kept point stays even on top of another: a lead-out of no length still counts.
        if (last && !kept(i) && Math.abs(last.x - p.x) < 0.5 && Math.abs(last.y - p.y) < 0.5) return
        out.push(p)
        keep.push(kept(i))
    })
    for (let i = out.length - 2; i > 0; i--) {
        const [p, q, r] = [out[i - 1], out[i], out[i + 1]]
        if (!keep[i] && ((level(p, q) && level(q, r)) || (upright(p, q) && upright(q, r)))) {
            out.splice(i, 1)
            keep.splice(i, 1)
        }
    }
    return out
}

/**
 * Every point of an elbow arrow: its start, the end of its lead-out, its `turns` — or,
 * with none, those it takes on its own — the start of the other lead-out, and its end.
 * Each lead-out is kept, so its two points are always the second and the next-to-last.
 */
export function elbowPoints(a: ElbowEnd, b: ElbowEnd, turns: Point[]): Point[] {
    const leadA = { x: a.point.x + a.out.x * a.lead, y: a.point.y + a.out.y * a.lead }
    const leadB = { x: b.point.x + b.out.x * b.lead, y: b.point.y + b.out.y * b.lead }
    const inner = turns.length ? turns : autoTurns(leadA, a.out, leadB, b.out)
    const route = orthogonalRoute([leadA, ...inner, leadB], a.out.y !== 0, b.out.y !== 0)
    const all = [a.point, ...route, b.point]
    const last = all.length - 1
    return tidy(all, i => i <= 1 || i >= last - 1)
}

/** An elbow arrow's points as one path to draw: no point in the middle of a straight run. */
export function elbowLine(points: Point[]): Point[] {
    return tidy(points)
}

/**
 * The turns of an elbow arrow once its leg `k` — from `points[k]` to `points[k + 1]` —
 * is slid across to `to`: a y for a level leg, an x for an upright one. The lead-outs
 * stay where they are: a leg sliding off one gets a new turn to join it.
 */
export function slideLeg(points: Point[], k: number, to: number): Point[] {
    const flat = level(points[k], points[k + 1])
    const slid = (p: Point): Point => flat ? { x: p.x, y: to } : { x: to, y: p.y }
    const leads = points.slice(1, -1)
    const j = k - 1
    const out: Point[] = []
    leads.forEach((p, i) => {
        if (i !== j && i !== j + 1) return void out.push(p)
        if (i === 0) out.push(p, slid(p))
        else if (i === leads.length - 1) out.push(slid(p), p)
        else out.push(slid(p))
    })
    // Back through the route's own tidying, so a leg slid into line with its neighbour
    // takes its turns away.
    return tidy(out, i => i === 0 || i === out.length - 1).slice(1, -1).map(p => ({ x: Math.round(p.x), y: Math.round(p.y) }))
}

/** The control point of a curved arrow: bowing to the left of its way, by a fifth of its length. */
export function curveControl(a: Point, b: Point): Point {
    return { x: (a.x + b.x) / 2 - (b.y - a.y) * 0.2, y: (a.y + b.y) / 2 + (b.x - a.x) * 0.2 }
}

/** Halfway along a route of straight segments. */
export function routeMiddle(route: Point[]): Point {
    const lengths = route.slice(1).map((p, i) => Math.hypot(p.x - route[i].x, p.y - route[i].y))
    let half = lengths.reduce((sum, l) => sum + l, 0) / 2
    for (let i = 0; i < lengths.length; i++) {
        if (half <= lengths[i] || i === lengths.length - 1) {
            const t = lengths[i] ? half / lengths[i] : 0
            return { x: route[i].x + (route[i + 1].x - route[i].x) * t, y: route[i].y + (route[i + 1].y - route[i].y) * t }
        }
        half -= lengths[i]
    }
    return route[0]
}

/** A number from 0 to 1 that only depends on the seed: the same drawing wobbles the same way every time. */
function seeded(seed: string, salt: number): number {
    let h = 2166136261 ^ salt
    for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
    return ((h >>> 0) % 1000) / 1000
}

/**
 * A route drawn as a hand would: each straight segment bows a little, one way or the
 * other. The bow depends on `seed`, so an arrow keeps its look from one frame to the next.
 */
export function sketchyPath(route: Point[], seed: string): string {
    let d = `M${xy(route[0].x, route[0].y)}`
    for (let i = 1; i < route.length; i++) {
        const a = route[i - 1]
        const b = route[i]
        const length = Math.hypot(b.x - a.x, b.y - a.y)
        const bow = Math.min(length * 0.025, 5) * (seeded(seed, i) * 2 - 1)
        const nx = length ? -(b.y - a.y) / length : 0
        const ny = length ? (b.x - a.x) / length : 0
        d += `Q${xy((a.x + b.x) / 2 + nx * bow, (a.y + b.y) / 2 + ny * bow)} ${xy(b.x, b.y)}`
    }
    return d
}

/** Whether a head of this shape is filled with the line's colour, or only stroked. */
export function isSolidHead(shape: ArrowHeadShape): boolean {
    return shape === 'filled' || shape === 'circle' || shape === 'diamond'
}

/**
 * The heads at the tips of a line, `from` → `tip` giving the direction, each `size` long
 * and drawn as `shape` says.
 */
export function arrowHeads(heads: ArrowHeads, start: [Point, Point], end: [Point, Point], size: number, shape: ArrowHeadShape): string {
    const head = ([from, tip]: [Point, Point]) => {
        const angle = Math.atan2(tip.y - from.y, tip.x - from.x)
        // Back along the line from the tip, and across it.
        const at = (back: number, side: number) => xy(
            tip.x - back * Math.cos(angle) - side * Math.sin(angle),
            tip.y - back * Math.sin(angle) + side * Math.cos(angle),
        )
        switch (shape) {
            case 'circle': {
                // A dot that touches the target with its edge.
                const r = size * 0.38
                return `M${at(0, 0)}A${round(r)},${round(r)} 0 1 1 ${at(2 * r, 0)}A${round(r)},${round(r)} 0 1 1 ${at(0, 0)}Z`
            }
            case 'diamond':
                return `M${at(0, 0)}L${at(size * 0.6, size * 0.36)}L${at(size * 1.2, 0)}L${at(size * 0.6, -size * 0.36)}Z`
            case 'bar':
                return `M${at(0, size * 0.5)}L${at(0, -size * 0.5)}`
            case 'filled': {
                const [back, side] = [Math.cos(0.42) * size, Math.sin(0.42) * size]
                return `M${at(back, side)}L${at(0, 0)}L${at(back, -side)}Z`
            }
            case 'open':
            default: {
                const [back, side] = [Math.cos(0.5) * size, Math.sin(0.5) * size]
                return `M${at(back, side)}L${at(0, 0)}L${at(back, -side)}`
            }
        }
    }
    let d = ''
    if (heads === 'end' || heads === 'both') d += head(end)
    if (heads === 'start' || heads === 'both') d += head(start)
    return d
}

/**
 * The tips of a hand-drawn line, each as [from, tip] for its head. `from` is the first point
 * `reach` away from the tip, so a head follows the line's way and not its last jitter.
 */
export function strokeTips(points: Array<[number, number]>, reach: number): { start: [Point, Point], end: [Point, Point] } {
    const point = ([x, y]: [number, number]): Point => ({ x, y })
    const away = (ordered: Array<[number, number]>): [Point, Point] => {
        const tip = ordered[0]
        const from = ordered.find(([x, y]) => Math.hypot(x - tip[0], y - tip[1]) >= reach) ?? ordered[ordered.length - 1]
        return [point(from), point(tip)]
    }
    return { start: away(points), end: away([...points].reverse()) }
}

/** A straight route as an SVG path. */
export function polylinePath(route: Point[]): string {
    return `M${route.map(p => xy(p.x, p.y)).join('L')}`
}

/** A curved route, from `a` to `b` around `control`, as an SVG path. */
export function curvePath(a: Point, control: Point, b: Point): string {
    return `M${xy(a.x, a.y)}Q${xy(control.x, control.y)} ${xy(b.x, b.y)}`
}
