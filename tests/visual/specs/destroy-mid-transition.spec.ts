import type { Page } from '@playwright/test'
import { test, expect, gotoHarness, loadFixture, waitForViewSettled } from '../helpers'

// A graph switcher destroys one graph and mounts the next at once. A zoom transition asked
// for just before the destroy starts on the next frame, where d3-zoom reads the size of an
// SVG the teardown has already detached: "Could not resolve relative length".

/** Collect every uncaught page error from here on. */
function pageErrors(page: Page): string[] {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    return errors
}

/** Ask for an animated viewport change, wait `frames` frames, destroy the graph, then let a few frames pass. */
async function destroyAfterAnimatedZoom(page: Page, frames: number): Promise<void> {
    await page.evaluate(async (frames) => {
        const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))
        const graph = window.__pivotick.graph!
        graph.renderer.setViewport({ x: 0, y: 0, scale: 1.5, animate: true })
        for (let i = 0; i < frames; i++) await nextFrame()
        graph.destroy()
        for (let i = 0; i < 5; i++) await nextFrame()
    }, frames)
}

test.describe('destroying a graph during a zoom animation', () => {
    test.beforeEach(async ({ page }) => {
        await gotoHarness(page)
        await loadFixture(page, 'basic', { render: { zoomAnimation: true } })
        await waitForViewSettled(page)
    })

    test('right after the animation is asked for throws nothing', async ({ page }) => {
        const errors = pageErrors(page)
        await destroyAfterAnimatedZoom(page, 0)
        expect(errors).toEqual([])
    })

    test('while the animation runs throws nothing', async ({ page }) => {
        const errors = pageErrors(page)
        await destroyAfterAnimatedZoom(page, 2)
        expect(errors).toEqual([])
    })
})
