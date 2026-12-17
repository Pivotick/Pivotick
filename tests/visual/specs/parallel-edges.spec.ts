/**
 * Several edges between the same two nodes. Each is drawn on a curve of its own with its own
 * label and style, up to four going one way; past that they share one solid line labelled with
 * how many there are. Only a line standing for edges hidden in a closed cluster is dotted, and
 * the legend says so while one is drawn.
 *
 * The `parallelEdges` fixture joins one pair per case: `p2`, `p3`, `p4` and `p6` by that many
 * edges one way, `o` by one each way, `m` by two out and one back, `v` by two going straight
 * down, and loops `s` twice on itself. Edge ids are `<from>-<to>-<n>`.
 */
import type { ConsoleMessage, Page } from '@playwright/test'
import { expect, expectCanvas, gotoHarness, harness, loadFixture, test } from '../helpers'

const DIRECTED = { isDirected: true }

interface DrawnLine {
    id: string
    /** How its path runs: `straight`, or `left` / `right` of the direction it goes in. */
    shape: string
    label: string | null
    dotted: boolean
    synthetic: boolean
}

/** Every line drawn from `from` to `to`, as it stands in the DOM. */
async function linesBetween(page: Page, from: string, to: string): Promise<DrawnLine[]> {
    return page.evaluate(([from, to]) => {
        return window.__pivotick.graph!.getDrawnEdges()
            .filter((edge) => edge.from.id === from && edge.to.id === to)
            .map((edge) => {
                const group = edge.getGraphElement()!
                const path = group.querySelector('path') as SVGPathElement
                const arc = path.getAttribute('d')!.match(/A\s*\S+\s+0\s+0,([01])/)
                return {
                    id: edge.id,
                    shape: !arc ? 'straight' : arc[1] === '1' ? 'left' : 'right',
                    label: group.querySelector('.pvt-edge-label')?.textContent ?? null,
                    dotted: getComputedStyle(path).strokeDasharray !== 'none',
                    synthetic: group.classList.contains('pvt-edge-synthetic'),
                }
            })
    }, [from, to] as const)
}

/** The gap in screen pixels between the closest two labels of a pair; negative once they overlap. */
async function labelGap(page: Page, from: string, to: string): Promise<number> {
    return page.evaluate(([from, to]) => {
        const boxes = window.__pivotick.graph!.getDrawnEdges()
            .filter((edge) => edge.from.id === from && edge.to.id === to)
            .map((edge) => edge.getGraphElement()!.querySelector('.label-container rect')!.getBoundingClientRect())
        let closest = Infinity
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
            const across = Math.max(a.left, b.left) - Math.min(a.right, b.right)
            const down = Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom)
            closest = Math.min(closest, Math.max(across, down))
        }))
        return closest
    }, [from, to] as const)
}

/** How far each label's centre is from the middle of its own path, in screen pixels. */
async function labelOffsets(page: Page, from: string, to: string): Promise<number[]> {
    return page.evaluate(([from, to]) => {
        return window.__pivotick.graph!.getDrawnEdges()
            .filter((edge) => edge.from.id === from && edge.to.id === to)
            .map((edge) => {
                const group = edge.getGraphElement()!
                const path = group.querySelector('path') as SVGPathElement
                const middle = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM()!)
                const label = group.querySelector('.label-container rect')!.getBoundingClientRect()
                return Math.hypot(label.left + label.width / 2 - middle.x, label.top + label.height / 2 - middle.y)
            })
    }, [from, to] as const)
}

/** Click the middle of a drawn line with the real pointer, beside its label. */
async function clickLine(page: Page, id: string): Promise<void> {
    const point = await page.evaluate((id) => {
        const edge = window.__pivotick.graph!.getDrawnEdges().find((each) => each.id === id)!
        const path = edge.getGraphElement()!.querySelector('path') as SVGPathElement
        const at = path.getPointAtLength(path.getTotalLength() * 0.2).matrixTransform(path.getScreenCTM()!)
        return { x: at.x, y: at.y }
    }, id)
    await page.mouse.click(point.x, point.y)
}

const selectedEdgeId = (page: Page): Promise<string | null> =>
    page.evaluate(() => window.__pivotick.graph!.renderer.getGraphInteraction().getSelectedEdge()?.edge.id ?? null)

const removeEdge = (page: Page, id: string): Promise<void> =>
    page.evaluate((id) => window.__pivotick.graph!.removeEdge(id), id)

const moveNode = (page: Page, id: string, x: number, y: number): Promise<void> =>
    page.evaluate(([id, x, y]) => {
        const graph = window.__pivotick.graph!
        Object.assign(graph.getMutableNode(id)!, { x, y, fx: x, fy: y })
        graph.nextTick()
    }, [id, x, y] as const)

test.describe('parallel edges', () => {
    test.beforeEach(async ({ page }) => {
        await gotoHarness(page)
        await loadFixture(page, 'parallelEdges', DIRECTED)
    })

    test('the whole fan, at a glance', async ({ page }) => {
        await expectCanvas(page, 'parallel-edges.png')
    })

    test('two edges going the same way are two curves, each with its label', async ({ page }) => {
        expect(await linesBetween(page, 'p2a', 'p2b')).toEqual([
            { id: 'p2a-p2b-0', shape: 'left', label: 'related-to', dotted: false, synthetic: false },
            { id: 'p2a-p2b-1', shape: 'right', label: 'acquires', dotted: false, synthetic: false },
        ])
    })

    test('three spread around a straight one, four are all curved', async ({ page }) => {
        const shapes = async (pair: string) => (await linesBetween(page, `${pair}a`, `${pair}b`)).map((line) => line.shape)
        expect(await shapes('p3')).toEqual(['left', 'straight', 'right'])
        expect(await shapes('p4')).toEqual(['left', 'left', 'right', 'right'])
    })

    test('each label sits on the middle of its own curve', async ({ page }) => {
        for (const pair of ['p2', 'p3', 'p4']) {
            for (const offset of await labelOffsets(page, `${pair}a`, `${pair}b`)) expect(offset).toBeLessThan(4)
        }
    })

    test('labels stay apart whichever way the edges run', async ({ page }) => {
        // All the way round, the straight-down pair included, at the length a label asks for.
        for (let angle = 0; angle < 360; angle += 15) {
            const radians = (angle * Math.PI) / 180
            await moveNode(page, 'va', 260, -90)
            await moveNode(page, 'vb', 260 + 150 * Math.cos(radians), -90 + 150 * Math.sin(radians))
            expect(await labelGap(page, 'va', 'vb'), `at ${angle}°`).toBeGreaterThan(0)
        }
    })

    test('clicking a curve selects that edge, and deleting it leaves the other', async ({ page }) => {
        await clickLine(page, 'p2a-p2b-1')
        expect(await selectedEdgeId(page)).toBe('p2a-p2b-1')
        await clickLine(page, 'p2a-p2b-0')
        expect(await selectedEdgeId(page)).toBe('p2a-p2b-0')

        await removeEdge(page, 'p2a-p2b-0')
        expect(await linesBetween(page, 'p2a', 'p2b')).toEqual([
            { id: 'p2a-p2b-1', shape: 'straight', label: 'acquires', dotted: false, synthetic: false },
        ])
    })

    test('an edge added beside a straight one bends them both', async ({ page }) => {
        await removeEdge(page, 'p2a-p2b-0')
        await page.evaluate(() => window.__pivotick.graph!.addEdge({ id: 'new', from: 'p2a', to: 'p2b', data: { label: 'uses' } }))
        expect((await linesBetween(page, 'p2a', 'p2b')).map(({ id, shape }) => [id, shape])).toEqual([
            ['p2a-p2b-1', 'left'],
            ['new', 'right'],
        ])
    })

    test('edges going opposite ways each curve on their own side', async ({ page }) => {
        // Each bows to the left of its own direction, so they part.
        expect((await linesBetween(page, 'oa', 'ob')).map((line) => line.shape)).toEqual(['left'])
        expect((await linesBetween(page, 'ob', 'oa')).map((line) => line.shape)).toEqual(['left'])

        // Two out and one back: the pair stacks on its side and leaves the other to the one back.
        expect((await linesBetween(page, 'ma', 'mb')).map((line) => line.shape)).toEqual(['left', 'left'])
        expect((await linesBetween(page, 'mb', 'ma')).map((line) => line.shape)).toEqual(['left'])
        expect(await labelGap(page, 'ma', 'mb')).toBeGreaterThan(0)
    })

    test('removing the edge that came back straightens the one left', async ({ page }) => {
        await removeEdge(page, 'ob-oa-0')
        expect((await linesBetween(page, 'oa', 'ob')).map((line) => line.shape)).toEqual(['straight'])
    })

    test('loops on one node nest instead of covering each other', async ({ page }) => {
        const loops = await linesBetween(page, 's', 's')
        expect(loops.map((loop) => loop.label)).toEqual(['calls', 'retries'])
        expect(await labelGap(page, 's', 's')).toBeGreaterThan(0)
    })

    test('drawing an edge writes nothing into its style', async ({ page }) => {
        const styles = await page.evaluate(() => window.__pivotick.graph!.getMutableEdges().map((edge) => edge.getStyle()))
        expect(styles.every((style) => Object.keys(style).length === 0)).toBe(true)
    })

    test('a pair pulled together leaves room for its widest label', async ({ page }) => {
        const rest = await page.evaluate(() => {
            const simulation = window.__pivotick.graph!.simulation as unknown as {
                getActiveEdges(): Array<{ source: { id: string }, __clusterAnchorDistance?: number }>
            }
            return simulation.getActiveEdges().find((link) => link.source.id === 'p2a')?.__clusterAnchorDistance
        })
        // `related-to`, at the ten units a character a lone edge's label is given.
        expect(rest).toBeGreaterThanOrEqual(100)
    })
})

test.describe('more parallel edges than can be told apart', () => {
    const rows = (page: Page) => page.locator('.pvt-edge-member')

    test.beforeEach(async ({ page }) => {
        await gotoHarness(page)
        await loadFixture(page, 'parallelEdges', { ...DIRECTED, UI: { mode: 'full', sidebar: { collapsed: false } } })
    })

    test('they share one solid line labelled with how many there are', async ({ page }) => {
        expect(await linesBetween(page, 'p6a', 'p6b')).toEqual([
            { id: 'bundle-p6a-p6b', shape: 'straight', label: '×6', dotted: false, synthetic: false },
        ])
    })

    test('the count follows the edges, and four are drawn one by one again', async ({ page }) => {
        await removeEdge(page, 'p6a-p6b-0')
        expect((await linesBetween(page, 'p6a', 'p6b')).map((line) => line.label)).toEqual(['×5'])

        await removeEdge(page, 'p6a-p6b-1')
        expect((await linesBetween(page, 'p6a', 'p6b')).map((line) => line.label))
            .toEqual(['drops', 'contacts', 'resolves-to', 'uses'])
    })

    test('the sidebar lists them, and a row selects its edge', async ({ page }) => {
        await clickLine(page, 'bundle-p6a-p6b')
        await expect(page.locator('.pvt-mainheader-nodeinfo-subtitle')).toHaveText('Stands for 6 edges')
        await expect(rows(page)).toHaveText(['related-to', 'acquires', 'drops', 'contacts', 'resolves-to', 'uses'])

        await rows(page).nth(2).click()
        expect(await selectedEdgeId(page)).toBe('p6a-p6b-2')
        // The line it is in stays lit for it.
        await expect(page.locator('.pvt-edge-group.selected')).toHaveCount(1)
        await expect(rows(page)).toHaveCount(0)
    })

    test('an edge is deleted from its row, not from the line', async ({ page }) => {
        await clickLine(page, 'bundle-p6a-p6b')
        const menu = page.locator('.pvt-contextmenu.shown')

        // The line is none of its edges, so it has nothing to edit or delete.
        await page.evaluate(() => {
            const line = window.__pivotick.graph!.getDrawnEdges().find((edge) => edge.isBundle)!
            line.getGraphElement()!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
        })
        await expect(menu).toHaveCount(0)

        await rows(page).nth(0).click({ button: 'right' })
        await menu.getByText('Delete').click()
        await expect.poll(async () => (await linesBetween(page, 'p6a', 'p6b')).map((line) => line.label)).toEqual(['×5'])
    })
})

test.describe('parallel edges of different kinds', () => {
    test('each keeps its kind\'s style, and hiding one kind straightens the other', async ({ page }) => {
        await gotoHarness(page)
        await harness(page, 'loadWithEdgeLayers', 'edgeLayers', { legend: true })
        await page.evaluate(() => {
            window.__pivotick.graph!.addEdge({ id: 'second', from: 'hub', to: 'a', data: { kind: 'tag', label: 'second' } })
        })
        const strokes = () => page.evaluate(() => window.__pivotick.graph!.getDrawnEdges()
            .filter((edge) => edge.from.id === 'hub' && edge.to.id === 'a')
            .map((edge) => [edge.id, getComputedStyle(edge.getGraphElement()!.querySelector('path')!).stroke]))

        expect(await strokes()).toEqual([
            ['hub-a', 'rgb(66, 139, 202)'],
            ['second', 'rgb(133, 203, 51)'],
        ])
        expect((await linesBetween(page, 'hub', 'a')).map((line) => line.dotted)).toEqual([false, false])

        await page.locator('.pvt-legend-entry[data-id="tag"]').click()
        expect((await linesBetween(page, 'hub', 'a')).map(({ id, shape }) => [id, shape])).toEqual([['hub-a', 'straight']])
        await page.locator('.pvt-legend-entry[data-id="tag"]').click()
        expect((await linesBetween(page, 'hub', 'a')).map((line) => line.shape)).toEqual(['left', 'right'])
    })
})

test.describe('the legend\'s key for a dotted line', () => {
    const key = (page: Page) => page.locator('.pvt-legend-folded')
    const legend = (scope: 'node' | 'edge') => ({
        render: { enableNodeExpansion: true },
        UI: { mode: 'full', legend: { key: 'label', scope } },
    })

    test.beforeEach(async ({ page }) => {
        await gotoHarness(page)
    })

    test('shows while an edge is folded into a closed cluster, and goes when none is', async ({ page }) => {
        await loadFixture(page, 'nestedClusters', legend('edge'))
        await expect(key(page)).toHaveText('Edges inside a closed node')
        await expect(key(page).locator('line')).toHaveAttribute('stroke-dasharray', '2 2')
        expect((await linesBetween(page, 'A', 'X')).map((line) => line.dotted)).toEqual([true])

        await harness(page, 'expand', ['A', 'B', 'C'])
        await harness(page, 'expand', ['P', 'p1'])
        await expect(key(page)).toHaveCount(0)

        await harness(page, 'collapse', 'A')
        await expect(key(page)).toHaveCount(1)
    })

    test('goes with the last folded edge switched off, and comes back with it', async ({ page }) => {
        await loadFixture(page, 'nestedClusters', legend('edge'))
        await expect(key(page)).toHaveCount(1)
        const setLayers = (value?: string[]) => page.evaluate((value) => {
            const engine = window.__pivotick.graph!.queryEngine
            if (value) engine.setEdgeFilter('label', { value, matchMode: 'exact' })
            else engine.removeEdgeFilter('label')
        }, value)

        await setLayers([])
        await expect(key(page)).toHaveCount(0)
        await setLayers()
        await expect(key(page)).toHaveCount(1)
    })

    test('shows for edges into a group, which still share one line', async ({ page }) => {
        await harness(page, 'loadSimplify', {
            UI: { mode: 'full', legend: { key: 'kind', scope: 'edge' }, simplify: { rules: [{ kind: 'neighbours' }] } },
        })
        const ipLines = await page.evaluate(() => {
            const graph = window.__pivotick.graph!
            const group = graph.simplify.getGroups().find((each) => each.members.some((member) => member.id === 'ip-0'))!
            return graph.getDrawnEdges().filter((edge) => edge.to.id === group.id).map((edge) => ({
                from: edge.from.id,
                edges: edge.representedEdges?.length,
                dotted: getComputedStyle(edge.getGraphElement()!.querySelector('path')!).strokeDasharray !== 'none',
            }))
        })
        expect(ipLines).toEqual([
            { from: 'ev-a', edges: 6, dotted: true },
            { from: 'ev-b', edges: 6, dotted: true },
        ])
        await expect(key(page)).toHaveCount(1)
    })

    test('stays away from a legend of nodes, and from parallel edges', async ({ page }) => {
        await loadFixture(page, 'nestedClusters', legend('node'))
        await expect(page.locator('.pvt-legend-entry').first()).toBeVisible()
        await expect(key(page)).toHaveCount(0)

        await loadFixture(page, 'parallelEdges', legend('edge'))
        await expect(page.locator('.pvt-legend-entry').first()).toBeVisible()
        await expect(key(page)).toHaveCount(0)
    })
})

test.describe('parallel edges without ids', () => {
    /** Boot a graph of `a` and `b` from raw edges, and report the ids they landed under. */
    const idsOf = (page: Page, edges: Array<{ id?: string }>): Promise<string[]> => page.evaluate((edges) => {
        const host = document.createElement('div')
        host.style.cssText = 'width: 400px; height: 300px'
        document.body.append(host)
        const Pivotick = window.__pivotick.graph!.constructor as new (...args: unknown[]) => NonNullable<typeof window.__pivotick.graph>
        const graph = new Pivotick(host, {
            nodes: [{ id: 'a' }, { id: 'b' }],
            edges: edges.map((edge) => ({ ...edge, from: 'a', to: 'b' })),
        }, { simulation: { enabled: false, useWorker: false } })
        const ids = graph.getEdges().map((edge) => edge.id)
        graph.destroy()
        host.remove()
        return ids
    }, edges)

    const warningsOf = (page: Page): string[] => {
        const warnings: string[] = []
        page.on('console', (message: ConsoleMessage) => {
            if (message.type() === 'warning') warnings.push(message.text())
        })
        return warnings
    }

    test.beforeEach(async ({ page }) => {
        await gotoHarness(page)
        await loadFixture(page, 'parallelEdges', DIRECTED)
    })

    test('loading keeps every one of them, and says which were renamed', async ({ page }) => {
        const warnings = warningsOf(page)
        expect(await idsOf(page, [{}, {}, {}])).toEqual(['a-b', 'a-b-2', 'a-b-3'])
        expect(warnings.filter((text) => text.includes('\'a-b-2\', \'a-b-3\''))).toHaveLength(1)
    })

    test('an id given outright is never taken by a default one', async ({ page }) => {
        expect(await idsOf(page, [{}, { id: 'a-b' }, { id: 'a-b-2' }])).toEqual(['a-b-3', 'a-b', 'a-b-2'])
    })

    test('`addEdge` does the same, and still refuses a taken id it was given', async ({ page }) => {
        const warnings = warningsOf(page)
        const added = await page.evaluate(() => {
            const graph = window.__pivotick.graph!
            const first = graph.addEdge({ from: 'oa', to: 'va' }).id
            const second = graph.addEdge({ from: 'oa', to: 'va' }).id
            let refused = ''
            try {
                graph.addEdge({ id: 'oa-va', from: 'oa', to: 'va' })
            } catch (error) {
                refused = (error as Error).message
            }
            return { first, second, refused }
        })
        expect(added).toEqual({ first: 'oa-va', second: 'oa-va-2', refused: 'Edge with id oa-va already exists.' })
        expect(warnings.filter((text) => text.includes('\'oa-va-2\''))).toHaveLength(1)
    })

    test('a pivot asserting an edge that is there vouches for it, and undo and redo keep one', async ({ page }) => {
        const result = await page.evaluate(async () => {
            const graph = window.__pivotick.graph!
            const between = () => graph.getEdges().filter((edge) => edge.from.id === 'oa' && edge.to.id === 'va').map((edge) => edge.id)
            for (const id of ['one', 'two']) {
                graph.pivots.register({
                    id, label: id, origin: 'none', autoIngest: true,
                    fetch: async () => ({ nodes: [], edges: [{ from: 'oa', to: 'va' }] }),
                })
            }
            await graph.pivots.run('one')
            await graph.pivots.run('two')
            const after = between()
            const sources = graph.getMutableEdge('oa-va')!.getSources()
            graph.history.undo()
            graph.history.undo()
            const undone = between()
            graph.history.redo()
            graph.history.redo()
            return { after, sources, undone, redone: between() }
        })
        expect(result).toEqual({ after: ['oa-va'], sources: ['one', 'two'], undone: [], redone: ['oa-va'] })
    })
})
