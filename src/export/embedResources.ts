const XLINK_NS = 'http://www.w3.org/1999/xlink'

/** `url(...)` inside a CSS value, quoted or not. */
const CSS_URL = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g

/**
 * Fetch `url` and hand it back as a `data:` URL, or `null` when it cannot be read — a
 * cross-origin server that sends no CORS header, a dead link. Each URL is fetched once per
 * export, however many nodes show it.
 */
async function toDataUrl(url: string, cache: Map<string, Promise<string | null>>): Promise<string | null> {
    if (url.startsWith('data:')) return url
    let pending = cache.get(url)
    if (!pending) {
        pending = fetch(url)
            .then(response => response.ok ? response.blob() : Promise.reject(new Error(String(response.status))))
            .then(blob => new Promise<string>((resolve, reject) => {
                const reader = new FileReader()
                reader.onload = () => resolve(reader.result as string)
                reader.onerror = () => reject(reader.error)
                reader.readAsDataURL(blob)
            }))
            .catch(() => null)
        cache.set(url, pending)
    }
    return pending
}

/** Replace every `url(...)` of a CSS text that is not a fragment by its `data:` form. */
async function embedCssUrls(css: string, base: string, cache: Map<string, Promise<string | null>>): Promise<string> {
    const found = Array.from(css.matchAll(CSS_URL), match => match[2]).filter(url => !url.startsWith('#'))
    let result = css
    for (const url of new Set(found)) {
        const data = await toDataUrl(new URL(url, base).href, cache)
        if (data) result = result.split(url).join(data)
    }
    return result
}

/**
 * Make `root` self-contained: every picture it points at — `<image>`, an `<img>` in a card,
 * a CSS `background-image` — is copied in as a `data:` URL.
 *
 * A browser rasterising an SVG loads nothing from outside it, so a picture left as a link
 * would simply be missing from a PNG. One that cannot be fetched stays a link and is
 * counted in the result: the SVG still shows it where the server allows, the raster cannot.
 */
export async function embedImages(root: Element): Promise<{ unreachable: number }> {
    const cache = new Map<string, Promise<string | null>>()
    let unreachable = 0

    const swap = async (url: string | null, apply: (data: string) => void) => {
        if (!url || url.startsWith('data:') || url.startsWith('#')) return
        const data = await toDataUrl(new URL(url, document.baseURI).href, cache)
        if (data) apply(data)
        else unreachable++
    }

    const jobs: Promise<void>[] = []
    for (const image of root.querySelectorAll('image')) {
        const url = image.getAttribute('href') ?? image.getAttributeNS(XLINK_NS, 'href')
        jobs.push(swap(url, data => {
            image.removeAttributeNS(XLINK_NS, 'href')
            image.setAttribute('href', data)
        }))
    }
    for (const img of root.querySelectorAll('img')) {
        jobs.push(swap(img.getAttribute('src'), data => {
            img.setAttribute('src', data)
            img.removeAttribute('srcset')
        }))
    }
    for (const element of root.querySelectorAll<HTMLElement | SVGElement>('[style*="url("]')) {
        const style = element.getAttribute('style') ?? ''
        jobs.push(embedCssUrls(style, document.baseURI, cache).then(css => element.setAttribute('style', css)))
    }
    await Promise.all(jobs)
    return { unreachable }
}

/**
 * The `@font-face` rules of the page for `families`, with their files copied in.
 *
 * Icon glyphs (`iconClass`, `iconUnicode`) are characters of an icon font: without the font,
 * the export would show the bare code points. Only the families the drawing uses are
 * embedded, and only from stylesheets the page may read — a cross-origin sheet without
 * CORS hides its rules, and its fonts fall back to the reader's own.
 */
export async function embedFonts(families: Set<string>): Promise<string[]> {
    const cache = new Map<string, Promise<string | null>>()
    const wanted = new Set(Array.from(families, family => family.toLowerCase()))
    const rules: Promise<string>[] = []

    for (const sheet of Array.from(document.styleSheets)) {
        let cssRules: CSSRuleList
        try {
            cssRules = sheet.cssRules
        } catch {
            continue
        }
        const base = sheet.href ?? document.baseURI
        for (const rule of fontFaceRules(cssRules)) {
            const family = rule.style.getPropertyValue('font-family').trim().replace(/^["']|["']$/g, '')
            if (!wanted.has(family.toLowerCase())) continue
            rules.push(embedCssUrls(rule.cssText, base, cache))
        }
    }
    return Promise.all(rules)
}

/** The `@font-face` rules of a list, including those nested in `@media` and `@supports`. */
function* fontFaceRules(rules: CSSRuleList): Generator<CSSFontFaceRule> {
    for (const rule of Array.from(rules)) {
        if (rule instanceof CSSFontFaceRule) yield rule
        else if (rule instanceof CSSGroupingRule) yield* fontFaceRules(rule.cssRules)
    }
}
