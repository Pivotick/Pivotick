import type { Page } from '@playwright/test'
import { test, expect, gotoHarness, loadFixture, harness, nodeEl, waitForViewSettled } from '../helpers'
import type { EdgeHookBehavior, ValidConnBehavior } from '../harness/harness'

// The node menu's "Connect to…" goes through the same pipeline as the connect gestures
// (validity, the before-create hook, dedup, history), and Escape leaves a connection
// in every UI mode, not only where the tool panel is drawn.

const edgeCount = async (page: Page): Promise<number> =>
    ((await harness(page, 'counts')) as { edges: number }).edges

const hookOrigins = async (page: Page): Promise<string[]> =>
    (await harness(page, 'hookContexts')).map((context) => context.origin)

const searchInput = (page: Page) => page.locator('#pvt-search-input')
const results = (page: Page) => page.locator('.pvt-search-result')

async function configure(page: Page, edgeHook?: EdgeHookBehavior, validConnection?: ValidConnBehavior): Promise<void> {
    await harness(page, 'configureConnect', { edgeHook, validConnection, asyncDelayMs: 1500 })
}

/** Open `from`'s menu, choose "Connect to…", and search the picker for `query`. */
async function openConnectPicker(page: Page, from: string, query: string): Promise<void> {
    await nodeEl(page, from).click({ button: 'right' })
    await page.locator('.pvt-contextmenu .pvt-action-item', { hasText: 'Connect to' }).first().click()
    await searchInput(page).fill(query)
}

/** Connect `from` to the node labelled `targetLabel` through the node menu. */
async function connectFromMenu(page: Page, from: string, targetLabel: string): Promise<void> {
    await openConnectPicker(page, from, targetLabel)
    await expect(results(page)).toHaveCount(1)
    await results(page).first().click()
}

async function pressInGraph(page: Page, key: string): Promise<void> {
    await page.locator('.pivotick').focus()
    await page.keyboard.press(key)
}

test.describe('the node menu\'s "Connect to…"', () => {
    test.beforeEach(async ({ page }) => {
        await gotoHarness(page)
        await loadFixture(page, 'pair')
        await waitForViewSettled(page)
    })

    test('asks the before-create hook, with origin "menu", which can veto', async ({ page }) => {
        await configure(page, 'veto')
        await connectFromMenu(page, 'a', 'Target')

        await expect.poll(() => hookOrigins(page)).toEqual(['menu'])
        expect(await edgeCount(page)).toBe(0)
    })

    test('creates the edge the hook supplies, and undo takes it back', async ({ page }) => {
        await configure(page, 'accept-data')
        await connectFromMenu(page, 'a', 'Target')

        await expect.poll(() => edgeCount(page)).toBe(1)
        expect((await harness(page, 'edgeEvents'))[0].data).toMatchObject({ label: 'linked-to' })

        await pressInGraph(page, 'Control+z')
        expect(await edgeCount(page)).toBe(0)
    })

    test('without a hook, a second identical edge is not created', async ({ page }) => {
        await configure(page)
        await connectFromMenu(page, 'a', 'Target')
        await expect.poll(() => edgeCount(page)).toBe(1)

        await connectFromMenu(page, 'a', 'Target')
        await page.waitForTimeout(200)
        expect(await edgeCount(page)).toBe(1)
    })

    test('the picker leaves out the node the edge starts from', async ({ page }) => {
        await configure(page)
        await openConnectPicker(page, 'a', 'Source')
        await expect(page.locator('.pvt-searchbox')).toBeVisible()
        await expect(results(page)).toHaveCount(0)
    })

    test('a target isValidConnection refuses is greyed out and can\'t be picked', async ({ page }) => {
        await configure(page, 'accept', 'reject-target-b')
        await openConnectPicker(page, 'a', 'Target')

        await expect(results(page)).toHaveCount(1)
        await expect(results(page).first()).toHaveClass(/pvt-search-result--disabled/)
        await results(page).first().click()
        await page.waitForTimeout(200)

        expect(await edgeCount(page)).toBe(0)
        expect(await hookOrigins(page)).toEqual([])
    })
})

test.describe('Escape leaves a connection in viewer mode', () => {
    test.beforeEach(async ({ page }) => {
        await gotoHarness(page)
        await loadFixture(page, 'pair', { UI: { mode: 'viewer' } })
        await waitForViewSettled(page)
    })

    test('an armed click-connection ends', async ({ page }) => {
        await configure(page)
        await harness(page, 'startClickConnect')
        await harness(page, 'pickConnectNode', 'a')
        expect(await harness(page, 'connectArmed')).toBe(true)

        await pressInGraph(page, 'Escape')
        expect(await harness(page, 'connectArmed')).toBe(false)
    })

    test('a pending decision is dropped and its busy cue goes', async ({ page }) => {
        await configure(page, 'accept-async')
        await harness(page, 'startClickConnect')
        await harness(page, 'pickConnectNode', 'a')
        await harness(page, 'pickConnectNode', 'b')
        await expect(page.locator('.pvt-busy-indicator')).toHaveCount(1)

        await pressInGraph(page, 'Escape')
        await expect(page.locator('.pvt-busy-indicator')).toHaveCount(0)
        expect(await harness(page, 'connectArmed')).toBe(false)
    })
})
