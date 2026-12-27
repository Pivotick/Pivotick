---
title: "Graph algorithms"
category: J
order: 3
aside: false
pageClass: gallery-wide
---

# Graph algorithms

Compare overlapping maximal cliques with connected components, then find a shortest path. Try going from A to J to see what happens across components.

<script setup>
import { ref, shallowRef, computed, watchEffect } from 'vue'
import { data, options, analyze, highlight } from './options.js'

const graph = shallowRef(null)
const analysis = computed(() => graph.value && analyze(graph.value))
const mode = ref('cliques')
const index = ref(0)
const from = ref('A')
const to = ref('G')
const groups = computed(() => mode.value === 'components' ? analysis.value?.components : analysis.value?.cliques)
const result = computed(() => {
    if (!analysis.value || !mode.value) return null
    if (mode.value === 'path') return analysis.value.path(from.value, to.value)
    return groups.value[index.value]
})

function choose(next) {
    index.value = 0
    mode.value = next
}

watchEffect(() => {
    if (graph.value) highlight(graph.value, result.value)
})
</script>

<div class="algorithm-demo">
    <div class="algorithm-row">
        <button :aria-pressed="mode === 'cliques'" @click="choose('cliques')">Maximal cliques</button>
        <button :aria-pressed="mode === 'components'" @click="choose('components')">Connected components</button>
        <button :aria-pressed="mode === 'path'" @click="choose('path')">Shortest path</button>
        <button @click="choose(null)">Clear</button>
    </div>
    <div class="algorithm-row" v-if="mode === 'path'">
        <label for="path-from">From</label>
        <select id="path-from" v-model="from">
            <option v-for="node in data.nodes" :key="node.id">{{ node.id }}</option>
        </select>
        <label for="path-to">To</label>
        <select id="path-to" v-model="to">
            <option v-for="node in data.nodes" :key="node.id">{{ node.id }}</option>
        </select>
        <output aria-live="polite">
            <bdi v-if="result" dir="ltr">{{ result.join(' → ') }}</bdi>
            <span v-else-if="analysis">No path between these nodes.</span>
        </output>
    </div>
    <div v-else class="algorithm-row">
        <button v-for="(ids, i) in (mode ? groups : [])" :key="ids.join()" :aria-pressed="i === index" @click="index = i" dir="ltr">{{ ids.join(' · ') }}</button>
    </div>
    <Pivotick
        :data="data"
        :options="options"
        :onLoadedCallback="g => graph = g"
        :onUnmountedCallback="() => graph = null"
        useInlineStyle="height: clamp(180px, 36vw, 330px)"
    ></Pivotick>
</div>

A maximal clique is a group where every pair is linked and no other node can join. A component only requires a path between each pair. The shortest path uses the fewest edges.

<style>
.algorithm-demo {
    margin: 20px 0;
    border: 1px solid var(--vp-c-divider);
    border-radius: 12px;
    overflow: hidden;
}
.algorithm-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding: 12px;
    background: var(--vp-c-bg-soft);
    font-size: 14px;
}
.algorithm-row + .algorithm-row { padding-top: 0; min-height: 46px; }
.algorithm-row button, .algorithm-row select {
    border: 1px solid var(--vp-c-divider);
    border-radius: 7px;
    padding: 4px 10px;
    color: var(--vp-c-text-1);
    background: var(--vp-c-bg);
    cursor: pointer;
}
.algorithm-row select { appearance: auto; }
.algorithm-row button:hover { border-color: var(--vp-c-brand-1); }
.algorithm-row button[aria-pressed=true] { background: #086b71; color: white; }
.algorithm-row output { font-weight: 600; margin-inline-start: 4px; }
/* Keep the other endpoints legible while the graph dims their circles. */
.algorithm-demo .pvt-emphasis-active .nodes .pvt-node:not(.pvt-node-emphasised) .pvt-node-label-group {
    opacity: 1;
}
.algorithm-demo .pvt-emphasis-active .pvt-node:not(.pvt-node-emphasised) .pvt-node-label {
    fill: var(--vp-c-text-1);
}
</style>

::: code-group
<<< ./options.js#analysis [Algorithms]
<<< ./options.js#highlight [Highlight]
<<< ./options.js#data [Data]
:::
