import { test, expect, gotoHarness, loadFixture, canvas, centerOf, expectCanvas, harness } from '../helpers'
import type { Page } from '@playwright/test'

test.describe('zoom & pan', () => {
    test.beforeEach(async ({ page }) => {
        await gotoHarness(page)
        await loadFixture(page, 'basic')
    })

    test('zooms in on a wheel scroll over the graph centre', async ({ page }) => {
        // The graph is fit-centred in the canvas, so the canvas centre ≈ graph centre.
        const center = await centerOf(canvas(page))
        await page.mouse.move(center.x, center.y)
        await page.mouse.wheel(0, -120) // one notch up — d3-zoom zooms in toward the cursor
        await expectCanvas(page, 'zoom-wheel-in.png')
    })

    test('pans with a middle-button drag', async ({ page }) => {
        const center = await centerOf(canvas(page))
        await page.mouse.move(center.x, center.y)
        await page.mouse.down({ button: 'middle' })
        await page.mouse.move(center.x + 160, center.y + 100, { steps: 10 })
        await page.mouse.up({ button: 'middle' })
        await expectCanvas(page, 'pan-drag.png')
    })

    test('the visible region follows the canvas when it resizes', async ({ page }) => {
        expect(await visibleRegionMatchesCanvas(page)).toBe(true)

        await harness(page, 'setContainerSize', 700, 450)
        await nextFrames(page, 2)
        expect(await visibleRegionMatchesCanvas(page)).toBe(true)
    })
})

/** Whether the renderer's visible bounds, back in screen pixels, are the canvas's own size. */
async function visibleRegionMatchesCanvas(page: Page): Promise<boolean> {
    const region = await harness(page, 'visibleRegionOnScreen')
    return !!region && region.canvasWidth > 0
        && Math.abs(region.width - region.canvasWidth) < 1
        && Math.abs(region.height - region.canvasHeight) < 1
}

async function nextFrames(page: Page, count: number): Promise<void> {
    await page.evaluate((n) => new Promise<void>((resolve) => {
        const step = (left: number) => (left ? requestAnimationFrame(() => step(left - 1)) : resolve())
        step(n)
    }), count)
}
