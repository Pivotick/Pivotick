import type { Page } from '@playwright/test'
import { test, expect, gotoHarness, harness } from '../helpers'
import type { EgoGroup } from '../harness/harness'

// ── The neighbours panel folds neighbours joined the same way ────────────────
// Past 12 neighbours, the panel's graph folds the neighbours of one type joined
// to the selected node by the same edges into one group, named after the
// connection. Neighbours linked to each other stay dots, at most 50 of them.
// Fixture `neighborFold`: a hub with 6 IPs resolving to it, 5 domains it
// contains, 4 domains requesting it, 2 files it drops, 3 hosts linked together.

const EGO = '.main-egograph-container'
const IP_GROUP = '6 × ip · ← resolves-to'

type Fixture = 'neighborFold' | 'neighborCap' | 'neighbors'

async function load(page: Page, name: Fixture, overrides: object = {}): Promise<void> {
    await harness(page, 'loadNeighborFold', name, overrides)
}

/** Select a node and wait for the panel's graph to be drawn and shown. */
async function openPanel(page: Page, id: string): Promise<void> {
    await harness(page, 'selectNode', id)
    await expect.poll(() => dots(page)).toContain(id)
    await expect(page.locator(EGO)).toHaveCSS('visibility', 'visible')
}

const groups = (page: Page) => harness(page, 'egoGroups') as Promise<EgoGroup[]>
const groupLabels = async (page: Page) => (await groups(page)).map((group) => group.label)
const dots = (page: Page) => harness(page, 'egoDots') as Promise<string[]>
const selected = (page: Page) => harness(page, 'selectedNodeIds') as Promise<string[]>
const emphasised = (page: Page) => harness(page, 'emphasisedNodeIds') as Promise<string[]>
const ids = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}-${i}`).sort()

/** Where a group of the panel's graph is on screen, found by its label. */
async function groupPoint(page: Page, label: string): Promise<{ x: number, y: number }> {
    const point = await harness(page, 'egoScreenPoint', label) as { x: number, y: number } | null
    if (!point) throw new Error(`no group "${label}" in the panel`)
    return point
}

test.describe('neighbours graph simplify', () => {
    test.beforeEach(async ({ page }) => {
        await gotoHarness(page)
    })

    test('neighbours joined the same way fold into one group named after the connection', async ({ page }) => {
        await load(page, 'neighborFold')
        await openPanel(page, 'hub')
        expect(await groups(page)).toEqual([
            { label: '4 × domain · ← requests', rule: 'neighbors-connection', members: ids('dom-in', 4) },
            { label: '5 × domain · → contains', rule: 'neighbors-connection', members: ids('dom-out', 5) },
            { label: IP_GROUP, rule: 'neighbors-connection', members: ids('ip', 6) },
        ])
    })

    test('neighbours linked to each other, and too few joined one way, stay dots', async ({ page }) => {
        await load(page, 'neighborFold')
        await openPanel(page, 'hub')
        // The hosts share their connection but are linked together; the two files are only two.
        expect(await dots(page)).toEqual(['file-0', 'file-1', 'host-0', 'host-1', 'host-2', 'hub'])
    })

    test('twelve neighbours or fewer are drawn as they are', async ({ page }) => {
        await load(page, 'neighbors')
        await openPanel(page, 'hub')
        expect(await groups(page)).toEqual([])
        expect(await dots(page)).toHaveLength(8)
    })

    test('with simplify off, every neighbour is a dot', async ({ page }) => {
        await load(page, 'neighborFold', { UI: { neighborsPanel: { graph: { simplify: false } } } })
        await openPanel(page, 'hub')
        expect(await groups(page)).toEqual([])
        expect(await dots(page)).toHaveLength(21)
    })

    test('past 50 dots, the least linked fold by type, and types with too few into one group', async ({ page }) => {
        await load(page, 'neighborCap')
        await openPanel(page, 'hub')
        // 57 neighbours, all linked to another: the 50 with two links stay. The chain's two ends,
        // the last three hosts by name and both routers fold.
        expect(await dots(page)).toHaveLength(51)
        expect(await groups(page)).toEqual([
            { label: '2 more', rule: 'neighbors-overflow', members: ['router-0', 'router-1'] },
            { label: '5 × host', rule: 'neighbors-overflow', members: ['host-00', 'host-51', 'host-52', 'host-53', 'host-54'] },
        ])
    })

    test('clicking a group selects its members on the main graph', async ({ page }) => {
        await load(page, 'neighborFold')
        await openPanel(page, 'hub')
        const point = await groupPoint(page, IP_GROUP)
        await page.mouse.click(point.x, point.y)
        await expect.poll(() => selected(page)).toEqual(ids('ip', 6))
    })

    test('double-clicking a group does not open it in the panel', async ({ page }) => {
        await load(page, 'neighborFold')
        await openPanel(page, 'hub')
        // The dblclick alone, without the two clicks that would select the members and
        // rebuild the panel: the group must still be drawn closed.
        await page.evaluate(([x, y]) => {
            document.elementFromPoint(x, y)!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: x, clientY: y }))
        }, Object.values(await groupPoint(page, IP_GROUP)))
        await page.waitForTimeout(200)
        expect(await groupLabels(page)).toContain(IP_GROUP)
        expect(await dots(page)).not.toContain('ip-0')
    })

    test('hovering a group lights its members on the main graph', async ({ page }) => {
        await load(page, 'neighborFold')
        await openPanel(page, 'hub')
        const point = await groupPoint(page, IP_GROUP)
        await page.mouse.move(point.x, point.y)
        await expect.poll(() => emphasised(page)).toEqual(ids('ip', 6))
        await page.mouse.move(point.x + 120, point.y + 400)
        await expect.poll(() => emphasised(page)).toEqual([])
    })

    test("a group's tooltip hint in the panel says what a click does there", async ({ page }) => {
        await load(page, 'neighborFold')
        await openPanel(page, 'hub')
        const hints = await page.evaluate(() => {
            const graph = window.__pivotick.graph!
            const ego = (graph.UIManager.sidebar as unknown as { sidebarNeighbors: { egoGraph: typeof graph } }).sidebarNeighbors.egoGraph
            return { panel: ego.i18n.t('tooltip.groupHint'), canvas: graph.i18n.t('tooltip.groupHint') }
        })
        expect(hints).toEqual({ panel: 'Click to select them on the graph', canvas: 'Double-click to open · Select for the member list' })
    })

    test('hovering a group lights the main graph group its members are folded into', async ({ page }) => {
        await load(page, 'neighborFold', { UI: { simplify: { rules: [{ kind: 'neighbours', minSize: 3 }] } } })
        await openPanel(page, 'hub')
        const mainIpGroup = await page.evaluate(() => window.__pivotick.graph!.simplify.groupOf('ip-0')!.id)
        const point = await groupPoint(page, IP_GROUP)
        await page.mouse.move(point.x, point.y)
        // Not the IPs, which the main canvas doesn't draw, and no unrelated group either.
        await expect.poll(() => emphasised(page)).toEqual([mainIpGroup])
    })

    test('a multi-selection folds its neighbours the same way', async ({ page }) => {
        await load(page, 'neighborFold')
        await harness(page, 'multiSelect', ['hub', 'file-0'])
        await expect.poll(groupLabels.bind(null, page)).toContain('3 × host · → manages')
        // Seen from the selection, the hosts are no longer linked to each other.
        expect(await groupLabels(page)).toEqual([
            '3 × host · → manages', '4 × domain · ← requests', '5 × domain · → contains', IP_GROUP,
        ])
    })

    test('folded panel', async ({ page }) => {
        await load(page, 'neighborFold')
        await openPanel(page, 'hub')
        await expect.poll(() => groupLabels(page)).toHaveLength(3)
        // Every group label is drawn, so the screenshot shows the panel as it settles.
        await expect(page.locator(`${EGO} text`, { hasText: '×' })).toHaveCount(3)
        await expect(page.locator(EGO)).toHaveScreenshot('folded-panel.png')
    })
})
