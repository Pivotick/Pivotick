import type { Page } from '@playwright/test'
import { test, expect, gotoHarness, harness } from '../helpers'
import type { RecordedRunOutcome } from '../harness/harness'

// `graph.removeNode` takes a container's children with it. Left registered under their own
// ids, they held those ids against the next container bringing the same children, which
// then lost every one of them.

const load = async (page: Page): Promise<void> => {
    await harness(page, 'loadWithPivots', 'basic', {})
    await page.locator('.zoom-layer:not(.hidden)').first().waitFor({ state: 'attached' })
}

/** Run the pivot that lands `event-a` carrying twelve objects. */
const bringContainer = async (page: Page): Promise<RecordedRunOutcome> =>
    (await harness(page, 'runPivot', 'event-objects', ['a'], {})) as RecordedRunOutcome

const childIds = async (page: Page, nodeId: string): Promise<string[]> =>
    (await harness(page, 'childIds', nodeId)) as string[]

/** Whether the graph holds a node under `id`. */
const registered = async (page: Page, id: string): Promise<boolean> =>
    (await harness(page, 'nodeData', id)) !== null

test.describe('removing a container', () => {
    test.beforeEach(async ({ page }) => {
        await gotoHarness(page)
        await load(page)
    })

    test('takes its children out of the graph with it', async ({ page }) => {
        await bringContainer(page)
        expect(await childIds(page, 'event-a')).toHaveLength(12)

        await harness(page, 'graphRemoveNode', 'event-a')

        expect(await registered(page, 'event-a')).toBe(false)
        expect(await registered(page, 'object-0')).toBe(false)
        expect(await registered(page, 'object-11')).toBe(false)
    })

    test('the same container brought again keeps all its children', async ({ page }) => {
        await bringContainer(page)
        await harness(page, 'graphRemoveNode', 'event-a')

        await bringContainer(page)
        expect(await childIds(page, 'event-a')).toHaveLength(12)
    })

    test('undoing and redoing the pivot that brought it restores it whole', async ({ page }) => {
        const run = await bringContainer(page)

        await harness(page, 'undoPivot', run.runId)
        expect(await registered(page, 'event-a')).toBe(false)
        expect(await registered(page, 'object-0')).toBe(false)

        await harness(page, 'redoPivot')
        expect(await childIds(page, 'event-a')).toHaveLength(12)
        expect(await registered(page, 'object-0')).toBe(true)
    })
})
