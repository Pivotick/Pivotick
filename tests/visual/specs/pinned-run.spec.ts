import { test, expect, gotoHarness, nodeEl, centerOf } from '../helpers'
import type { Page } from '@playwright/test'

/**
 * Behavioural (non-screenshot) test: a run where every node is fixed has nothing to move,
 * so it ends at its first frame instead of cooling down for ~45. A host reopening a saved
 * layout pins every node and waits for `ready` on that run.
 */

const ticks = (page: Page) => page.evaluate(() => window.__pivotick.simulationTicks())
const running = (page: Page) => page.evaluate(() => window.__pivotick.simulationRunning())

test.describe('a run with every node fixed ends at once', () => {
    test.beforeEach(async ({ page }) => {
        await gotoHarness(page)
    })

    for (const useWorker of [true, false]) {
        const thread = useWorker ? 'worker' : 'main thread'

        test(`the opening run is one frame (${thread})`, async ({ page }) => {
            await page.evaluate((sim) => window.__pivotick.loadPinned(sim), { useWorker, warmupTicks: 0 })
            expect(await ticks(page)).toBeLessThanOrEqual(2)
            expect(await running(page)).toBe(false)
            expect(await page.evaluate(() => window.__pivotick.maxDriftFromGiven())).toBeLessThan(1)
        })
    }

    test('a reheat over pinned nodes ends at once', async ({ page }) => {
        await page.evaluate(() => window.__pivotick.loadPinned({ useWorker: false, warmupTicks: 0 }))
        const before = await ticks(page)
        await page.evaluate(() => window.__pivotick.graph!.simulation.reheat())
        await page.waitForTimeout(300)
        expect(await ticks(page) - before).toBeLessThanOrEqual(2)
        expect(await running(page)).toBe(false)
    })

    test('one free node keeps the run going', async ({ page }) => {
        await page.evaluate(() => window.__pivotick.loadPinned({ useWorker: false, warmupTicks: 0 }, 1))
        expect(await ticks(page)).toBeGreaterThan(10)
    })

    test('a dragged node follows the pointer and stays where dropped', async ({ page }) => {
        await page.evaluate(() => window.__pivotick.loadPinned({ useWorker: false, warmupTicks: 0 }))
        const node = nodeEl(page, 'p0')
        const from = await centerOf(node)
        await page.mouse.move(from.x, from.y)
        await page.mouse.down()
        await page.mouse.move(from.x - 60, from.y + 40, { steps: 12 })
        const mid = await centerOf(node)
        expect(Math.hypot(mid.x - (from.x - 60), mid.y - (from.y + 40))).toBeLessThan(4)
        await page.mouse.up()
        await page.waitForTimeout(300)
        const dropped = await centerOf(node)
        expect(Math.hypot(dropped.x - mid.x, dropped.y - mid.y)).toBeLessThan(2)
        expect(await running(page)).toBe(false)
    })
})
