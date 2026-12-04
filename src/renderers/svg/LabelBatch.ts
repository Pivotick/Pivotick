type LabelFinish = (bbox: DOMRect | undefined) => void

/**
 * Labels drawn in one pass, measured together, then finished (pill, colour): one layout for
 * the lot. Measuring each label as it is drawn costs a layout per label, since every pill
 * written invalidates the layout the next measure needs.
 */
export class LabelBatch {

    private pending: Array<{ text: SVGGraphicsElement | null | undefined, finish: LabelFinish }> = []

    public defer(text: SVGGraphicsElement | null | undefined, finish: LabelFinish): void {
        this.pending.push({ text, finish })
    }

    /** Read every label's box, then finish each with its own. */
    public flush(): void {
        const pending = this.pending
        this.pending = []
        const boxes = pending.map(({ text }) => text?.getBBox())
        pending.forEach(({ finish }, i) => finish(boxes[i]))
    }
}

/** Hand `text`'s box to `finish`: later with the rest of `batch`, or now without one. */
export function measureLabel(text: SVGGraphicsElement | null | undefined, finish: LabelFinish, batch?: LabelBatch): void {
    if (batch) batch.defer(text, finish)
    else finish(text?.getBBox())
}
