import type { Page } from '@playwright/test'
import { test, expect, canvas, gotoHarness, loadFixture, harness, waitForViewSettled, expectCanvas, nodeEl } from '../helpers'

// `UI.draw`: sections, shapes and arrows drawn over the graph.

const DRAW = { UI: { mode: 'full', draw: { enabled: true } } }

type Box = { x: number; y: number; width: number; height: number }
const boxes = async (page: Page) => (await harness(page, 'drawingBoxes')) as Record<string, Box | null>
const positions = async (page: Page) => (await harness(page, 'nodePositions')) as Record<string, { x: number; y: number }>

/** Drag the section by a point near its bottom-left corner, `dx` screen pixels to the right. */
async function dragSection(page: Page, dx: number): Promise<void> {
    const frame = await page.locator('g.pvt-drawing-section').boundingBox()
    if (!frame) throw new Error('no section on the canvas')
    const from = { x: frame.x + 12, y: frame.y + frame.height - 12 }
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + dx, from.y, { steps: 8 })
    await page.mouse.up()
}

test.beforeEach(async ({ page }) => {
    await gotoHarness(page)
})

test('drawings are drawn with the graph', async ({ page }) => {
    await loadFixture(page, 'drawings', DRAW)
    await waitForViewSettled(page)
    await expect(page.locator('g.pvt-drawing')).toHaveCount(3)
    await expectCanvas(page, 'draw-scene.png')
})

test('off by default: data.drawings is ignored', async ({ page }) => {
    await loadFixture(page, 'drawings')
    await expect(canvas(page).locator('g.pvt-drawing')).toHaveCount(0)
})

test('a section carries what it holds, not what it passes over', async ({ page }) => {
    await loadFixture(page, 'drawings', DRAW)
    await waitForViewSettled(page)
    const before = { boxes: await boxes(page), nodes: await positions(page) }
    // The screen distance from the node inside to the node outside: the section ends on it.
    const inside = await nodeEl(page, 'inside').boundingBox()
    const outside = await nodeEl(page, 'outside').boundingBox()
    const gap = outside!.x - inside!.x

    await dragSection(page, gap)
    const after = { boxes: await boxes(page), nodes: await positions(page) }
    const moved = after.boxes.frame!.x - before.boxes.frame!.x
    expect(moved).toBeGreaterThan(100)
    expect(after.boxes.box!.x - before.boxes.box!.x).toBeCloseTo(moved, 0)
    expect(after.nodes.inside.x - before.nodes.inside.x).toBeCloseTo(moved, 0)
    expect(after.nodes.outside).toEqual(before.nodes.outside)

    // Stopped over the outside node, the section still does not take it on the next move.
    await dragSection(page, -gap)
    expect((await positions(page)).outside).toEqual(before.nodes.outside)
})

test('a move is undone in one step', async ({ page }) => {
    await loadFixture(page, 'drawings', DRAW)
    await waitForViewSettled(page)
    const before = await boxes(page)
    await dragSection(page, 120)
    expect((await boxes(page)).frame!.x).not.toBe(before.frame!.x)
    await harness(page, 'undoThrough')
    expect(await boxes(page)).toEqual(before)
})
