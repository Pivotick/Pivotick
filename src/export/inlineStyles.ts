const SVG_NS = 'http://www.w3.org/2000/svg'

/**
 * Properties that never change what a still picture looks like, or that the browser lists
 * twice under another name. Leaving them out is most of what keeps an export small.
 */
const IGNORED = /^(--|-webkit-|transition|animation|cursor$|pointer-events$|user-select$|will-change$|caret-color$|touch-action$|scroll-|scrollbar-|overscroll-|perspective-origin$|content-visibility$|contain|view-transition)/

/** Logical aliases of the physical properties (`inline-size` for `width`, …): one is enough. */
const LOGICAL = /^((margin|padding|border|inset|scroll-margin|scroll-padding)-(block|inline)|(min-|max-)?(block|inline)-size$|inset$|border-(start|end)-)/

/**
 * Geometry an SVG element already carries as attributes. Computed again as CSS it would only
 * double the attribute — and `transform` would pin a node at the position it was exported at.
 */
const SVG_GEOMETRY = new Set(['d', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height', 'transform-origin'])

/**
 * The properties a child inherits from its parent. A child whose value equals its parent's
 * gets it by inheritance in the exported file too, so writing it again would only add bytes.
 */
const INHERITED = new Set([
    'color', 'cursor', 'direction', 'fill', 'fill-opacity', 'fill-rule', 'font-family',
    'font-feature-settings', 'font-kerning', 'font-size', 'font-stretch', 'font-style',
    'font-variant', 'font-variant-caps', 'font-variant-ligatures', 'font-variant-numeric',
    'font-weight', 'letter-spacing', 'line-height', 'list-style-type', 'marker-end',
    'marker-mid', 'marker-start', 'paint-order', 'shape-rendering', 'stroke',
    'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin',
    'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'text-align', 'text-anchor',
    'text-indent', 'text-rendering', 'text-shadow', 'text-transform', 'visibility',
    'white-space', 'word-break', 'word-spacing', 'overflow-wrap', 'dominant-baseline',
    'writing-mode', 'hyphens', 'tab-size', 'quotes', 'clip-rule', 'image-rendering',
    'color-interpolation', 'color-interpolation-filters', 'font-variation-settings',
])

/**
 * The property families that can change how an SVG shape, text or group draws: all an SVG
 * element reads. A browser computes some 370 properties per element, and reading every one
 * was most of an export's time. Families rather than names, so `font-synthesis` or a
 * `text-decoration` longhand added later is read without being listed.
 */
const SVG_RELEVANT = /^(display|visibility|opacity|color|overflow|fill|stroke|paint-order|vector-effect|marker|clip|mask|filter|mix-blend-mode|isolation|transform|shape-rendering|text|image-rendering|stop-|flood-|lighting-color|font|letter-spacing|word-spacing|dominant-baseline|alignment-baseline|baseline-shift|white-space|writing-mode|direction|unicode-bidi)/

type ComputedValues = Map<string, string>

/** Every property this browser computes, minus the ignored ones and logical aliases. */
let allProperties: string[] | undefined
/** The subset of {@link allProperties} an SVG element reads. */
let svgProperties: string[] | undefined

/**
 * The properties to read for `element`. An SVG element drawn inside SVG reads the SVG
 * families. HTML reads them all, and so do the SVG elements laid out as CSS boxes: a
 * `foreignObject`, whose rounded corners and shadow the browser draws, and an `<svg>`
 * placed in HTML.
 */
function propertiesOf(element: Element): readonly string[] {
    if (!allProperties) {
        const style = getComputedStyle(document.documentElement)
        allProperties = []
        for (let i = 0; i < style.length; i++) {
            if (!IGNORED.test(style[i]) && !LOGICAL.test(style[i])) allProperties.push(style[i])
        }
        svgProperties = allProperties.filter(property => SVG_RELEVANT.test(property))
    }
    const drawnInSvg = element.namespaceURI === SVG_NS && element.localName !== 'foreignObject'
        && element.parentElement?.namespaceURI === SVG_NS
    return drawnInSvg ? svgProperties! : allProperties
}

/**
 * What every element looks like with no stylesheet at all, per tag, read in a blank iframe.
 *
 * An exported file carries no stylesheet, so a property only has to be written where the
 * page's styles moved it away from this. Read from a real document rather than listed by
 * hand, so it holds for whatever the browser's own defaults are.
 */
class StyleDefaults {
    private readonly frame: HTMLIFrameElement
    private readonly cache = new Map<string, ComputedValues>()

    constructor() {
        this.frame = document.createElement('iframe')
        this.frame.setAttribute('aria-hidden', 'true')
        this.frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden'
        document.body.appendChild(this.frame)
    }

    public of(element: Element): ComputedValues {
        const properties = propertiesOf(element)
        const key = `${element.namespaceURI}|${element.localName}|${properties.length}`
        let values = this.cache.get(key)
        if (values) return values

        const doc = this.frame.contentDocument!
        const blank = doc.createElementNS(element.namespaceURI, element.localName)
        // An SVG element only computes its SVG properties inside an <svg>.
        const host = element.namespaceURI === SVG_NS ? doc.createElementNS(SVG_NS, 'svg') : doc.body
        if (host !== doc.body) doc.body.appendChild(host)
        host.appendChild(blank)
        values = readComputed(doc.defaultView!.getComputedStyle(blank), properties)
        if (host !== doc.body) host.remove()
        else blank.remove()

        this.cache.set(key, values)
        return values
    }

    public dispose(): void {
        this.frame.remove()
    }
}

function readComputed(style: CSSStyleDeclaration, properties: readonly string[]): ComputedValues {
    const values: ComputedValues = new Map()
    for (const property of properties) values.set(property, style.getPropertyValue(property))
    return values
}

/**
 * A computed `url(...)` may be absolute — Firefox resolves `url(#arrow)` against the page.
 * Inside the exported file only the fragment means anything.
 */
function localiseUrls(value: string): string {
    if (!value.includes('url(')) return value
    const page = location.href.split('#')[0]
    return value.split(`url("${page}#`).join('url("#')
}

/** One element's declarations: what differs from what it would show with none written. */
function declarations(
    element: Element,
    computed: ComputedValues,
    defaults: ComputedValues,
    inherited: ComputedValues | undefined,
): string[] {
    const isSvg = element.namespaceURI === SVG_NS
    const out: string[] = []
    for (const [property, value] of computed) {
        // What the element would get with nothing written: an inherited property comes from
        // the parent as the export draws it, anything else from the tag's own default.
        const unwritten = inherited && INHERITED.has(property) ? inherited.get(property) : defaults.get(property)
        // Empty is a property this browser does not compute: nothing to write.
        if (!value || value === unwritten) continue
        if (isSvg && SVG_GEOMETRY.has(property)) continue
        // The attribute already says it; the CSS form would only repeat the matrix.
        if (isSvg && property === 'transform' && element.hasAttribute('transform')) continue
        out.push(`${property}:${localiseUrls(value)}`)
    }
    return out
}

/**
 * Remove the presentation attributes (`fill`, `stroke`, `marker-end`…) of the properties the
 * style now holds. A value the style leaves out is the default, and a leftover attribute
 * would draw instead of it: a stylesheet's `stroke: none` coming out as the renderer's stroke.
 */
function dropStyledAttributes(copy: Element, computed: ComputedValues): void {
    for (const name of copy.getAttributeNames()) {
        if (!computed.get(name) || SVG_GEOMETRY.has(name) || name === 'transform') continue
        copy.removeAttribute(name)
    }
}

/** What {@link inlineStyles} produced besides the styled clone itself. */
export interface InlinedStyles {
    /** CSS rules the clone needs and cannot carry inline: the `::before` / `::after` content. */
    rules: string[]
    /** Every `font-family` the drawing uses, for the font embedding to look up. */
    fontFamilies: Set<string>
}

/**
 * Give `clone` — a deep copy of `source` — the look `source` has on the page, as inline
 * `style` attributes, so it renders the same with no stylesheet: in a file, or in an `<img>`
 * the browser rasterises.
 *
 * Walks both trees in step. A subtree is dropped from the clone when `skip` says so or when
 * it is not displayed; everything kept is styled from `getComputedStyle`, which already holds
 * the theme's custom properties resolved, the hover and selection classes applied, and the
 * value a transition is at right now.
 */
export function inlineStyles(source: Element, clone: Element, skip: (element: Element) => boolean): InlinedStyles {
    const defaults = new StyleDefaults()
    const result: InlinedStyles = { rules: [], fontFamilies: new Set() }
    let pseudoCount = 0

    const visit = (live: Element, copy: Element, inherited: ComputedValues | undefined): void => {
        const computed = readComputed(getComputedStyle(live), propertiesOf(live))
        const style = declarations(live, computed, defaults.of(live), inherited)
        if (style.length) copy.setAttribute('style', style.join(';'))
        else copy.removeAttribute('style')
        if (copy.namespaceURI === SVG_NS) dropStyledAttributes(copy, computed)

        for (const family of (computed.get('font-family') ?? '').split(',')) {
            const name = family.trim().replace(/^["']|["']$/g, '')
            if (name) result.fontFamilies.add(name)
        }

        // Generated content only exists in HTML — a card or a note — never on SVG shapes.
        if (live.namespaceURI !== SVG_NS) {
            for (const pseudo of ['::before', '::after'] as const) {
                const pseudoStyle = getComputedStyle(live, pseudo)
                const content = pseudoStyle.getPropertyValue('content')
                if (!content || content === 'none' || content === 'normal') continue
                const values = readComputed(pseudoStyle, propertiesOf(live))
                const body = declarations(live, values, defaults.of(document.createElement('span')), computed)
                const marker = `pvt-export-pseudo-${pseudoCount++}`
                copy.classList.add(marker)
                result.rules.push(`.${marker}${pseudo}{content:${content};${body.join(';')}}`)
            }
        }

        const liveChildren = live.children
        const copyChildren = Array.from(copy.children)
        for (let i = 0; i < liveChildren.length; i++) {
            const child = liveChildren[i]
            if (skip(child) || getComputedStyle(child).display === 'none') {
                copyChildren[i].remove()
                continue
            }
            visit(child, copyChildren[i], computed)
        }
    }

    try {
        visit(source, clone, undefined)
    } finally {
        defaults.dispose()
    }
    return result
}
