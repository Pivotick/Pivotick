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

/** Select the shape by its top edge, clear of its text. */
async function selectBox(page: Page): Promise<void> {
    const box = await page.locator('g.pvt-drawing-shape').boundingBox()
    if (!box) throw new Error('no shape on the canvas')
    await page.mouse.click(box.x + 20, box.y + box.height - 8)
    await expect(page.locator('.pvt-drawing-resize')).toHaveCount(1)
}

test('a selected drawing exports as it does unselected', async ({ page }) => {
    await loadFixture(page, 'drawings', DRAW)
    await waitForViewSettled(page)
    const shape = async () => {
        const svg = (await harness(page, 'exportSvg')) as string
        return page.evaluate((markup) => {
            const g = new DOMParser().parseFromString(markup, 'image/svg+xml').querySelector('g.pvt-drawing-shape')
            return g?.querySelector('.pvt-drawing-outline')?.getAttribute('style')
        }, svg)
    }
    const plain = await shape()
    expect(plain).toBeTruthy()
    await selectBox(page)
    expect(await shape()).toBe(plain)
    await expect(page.locator('g.pvt-drawing-shape')).toHaveClass(/is-selected/)
    expect(await harness(page, 'exportSvg')).not.toContain('pvt-drawing-handle')
})

test('resizing a shape leaves its text size alone', async ({ page }) => {
    await loadFixture(page, 'drawings', DRAW)
    await waitForViewSettled(page)
    const size = () => page.locator('g.pvt-drawing-shape .pvt-drawing-text-body').evaluate(el => getComputedStyle(el).fontSize)
    const before = { size: await size(), box: (await boxes(page)).box! }
    await selectBox(page)
    const handle = (await page.locator('.pvt-drawing-resize').boundingBox())!
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
    await page.mouse.down()
    await page.mouse.move(handle.x + 60, handle.y + 80, { steps: 5 })
    await page.mouse.up()
    expect((await boxes(page)).box!.height).toBeGreaterThan(before.box.height + 20)
    expect(await size()).toBe(before.size)
})

test('a handle keeps its size on screen as the view zooms', async ({ page }) => {
    await loadFixture(page, 'drawings', DRAW)
    await waitForViewSettled(page)
    await selectBox(page)
    const handle = page.locator('.pvt-drawing-resize')
    const before = (await handle.boundingBox())!
    const scale = () => page.locator('g.pvt-drawing-shape .pvt-drawing-outline').evaluate(el => (el as SVGGraphicsElement).getScreenCTM()!.a)
    const zoom = await scale()
    await page.mouse.wheel(0, -240)
    await expect.poll(scale).not.toBeCloseTo(zoom, 2)
    await waitForViewSettled(page)
    expect((await handle.boundingBox())!.width).toBeCloseTo(before.width, 0)
})
