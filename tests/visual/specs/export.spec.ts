import { test, expect, gotoHarness, loadFixture, harness, waitForViewSettled } from '../helpers'
import type { Page } from '@playwright/test'
import type { FixtureName } from '../harness/fixtures'

/**
 * Image export (`graph.exporter`): the SVG, PNG and JPEG it writes must look like the canvas.
 *
 * Every styling scene of the suite is exported three ways and compared, pixel by pixel:
 *
 * - the PNG against a screenshot of the live canvas — the export is what the user sees;
 * - the SVG, drawn by the browser, against the PNG — the formats agree with each other;
 * - the JPEG against the PNG, more loosely — JPEG is lossy.
 *
 * Scenes are loaded in `static` mode, which draws no chrome over the canvas, with the
 * canvas grid switched off: the export leaves the grid out, as it leaves out all chrome.
 */

/** Per-channel difference under which two pixels count as the same (anti-aliasing). */
const CHANNEL_TOLERANCE = 48

/**
 * The share of the *drawn* pixels that may differ. Measured against the drawing rather than
 * the whole image, so a missing label or icon — a few hundred pixels on a 1280×800 canvas —
 * fails the test instead of vanishing in the empty background.
 */
const LIVE_RATIO = 0.03
const FORMAT_RATIO = 0.01
const JPEG_RATIO = 0.06

/** The scenes: every node and edge style the styling spec covers, plus notes, clusters and cards. */
const SCENES: FixtureName[] = [
    'nodeShapes',
    'nodeStyles',
    'nodeIcons',
    'svgIconTextGlyph',
    'imageNode',
    'nodeLabels',
    'labelSizes',
    'edgeCurves',
    'selfLoop',
    'edgeMarkers',
    'edgeDashed',
    'edgeLabels',
    'badges',
    'withNote',
    'withLinkedNote',
    'clustered',
    'facetShapes',
    'tree',
]

async function loadScene(page: Page, name: FixtureName): Promise<void> {
    // The icon-font contract `iconClass` relies on: the glyph in `--fa`, drawn by `::before`,
    // as an icon library such as Font Awesome writes it (★).
    await page.addStyleTag({ content: '.test-glyph { --fa: "\\2605"; } .test-glyph::before { content: var(--fa); }' })
    await loadFixture(page, name, { UI: { mode: 'static' } })
    await harness(page, 'pin')
    await waitForViewSettled(page)
    await page.locator('.pvt-canvas').first().evaluate(el => el.classList.add('pvt-bg-none'))
    await page.evaluate(() => document.fonts.ready)
}

/** The live canvas as a PNG `data:` URL. */
async function liveCanvas(page: Page): Promise<string> {
    const shot = await page.locator('svg.pvt-canvas-element').screenshot()
    return `data:image/png;base64,${shot.toString('base64')}`
}

/**
 * How much of the drawing differs between two images of the same size, decoded in the page:
 * the differing pixels over the pixels that are not background in either. Throws when the
 * sizes differ — an export framed wrong is not "close".
 */
async function mismatch(page: Page, a: string, b: string): Promise<number> {
    return page.evaluate(async ([first, second, tolerance]) => {
        // Raw pixels, without colour management: a Playwright screenshot carries a colour
        // profile and a canvas PNG does not, and converting one would shift every pixel.
        const decode = async (src: string) => {
            const blob = await (await fetch(src)).blob()
            const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
            const canvas = document.createElement('canvas')
            canvas.width = bitmap.width
            canvas.height = bitmap.height
            const context = canvas.getContext('2d')!
            context.drawImage(bitmap, 0, 0)
            return context.getImageData(0, 0, canvas.width, canvas.height)
        }
        const [x, y] = await Promise.all([decode(first), decode(second)])
        if (x.width !== y.width || x.height !== y.height) {
            throw new Error(`size ${x.width}x${x.height} vs ${y.width}x${y.height}`)
        }
        // Compared by luminance (and opacity): one rasteriser smooths text with coloured
        // sub-pixel fringes and the other in grey, which is the same glyph to the eye.
        const luma = (p: Uint8ClampedArray, i: number) => 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]
        const differs = (p: Uint8ClampedArray, i: number, q: Uint8ClampedArray, j: number) =>
            Math.abs(luma(p, i) - luma(q, j)) > tolerance || Math.abs(p[i + 3] - q[j + 3]) > tolerance
        // A pixel matches when the other image has the same colour at most one pixel away:
        // the screen and a canvas smooth a glyph's edge differently, never by more.
        const matchesNear = (index: number) => {
            const px = (index / 4) % x.width
            const py = Math.floor(index / 4 / x.width)
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const nx = px + dx
                    const ny = py + dy
                    if (nx < 0 || ny < 0 || nx >= x.width || ny >= x.height) continue
                    if (!differs(x.data, index, y.data, (ny * x.width + nx) * 4)) return true
                }
            }
            return false
        }

        let drawn = 0
        let different = 0
        for (let i = 0; i < x.data.length; i += 4) {
            // The top-left pixel is background in every scene: the frame has padding.
            if (!differs(x.data, i, x.data, 0) && !differs(y.data, i, y.data, 0)) continue
            drawn++
            if (!matchesNear(i)) different++
        }
        return drawn === 0 ? 0 : different / drawn
    }, [a, b, CHANNEL_TOLERANCE] as const)
}

/** Draw SVG markup the way a browser shows the file, as a PNG `data:` URL. */
async function svgAsPng(page: Page, markup: string): Promise<string> {
    return page.evaluate(async (svg) => {
        const image = new Image()
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.naturalWidth
        canvas.height = image.naturalHeight
        canvas.getContext('2d')!.drawImage(image, 0, 0)
        return canvas.toDataURL('image/png')
    }, markup)
}

/** The size and one pixel of an image `data:` URL. */
async function probe(page: Page, src: string, x = 0, y = 0): Promise<{ width: number, height: number, pixel: number[] }> {
    return page.evaluate(async ([url, px, py]) => {
        const image = new Image()
        image.src = url
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.naturalWidth
        canvas.height = image.naturalHeight
        const context = canvas.getContext('2d')!
        context.drawImage(image, 0, 0)
        return {
            width: canvas.width,
            height: canvas.height,
            pixel: Array.from(context.getImageData(px, py, 1, 1).data),
        }
    }, [src, x, y] as const)
}

function fromDataUrl(dataUrl: string): Buffer {
    return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')
}

/** The ids of the nodes an exported SVG holds. */
async function nodesIn(page: Page, markup: string): Promise<string[]> {
    return page.evaluate(svg => Array.from(
        new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('g.pvt-node'),
        node => node.id,
    ), markup)
}

/** How many labels an exported SVG draws, and the size it declares. */
async function labelsAndSize(page: Page, markup: string): Promise<{ labels: number, width: string | null, height: string | null }> {
    return page.evaluate((svg) => {
        const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
        return { labels: root.querySelectorAll('text').length, width: root.getAttribute('width'), height: root.getAttribute('height') }
    }, markup)
}

/** How many labels the canvas draws right now, leaving out those fading away. */
async function liveLabels(page: Page): Promise<number> {
    return page.locator('.zoom-layer .nodes text, .zoom-layer .edges text').count()
}

/** The view's pan and zoom, as the zoom layer's matrix. */
/**
 * `property` of the first `selector` match as the exported file draws it on its own: in a
 * blank frame, out of reach of the page's stylesheets.
 */
async function drawnAlone(page: Page, markup: string, selector: string, property: string): Promise<string> {
    return page.evaluate(({ markup, selector, property }) => {
        const frame = document.createElement('iframe')
        document.body.appendChild(frame)
        const doc = frame.contentDocument!
        doc.body.innerHTML = markup
        const value = frame.contentWindow!.getComputedStyle(doc.querySelector(selector)!).getPropertyValue(property)
        frame.remove()
        return value
    }, { markup, selector, property })
}

async function view(page: Page): Promise<{ k: number, x: number, y: number }> {
    return page.locator('.zoom-layer').first().evaluate((layer) => {
        const matrix = (layer as SVGGElement).transform.baseVal.consolidate()!.matrix
        return { k: matrix.a, x: matrix.e, y: matrix.f }
    })
}

test.describe('image export: every format looks like the canvas', () => {
    test.beforeEach(async ({ page }) => {
        await gotoHarness(page)
    })

    for (const scene of SCENES) {
        test(scene, async ({ page }) => {
            await loadScene(page, scene)
            const viewport = { area: 'viewport', scale: 1 }

            const live = await liveCanvas(page)
            const png = await harness(page, 'exportImage', { ...viewport, format: 'png' }) as string
            const svg = await harness(page, 'exportSvg', viewport) as string
            const jpeg = await harness(page, 'exportImage', { ...viewport, format: 'jpeg', quality: 1 }) as string

            // Kept in the report, so a failure can be looked at rather than guessed at.
            await test.info().attach('live canvas', { body: fromDataUrl(live), contentType: 'image/png' })
            await test.info().attach('exported png', { body: fromDataUrl(png), contentType: 'image/png' })

            expect(await mismatch(page, live, png), 'PNG vs live canvas').toBeLessThan(LIVE_RATIO)
            expect(await mismatch(page, await svgAsPng(page, svg), png), 'SVG vs PNG').toBeLessThan(FORMAT_RATIO)
            expect(await mismatch(page, jpeg, png), 'JPEG vs PNG').toBeLessThan(JPEG_RATIO)

            // The whole-graph export, kept as a baseline a reviewer can look at.
            const whole = await harness(page, 'exportImage', { format: 'png' }) as string
            expect(fromDataUrl(whole)).toMatchSnapshot(`${scene}.png`)
        })
    }
})

test.describe('image export: options', () => {
    test.beforeEach(async ({ page }) => {
        await gotoHarness(page)
    })

    test('the SVG stands alone: no stylesheet, no link out, no chrome', async ({ page }) => {
        await loadScene(page, 'imageNodeServed')
        // Leave interaction chrome on the canvas that a careless export would pick up.
        await harness(page, 'selectNode', 'shot')
        const svg = await harness(page, 'exportSvg') as string

        const report = await page.evaluate((markup) => {
            const doc = new DOMParser().parseFromString(markup, 'image/svg+xml')
            const hrefs = Array.from(doc.querySelectorAll('image'), image =>
                image.getAttribute('href') ?? image.getAttribute('xlink:href') ?? '')
            return {
                parses: !doc.querySelector('parsererror'),
                viewBox: doc.documentElement.getAttribute('viewBox'),
                hrefs,
                links: doc.querySelectorAll('link').length,
                chrome: doc.querySelectorAll('.shadow-edges, .connection-handle-layer, .selection-box, .pvt-lasso-overlay').length,
                classless: !doc.querySelector('style') || !/\.pvt-node/.test(doc.querySelector('style')!.textContent ?? ''),
            }
        }, svg)

        expect(report.parses).toBe(true)
        expect(report.viewBox).toMatch(/^-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+$/)
        expect(report.hrefs.length).toBeGreaterThan(0)
        for (const href of report.hrefs) expect(href.startsWith('data:')).toBe(true)
        expect(report.links).toBe(0)
        expect(report.chrome).toBe(0)
        expect(report.classless).toBe(true)
    })

    test('a stylesheet that sets a property back to its default carries over', async ({ page }) => {
        // A page taking the borders off: the renderer's own attribute still asks for one.
        await page.addStyleTag({ content: '.pvt-node .node { stroke: none; }' })
        await loadScene(page, 'nodeShapes')
        const live = await page.locator('.pvt-node .node').first().evaluate(node => getComputedStyle(node).stroke)

        expect(live).toBe('none')
        expect(await drawnAlone(page, await harness(page, 'exportSvg') as string, '.pvt-node .node', 'stroke')).toBe('none')
    })

    test('the whole graph is framed even where the view does not reach', async ({ page }) => {
        await loadScene(page, 'nodeShapes')
        const before = await probe(page, await harness(page, 'exportImage', { format: 'png' }) as string)
        // Pan far away: the canvas shows nothing, the whole-graph export must not change.
        await harness(page, 'setViewport', { x: 10_000, y: 10_000 })
        await waitForViewSettled(page)
        const after = await probe(page, await harness(page, 'exportImage', { format: 'png' }) as string)
        const empty = await harness(page, 'exportImage', { format: 'png', area: 'viewport' }) as string

        expect(after.width).toBe(before.width)
        expect(after.height).toBe(before.height)
        // …while the viewport export is what the canvas shows: nothing.
        expect((await probe(page, empty, 640, 400)).pixel).toEqual((await probe(page, empty)).pixel)
    })

    test('the whole graph is exported as a fit shows it, and the view comes back', async ({ page }) => {
        await loadScene(page, 'labelSizes')
        const fitted = await labelsAndSize(page, await harness(page, 'exportSvg') as string)
        expect(fitted.labels).toBeGreaterThan(0)

        // Zoomed far out, the canvas draws no label at all.
        await harness(page, 'setViewport', { x: 0, y: 0, scale: 0.2 })
        await waitForViewSettled(page)
        expect(await liveLabels(page)).toBe(0)
        const before = await view(page)

        // The whole-graph export still has the fitted view's labels, at its size…
        expect(await labelsAndSize(page, await harness(page, 'exportSvg') as string)).toEqual(fitted)
        // …and the view is back where it was.
        const after = await view(page)
        expect(after.k).toBeCloseTo(before.k, 6)
        expect(after.x).toBeCloseTo(before.x, 1)
        expect(after.y).toBeCloseTo(before.y, 1)
    })

    test('a visible-area SVG holds only what the canvas shows', async ({ page }) => {
        await loadScene(page, 'nodeShapes')
        // Close on the middle node: its four neighbours are off the canvas.
        await harness(page, 'setViewport', { x: 0, y: 0, scale: 8 })
        await waitForViewSettled(page)

        expect(await nodesIn(page, await harness(page, 'exportSvg', { area: 'viewport' }) as string))
            .toEqual([expect.stringContaining('triangle')])
        expect(await nodesIn(page, await harness(page, 'exportSvg') as string)).toHaveLength(5)
    })

    test('scale multiplies the size; padding grows the frame', async ({ page }) => {
        await loadScene(page, 'nodeShapes')
        const one = await probe(page, await harness(page, 'exportImage', { format: 'png', padding: 0 }) as string)
        const two = await probe(page, await harness(page, 'exportImage', { format: 'png', padding: 0, scale: 2 }) as string)
        const padded = await probe(page, await harness(page, 'exportImage', { format: 'png', padding: 50 }) as string)

        expect(Math.abs(two.width - 2 * one.width)).toBeLessThanOrEqual(2)
        expect(Math.abs(two.height - 2 * one.height)).toBeLessThanOrEqual(2)
        expect(padded.width).toBeGreaterThan(one.width + 90)
    })

    test('backgrounds: canvas colour, transparent, a colour; JPEG is never transparent', async ({ page }) => {
        await loadScene(page, 'nodeShapes')
        await page.locator('.pvt-canvas').first().evaluate(el => (el as HTMLElement).style.setProperty('--pvt-bg', '#123456'))

        const corner = async (options: object) =>
            (await probe(page, await harness(page, 'exportImage', options) as string)).pixel
        // Colour conversion may round a channel by one or two.
        const near = (pixel: number[], expected: number[]) =>
            pixel.forEach((channel, c) => expect(Math.abs(channel - expected[c])).toBeLessThanOrEqual(2))

        near(await corner({ format: 'png' }), [0x12, 0x34, 0x56, 255])
        expect((await corner({ format: 'png', background: 'transparent' }))[3]).toBe(0)
        near(await corner({ format: 'png', background: '#ff0000' }), [255, 0, 0, 255])
        const jpeg = await corner({ format: 'jpeg', background: 'transparent' })
        expect(jpeg[3]).toBe(255)
        expect(Math.min(...jpeg.slice(0, 3))).toBeGreaterThan(245)
    })

    test('download names the file after the graph, with the format\'s extension', async ({ page }) => {
        await loadScene(page, 'basic')
        for (const [format, extension] of [['svg', 'svg'], ['png', 'png'], ['jpeg', 'jpg']]) {
            const [download] = await Promise.all([
                page.waitForEvent('download'),
                harness(page, 'exportDownload', { format, filename: 'my-graph' }),
            ])
            expect(download.suggestedFilename()).toBe(`my-graph.${extension}`)
        }
    })
})

test.describe('image export: the file name', () => {
    /** The name of the SVG that `graph.exporter.download(options)` saves. */
    const savedName = async (page: Page, options: Record<string, unknown> = {}) => {
        const [download] = await Promise.all([
            page.waitForEvent('download'),
            harness(page, 'exportDownload', { format: 'svg', ...options }),
        ])
        return download.suggestedFilename()
    }

    const appId = (page: Page) => page.evaluate(() => window.__pivotick.graph!.getAppID())

    /** Load with `exportName` as the host wrote it. */
    const loadNamed = (page: Page, exportName?: string) =>
        loadFixture(page, 'basic', exportName === undefined ? {} : { exportName })

    test.beforeEach(async ({ page }) => {
        await gotoHarness(page)
    })

    test('exportName names the file; a filename on the call wins over it', async ({ page }) => {
        await loadNamed(page, 'event-4819')
        expect(await savedName(page)).toBe('event-4819.svg')
        expect(await savedName(page, { filename: 'mine' })).toBe('mine.svg')
        // Nothing usable on the call: next in line.
        expect(await savedName(page, { filename: ' .. ' })).toBe('event-4819.svg')
    })

    test('without exportName the file is named after the app id', async ({ page }) => {
        await loadNamed(page)
        expect(await savedName(page)).toBe(`${await appId(page)}.svg`)
    })

    test('a function is called at each download, with the graph', async ({ page }) => {
        await loadNamed(page)
        await page.evaluate(() => {
            const graph = window.__pivotick.graph!
            graph.getOptions().exportName = g => `${g.getMutableNodes().length}-nodes-shown`
        })
        expect(await savedName(page)).toBe('6-nodes-shown.svg')
        await page.evaluate(() => {
            const graph = window.__pivotick.graph!
            graph.removeNode(graph.getMutableNodes()[0].id)
        })
        expect(await savedName(page)).toBe('5-nodes-shown.svg')
    })

    test('a function that throws, or returns no name, still downloads under the app id', async ({ page }) => {
        await loadNamed(page)
        const warnings: string[] = []
        page.on('console', message => { if (message.type() === 'warning') warnings.push(message.text()) })
        const fallback = `${await appId(page)}.svg`

        for (const nothing of [undefined, '']) {
            await page.evaluate((value) => { window.__pivotick.graph!.getOptions().exportName = () => value }, nothing)
            expect(await savedName(page)).toBe(fallback)
        }
        expect(warnings.filter(text => text.includes('exportName'))).toEqual([])

        await page.evaluate(() => {
            window.__pivotick.graph!.getOptions().exportName = () => { throw new Error('no title yet') }
        })
        expect(await savedName(page)).toBe(fallback)
        expect(warnings.filter(text => text.includes('exportName'))).toHaveLength(1)
    })

    const A_LONG_NAME = 'a'.repeat(300)
    for (const [what, given, saved] of [
        ['a URL', 'https://example.com/a?b', 'https-example.com-a-b'],
        ['every refused character, and a tab', 'a/b\\c:d*e?f"g<h>i|j\tk', 'a-b-c-d-e-f-g-h-i-j-k'],
        ['dots inside, as in an address', '8.8.8.8', '8.8.8.8'],
        ['spaces, dots and dashes at the ends', ' .-the report-. ', 'the report'],
        ['Japanese', '脅威レポート 2026', '脅威レポート 2026'],
        ['a right-to-left override hiding the extension', 'report\u202Egnp.exe', 'reportgnp.exe'],
        ['300 characters', A_LONG_NAME, A_LONG_NAME.slice(0, 120)],
        ['an emoji on the cut', `${'a'.repeat(119)}😀tail`, `${'a'.repeat(119)}😀`],
        ['a space on the cut', `${'a'.repeat(119)} tail`, 'a'.repeat(119)],
    ]) {
        test(`cleans ${what}`, async ({ page }) => {
            await loadNamed(page, given)
            expect(await savedName(page)).toBe(`${saved}.svg`)
            // The same cleaning on both ways in.
            expect(await savedName(page, { filename: given })).toBe(`${saved}.svg`)
        })
    }
})

test.describe('image export: the top bar button', () => {
    const pill = (page: Page) => page.locator('.pvt-topbar-action[data-action="pvt-export"]')
    const menu = (page: Page) => page.locator('.pvt-topbar-menu')
    const submenu = (page: Page) => page.locator('.pvt-topbar-submenu')

    /** Open the arrow, then `format`'s submenu, and click `framing` in it. */
    const pick = async (page: Page, format: string, framing: string) => {
        await pill(page).locator('.pvt-topbar-caret').click()
        await menu(page).getByText(format, { exact: true }).hover()
        await submenu(page).getByText(framing, { exact: true }).click()
    }

    const downloadVia = async (page: Page, format: string, framing: string) => {
        const [file] = await Promise.all([page.waitForEvent('download'), pick(page, format, framing)])
        return file
    }

    /** A downloaded PNG's size and its top-left pixel. */
    const pngOf = async (page: Page, file: Awaited<ReturnType<typeof downloadVia>>) => {
        const bytes = Buffer.concat(await (await file.createReadStream()).toArray())
        return probe(page, `data:image/png;base64,${bytes.toString('base64')}`)
    }

    test.beforeEach(async ({ page }) => {
        await gotoHarness(page)
        await loadFixture(page, 'basic', { UI: { export: { enabled: true } } })
    })

    test('sits beside undo and redo; each format opens the whole graph or the visible area', async ({ page }) => {
        await expect(pill(page)).toBeVisible()
        await expect(page.locator('.pvt-right')).toHaveScreenshot('export-pill.png')

        await pill(page).locator('.pvt-topbar-caret').click()
        await expect(menu(page)).toHaveScreenshot('export-menu.png')

        for (const format of ['PNG image', 'JPEG image', 'SVG vector file', 'Copy image']) {
            await menu(page).getByText(format, { exact: true }).hover()
            await expect(submenu(page).locator('.pvt-action-item')).toHaveCount(2)
        }
        await menu(page).getByText('PNG image', { exact: true }).hover()
        await expect(submenu(page)).toHaveScreenshot('export-submenu.png')
    })

    test('the switch flips in place and leaves the menu open', async ({ page }) => {
        await pill(page).locator('.pvt-topbar-caret').click()
        const knob = menu(page).locator('.pvt-topbar-switch')
        await expect(knob).toHaveAttribute('aria-checked', 'false')
        await menu(page).getByText('No background', { exact: true }).click()
        await expect(knob).toHaveAttribute('aria-checked', 'true')
        await expect(menu(page)).toHaveScreenshot('export-menu-switched-hover.png')
        await menu(page).getByText('PNG image', { exact: true }).hover()
        await expect(menu(page)).toHaveScreenshot('export-menu-switched.png')
    })

    test('the button downloads a PNG; a format downloads its own file', async ({ page }) => {
        const [png] = await Promise.all([page.waitForEvent('download'), pill(page).locator('.action-text').click()])
        expect(png.suggestedFilename()).toMatch(/\.png$/)

        for (const [format, extension] of [['JPEG image', 'jpg'], ['SVG vector file', 'svg']]) {
            const file = await downloadVia(page, format, 'Whole graph')
            expect(file.suggestedFilename()).toMatch(new RegExp(`\\.${extension}$`))
        }
    })

    test('every format takes its name from exportName', async ({ page }) => {
        await loadFixture(page, 'basic', { exportName: 'event-4819', UI: { export: { enabled: true } } })
        const [png] = await Promise.all([page.waitForEvent('download'), pill(page).locator('.action-text').click()])
        expect(png.suggestedFilename()).toBe('event-4819.png')

        expect((await downloadVia(page, 'JPEG image', 'Whole graph')).suggestedFilename()).toBe('event-4819.jpg')
        expect((await downloadVia(page, 'SVG vector file', 'Visible area only')).suggestedFilename()).toBe('event-4819.svg')
    })

    test('a format from the menu keeps the pill busy until its file is written', async ({ page }) => {
        // Every busy state the pill goes through, recorded in the page: an export of a small
        // graph is over within a few frames.
        await pill(page).evaluate((element) => {
            const states: boolean[] = []
            ;(window as unknown as { busyStates: boolean[] }).busyStates = states
            new MutationObserver(() => states.push(element.hasAttribute('aria-busy')))
                .observe(element, { attributes: true, attributeFilter: ['aria-busy'] })
        })
        await downloadVia(page, 'SVG vector file', 'Whole graph')
        await expect(pill(page)).not.toHaveAttribute('aria-busy')
        expect(await page.evaluate(() => (window as unknown as { busyStates: boolean[] }).busyStates)).toEqual([true, false])
    })

    test('exports at twice the screen size; the switch takes the background away', async ({ page }) => {
        const plain = await pngOf(page, await downloadVia(page, 'PNG image', 'Whole graph'))
        const direct = await page.evaluate(() => window.__pivotick.exportImage({ format: 'png' }))
        const screen = await probe(page, direct)
        expect(Math.abs(plain.width - 2 * screen.width)).toBeLessThanOrEqual(2)
        expect(plain.pixel[3]).toBe(255)

        await pill(page).locator('.pvt-topbar-caret').click()
        await menu(page).getByText('No background', { exact: true }).click()
        await page.keyboard.press('Escape')
        const bare = await pngOf(page, await downloadVia(page, 'PNG image', 'Whole graph'))
        expect(bare.pixel[3]).toBe(0)
    })

    test('visible area only is the canvas size', async ({ page }) => {
        const view = await pngOf(page, await downloadVia(page, 'PNG image', 'Visible area only'))
        const box = (await page.locator('svg.pvt-canvas-element').boundingBox())!
        const ratio = await page.evaluate(() => window.devicePixelRatio)
        expect(Math.abs(view.width - 2 * box.width * ratio)).toBeLessThanOrEqual(2)
    })

    test('copies a PNG to the clipboard', async ({ page, context }) => {
        await context.grantPermissions(['clipboard-read', 'clipboard-write'])
        await pick(page, 'Copy image', 'Visible area only')
        await expect(page.locator('.pivotick-toast-success')).toBeVisible()

        const types = await page.evaluate(async () => (await navigator.clipboard.read())[0]?.types ?? [])
        expect(types).toContain('image/png')
    })

    test('the button is off unless UI.export.enabled is true', async ({ page }) => {
        await loadFixture(page, 'basic')
        await expect(page.locator('.pvt-right')).toBeVisible()
        await expect(pill(page)).toHaveCount(0)
    })
})

test.describe('image export: a large graph says so', () => {
    /** Enough pinned nodes that copying their styles holds the page past the cue's threshold. */
    const LARGE = 1200

    /**
     * Export a PNG and report what the busy cue did meanwhile: whether it went up, what it
     * said, whether a click in the middle of the canvas would land on its veil, and whether
     * everything was gone once the file was made.
     */
    async function cueDuringExport(page: Page, options: Record<string, unknown> = {}) {
        return page.evaluate(async (exportOptions) => {
            const seen = { shown: false, label: null as string | null, holdsCanvas: false, rootBusy: false }
            const canvas = document.querySelector('svg.pvt-canvas-element')!.getBoundingClientRect()
            const observer = new MutationObserver(() => {
                const veil = document.querySelector('.pvt-busy-veil')
                if (!veil || seen.shown) return
                seen.shown = true
                seen.label = veil.querySelector('[role="status"]')?.textContent ?? null
                seen.holdsCanvas = document.elementFromPoint(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2)
                    ?.closest('.pvt-busy-veil') === veil
                seen.rootBusy = Boolean(document.querySelector('[data-pvt-busy]'))
            })
            observer.observe(document.body, { childList: true, subtree: true })
            await window.__pivotick.exportImage({ format: 'png', ...exportOptions })
            observer.disconnect()
            return { ...seen, cleared: !document.querySelector('.pvt-busy-veil, [data-pvt-busy]') }
        }, options)
    }

    test.beforeEach(async ({ page }) => {
        await gotoHarness(page)
    })

    test('a large export holds the canvas under the busy cue until the file is made', async ({ page }) => {
        await harness(page, 'loadManyNodes', LARGE)

        expect(await cueDuringExport(page)).toEqual({
            shown: true,
            label: 'Building the image… a large graph can take a few seconds',
            holdsCanvas: true,
            rootBusy: true,
            cleared: true,
        })
    })

    test('a small export shows no cue', async ({ page }) => {
        await loadFixture(page, 'basic')

        expect((await cueDuringExport(page)).shown).toBe(false)
    })

    test('a visible-area export of a few nodes of a large graph shows no cue', async ({ page }) => {
        await harness(page, 'loadManyNodes', LARGE)
        await harness(page, 'setViewport', { x: 0, y: 0, scale: 4 })
        await waitForViewSettled(page)

        expect((await cueDuringExport(page, { area: 'viewport' })).shown).toBe(false)
        expect((await cueDuringExport(page)).shown).toBe(true)
    })

    test('UI.busyIndicator: false leaves a large export without one', async ({ page }) => {
        await harness(page, 'loadManyNodes', LARGE, { UI: { busyIndicator: false } })

        expect((await cueDuringExport(page)).shown).toBe(false)
    })
})
