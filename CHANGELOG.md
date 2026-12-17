# Changelog

## Unreleased

- **`exportName` names the files saved from a graph**: the Export button, `graph.exporter.download()`
  and the table's CSV and JSON, which were all named after the random app id. A string, or a
  function called at each download. See [Naming the files](https://pivotick.github.io/Pivotick/ui#export-name).
- **File names are cleaned**, a `filename` given to `graph.exporter.download()` included:
  characters a file name cannot hold become `-`, and a long name is cut to 120 characters.

## 3.1.0 — 2026-12-17

The graph can be exported as a PNG, JPEG or SVG that looks like the canvas, several edges
between the same two nodes are each drawn with their own line and label, and the sidebar's
neighbour graph groups the neighbours of a busy node by how they connect. Nothing is removed,
but two of these change what an existing graph shows: parallel edges no longer fold into one
dotted line, and a node with more than 12 neighbours gets groups in the sidebar, which
`neighborsPanel.graph.simplify: false` turns off.

### Exporting the graph as an image

- **An Export button beside undo and redo**, off unless `UI.export.enabled: true`, downloads
  a PNG of the whole graph. Its arrow lists PNG, JPEG, SVG and Copy image, each with the whole
  graph or the visible area, and a No background switch for all of them. The menu exports at
  twice the screen size.
- **A top-bar action's menu rows may have one level of `submenu`**, drawn beside the row
  as the context menu draws it. A row that returns a promise disables its pill until it
  settles, as the pill's own `onclick` does.
- **`graph.exporter`** does the same from code: `download(options)`, `toBlob(options)`,
  `toSvg(options)` and `copyToClipboard(options)`, with `format`, `area`, `scale`, `padding`,
  `background`, `quality` and `filename`. See [Exporting an image](https://pivotick.github.io/Pivotick/ui#export).
- **The file looks like the canvas.** It is built from what the renderer drew, so the theme,
  a page stylesheet's rules, labels, badges, clusters, notes and HTML cards all carry over;
  styles are written into the file and pictures and icon fonts embedded, so an SVG needs
  nothing from the page. The grid and the editing chrome are left out.
- **The whole graph is exported as a fit shows it**, whatever the zoom, and the view comes
  back after. A visible-area export holds only what the canvas shows.
- **A large export says so.** Copying a large graph's styles holds the page for a moment, so
  above a couple of thousand drawn elements the busy cue goes up first, over a veil that keeps
  clicks and drags off the canvas until the file is made. `UI.busyIndicator: false` turns it off.

### Parallel edges

- **Several edges between the same two nodes are drawn one by one.** They used to fold into one
  dotted line with no label. Each now has a curve of its own, its label on the middle of it,
  its kind's style, and can be selected, edited and deleted on its own. The curves spread
  further when the edges run up or down, so the labels stay apart. Loops on one node nest.
- **Past four going one way, they share one solid line** labelled with how many there are,
  such as `×6`.
- **The sidebar lists the edges behind a line drawn for several**, a closed cluster's included.
  A row selects its edge, and right-clicking it opens the edge's menu. The line itself no
  longer offers Edit and Delete, which did nothing there, or shows an id no edge has.
- **The legend explains a dotted line.** While an edge is folded into a closed cluster or group,
  the first `scope: 'edge'` section shows a dotted sample, "Edges inside a closed node".
- **Edges without an id are no longer lost.** A second edge between two nodes took the same
  default `from-to` id and replaced the first on load, and made `addEdge()` throw. It is now
  named `from-to-2`, `from-to-3` and so on, with a console warning. A pivot asserting an edge
  that is already there still vouches for it rather than adding another.
- **An edge curves away from one coming back only while both are drawn**, folded lines
  included, and straightens when the other goes. Drawing an edge no longer writes a
  `curveStyle` into its style.
- **Two nodes joined by several labelled edges rest far enough apart for the longest label**,
  as two joined by one already did.

### Grouped neighbours in the sidebar

- **The neighbours panel's graph groups neighbours that connect the same way.** Past 12
  neighbours, the ones of one type joined to the selected node by edges with the same direction
  and label become one group named after that connection, such as `6 × ip · ← resolves-to`.
  Neighbours linked to each other stay dots, at most 50 of them, ranked by those links; the rest
  are grouped by type. Clicking a group selects its members on the main graph, hovering it
  highlights them there, and the groups follow `UI.simplify.typeOf`, `typeLabel` and `colorOf`.
  This replaces the first 50 neighbours and one "N more" node, which
  `neighborsPanel.graph.simplify: false` brings back.
- **A custom Simplify rule can name its groups.** `title(key, group)` sets the name shown in
  place of the type breakdown on the canvas, in the tooltip and in the sidebar; `undefined`, or
  a title that throws, keeps the breakdown.

### Fixes

- **A select's picker acts on the options it shows.** Typing in a single select filtered the
  list on screen while the arrow keys and Enter still walked the whole one, so Enter could take
  an option that was not showing, or submit a prompt with the preselected value. Typing now
  opens the list with the first match highlighted; Enter takes the highlighted row and leaves
  the prompt open, and Escape closes the list without cancelling the prompt. Clearing a single
  select (its × or Backspace) leaves it empty instead of falling back to its first option.
- **Select Neighbors selects a node linked both ways once.** A neighbour with an edge in each
  direction was selected twice, so the selection counted one node too many. `selectElements`
  and the other ways to select several nodes now drop repeats too.

## 3.0.1 — 2026-12-04

The interface is now bundled in Dutch, Japanese, Arabic and Spanish, and the published types
resolve for projects using `node16` or `nodenext` module resolution. The rest is fixes: the
menu's *Connect to…* follows the connect gesture's rules, `removeNode` takes a container's
children, pinned graphs and pan/zoom redraw far less, and tooltips, HTML cards and Firefox
label backgrounds land where they belong.

### Four more languages

- **Dutch (`nl`), Japanese (`ja`), Arabic (`ar`) and Spanish (`es`) are bundled**, complete,
  beside Chinese, French, German and Portuguese: selected by `i18n.locale`, exported as
  `messagesNl`, `messagesJa`, `messagesAr` and `messagesEs` and in `bundledMessages`, and
  shipped as PO catalogues in `locales/`. Arabic is translated text only; the layout stays left
  to right. The documentation site is offered in the same four languages.

### A hook's own dialog

- **`ctx.prompting(promise)` pauses the busy cue while a dialog of the host's own is open.**
  Every hook context awaited under the cue carries it (edge and node create, delete, the edit
  commits, ingest): the spinner and the progress cursor stay off while `promise` is pending,
  as they do for the context's own prompts, and come back after their delay once it settles.

### Fixes

- **The node menu's *Connect to…* goes through the same steps as a connect gesture.** It
  asks `isValidConnection` (a refused target is listed greyed out, the source is not listed),
  then `onBeforeEdgeCreate` with `ctx.origin: 'menu'` or the static label prompt, skips a
  duplicate as the gestures do, and records the edge in the history, so it undoes. It used to
  add a bare edge with none of that.
- **`graph.removeNode` takes a container's children with it.** They are registered under their
  own ids, and used to stay behind after the container left, so the next container bringing
  the same children lost every one of them (an object re-added to the canvas showed none of
  its attributes). The children and every edge touching them now go in the same change batch.
- **Destroying a graph right after an animated zoom no longer throws.** A zoom transition asked
  for in the same frame as `graph.destroy()` started on the next one and read the size of the
  detached SVG: an uncaught "Could not resolve relative length" in a host that switches
  graphs. `destroy()` now cancels it.
- **Escape leaves connect mode in every UI mode.** It only worked where the tool panel is
  drawn (`full`, `light`); in `viewer` or under a host's own chrome an armed connection, or a
  pending `onBeforeEdgeCreate` decision, could only be left with a right-click.
- **A run with nothing to move ends at its first frame.** When every node is pinned (`fx` and
  `fy`), the simulation no longer cools down for about 45 frames, redrawing the whole graph
  each time: the opening run of a saved layout, a reheat and a data change over a pinned graph
  now cost one frame, so `ready` comes about 0.75 s sooner. A host ending that run itself (with
  `simulation.reheat(0)`) can stop.
- **Panning and zooming no longer force a layout every frame.** The canvas size is kept from a
  `ResizeObserver` instead of read after each zoom, by the renderer and by the minimap, and the
  labels a zoom carries across `render.minLabelFontSize` are drawn first and measured together,
  one layout for all of them instead of one each. On a pinned 100-node map with its node labels
  the gate-crossing frame drops from about 60 ms to under 20 ms, and no frame of a hard pan and
  zoom passes 50 ms. `renderer.getVisibleBounds()` is now part of the renderer contract.
- **The published types resolve under `node16` and `nodenext` module resolution** (#41). Those
  read `dist/types` as ES modules, where a relative import needs its extension; none had one,
  so every export of `pivotick` was `any`, silently unless `skipLibCheck` was off. Each relative
  import now ends in `.js` or `/index.js`, and the declarations no longer import stylesheets
  the package does not ship, which TypeScript 7 reports by default. `npm run build` now checks
  the types as a `nodenext`, `node16` and bundler consumer would.
- **An HTML card drawn over a shape is what edges and collision use.** For a node added once the
  graph was on screen, the shape behind a `style.html` card measured itself in the same frame
  as the card and overwrote its size, so edges stopped inside the card and neighbours were
  spaced for the shape.
- **Tooltips open beside their node on a scrolled page** (#42). A tooltip is placed on the page
  but was given the node's position in the window, so on a page scrolled down it opened away
  from its node, a pinned tooltip's connector missed the node, and the tooltip could not be
  dragged to the bottom of the graph.
- **Floated label backgrounds sit behind their text in Firefox while the graph loads** (#40).
  Firefox measures no text inside a `display: none` element, which is how the graph was hidden
  during its first layout, so a label's background was drawn as a small box at the node's
  centre until the next redraw. The loading graph is now hidden with `visibility: hidden`.
- **The stylesheet no longer contains an invalid `var()`.** The default dropdown item passed a
  colour where a custom property name belongs; browsers ignored the declaration, but Vite 8's
  CSS minifier rejects it in a host that bundles `pivotick.css`.

## 3.0.0 — 2026-10-16

Simplify folds the repetition out of a large graph without touching its data, and the
interface now speaks the host's language, with Chinese, French, German and Portuguese bundled.
Nodes pick their drawing from the zoom, edges into clusters are drawn at any depth, and a
structured layout gives a small graph the same picture every time. It is a major release because
the package is on npm and a `^2` range would otherwise pick up the changed defaults and removed
APIs listed under Breaking, each with a row in the migration table.

### Simplify: fold nodes that play the same role

Many graphs are mostly repetition: two events sharing forty IPs, a hub with dozens of leaves
that link nowhere else. Simplify folds such nodes into one group drawn in their place, without
touching the data.

- **`UI.simplify.rules` lists the rules, in the order they run.** The built-in neighbour rule
  (`{ kind: 'neighbours', minSize: 5 }`) folds nodes of one type linked to exactly the same
  nodes, the same way round; the leaves of a hub are the simplest case. A node with a note
  attached, a node linked to nothing and an expanded cluster are never folded. The type is
  `render.nodeTypeAccessor`, or a rule's own `typeOf`.
- **The chain rule** (`{ kind: 'chains' }`) folds chains that hang off one node: an event whose
  thirty files each hold their own hash becomes one group of files linked to one group of
  hashes. Nodes leading chains of the same shape fold together, and each level of their chains
  folds under them.
- **Few links and the core** (`{ kind: 'degree', minDegree: 2 }`, `{ kind: 'kcore', k: 2 }`) fold
  nodes with too few links, or everything outside the k-core, into the nodes they hang from, so
  the count stays on the canvas. Their groups may mix types and hold a single node.
  `graph.simplify.setRuleSetting(id, n)` sets any rule's stepper value.
- **Communities** (`{ kind: 'communities', level: 4 }`) folds whole neighbourhoods, found with
  the Leiden algorithm, at a level from fine (1) to coarse (7), a slider in the Simplify mode.
  It runs in the compute worker, the one the layout uses, and on the page where no worker can
  start; meanwhile the previous groups stay. Offered only when declared.
- **Search finds folded nodes.** A match inside a group names it in its result row, and
  picking it opens the group and selects the node. *Show all on the canvas* (Shift+Enter)
  lights every match and fades the rest; a group holding matches draws their share as an arc
  over its ring. `graph.simplify.setMatches(nodes, query)` marks an app's own matches.
- **Ingest in a group**, in the pivot Review pane, lands the selected rows folded, one group
  per type, off the origin. The Pivot landings rule (`{ kind: 'landings' }`) holds what that
  ingest added, whatever the members link to later; undo dissolves it.
  `graph.simplify.groupLanding(runId)` does the same from code.
- **`pivotIngestGrouped: true` lands every pivot result grouped**: one-click runs, `autoIngest`
  pivots and Review's *Ingest selected* and *Ingest all*. Review's second button then reads
  *Ingest loose*. `graph.pivots.ingest(pivotId, trigger, { group })` picks either way for one
  ingest.
- **Group a selection by hand.** The sidebar's bulk bar (its *Group* / *Ungroup* no longer
  "coming soon") and the node menu fold the selected nodes into one group under a title you
  type. A hand-made group wins over the rule groups, keeps its members whatever they link to,
  and is renamed or ungrouped from its panel or menu. Group, rename and ungroup are undo steps
  (a new `group` history kind). `graph.simplify.groupNodes(nodes, title)`, `renameGroup`,
  `ungroup`, and `getManualGroups()` / `setManualGroups()` to save and restore them.
- **A rule of your own is a `partition(view)`** returning a key per node: nodes sharing a key
  become one group. Each rule sees the groups the rules above it made as ordinary nodes. A rule
  that throws is switched off and the others still run.
- **Groups are view state.** `getNodes()`, `getEdges()`, the history and exports see the real
  nodes; the table reads a folded node as `grouped`. Groups follow the node filters, keep their
  id while they keep most of their members, and a node landing with the same neighbours joins
  the existing group. Edges reroute to the group as they do to a closed cluster.
- **The Simplify rail mode** switches each rule, sets its smallest group and says what it
  folded; the rail button counts the groups. `full` mode offers it with the built-in rules off,
  the other modes only when rules are declared, and `UI.simplify.enabled: false` removes it.
- **A group is drawn as a node**: a disc in its type's colour inside a ring, the count on the
  disc once there is room, `12 × ip` below. `render.groupStyle(group)` returns a `NodeStyle` to
  layer over it, so tiers, `html` and badges work on groups; `UI.simplify.typeLabel` names the
  types ("12 IPs").
- **`graph.simplify`** holds the rules and groups at runtime: `setRules`, `setRuleEnabled`,
  `getGroups`, `groupOf`, `open` / `close` and `pullOut` / `putBack`.
- **Opening a group** (double-click, Enter, the sidebar or the menu) puts its members back on the
  canvas inside a wash in the group's colour, with a chip that folds them back; a light pull
  keeps them together. A group larger than `UI.simplify.openConfirmAbove` (100) asks first.
  `render.groupOutline(group)` sets what the chip says.
- **A group acts for its members.** Selecting one lights the nodes it links to; the sidebar lists
  the members in a sortable grid, each with *Pull out*, next to *Open*, *Select members*,
  *Pivot* and *Delete*. The context menu offers the same, and bulk Hide, Delete and Pivot on a
  selection holding groups act on their members. Edit and connect-to are not offered on a group.
  `tooltip.renderGroupExtra(group)` adds to a group's tooltip, and the table gains a `Group`
  column while any group exists.
- **An open group's chip handles the group.** Dragging it moves the members together, its ×
  folds them back, and it names the rule that made the group. Opening a group spreads members
  that would overlap, reheats the layout gently and honours `fitViewOnExpandCollapse`.
- **View in table** lists a group's members in the data dock, where the column filters narrow
  them.
- **A group's line keeps the label and style its edges share**, and hovering a legend entry
  lights the groups holding its nodes, with their share arced on the ring.
- The tree layout gives a group one slot on its members' level.
- **`UI.simplify.typeOf`** sets the type every rule groups by and every group counts its
  parts by, in place of `render.nodeTypeAccessor`. A rule's own `typeOf` still wins.
- **`UI.simplify.colorOf`** sets the colour a node stands for in a group (disc, ring, open
  wash, tooltip chips), for hosts that draw their nodes with no `color`.
- **`render.groupStyle(group, base)`** also receives the default style, so a host can add a
  tier with `tiers: [...(base.tiers ?? []), mine]` and keep the count on the disc.
- **A landing group names its pivot**: `GroupInfo.landing` is `{ runId, pivotId, pivotLabel }`
  on a group made by the Pivot landings rule.

### Translating the UI

- The documentation site now offers English (default), Simplified Chinese, French,
  German and Portuguese. Guides, gallery descriptions and the generated API reference
  share a language selector, stable section anchors and localized navigation and search.
  Editable prose catalogues generate the translated pages during the documentation build.
- **Complete bundled translations** for Simplified Chinese (`zh`), French (`fr`), German
  (`de`) and Portuguese (`pt`), selected by `i18n.locale`. Regional tags share the language
  catalogue and keep their own formatting. Explicit messages and translation hooks still win.
- **Gettext PO catalogues** and an English POT template ship in `locales/`, with extraction,
  compilation and validation commands. The build checks all 758 messages in every language
  for completeness, current source text, plural forms and preserved placeholders.
- **`GraphOptions.i18n`** puts the text the library writes itself in the host's language:
  753 messages covering the rail, menus, sidebar, table, pivot panel, history, toasts,
  `title` tooltips and `aria-label`s. `messages` replaces text by key, and
  `translate(key, params, fallback)` bridges an existing translation library; English fills
  every gap. Per-feature options such as `UI.emptyState.render` still win. See
  [Translating the UI](./docs/i18n.md).
- Keys are dotted ids typed from the English catalogue, which is exported as `messagesEn`
  (`Pivotick.messagesEn` in the browser builds) to start a translation from. A message is text
  with `{name}` placeholders, an object of CLDR plural forms chosen with `Intl.PluralRules`, or
  a function. New types: `I18nOptions`, `Messages`, `MessageKey`, `MessageValue`,
  `MessageParams`, `PluralForms`.
- **`locale`** also picks how counts are written, how lists are joined and how the table, the
  neighbours list and the triage pane sort. When declared it is set as `lang` on the graph's
  root and on the parts mounted outside it.
- `graph.i18n` and a plugin's `ctx.i18n` expose `t`, `formatNumber`, `formatList`, `compare`
  and `collator`. Each graph has its own language; cluster subgraphs and the neighbours graph
  share their parent's. The language is fixed when the graph is built.

Changes an English interface shows too:

- **Plurals are right.** "1 result", "0 connections", "1 node hidden", "1 new candidate is
  ready", and no more "1 nodes" in counts.
- **Counts are written with `Intl.NumberFormat`**, so "1,234" in English everywhere, where some
  counters printed "1234" and others the browser's own format.
- `HistoryEntry.act` (`'hide' | 'show' | 'group' | 'ungroup' | 'rename'`) and
  `SimplifyRuleSetting.id` (`'minSize' | 'threshold' | 'level'`) say what an entry or a setting
  is without reading its label.
- `Flyout.headerRow`, `sectionLabel` and `toggleRow` treat their label and description as
  text: markup passed to them now shows as written. Rail and tool-panel labels are set as text
  too.
- The default `nodeHeaderMap.title(node)` returns `''` for a node with no label; the header
  still reads "Could not resolve title", now in the graph's language.
- `tableColumns` keeps English labels; a built-in column still carrying its default is shown
  in the graph's language, and a label the host wrote is kept.
- **The mode rail widens for a word too long for its 54px**, such as "Vereinfachen" or
  "Sélectionner", and the tool panel, flyouts, legend and minimap beside it move over. Each
  button is sized for every label it can show, so arming a tool never resizes the rail. A
  context-menu label keeps a gap before its shortcut chip, widening the menu if it must.

### Detail that follows the zoom

A node can carry several drawings and let the view choose between them: a dot on an overview, a
chip once there is room, a card up close. The box it reserves in the layout does not change with
the drawing, so nothing moves when one gives way to the next.

- **`NodeStyle.tiers` picks a drawing from how large the node currently renders.** Each tier
  declares the `width` and `height` it is designed to fill, plus an optional `minRenderedSize`;
  the richest one that fits wins, and the style you already have is the floor when none does, so
  a graph declaring no tiers is unaffected. The decision is on rendered pixels
  (`footprint × zoom`) rather than the zoom scale, because a scale multiplies coordinates the
  layout invented and the same value means a different apparent size on the next dataset. A tier
  that has engaged holds until the rendered size falls to 85% of its threshold, so a canvas
  parked on a threshold does not flicker.
- **`NodeStyle.layoutSize` separates the footprint from the drawing.** It defaults to half the
  widest declared tier, so tiers buy the right spacing without a second number, and it is the
  only size the simulation ever sees. Declared rather than measured, because the layout needs it
  before the first tick and a card only reports its size once it has been drawn.
- **`NodeStyle.focusTier` is the drawing for the node under the pointer**, or selected on its
  own, whatever the zoom. It is counter-scaled against the zoom, so a 280x150 card measures
  280x150 pixels however far out the graph is, and it never touches the node's geometry: edges
  keep landing on the tier underneath and hovering moves nothing.
  `render.focusTierTrigger` says when it fires (`'both'`, `'hover'`, `'selection'` or `'off'`).
  Tooltips are independent and still fire.
- **A node cross-fades from one drawing to the next.** The outgoing drawing waits out the fade
  on a layer of its own while the two pass through each other, so a node is never absent
  mid-swap. `render.detailTransition` is the length in milliseconds, `160` by default and `0` for
  a single-frame replacement. `prefers-reduced-motion` turns it off whatever the option says.
- **A tier can take a channel away, not only override it.** Set one to `null` in a tier and it
  is cleared, which `undefined` cannot express: it means "I am not naming this channel", which
  is exactly how the base's value survives. A base `svgIcon` used to outrank the `html` card a
  tier asked for, with nothing in the configuration to say why. Only the tier layer works this
  way; everywhere else in the style chain `null` still falls through, so a style callback
  handing back a null straight out of node data keeps getting the default.
- **`NodeStyle.focusTierYieldsAt`** names the tier from which the focus drawing stops firing,
  for a focus drawing that repeats a zoom tier: hovering no longer paints a second chip over the
  one already on screen.
- **The focus drawing wears the node's badges**, and a legend entry can show a badge in place of
  its dot (`LegendEntry.badge`), for nodes told apart by a badge rather than by their fill.

### Labels the view has made too small to read

- **`render.minLabelFontSize` stops drawing a label below a legible rendered size**, `9` CSS
  pixels by default. A label rides the graph, so a graph large enough to open zoomed out opens
  as text nobody can read, drawn over the graph it is naming. One number covers node labels and
  edge labels alike: the difference between them is already in the font size, since a node's is
  derived from its own size, so a large node keeps its label to a lower zoom than a small one.
  As with tiers the test is on rendered pixels, a label that is showing holds until it falls to
  85% of the threshold, and every label at one size answers together. `0` restores the previous
  behaviour exactly.
- **A hidden label leaves the graph rather than being hidden in place**, which is where the cost
  goes: a label is repositioned on every simulation tick, and that pass costs more than twice
  what the edges themselves do. Measured on 2500 nodes and 4900 edges, a tick's reposition pass
  falls from 23.5ms to 7.0ms.
- **A lone-selected edge shows its label whatever the zoom**, counter-scaled to stay readable
  rather than forced back at the size it was hidden at. An edge has no tooltip and no panel, so
  its label is the only thing that answers for it. A node is left alone: it already answers
  through its tooltip, the sidebar and its `focusTier` drawing.
- **A label fades in and out rather than blinking**, on the same `render.detailTransition` as a
  tier swap: the option covers every drawing the zoom decides. A label on its way out leaves its
  edge or node immediately and rides out the fade on a layer of its own, so the next tick has one
  fewer thing to reposition.

### Node labels

- **`NodeStyle.textMaxWidth`** caps a label at a width in graph units (CSS pixels at zoom 1),
  instead of the room the node gives it. A longer label is shortened with a middle ellipsis.
- **`NodeStyle.textFontSize`** sets a label's font size in place of the one derived from the
  node's size. The label's offset, character budget, on-screen reach and zoom gate all follow it.

### Edges across clusters, at any depth

One rule now decides what the canvas draws for an edge touching a cluster: each end lands on the
node on screen for it, the node itself or the outermost closed cluster hiding it, and edges
landing on the same two nodes share one line. Both ends on one node draw nothing, except an edge
from a cluster into itself, which loops on the closed cluster.

- **An edge from inside a cluster to outside it is drawn.** It used to vanish, open or closed.
- **Edges two or more levels down are drawn.** An open cluster only ever received the edges
  touching its direct children, so an edge on a grandchild was lost below the first level.
- **An edge added while its cluster is closed folds onto it**, as a pivot's edges into a
  container do, instead of waiting until its end is on screen.
- **A real edge and the edges folded onto the same pair share one line**, where they were two
  elements stacked on top of each other.
- **A line standing for one edge looks like that edge, dotted, and clicking it selects the
  edge.** A line for several is plain, and the sidebar says how many edges it stands for.
- **A line inside an open cluster takes the pointer from the cluster's fill** when the pointer
  is within a few pixels of it. Elsewhere the fill still grabs and drags the cluster.
- **Filters reach a closed cluster's children.** A line counts only the edges whose real ends
  pass the filters, so it goes once every edge behind it is filtered out.
- **The table's Edges tab reads `nested`** for an edge drawn to a closed cluster, where it read
  `endpoint`. **The minimap draws the folded lines** too.
- **Stand-ins are drawing only.** `getEdges()`, `getMutableEdges()`, the table and deletes see
  real edges only, and a stand-in no longer counts in a node's degree. `Edge.isSynthetic` is now
  a read-only getter, and the internal `isCrossCluster`, `syntheticSourceNode`,
  `syntheticTerminalNode`, `get/setSubgraphFromNode` and `get/setSubgraphToNode` are gone.

### A structured layout for small graphs

- **`layout: { type: 'structured' }`** places every node itself and pins it, so the same
  graph always gives the same picture. Each connected component is laid out on its own and
  the components are packed to fit the canvas at the largest zoom; three or more leaves of
  one type hanging off the same one or two nodes line up as a row or column beside them; the
  rest is placed so its distances follow the edges, which draws a hub's neighbours round it
  and a chain straight; nodes with no edge go in a tray below (or right of) the rest. Options
  `groupMin`, `direction`, `gap`, `trayPosition` and `labelSides`. Also through
  `simulation.changeLayout('structured')`.
- **Floated labels move to the free side.** Under that layout a label shifted outside its
  node is drawn on the side its edges leave free, as far out as the style put it; a fan's
  labels all face away from the nodes it hangs from. `labelSides: false` keeps them where
  the style says. `graph.simulation.getLabelSide(id)` reports the side.

### Negated filters

- **`FilterFieldConfig.negate`** keeps what a filter would otherwise hide: a list reads *none
  of*, a text field *doesn't contain*, a pattern *doesn't match*, a range *outside*. A node
  with no value for the key is kept, so a filter and its negation split the graph exactly.
  Works on node and edge filters, predicate facets and cluster contents. See
  [Negation](./docs/ui-filter.md#negation).
- The filter panel gives every field except true / false ones an **is / is not** switch on
  its label row. A negated field is drawn red, its picks struck through.
- A legend section that adopts a declared facet follows a negated filter, and keeps it
  negated when clicked.

### Pivots

- **Fetch & ingest** sits beside *Fetch* on a pivot's panel entry and lands the results without
  triage.
- **A narrowing facet can declare a `default`**: the values a `multiselect` starts with ticked.
  While it holds, the facet is left out of the narrowing. Once the partitioning multiselect has a
  pick, the breakdown lists only the picked options.
- **`PivotDefinition.menuChoices(nodes)`** turns the pivot's row in the **Pivot ▸** submenu into
  a submenu of its own, one row per choice, each running the pivot with its own narrowing. A last
  row opens the panel on that pivot. A narrowing pick in the panel now redraws the form at once.
- **A summary can leave its total unknown.** `{ total: null, facets }` draws no count and is not
  judged against `maxCandidates`.
- **`pivotSaveControls: false`** hides the panel's and the Review pane's *Save*;
  `graph.pivots.saveControls` changes it at runtime. `graph.pivots.save()` and the ledger are
  unaffected.

### Saving part of a run

- `graph.pivots.save({ elements })` writes only the named nodes and edges: each run that
  created one is asked once, with the pending children under a named node and the edges
  that would not be left dangling. The rest stays pending, one toast covers the call, and a
  run is marked persisted only once nothing of it is left.

### A save can ask first

- `PivotSaveContext.promptData` opens the library's modal from inside a pivot's `save`,
  titled and submitted with *Save*, and resolves to the values or `null`.
- A save returning `{ cancelled: true }` records nothing, shows no toast, does not count as
  an attempt, and stops a save over several runs. `PivotSaveReport.cancelled` counts it.
- `graph.pivots.save(target, { interactive: true })` marks a save someone clicked for; the
  library's Save buttons and Retry pass it. Without it, `promptData` resolves `null` at once.

### Pivot badges in Pivot mode

- **Pivot rim badges show only while Pivot mode is open**, where they help pick an origin.
  `pivotRimBadgeVisible` changes that: `'always'` brings back the old behaviour, where a badge
  is also a way into the mode, and `'never'` hides them. `graph.pivots.rimBadgeVisible` changes
  it later. `pivotRimBadge` still picks their shape.

### Host actions in the top bar

- **`UI.topBar.actions`** declares pills beside the built-in ones, in their style:
  `placement: 'start'` after Search / Filter / Notes, `'end'` (the default) just before
  the undo-redo group. `text`, `title`, `visible` and `enabled` take a value or a function
  of the graph, read again after every data change and on `graph.UIManager.refreshTopBar()`.
- `onclick(event, ctx)` gets `ctx.promptData`, `ctx.confirm` and `ctx.refresh`. A returned
  promise disables the pill until it settles, then refreshes every action.
- A `menu` makes the pill a split button: the caret opens context-menu rows below it.
- Plugins add one with `ctx.addTopBarAction(action)`, which returns a disposer, and remove
  it with `ctx.removeTopBarAction(id)`.

### Notes from the host

- **`graph.addNote(options)`** takes plain `NoteOptions`, the shape of `data.notes`, as well as
  a `Note`, and throws if the id is taken. **`note.toJSON()`** returns the note as plain options,
  and **`graph.setNotes(notes)`** replaces the set, updating notes it keeps in place by id.
- `Note` is exported (`Pivotick.Note` in the browser builds).

### Acting on a selection

- **A right-click on a node of a multi-selection acts on the whole selection.** The new
  `contextMenu.menuSelection` section is headed with the count and offers Pin, Unpin, Hide,
  Pivot, Select Neighbors, Group, Ungroup, Pull out, Put back and Delete, each for every
  selected node. A node outside the selection still opens its own menu, and the selection
  stays as it is. A `visible` predicate now receives the selected nodes as a `Node[]` there.
- **Table rows have the context menu** their element has on the canvas, so a member of a
  closed group can be pulled out from its row. `graph.simplify.pullOut()` and `putBack()`
  take a list.
- **Del hides the selected nodes**, as one undo step.

### Context menus

- The node, selection and group menus now read in one order: **Pivot ▸** first, then the
  group entries, then the rest with the app's own entries, and the delete last. An app's
  `menuNode` / `menuSelection` entries now sit above **Delete Node** / **Delete Selected**
  instead of below it.
- **Release pinned nodes** in the canvas menu unpins every pinned node and group at once. It
  shows only while something is pinned.

### Fitting the view

- **`ready` waits for the opening fit**, so a host reading the view in its handler sees where the
  graph opens.
- **`render.minFitScale`** is the lowest zoom a fit goes to. A graph too big to fit at it opens at
  that scale, centred on **`render.fitAnchor`** (a node id), and runs past the canvas edges.
- A fit also stops at a `render.maxZoom` lower than its own 3× cap.

### Sidebar

- **`UI.neighborsPanel.graph`** overrides the neighbour graph's `render` and `layout` options, for
  styles that suit a full canvas but crowd a panel this size.
- **A `propertiesPanel.render` or `mainHeader.render` returning `undefined` draws the default**,
  so a host can customise some nodes only. Under a custom single-node render, a multi-selection
  keeps the aggregated table.
- A content hook returning `null` renders nothing, in every hook, where it used to print the text
  "null".

### An empty canvas says so

- **`UI.emptyState` puts a card in the middle of a canvas with no node and no note**, reading
  "Nothing on the canvas yet" by default, in every mode. A blank canvas otherwise reads as a
  graph that failed to load. The card follows the data both ways, so an ingest takes it away and
  undoing that ingest brings it back; nodes the filters hide still count. `render` replaces the
  text, runs on each appearance, and is told through `initial` whether the graph has ever held a
  node. The card lets the canvas's gestures through except over its interactive content.
  `UI.emptyState: false` turns it off.

### Waiting on a hook

- **The canvas shows when it waits on an async hook.** After 200 ms without an answer from
  `onBeforeEdgeCreate`, `onBeforeNodeCreate`, `onBeforeDelete`, an edit-commit hook or
  `onBeforeIngest`, the cursor turns to progress and a spinner appears at the end of the
  preview edge, at the drop point, or at the bottom of the canvas. It steps aside while a
  prompt the hook opened is on screen. `UI.busyIndicator` sets `delay` and `label`, and
  `false` turns it off.

### Tooltips per kind

- **`UI.tooltip.enabled` takes a map or a function** besides `true` / `false`.
  `{ nodes: false, edges: false, groups: true }` keeps only the group tooltips; a missing key
  is `true`. `(element, kind) => boolean` is asked on every hover, and one that throws shows
  nothing. The neighbour graph in the sidebar follows the same choice.

### Documentation

- A **Projects using Pivotick** page lists projects built on the library, and the README carries
  the same list.
- A **Simplify** page, with a gallery card that runs a custom rule before the neighbour rule.

### Fixes

- `simulation.warmupTicks: 0` now runs no opening layout, so nodes given an `x`/`y` open
  where they were. The worker read `0` as unset and ran the full warmup, and both threads
  reheated afterwards whatever the count. Auto physics still re-tunes such a graph once its
  nodes are measured, but no longer reheats it until something on the canvas changes.
- `simulation.layout` is now honoured. It was overwritten by the top-level `layout` option
  even when that was unset, so a layout named there was silently ignored. The top-level
  option still wins when both are set.
- `simulation.changeLayout()` no longer hangs with the simulation switched off; it lays the
  graph out, redraws it and fits the view.
- Hovering a history row now drains a group or closed cluster whose members it would
  take out, and the lines to it, instead of leaving them at full strength. Edges of a
  node about to be hidden drain with it.
- With the simulation switched off, unpinned nodes no longer drift for a few seconds after
  load without being redrawn, then jump on the next redraw.
- A node's tooltip no longer closes when the pointer crosses a gap inside the node's own
  drawing on the way in.
- Pointing at an edge legend entry now lights edges folded into a closed cluster's line
  instead of dimming them with everything else.
- The opening layout now includes what the host does right after `new Graph()`, instead of
  laying out the graph as it was one call earlier.
- The sidebar's "Showing N nodes and M edges" now follows nodes and edges being added,
  removed or filtered, instead of keeping the count from load until the selection cleared.
- Tooltips, dropdowns and typeahead lists, which are mounted outside the graph, now take the
  theme set by `UI.theme` instead of the operating system's.
- A tooltip's header under `UI.theme: 'dark'` no longer takes the light background when the
  operating system is set to light.
- A pinned tooltip's link now ends on the node's centre, not on the middle of the node and
  its label.
- An ingest now warms up a running layout, as opening a group does, so what lands is laid out
  even when the layout had settled.
- A graph built while its container has no size, such as the neighbour graph of a node
  selected with the sidebar collapsed, now fits and centres once the container gets one,
  instead of staying stuck in the top-left corner.
- Dragging a new edge off a node card no longer selects the card's text.
- Undoing a pivot run that landed without review (a one-click pivot, or `autoIngest`) no
  longer opens a Review pane holding its rows.
- The minimap draws a node's stroke as a ring around its dot, so a node drawn as an outline
  (pale fill, coloured stroke) shows its colour instead of a near-white dot that vanishes on
  the light theme.
- **An unlabelled edge no longer carries a label container.** One was appended before anything
  checked whether there was any text, so every edge in an unlabelled graph was walked and
  repositioned on every tick — 6.11ms of a 6.30ms pass on a 1000-node graph. With
  `render.renderLabel` set it was worse: every edge got a 200×100 foreign object and a measuring
  frame whether or not the callback returned anything.
- **A fit frames the graph rather than the labels the zoom happens to allow.** Framing a label
  would zoom in, which takes the label away, which changes the extent the next fit measures.
- **An edge keeps its line when it is redrawn.** A path's geometry was only ever written on a
  simulation tick, so any redraw on a settled graph left arrowheads floating with no line
  between them.
- **A fit frames declared footprints rather than the current drawing.** Measuring what was drawn
  let the fit's own zoom change the tier, which changed what was drawn, so the view it settled
  on was not the one it measured.
- **A tier swap agrees across the canvas and takes its edges with it.** The hysteresis band
  belongs to the tier configuration rather than to each node, so identical nodes can no longer
  settle on different drawings; and a swap refreshes the edges landing on the nodes that
  changed, which a settled graph has nothing else to do for it.
- **Sanitized SVG icon markup is cached** instead of being re-sanitized for every node on every
  render.
- **`graph.removeBySource` is in the history**, as the documentation already said. It records a
  `removal` entry, a new `HistoryKind`, named after the source. Undo puts back what left, children
  inside their container, and gives the source's vouching back to what stayed. Before, the removal
  could not be undone, and the next Undo was spent on a run whose elements were already gone.
- A pivot's edges to a container's children now land with them, through staging, ingest and
  redo, instead of being dropped.
- `Edge.clone()` copies the provenance ledger, so `getEdges()` reports an edge's real sources.
- A second graph on the same page draws its own arrowheads and cluster gradients: their ids are
  now unique per graph.
- `graph.updateData` adds its new elements in one batch, so a large update re-renders once
  instead of once per element.
- Selecting a node inside a closed cluster lights the cluster, and focusing the node or picking
  it from search centres the cluster. The node stays the selection.
- A `viewer` canvas takes the height its box gives it. The 300px floor now applies only in
  `full` and `light` mode.
- A badge is sized by its node's short side, so a wide card no longer dwarfs it.
- The minimap draws a dot for a custom-drawn node, coloured by its smallest shape tier or the
  minimap ink.
- The dashed collapsed cue follows `enableNodeExpansion` and a node's children after its first
  render.
- An `svgIcon`'s text centres like the library's own glyphs: the sanitizer keeps
  `dominant-baseline` and `alignment-baseline`.
- Five built-in icons carried malformed SVG, which leaked stray text into labels and cost the
  lasso its round caps.
- A context-menu row with no `variant` highlights on hover.
- A tooltip no longer scrolls the page by its hover pad, and takes the theme's text colour when
  mounted outside the graph.
- The aggregated properties table handles a property repeated once per value: keep and exclude
  match any entry, counts are per node, and each value gets its own bar.
- A note added without an id gets one on a plain-HTTP page, where `crypto.randomUUID` is
  missing.
- Flyouts no longer run under the dock.

### Breaking

Most apps need no change. The ones to read are the new defaults that change what an existing
graph looks like on upgrade.

- **Labels below 9 rendered pixels are not drawn.** `render.minLabelFontSize` defaults to `9`, so
  a large graph opening zoomed out shows no labels until zoomed in. `0` restores the old drawing.
- **An empty canvas shows a card**, "Nothing on the canvas yet". `UI.emptyState: false` removes it.
- **Pivot rim badges show only while Pivot mode is open.** `pivotRimBadgeVisible: 'always'` brings
  back the old behaviour.
- **An app's `menuNode` / `menuSelection` entries sit above the delete entry**, not below it.
- **A `viewer` canvas has no 300px minimum height.** Give its container a height.
- **`ready` fires after the opening fit**, later than before.
- **`simulation.warmupTicks: 0` runs no opening layout.** It used to run the full warmup.
- **`Flyout.headerRow`, `sectionLabel` and `toggleRow` treat their label and description as
  text.** Markup passed to them shows as written.
- **Cluster stand-in edges are drawing only.** `Edge.isSynthetic` is a read-only getter, and
  `isCrossCluster`, `syntheticSourceNode`, `syntheticTerminalNode`, `getSubgraphFromNode` /
  `setSubgraphFromNode` and `getSubgraphToNode` / `setSubgraphToNode` are gone. A stand-in no
  longer appears in `getEdges()` or counts in a node's degree.
- **The table's Edges tab reads `nested`** for an edge drawn to a closed cluster, where it read
  `endpoint`.
- **`HistoryKind` gains `'group'` and `'removal'`.** A `switch` over it needs the two cases.
- **A content hook returning `null` renders nothing**, where it printed "null". The default
  `nodeHeaderMap.title(node)` returns `''` for a node with no label.

### Migration

| Before | After |
|---|---|
| Labels drawn at any zoom | `render: { minLabelFontSize: 0 }` |
| A blank empty canvas | `UI: { emptyState: false }` |
| Rim badges outside Pivot mode | `pivotRimBadgeVisible: 'always'` |
| A `viewer` relying on the 300px floor | Set a height on its container |
| `warmupTicks: 0` for a quick warmup | Leave it unset, or give a small count |
| Markup in `Flyout.headerRow` / `sectionLabel` / `toggleRow` | Plain text |
| `edge.isSynthetic = …`, `edge.isCrossCluster`, `get/setSubgraphFromNode`, `get/setSubgraphToNode` | Nothing; stand-ins are not edges any more. `getEdges()` returns real edges only |
| `'endpoint'` in the Edges tab for an edge into a closed cluster | `'nested'` |
| An exhaustive `switch` over `HistoryKind` | Add `'group'` and `'removal'` |

See [Simplify](./docs/simplify.md), [Translating the UI](./docs/i18n.md) and
[Render](./docs/render.md).

## 2.0.1 — 2026-09-17

- **The library is published on npm.** `npm install pivotick` now pulls it from the public
  registry. Pushing a `v*.*.*` tag builds the library, attaches the dist archive to the GitHub
  release as before, and publishes the package with provenance. The tag has to match the version
  in `package.json` or the release stops before anything is published.
- **TypeScript declarations ship with the package.** `dist/types` is generated from the source,
  so an editor resolves `Pivotick`, its options and every exported type without a hand-written
  shim.
- **The stylesheet is reachable from the package.** `import 'pivotick/dist/pivotick.css'`, the
  line the README has always shown, was not listed in the package's `exports` map and would not
  have resolved under a bundler that honours it. Everything under `dist/` is exported now.

## 2.0.0 — 2026-09-14

Two subsystems, and they are the ones the name has been promising. **Pivots** run an enrichment
against what is on the canvas and stage what comes back: the results are candidates, not graph,
until someone commits them. A question worth reading about first gets the Pivot mode's panel; the
rest get **`Pivot ▸` in the node's context menu**, where the row is the run. **`graph.history`**
is the way back out: one bounded record of what the canvas holds, contiguously reversible, with
the top bar's Undo and Redo buttons finally wired to something and a timeline dropdown behind
each.
Between the two sits **saving** — a pivot can write its own results back into the system they
came from, and the library keeps the books on what has crossed. The **mode rail takes modes of
your own**, so the Pivot mode is built out of the same door a consumer gets. The breaking
changes are collected at the end with a migration table; most of them touch APIs that never
shipped, and the one to read is the retirement of `UI.modeRail`.

### Pivots: fetch more graph, and choose what lands

- **`graph.pivots` runs enrichments and stages what comes back.** A pivot is two functions —
  `summarize(nodes, narrowing, ctx)` for the cheap "what's out there", `fetch(...)` for the
  real thing — declared through the `pivots` option, `graph.pivots.register()` or a plugin's
  `ctx.addPivot`. Results are **candidates**: not in the graph, not in the table, not in a
  facet count, until someone commits them. The hard part of walking a correlated dataset is
  never the fetching; it is that 1,800 neighbours are useless on a canvas, so deciding what
  lands is the feature.
- **The narrowing gate refuses rather than truncates.** A pivot's `maxCandidates` is judged
  against `summarize`'s advertised count, which re-runs as the analyst narrows — so a refusal
  says the number, the limit and the way forward, and *lifts* once the narrowing brings the
  count under the cap. An absolute `pivotCandidateCeiling` (10,000) backstops a provider that
  ignores the cap. Nothing is ever silently sampled.
- **`appliesTo` keeps the share of the origin it wants**, rather than bowing out of a mixed one.
  Return a boolean for a rule about the origin as a whole, or the nodes you accept for a rule
  that reads one node at a time. So a domain and an IP picked together each keep their own
  providers instead of leaving only the ones that accept both, and the panel says so on the
  entry — *Applies to 3 of the 5 picked*. Whatever it keeps is the origin the provider is
  called with: `summarize` and `fetch` never see a node it turned down, and the cached summary
  is keyed by that narrowed origin. `graph.pivots.for(nodes)` and
  `graph.pivots.originFor(id, nodes)` read it.
- **`Pivot ▸` in the node context menu runs one without opening anything.** Every applicable
  pivot is a row, and the row *is* the run. Opening the submenu asks each pivot with a
  `summarize` the panel's own question, so a row also carries what its provider is advertising
  (`~2,143`) — after a short hold, so a pointer crossing `Pivot ▸` on its way to *Delete* costs
  a thirty-provider registry nothing, and into the same cache the panel reads. The origin is the
  selection when the clicked node belongs to it and that node alone otherwise, which is how the
  menu reaches a bulk pivot. A long registry scrolls, cut mid-row.
  - **Where the result goes is decided on size**: up to `pivotQuickIngestLimit` candidates new
    to the canvas (50) land directly, more than that open the Review tab. `autoIngest` still
    wins where a provider declared one — it is now three-state, and *unset* is what lets a
    one-click run decide.
  - **A one-click run answers where it was made.** While the fetch is out, a `Review…` tab joins
    the dock's strip and nothing is unfolded or brought forward; only a result that needs
    deciding on comes forward, and a run that lands takes its tab away with it. A failed fetch
    and a ceiling refusal are toasts, the failure carrying a **Retry** that repeats the gesture.
    A cap refusal is the one that opens the panel, because narrowing is what lifts it.
  - `UIManager.quickPivot(nodes, pivotId)` is the door, and `ContextMenu` grew what this needed:
    `submenu` on a menu item (an array or a function of the element), `suffix` for an element
    pinned to a row's right-hand end, and `dividerBefore`.
- **One Review tab in the dock, with the providers as tabs down its side.** The candidates are
  a table you can search (regex included), filter per column, sort and page, in the provider's
  own columns. Rows are marked, ingested, or explicitly rejected; a rejection is remembered for
  the session, struck through in place rather than swept away, and reversible. **Reject all
  remaining** is the one gesture that turns 1,800 into 12. Closing a provider rejects nothing —
  untriaged leftovers come back on the next run — and a re-run offers *Show new* /
  *Keep triaging* rather than throwing marked rows away unasked. One tab, because a tray run of
  six providers opening six dock tabs buries the dock it was meant to use.
  - **Nodes and edges are separate blocks**, each named and counted when a run returns both. An
    edges-only result is a table of its own; it used to show the empty state while its rows sat
    staged behind it.
  - **A container row opens.** It carries a **Children** count of what it holds directly, and a
    caret at the row's leading edge lists the contents. Opening a row is not marking it, and
    nothing inside can be picked on its own: ingesting the row takes the whole container.
  - The whole row marks, **Shift** takes a range, and a picked row carries a leading bar rather
    than only a tint, which has to be compared against its neighbours to be read at all.
  - **Ingest all 213** beside *Ingest selected* commits everything the provider is still
    offering, whatever the table is filtered to, for a result that needs no picking through.
  - **The provider strip clears itself from its foot**: *Close failed* drops every fetch that
    brought nothing back, drawn only while something has failed, and *Close all* empties the
    queue. Neither rejects anything, like the × on a pane.
  - **A pane that unfolded the dock hands the region back when it goes**, so a review opened
    over a closed dock leaves it closed.
- **What a pivot is holding back stays listed on its entry** in the Pivot panel, named as the
  table named it, with *restore* on each row and *Restore all* under them. The list outlives
  the pane, so a rejection can be reconsidered without re-running the pivot just to find it
  again. `graph.pivots.rejectedRows(id)`, `unreject(id, rowId)` and `unrejectAll(id)`.
- **Ingest is purely additive.** An id already on the canvas is skipped, never overwritten;
  children merge into a container by id; edges follow their endpoints, except edges whose ends
  are *both* already on canvas, which become triage rows of their own. The whole batch goes
  through **`onBeforeIngest`** once — accept, veto, or hand back a narrowed set — and lands as
  a single `dataBatchChanged`.
- **Provenance.** Nodes and edges carry the set of sources vouching for them
  (`getSources()`, `'seed'` for everything that was already there, `'manual'` for anything
  drawn by hand), and `graph.removeBySource` drops one source's contribution and deletes only
  what nothing else vouches for. A set rather than a scalar, because two pivots overlapping on
  one node is the normal case. An ingest is reversible through `graph.history` (below), which
  is where the undo lives.
- **The panel holds a catalogue, not a handful.** Past eight applicable pivots it grows a
  filter box, tick boxes and a run tray, so one run can be assembled out of several searches;
  the tray keeps its place in the layout while empty so the first tick does not shorten the
  list under the pointer. Entries are bare rows with their name and number on one line, their
  Run hidden until hover, and a gate line that never resizes the entry — crossing the candidate
  cap while ticking a facet used to shift every row below the cursor. A mode's panel can also
  be dragged wider by its right edge (see `panelResizable`, below).
- **`pivotRimBadge` picks what the rim draws.** A node has four rim corners and only two once
  it has children, so one badge per provider is readable at a handful and impossible at a
  hundred. `'per-pivot'` (the default) gives one badge per pivot that declared a potential,
  collapsing into `+n`; `'summary'` gives **one** badge whatever the provider count, which
  opens the Pivot panel on that node because at any real provider count the panel is where the
  counts and the choice live; `'off'` draws none, leaving `NodeStyle.badges` alone.

### Saving what a pivot brought back

- **`save` writes a run's results back into the system they came from**, declared on the pivot
  beside `fetch`. It is handed live graph objects rather than raw fragments: `origin` (what the
  run was for), the `nodes`, `children` and `edges` it created, what was already `vouched` for,
  and the `attempt` number. The library never writes anywhere itself and holds no credential.
  What it contributes is the part only it knows — which elements a run created, which have
  crossed, which failed, and what a retry should carry.
- **All four answers a save can give are distinct.** `undefined` or `true` means the whole
  payload was written; `false` or a throw means none of it was, and the error reaches the retry
  toast; `{ savedNodeIds, savedEdgeIds }` is a **partial** write, where anything not named
  stays unsaved; `{ message }` is shown verbatim in the result toast. An id naming an element
  the run did not create is ignored — a pivot never writes what it did not produce, so it
  cannot report it written either.
- **Omitting `save` makes a pivot's results not savable at all**: never in the ledger, never
  counted unsaved, no Save offered. That is the right declaration for a pivot over derived data
  that is not the consumer's to write back, and it is what stops a permanent `210 unsaved` with
  no remedy. `graph.pivots.isSaved(node)` and `isSavable(node)` tell the two apart.
- **`canonicalIds` stops a re-run duplicating what was saved.** The source system usually mints
  its own id for what it has just created, so tomorrow's run returns the same objects under ids
  dedup does not recognise, and the analyst gets twelve duplicates of yesterday's work. Return
  the mapping and the library keeps the alias: ingest dedup, the children union and edge
  endpoints all consult it, so the re-run says *12 already on canvas*. The node keeps the id it
  landed under, because re-keying would reach into edges, clusters, selection, the query
  engine, provenance and the history for a benefit the alias already delivers;
  `graph.pivots.canonicalId(node)` is the read that resolves it.
- **`graph.pivots.save()`** writes every savable run with something outstanding, `save(runId)`
  one run, `save(pivotId)` one pivot's share. Runs go one at a time and each is sent only what
  is still unsaved, so a retry is the same call. `unsaved()` and `unsavedCount(pivotId?)` are
  exact rather than advisory. In the UI the count and the button sit at the foot of the Pivot
  panel and a Review pane carries its own provider's share in its header, with nothing shown
  while the number is zero. **`autoSave: true`** writes each run the moment it lands, after the
  ingest resolves rather than inside it, so a slow backend never holds up the canvas.
- **Undo does not reach the source system, and says so rather than leaving you to find out.** A
  written-through run is chipped **saved** in the history and the footer counts what a span
  would leave behind. The library issues no compensating write, which would be a distributed
  transaction wearing a ⌘Z costume. A *failed* save never touches the canvas either: the
  analyst accepted those twelve nodes, and a backend refusal is information about the backend,
  not a reversal of their decision. They stay, stay unsaved, and stay retryable.
- **`pivotMarkUnsaved`** puts a `pvt-node-unsaved` class on every node a run created and has
  not written back, a dashed rim by default. Off by default, and a class rather than a rim
  badge: a marker that pushes a declared potential off a two-corner rim costs more than it says.

### `graph.history`: taking back what the canvas holds

- **A bounded, session-scoped history of what the canvas holds and shows.** Four kinds of
  entry — a pivot ingest, a deletion, a durable hide or unhide (`queryEngine.excludeNode` /
  `includeNode`), and a node or edge drawn by hand — recorded automatically, thirty deep,
  oldest evicted. `entries()`, `redoable()`, `undo(throughEntryId?)`, `redo(...)`,
  `preview(...)`, `canUndo()`, `canRedo()`, `on(listener)` and `clear()`. Property edits are
  deliberately out: a node's data is backend state the library did not author.
- **Undo is contiguous, in both directions.** Aiming at an entry three rows down reverses
  those three, as one `dataBatchChanged` and one re-render. Any new action strands whatever
  had been undone. Reversing one *old* operation alone stays `graph.removeBySource(source)`,
  which is a forward operation and appears as its own entry.
- **`preview(entryId)` plays the span against a copy of the graph** rather than summing the
  entries, so it states the exact net effect: a hide cancelled by a later unhide nets to zero,
  and a node a second pivot also vouches for is not counted as leaving.
- **A consumer that wrote an operation through says so.** `onBeforeNodeCreate`,
  `onBeforeEdgeCreate` and `onBeforeDelete` decisions take `persisted?: boolean`. Undo issues
  no compensating write, so it follows the direction of the write: a persisted **creation**
  still reverses — the canvas loses what the backend keeps, the row is chipped *saved* and the
  footer counts it (`1 item saved upstream`) — while a persisted **deletion** is **sealed**,
  listed but never reversed, because restoring it would put back a node the backend no longer
  has. A span containing a sealed entry passes over it instead of stopping at it.
- **A deletion remembers each element's provenance**, so undoing it restores who vouched for
  what. Without that, undoing a deletion and then the run that landed those nodes would leave
  orphans nothing accounts for.
- **The top bar's Undo and Redo buttons do something.** They shipped as hardcoded disabled
  placeholders with the current chrome; they are now wired to `graph.history`, enable and
  disable with it, and name what they would take back (`Undo — Hid 3 nodes`). `Ctrl+Z` /
  `Ctrl+Shift+Z`, and `⌘Z` / `⌘⇧Z` on macOS, reach them without the header. `full` and
  `light` only, which is where the header lives.
- **`Mod` in a keybinding matches either `Ctrl` or `Meta`**, and `Meta` (Cmd) is now a
  modifier the key manager can express at all — it read `ctrlKey`, `shiftKey` and `altKey`
  and nothing else, so a macOS shortcut could not be declared. `'Mod+z'` is one binding for
  both platforms; `'Ctrl+z'` still means Ctrl alone.
- **The post-ingest toast is a plain report again.** It carried an Undo on a twelve-second
  fuse; with the history permanently in the top bar, a second undo affordance that expires is
  a race the analyst can lose for no reason. `Notifier`'s action API is unchanged.
- **A dropdown on each button, listing the history as one timeline.** Newest at the top with a
  *now* line through it: the rows above have been undone, the rows below are what can still be
  undone, and clicking a row drags the line past it — the same gesture in both directions.
  Because a span is always the block between the row you point at and the line, the contiguous
  rule is the shape of the list rather than a caveat about it.
  - Each row carries its kind's icon, what it touched, and **how many steps a click on it
    travels** — and that number is the *M* in the footer's `Undoes 3 of 4`, so the list and the
    footer cannot disagree.
  - The footer states the exact net effect of the hovered span before it is committed, from
    `preview()`, so it is what the click will actually do rather than a summary of the rows.
  - Hovering a row **forecasts the change on the canvas** and leaves everything else exactly
    as it reads: what the click would take out drains where it stands, what it would hide with
    it, and what it would *bring back* is outlined where it would land. The outlines are the
    half a highlight cannot do — a redo is about elements the canvas does not hold yet.
    `preview()` returns the forecast as data, and `graph.showForecast` / `graph.clearForecast`
    paint any forecast of your own.
  - **An undo notes where it took things from, and a redo puts them back there.** A pivot
    replays from raw provider data, which has no coordinates in it, so a redone ingest used to
    come back scattered somewhere new — and no forecast of one could have been honest.
  - A long span shows its two ends and lets its middle recede, so aiming twenty-five rows deep
    does not paint the whole menu one colour; when the *now* line scrolls out of reach the menu
    says which way it went and puts it back on a click.
  - Arrow keys aim, Enter travels, Escape closes.
- **Undoing an ingest puts its candidates back in the Review pane**, untriaged, with the pane
  reopening if the ingest had closed it and earlier rejections still standing — and without
  calling the provider again, which is what matters when the alternative is refetching two
  thousand correlations to fix a mistake made two seconds ago. Only while the ingest is still
  the newest entry: a pane resurrecting itself over later work would be worse than the
  refetch. `PivotRun` gains a `restage` record, and `PivotRestageRecord` is exported.

### The mode rail takes your own modes

- **`addRailMode` puts a mode of your own on the left rail**, beside Select, Create, View and
  Physics — on `UIManager`, and on a plugin's `ctx`. The rail was picked as the default chrome
  because it scales: modes drop in without crowding it. Until now only we could add one. A
  pointer mode declares `tools` and the contextual panel draws them with the arming, the
  enabled states and the collapse handled for you; arming a `'toggle'` morphs the rail button
  to that tool's icon and label, the way Select's slot becomes `Lasso`. `tools` may be a
  function when the rows depend on the selection, and `render()` adds anything a row cannot
  express, below them. Registered modes render below a divider, after the built-ins.
- **A mode can open a flyout instead.** `kind: 'flyout'` plus a `flyout` factory mounts your
  own panel in the settings overlay, exclusive with View and Physics for free. **`Flyout` is
  now exported** so you can subclass it and inherit its header, section and switch-row
  helpers.
- **`onExit` is called when a mode is left, and when it is removed while active** — the rail
  then falls back to Select. It is not called on UI teardown.

### Every feature has a switch

The UI mode decided how much chrome a graph got, and beyond that a handful of features were
simply always there. Now each one carries its own `enabled` flag, and switching it off takes
**everything** that reaches it — the button, the panel, the context-menu entry and the
keyboard shortcut — so a removed feature leaves nothing behind to press and quietly refuse.

- **New switches**, all on by default: `UI.topBar` (the strip along the top of the canvas),
  `UI.notes`, `UI.search`, `UI.history`, `UI.inspector`, `UI.notifications`, `UI.viewFlyout`,
  `UI.physicsFlyout`, plus `enabled` on `UI.sidebar`, `UI.propertiesPanel`,
  `UI.neighborsPanel`, `UI.filter` and a new `UI.editors.edgeCreator`.
  `UIManager.isFeatureEnabled(feature)` reads any of them, the way `isEditorEnabled` already
  read the write-path editors. (`UI.mainHeader` is untouched: it is how elements are *named*,
  in the sidebar header, the tooltip, the table's `Name` column and `[[node]]` references.)
- **`UI.notes.enabled: false` closes the door behind it**: no Notes pill or panel, no Add note
  tool, no canvas menu entry, no `N` / `Shift+N` / `Shift+E`, no note context menu — and
  `noteManager.addNote` refuses, initial data included, since a note nothing can open or remove
  has no business on the canvas.
- **`UI.history.enabled: false` removes the controls, not the engine.** `graph.history` goes on
  recording, for a consumer driving undo from its own chrome. Same split for `UI.filter`
  (`graph.queryEngine` still filters) and `UI.notifications` (`notifier.*` returns `undefined`).
- **The Create rail mode follows its tools.** Switch off node creation, edge creation, notes and
  the node editor and the mode leaves the rail with its `C` shortcut, instead of opening onto an
  empty panel. Select always stays.
- **Shortcuts that outlived their affordance are gone.** `Shift+E` no longer opens a node editor
  that `editors.nodeEditor` switched off, `I` no longer opens the inspector, `Enter` no longer
  expands a node when `render.enableNodeExpansion` is false, and `render.zoomEnabled: false`
  takes the rail's zoom buttons (fit-and-center stays). `render.selectionBox.enabled: false` now
  takes the Select ▸ Lasso tool along with the marquee: both are region selection.

### Smaller things, useful on their own

- **A notification can carry an action, and outlive four seconds.** `notifier.success(title,
  message, { action: { label, onClick }, duration })` returns a **handle** — so a toast can be
  rewritten in place (`Ingested 12 — Undo` becoming `Undone — Redo`) or dismissed. With an
  action a toast stays 12s instead of 4, pauses while the pointer is on it, and always draws a
  dismiss control. Existing calls are unchanged.
- **`DockTabHandle.setLabel(label)`** renames a tab in the strip without touching its body, its
  scroll position or whether it is on show — which re-registering the tab to change a word
  would have thrown away. Also `UIManager.setDockTabLabel(id, label)` and `ctx.setDockTabLabel`.
- **`graph.emphasiseElements(elements)` reads a set out of the canvas**: they keep the look
  they already have while everything else dims, until `clearEmphasis()`. Where
  `highlightElement` points at one element, this describes a group. **Hovering a legend entry
  now uses it**, so a category stands out of the graph instead of only being counted in a
  corner.
- **`panelResizable` lets a rail mode's panel be dragged wider or narrower by its right edge.**
  Off by default: a panel of icon rows has one right width, and a handle on it is a control
  with nothing to do. A mode whose panel *is* the workspace — a form, a list, a set of results
  — is where the choice is worth offering. Remembered per mode for the session, clamped between
  the declared `panelWidth` and the canvas edge.
- **A `checkboxes` form field**: the same many-of-N choice as `multiselect`, drawn as a list
  instead of a picker so every option and its `count` stays on screen rather than behind a
  click.
- **`DockTab.icon`, and a hand-over order for a closed tab.** An icon marks a pane's kind;
  closing a tab now returns to the last one on show rather than to the first.
- **The dock's folded bar keeps its tab strip.** A pane that arrived while the dock was folded
  was invisible until something else unfolded it, which a one-click pivot now depends on;
  clicking a tab there unfolds the region onto that pane. The active tab drops its underline
  while folded, since the pane it joins is not on show.
- **In `full` mode the legend docks above the minimap.** The left column belongs to the mode
  rail, whose panel can leave the legend a single row, so the minimap publishes the room it
  needs and the two stack instead of competing for the corner.
- **The minimap draws notes**, rasterised as blocks to scale and re-drawn when one is added,
  moved, resized, recoloured or hidden. A note drop now emits `noteChange`.

### Security

An external review of the note and node-styling paths found no way to run script — the sanitizer
already held that line — and several narrower routes out of a note and into the page around it.
Those are closed. Reported by Jeroen Pinoy.

- **A note's Markdown renders against an allow-list.** The sanitizer's default profile is wider
  than Markdown needs: it keeps `<style>`, which is scoped to the document rather than to the note
  and so restyles the page around it, and it keeps the form elements, which post from the host's
  own origin. A note now renders the tags Markdown itself emits plus the `<span>` behind a
  `[[node]]` reference, and nothing else. **A task list loses its checkbox** as a result: removing
  a tag keeps its children, so allowing the box would have left a form's password field standing
  in the note once the form around it went.
- **An `svgIcon` can no longer style the page or link away from it.** Icon markup arrives as graph
  data like anything else, and a `<style>` inside it is document-scoped exactly as in a note,
  while an `<a>` turns the node it draws into a link. Both are dropped from icon markup.
  `<image href>` is untouched — it is what the markup is for.
- **A colour from the data is checked before it reaches the CSSOM.** Note colours and
  `[[node]]`-reference colours were assigned straight into a style declaration. Asking the browser
  whether it supports the value is not the guard it looks like, since it answers yes for anything
  sitting in a substitution function's fallback, so a value carrying `url(`, `var(`, `env(`,
  `attr(`, a backslash or a comment is now refused before that question is asked.
- **A scheme-less URL is not taken for a same-origin one.** `//host/path` names no scheme and
  still leaves the origin, so a property-list link built from one replaced the tab the graph was
  in instead of opening away from it. It now opens away like any absolute URL, and every property
  link carries `rel="noopener noreferrer"` whatever its target.

### Fixed

- **`graph.updateData` no longer throws away the node or edge it is updating.** An id the graph
  already held was replaced *literally* — a new object written into the map under the old id —
  while its edges, the simulation and the DOM binding all went on holding the old one. An
  updated node's edges ended up pointing at a discarded object that nothing ever moves again,
  and everything the node had learned since it was built went with it: which sources vouch for
  it (so `removeBySource` stopped reaching it), where it sat, whether it was pinned. Updates now
  land **in place**: data, style and weight become what you handed over, the object keeps its
  identity, and a position on the incoming element still wins so an update can also move
  something. On the edge side the discarded incoming object was left registered on its
  endpoints, counting one edge twice in every degree and neighbour list it touched; and an edge
  updated onto different nodes now stops being counted by the pair it left.
- **A container's child no longer takes over an id already on canvas.** Registering an ingested
  container's children wrote each one into the node map under its id, and an id already held by
  a node on canvas was simply overwritten — the same identity swap as above, one level down. The
  node the analyst had been looking at was gone from the graph while its edges went on pointing
  at it, so they hung off a fixed point nothing moves again, and the id now named something
  hidden inside a cluster. The collision is resolved the other way now: the node on canvas
  stands and the child is dropped from its container, which is the rule an id-matched *candidate*
  already gets. The same holds for a container carrying the same child id twice, and for
  `unionChildren` merging one in. This is an everyday shape — the object a lookup returns
  contains the very attribute that was pivoted on.
- **`nodeStyleMap` takes partial node styles.** The declared `Record<string, NodeStyle>`
  demanded nine properties nobody supplies — its own documented example would not compile —
  while its only consumer reads each entry into a `Partial<NodeStyle>` and merges it over the
  defaults.
- **An open picker menu floats over the page instead of pushing it down.** The menu is portaled
  out of its control and anchored with `position: fixed`, so no scrolling ancestor clips it,
  and the two in-flow workarounds it had grown are gone.
- **A candidate another run landed while it waited is deduped, not carried.** A marked row
  whose id reached the canvas after it was staged stayed marked for an ingest that could never
  take it; it now reads as already on canvas, like any other id-matched candidate.
- **The context menu draws on its own background in the dark theme.** It borrowed the sidebar's
  token, which the dark palette sets to `unset` — and for a custom property that means
  *inherit*, so both menu panels re-inherited the light value and drew light text on `#fafafa`.
- **A run the session rejected in full no longer reads as already on canvas.** The finished pane
  names the rejections and opens the list that holds them, rather than implying the candidates
  had landed.
- **The context menu opens while the graph is fullscreen.** It was parented to `<body>`, and a
  browser renders only the fullscreened element's own subtree — so the menu was built, styled
  and positioned, and then painted nowhere. A right-click looked like it did nothing. It now
  hangs off the `.pivotick` root, which is the element that goes fullscreen, and is
  `position: fixed` so the root's `overflow: hidden` cannot clip it. Two things fall out: the
  menu no longer runs off the right or bottom edge — near one it opens back towards the
  pointer instead of growing the page — and two graphs on a page stop sharing a single menu
  element, where destroying either used to take it away from both.
- **A node whose data holds a `null` no longer loses its editor for good.** The form builder read
  every property through `toString()` and threw on the first one that was `null` or `undefined` —
  after the edit session had been stored. The stuck session then answered every later attempt to
  edit that node, so one empty property retired the editor permanently. Such a property now builds
  an empty field, and a session whose body fails to build is dropped rather than left behind.
- **A pivot entry's card has a boundary in both themes.** The hairline around a provider's options
  was a chrome tone drawn on a chrome tone, leaving the box it grows with no visible edge.

### Breaking

- **`graph.pivots.undo` / `redo` / `runs` / `canUndo` / `canRedo` are gone**, replaced by
  `graph.history`, which covers pivot ingests alongside deletions, hides and hand-drawn
  elements. `graph.history.undo(runId)` reaches an ingest by the same id — but contiguously,
  taking anything done since with it. Pulling one old run out of the middle is
  `graph.removeBySource(pivotId)`. `graph.removeBySource` itself is unchanged.
- **A hand-created node or edge reports `['manual']` from `getSources()`**, not `['seed']`.
  It is vouched for like anything else, so `graph.removeBySource('manual')` reaches hand-drawn
  work and undoing a creation removes the element only when nothing else still vouches for it.
- **`InterractionCallbacks.onNodeExpansion` is gone.** It was declared but never called from
  anywhere in the library, and its signature took an `Edge` where a node was meant. Pivots are
  the door it was pointing at.
- **`UI.modeRail` is gone**, along with the disabled `Explore` / `Enrich` "SOON" slots it
  showed. They advertised work that was never scheduled, and they occupied exactly the slot
  `addRailMode` now fills — build the mode instead. If you had `UI: { modeRail: … }`, delete
  it; nothing replaces it.
- **`RailMode` is now `string`** rather than a union of the four built-in names, since a
  registered mode's id is arbitrary. `PointerMode` and `FlyoutMode` still name the built-ins.
- **A note renders only Markdown's own tags.** Raw HTML beyond them is dropped rather than
  sanitized case by case, and a task list no longer draws its checkbox. See Security above for
  what this closes.

### Migration

| Before | After |
|---|---|
| `graph.pivots.undo()` / `redo()` | `graph.history.undo()` / `redo()` — contiguous, so it takes anything done since with it |
| `graph.pivots.canUndo` / `canRedo` | `graph.history.canUndo()` / `canRedo()` |
| `graph.pivots.runs` | The ingest rows of `graph.history.entries()`; `graph.pivots.unsaved()` for the ones with something still to write |
| Reversing one old run on its own | `graph.removeBySource(pivotId)` — a forward operation, and its own history entry |
| `getSources()` → `['seed']` for hand-drawn work | `['manual']`; `'seed'` now means only what was there at load |
| `InterractionCallbacks.onNodeExpansion` | Nothing — it was never called. Declare a pivot instead |
| `UI: { modeRail: … }` | Delete it. Register your own mode with `UIManager.addRailMode` |
| `RailMode` as a union of the four built-ins | `string`; `PointerMode` / `FlyoutMode` still name them |
| Raw HTML in a note's Markdown | Only Markdown's own tags and `[[node]]` spans render; a task list has no checkbox |

See [Pivots & enrichment](./docs/pivots.md), [Saving pivot results](./docs/pivots-saving.md)
and [Undo & history](./docs/history.md).

## 1.6.0 — 2026-08-28

Three headline additions, each of them something a force layout is bad at on its own: a **data
dock** under the canvas — the graph as a sortable, selectable table, a host for panes of your
own, and a place to narrow what the canvas shows — a **minimap** with the renderer viewport API
behind it, and a **filtering legend** in a canvas corner, which now keys several dimensions at
once. Alongside them the layout stopped needing to be configured: physics tunes itself from what
is on screen, it moved into a rail mode of its own, and tree layouts now handle cyclic,
disconnected and data-declared hierarchies. The canvas itself carries more: **edges come in
kinds** that can be styled and switched off without moving the graph, nodes carry **rim
badges**, an **HTML card can be the whole node** rather than a decoration on top of a shape, and
the background is a control rather than a constant. What it draws is measured rather than
guessed: **an edge meets a node on its real border**, and a selected node is **ringed instead of
repainted**. Filtering lost its apply button — the attribute form commits as you set it, the way
the legend and the relationship layers already did. Two contracts got real: every user-initiated
write goes through a before-hook, and every content renderer may return a promise. The breaking
changes are confined to the physics presets — see **Breaking** under *The layout tunes itself*.

### The graph as a table

- **`UI.table` splits a data dock off the bottom of the canvas** — every node and edge as a
  sortable, selectable grid. A force layout is structurally bad at three things people do
  constantly: reading exact values, selecting at scale, and working out where to start. The
  intended loop is *table to find, canvas to understand, sidebar to read*. `full` mode gets a
  dock folded to its header bar; its chevron — or `Shift+T` — shows the table, and
  `UI.table: false` removes it.
- **It lists the whole graph, not the canvas.** Hidden nodes stay listed, with a leading
  `Visibility` column saying where each one stands: `visible`, `filtered` (by the panel) or
  `excluded` (hidden by hand). "23 nodes hidden" is a claim you should be able to inspect, and
  a table that quietly drops the rows you are looking for is worse than no table — each state
  differs in weight and border as well as colour, and a hidden node's whole row recedes. A
  cluster carries a **`Children`** count of its own, and its contents get rows of their own
  too — see *Nodes inside a cluster get rows too*.
- **The Edges tab gets the same `Visibility` gutter**, because a hidden edge that read as
  present was the whole complaint. An edge reads `filtered` when its own layer is switched
  off and **`endpoint`** when an end of it has left the canvas — filtered out, or inside a
  collapsed cluster. The two reasons are independent, and `endpoint` is reported first: while
  a node it touches is gone, switching the layer back on cannot bring the edge back. An edge
  is never `excluded` — there is no hide-this-edge action. Edge columns then read as a
  sentence behind that gutter: `Visibility`, `Source`, `Label`, `Target`.
- **The selection is shared, both ways.** Click, `Ctrl`-click, `Shift`-range and **Select all**
  build the same selection the sidebar's bulk actions read; rubber-band a group on the canvas
  and the matching rows are marked and scrolled to. Double-click centres the canvas on a row,
  hovering one highlights it on the canvas, and `rowActivate` tunes that.
- **Columns derive themselves**, in three tiers: declared `columns` win, otherwise your
  `UI.filter.facets` are reused — describe your data once and the filter panel and the table
  agree about it — otherwise the data is scanned and ordered by coverage, so the well-populated
  keys come first and the sparse tail sits at the far right. Either way the graph-aware columns
  wrap the data: `Visibility` and `Label` lead, and `Degree` (plus `Children`) close the row as
  a narrow, fixed-width pair. The new **`tableColumns`** export names every built-in one for
  cloning: `label`, `degree`, `degreeIn`, `degreeOut`, `visibility`, `pinned`, `children`, and
  `source` / `target` for edges.
- **Every derived column comes with a row filter**, inferred from the column's type: a
  **Min / Max** pair for `numberRange`, a dropdown of the values the column actually holds for
  `select` / `multiselect` / `boolean` (so it never offers a choice that would come back empty,
  and steps aside for a text box past 50 distinct values), a case-insensitive substring box
  otherwise. It narrows what you are *reading* — the canvas is untouched, `Visibility` goes on
  reporting the truth beside it, and the count reads `12 of 40 nodes`. Declared columns are the
  opposite: `filterable: false` unless you say so.
- **CSV and JSON export exactly the view** — this tab, these visible columns in this order,
  this sort, this row filter — as raw values rather than a column's `format` output, so the
  file stays machine-readable. `export: false` drops the buttons, and a sandboxed iframe that
  blocks the download is reported rather than leaving a button that appears to do nothing.
- **Above `virtualizeAbove` rows (200) the rows are windowed**, with the scrollbar still
  measuring the whole dataset. Sorting reorders the underlying array rather than the DOM, and a
  rebuild keeps both your scroll position and your selection.
- The dock is **read-only** and `full` mode only. Hiding and pinning stay with the sidebar's
  bulk actions, restoring a hidden node with the filter panel; what the dock adds is a far
  better instrument for *building* the selection those act on. `graph.openTable()` /
  `closeTable()` / `toggleTable()` drive it from code, and dragging the divider resizes it —
  the canvas keeps a floor whatever you ask for.

### Nodes inside a cluster get rows too

- **A cluster's contents are listed as peers of the graph's own nodes**, with a **`Cluster`**
  column giving the path they came from, outermost first, beside the **`Children`** count of the
  cluster itself. Both appear on any graph that has clusters. A collapsed cluster used to be a
  dead end in the dock — a count of what it was hiding, and no way to read any of it without
  opening the cluster on the canvas first.
- **They are flat, not indented under their cluster.** The table exists to answer what the
  canvas cannot — which nodes are the hubs, which are over a threshold — and that only holds if
  a sort or a filter reaches every row equally. A tree can only ever sort siblings.
- **A nested node is not drawn by this graph**, and the dock says so rather than pretending
  otherwise: an open cluster renders a subgraph of its own, so `Visibility` reads **`nested`**
  while any cluster above the node is shut and `visible` once they are all open. It is never
  `filtered` — no filter put it there. `Degree` stays the node's own arithmetic, counting its
  real edges rather than the stand-in the canvas draws while its cluster is closed.
- **Clicking a row selects the node** — often the only way to reach it at all — and
  **double-clicking opens the cluster hiding it**, one level per press. An export carries the
  nested rows and their path along with everything else.
- **`UI.table.nested: false`** never offers them, and the header's **Nested nodes** switch takes
  them back out for a reader who only wants the top level, leaving `Children` as all a cluster's
  row says about its contents. The switch leaves the bar while the dock is folded, and the edges
  tab never shows it.

### The table can filter the graph

- **`Apply to graph`, in the data dock's toolbar**, hides the elements the column filters leave
  out — the bridge between narrowing what you *read* and narrowing what the canvas *shows*.
  Narrow the rows until the table lists what you care about, press it once, and the graph shows
  the same thing. Nothing happens until it is pressed, so a column filter is still reading by
  default and the `Visibility` column goes on reporting the truth beside it.
- **Three states in one button.** Unlit `Apply to graph` means nothing is pushed, and it stays
  disabled until a filter is actually narrowing something; lit `Clear` means the graph is
  filtered and agrees with your filters; lit `Apply to graph` means an earlier push is still on
  the canvas and the filters have moved past it. Staleness is decided by comparing what *would*
  be hidden rather than by whether a control moved — so two different filters that exclude the
  same rows leave the button settled, and data changing underneath re-offers the press.
- **It hides exactly what the filters left out**, never "show only these". A node that arrives
  after the push stays on the canvas, and an expanded cluster's interior is left alone: the
  engine hands active filters down into a cluster's own engine, where a show-only-these filter
  would blank the lot. The `Visibility` column is never part of a push, though it still narrows
  rows like any other — its values *are* the graph's filter state, so pushing them would hide
  whatever is on the canvas and then disagree with itself.
- **Both tabs push independently.** Nodes hides nodes; Edges hides relations through the layer
  flag, which repaints without moving the layout. Both can be live at once.
- **It composes with the filter panel instead of competing with it.** The push lands as a single
  filter under a reserved key, so nothing the panel's own form applies ever clobbers it and it
  never clears the panel's filters — a node has to survive both. The panel grows a
  **From the table** row naming what the push is hiding, and clearing it there un-lights the
  dock's button: the form structurally cannot show a reserved key, and a filter you cannot find
  once the dock is folded away is worse than none. While a push is live the dock's count reports
  both halves — `12 of 40 nodes · 28 hidden`.
- **`UI.table.filterGraph: false`** leaves the button out, for a dock whose controls can never
  touch the canvas at all.

### The dock holds more than the table

- **`UIManager.addDockTab({ label, render, toolbar })` registers a pane beside the table** and
  returns a disposer; a plugin reaches the same door as `ctx.addDockTab`. The table is not a
  special case — it comes through `addDockTab` too, so a pane you register is its equal rather
  than its guest, placed by `order`.
- **Switching swaps the body *and* the header controls**, since `Select all`, the exports and
  `Columns` belong to the table and mean nothing over another pane. One pane renders no strip at
  all — nothing should point at a switch with one setting — and registering a pane **brings the
  dock into being**, so a plugin's pane needs nothing turned on but `full` mode and works with
  `UI.table: false`.
- **A pane's own views stay inside it.** `Nodes` / `Edges` are two views of the table, not two
  panes, so they are drawn as a small segmented group rather than beside another pane's tab.
  Both levels are public — `pvt-dock-tabs` / `pvt-dock-tab` outside, `pvt-dock-views` /
  `pvt-dock-view` inside — and both take their active accent from `--pvt-theme-primary`, so a
  consumer that retints the theme retints the dock with it. `DockTabHandle.refresh()`
  re-invokes `render` to change body; the dock keeps the element it was handed, so a pane that
  swapped its own DOM behind its back would have a stale node re-attached on its next
  activation.
- **New `UI.dock`.** `open`, `collapsed` and `height` describe the *region* rather than the
  table, which makes it the only door to a dock the table is switched off in. `UI.table`'s
  copies of the three are still honoured, and `UI.dock` wins where both are set. There is one
  region, so there is one height and one fold however many panes are in it.
- `UIManager.dock`, `activateDockTab(id)`, `getDockTabs()`, `removeDockTab(id)` and
  `refreshDockTab(id)` round it out. `render` is called once, lazily, the first time a pane is
  opened — so it keeps its own scroll position — `toolbar` is rebuilt on every activation, and
  `onActivate` / `onDeactivate` are the only signal that a pane is off screen.

### A minimap, and the viewport API behind it

- **`full` mode mounts a minimap**: a cached overview of the whole graph in a canvas corner,
  with a rectangle showing what is on screen. Click it to recentre, drag the rectangle to pan,
  and a very small toggle folds it away to just that button. `UI.minimap` configures it and
  `UI.minimap: false` suppresses it; `light` and `viewer` get one by asking — `UI.minimap: true`,
  or `plugins: [minimap()]` for the plugin it is (a new export, on the browser global too).
  `static` promises no interactions, so it is not mounted there and installing it warns.
- **Navigating costs the same at any size.** The graph is kept in an offscreen bitmap that is
  re-rasterised only when the picture actually changed — a data change, a filter hiding or
  restoring nodes, a node dropped after a drag, every 10th tick while a layout settles, a
  resize — so panning and zooming redraw one image and one rectangle whether the graph has 20
  nodes or 50,000. Detail degrades on purpose: past 1500 nodes no per-node style is resolved at
  all and dense regions read as a density map.
- **The one `full` mode mounts opens `collapsed: 'auto'`.** A minimap you asked for stays where
  you put it; this one was not asked for, so it stays open while the canvas is at least four
  minimaps wide and tall and folds itself away below that — following the canvas as the sidebar
  opens over it or the window narrows. The moment anyone folds it by hand, or calls
  `setCollapsed()`, that stops: an explicit choice sticks.
- **New renderer viewport API**, which is all the minimap is built on: `getContentBounds()`
  returns the extent of everything drawn in graph coordinates, and
  `setViewport({ x, y, scale?, animate? })` puts a graph-space point in the middle of the canvas
  — leaving the scale alone unless you pass one, so it is the primitive for panning. Reading
  where the view *is* stays renderer-agnostic: invert the canvas corners with
  `screenToGraphCoordinates`.

### A legend that filters

- **`UI.legend` docks a legend in a canvas corner** — a swatch, a label and a node count per
  category — and **clicking a row hides that category**, which makes it the fastest filter in
  the UI. `Alt`-click shows only that one; the header offers show-all, invert and a fold
  chevron. Rows are real buttons — tab-reachable, `aria-pressed` carrying the state — and a
  hidden row is drawn with a hollow swatch as well as dimmed text, so colour is never the only
  signal.
- **A toggle writes to `graph.queryEngine`**, so nothing about it is a second, parallel
  mechanism: nodes added later into a hidden category arrive hidden, a hidden category stays
  hidden inside an expanded cluster's subgraph, `resetFilters()` re-lights every row, and with
  every row shown the filter is *removed*, so the header's active-filter count never reports a
  legend that is hiding nothing. Every toggle is announced as **`legendToggle`** on the data
  event bus.
- **Point `key` at a declared `select` / `multiselect` facet and the legend drives that facet's
  key** — the legend and the filter panel become two views of one filter, each following the
  other. Otherwise the legend owns a reserved `__legend` key matched through a predicate.
- **A legend can appear unasked**, but only where it is guaranteed to tell the truth:
  `render.nodeTypeAccessor` must be declared *and* explain the colours — one colour per
  category, at least two distinct colours, at most 24 categories. Fail any of that and nothing
  is rendered and nothing is logged; you didn't ask for one. `UI.legend: true` lifts the
  vetting (and the 5000-node ceiling), `false` turns it off, and `graph.setLegend(config)`
  replaces it at runtime — clearing its filter when it goes, so nothing stays hidden behind a
  legend that is no longer there.
- **The legend is descriptive, never prescriptive.** It reads the colour the renderer already
  resolved for a node and reports it, so changing a palette moves the legend with it; a
  category painted in more than one colour keeps the first and warns.
- **`sections` keys a graph on several dimensions at once.** A graph that encodes kind in the
  fill, provenance in an enclosure and sharing in the stroke needs three keys, not one:
  `UI.legend: { position, sections: [...] }` stacks a titled block per dimension in one docked
  card, in declaration order. A section takes everything a single legend takes except
  `position`, which belongs to the card, and is independent in every other way — its own
  entries, its own counts, its own fold state, its own filter. Sections fold individually and
  **alt**-clicking any chevron folds the stack; a section that resolves to no entries is
  skipped rather than drawn as an empty titled box, and the card is capped against the canvas
  height and scrolls rather than growing past it.
- **Each section drives its own filter, and they and together.** A section writes to
  `__legend:<id>` — its `id`, else its `key`, else `section-<index>` — while the single-key
  object form keeps the plain `__legend` it has always had, and a section whose `key` names a
  declared facet drives that facet exactly as a lone legend does. Switch `attribute` off in one
  section and `self` off in another and what stays on the canvas is the nodes that are neither;
  each section's `show all` clears only its own. **`legendToggle` gained a `section` field**
  naming the section that was toggled.
- **A section with neither `key` nor `entries` is the `render.nodeTypeAccessor` dimension** —
  the one way to spell a styling dimension that isn't a plain data key — and it skips the
  colour check, since inside a `sections` list you asked for it. Only one section may do this;
  a second is dropped with a warning.
- **The legend can only sample colour**, so a section keyed on a dimension the colours don't
  encode — provenance, when provenance is drawn as an enclosure — takes the first node's colour
  and warns that the category renders more than one. Declare `entries` with your own `color` on
  that section for swatches that mean something.
- One section renders byte-identically to the single-key legend, so the stacked form costs a
  graph that doesn't use it nothing. The state classes `pvt-legend-collapsed` /
  `pvt-legend-static` moved from `.pvt-legend-panel` to `.pvt-legend-section`, which is where
  the state now lives.

### Edges come in kinds

- **`render.edgeTypeAccessor` and `render.edgeStyleMap`** mirror the node pair: a function
  returning an edge's kind, and a map from kind to a partial `EdgeStyle`. Per-kind edge styling
  was possible before only as a hand-rolled `switch` inside `styleCb` — which still wins over
  the map, exactly as it does for nodes.
- **`UI.filter.edgeFacets` turns those kinds into *layers* you can switch off.** Declared like
  node facets but read off edge data, with edge-shaped defaults — a layer is a `multiselect` and
  its options are derived from the graph's real edges — so `{ key: 'kind' }` is a complete
  declaration. The full facet vocabulary applies (`text`, `regex`, `select`, `multiselect`,
  `numberRange`, `boolean`, plus `accessor` and `predicate`), and nothing is ever auto-derived:
  a graph that declares no edge facets behaves exactly as one that has never heard of layers.
- **Switching a layer does not move the graph.** Layout, selection and camera are bit-for-bit
  unchanged, because the link force gates on the new `Edge.visibleIgnoringLayer` rather than on
  `visible` — an edge whose layer is off goes on pulling its endpoints together. Which is what
  the professional tools do: vis-network carries `hidden` *and* a separate per-edge `physics`,
  Sigma's `edgeReducer` never reaches the layout, Cytoscape and KeyLines move only on an
  explicit layout call. A hidden relation is a display decision, not a layout one.
- **A node left with no visible edges stays visible.** Hiding it is a node-filter decision,
  and an edge facet never takes one — see `UI.filter.hideDisconnected` below for the opt-in
  that does, on the node side, where it can admit that it moves the graph.
- **The filter panel grew a live `Relationships` section**: one toggle per relation kind, each
  with a **line** swatch — stroke colour, dash and marker as the renderer resolved them — and
  each applying at once rather than waiting behind the panel's apply button, since the legend
  right beside it toggles instantly. A non-multiselect edge facet is a batch control, so it
  stays in the attribute form with the node facets.
- **A legend section takes `scope: 'edge'`**, listing the kinds with that same line swatch
  beside node-scoped sections in one card. Given a matching `edgeFacets` declaration it drives
  that facet, so the panel and the legend become two views of one filter; without one it
  reserves a facet of its own and still filters.
- **New on `Edge`:** `layerVisible`, `setLayerVisible()`, `visibleIgnoringLayer` and
  `representedEdges`. `visible` has five independent writers — endpoint filtering, cluster
  collapse, the cluster drawer, `hideNode` / `showNode`, and normalisation — so layer state
  could not live in it. `layerVisible` is a veto instead: `show()` is now
  `visible = layerVisible`, and none of the five writers had to change.
- **A collapsed cluster's stand-in edges filter properly.** Stand-ins are deduped by node
  *pair*, so one can speak for several real relations of several kinds; each now carries the
  real edges it represents and survives while any of them passes the filter. That is also what
  makes every facet type reach inside a collapsed cluster rather than just a list of kinds, and
  a stand-in whose edges share one kind inherits that kind's style.
- **New on the query engine:** `setEdgeFilter`, `getEdgeFilters`, `removeEdgeFilter`,
  `getHiddenEdgeCount`, `getEdgeFacetValues`, `setEdgeFacets` and
  `replaceFilters(ownedKeys, filters)`. Edge filters share the one `GraphFilters` record under an
  `edge:` prefix (`EDGE_FILTER_PREFIX`, exported from `GraphQueryEngine`) that every one of those
  methods hides — so a key name may be a node facet and an edge facet at once.
- **`renderer.getEdgeStyle(edge)` is public**, promoted onto the `GraphRenderer` abstract beside
  `getNodeStyle` — both renderers already resolved edge style privately, so this is exposure
  rather than new logic. The canvas renderer's copy gained `edgeStyleMap` and lost an
  `opacity: ...?.color` typo; it still resolves only four of the nine `EdgeStyle` properties.
- **An empty edge pick means every layer off**, unlike a node multiselect where an empty list is
  how the panel spells *unset* — there is nothing else an emptied layer list could mean.

### Nodes with nothing left attached

- **New `UI.filter.hideDisconnected`** hides a node once it has no **visible** edge — the
  orphans an edge-layer toggle strands. Counted after the layers *and* the node filters have
  had their say, so it reflects what is actually drawn rather than what the data holds. A
  self-loop counts as a relation; a note pinned to a node does not.
- **The View flyout carries the same switch — *Hide unconnected* — on every graph**, whether
  or not the option is declared, so a user can clear the orphans a layer toggle left or put
  back the ones you hid. While it is hiding, the row reports how many.
- **This is the one control in the release that moves the graph, and it says so.** A hidden
  node leaves the simulation, so the rest re-settle. That is exactly why it is a *node* rule
  and not something the layer control does for you: an edge layer stays a lens, and anyone
  who wants a tidy canvas instead opts in. Off by default.
- **Two things it deliberately does not do.** A cluster's interior is left alone — clusters
  routinely group nodes with no relations between them, so applying the rule inside one would
  open an empty box. And nothing is protected: switch every layer off and nothing is
  connected, so nothing is drawn, with the switch as the way back.
- **New on the query engine:** `setHideDisconnected()`, `isHideDisconnected()`,
  `getDisconnectedNodeCount()`, and **`reapply()`** — filters are applied when a *filter*
  changes, not when the data does, so a node that has just been given the edge it was
  missing stays hidden until something recomputes. Worth knowing before you call it:
  re-deriving visibility undoes a manual `graph.hideNode()`, which nothing remembers;
  `queryEngine.excludeNode()` is the hide that survives, and it is what the context menu and
  the bulk actions already use.
- **Filters now apply before the first layout**, not after it: a node the filters mean to
  hide never reaches the canvas and is not in the graph the opening fit frames.
  `setVisibleNodes` gained a `notify` parameter (defaulted, so nothing changes for existing
  callers) for that first silent pass, and one predicate now answers "would this edge be
  drawn" for both the commit path and the query engine's look-ahead.
- **Flyout switch rows grow instead of clipping.** They were a fixed 36px, which cut a
  wrapping label in half; they are `min-height` now, and `.pvt-flyout-toggle-note` is a new
  public hook for a row that reports on its own effect (a count, with the sentence in its
  `title`).

### Badges on a node's rim

- **`NodeStyle.badges` is a decoration channel of its own** — small indicators pinned to the
  node's rim, what KeyLines and ReGraph call *glyphs* — so a node can carry a fact that `color`,
  `shape`, `size`, `iconClass` and `imagePath` are already spent on. An array, or a function of
  the node; each badge takes `text` (a count, or a character or two), an `iconClass` /
  `iconUnicode` / `svgIcon`, a `color`, a `title` rendered as a real `<title>`, and an
  `onClick`. `text` wins over an icon on the same badge, longer text grows it into a pill, and
  past three characters it renders `99+`.
- **Four fit on a plain node, two on one with children.** Omit `position` and badges fill the
  free corners clockwise from `'ne'`; name one (`'ne' | 'nw' | 'se' | 'sw'`) and it is honoured
  verbatim, overlaps included. The expand affordance sits north-east while a node is collapsed
  and south-east while it is expanded, so on any expandable node *both* East corners are
  reserved — otherwise every badge would change corner the moment a cluster opened. Anything
  past capacity folds into a `+n` whose tooltip names the rest.
- **They sit on the shape's real rim** — the corner of a square or a framed picture, the 45°
  point of a circle — through one anchor shared with the expand icon, and they scale with the
  node between a floor and a ceiling, so they stay legible on a tiny node without swelling on a
  large one.
- **A badge is transparent until you give it a handler.** With no `onClick` its click falls
  through and selects the node underneath, so a badge is never a dead spot. Declare one — or
  `callbacks.onBadgeClick` for behaviour every badge shares — and it takes the pointer cursor
  and consumes its click, leaving the node unselected. Both fire, the badge's own first, and a
  `badgeClick` listener on the interaction bus can `cancel()` both. Pressing a badge still drags
  the node either way.
- **Badges describe only the node they sit on.** A collapsed cluster does not aggregate its
  children's — walk `node.children` in your own `badges` function if that is what you want,
  since only you know whether a fact sums, wins, or neither.
- Resolved like every other channel: the narrowest declaration wins outright rather than
  merging, so a node's own `badges` **replaces** what `nodeStyleMap` or `defaultNodeStyle` gave
  it. `[]` is how a node says it wears none; `undefined` renders no badge group at all.

### An edge meets a node on its own border

- **Every anchor is measured from the shape that was drawn**, rather than from a circle around
  it. Straight edges, curved ones, self-loops, note connectors and the edge-creation preview all
  stopped at a single scalar radius — `getCircleRadius()`, or the style's `size` — and one number
  cannot fit a box with two different half-extents: it is too long for the short axis and too
  short for the long one, so the same node showed a gap above and below while the edges on its
  sides ran in underneath it. The node drawers now report the box they actually rendered, and
  each of those five places asks for the distance to that border along its own direction.
- **A circle is untouched.** A node with no measured border falls back to its radius, which is
  what a circle, an icon and a plain sized node still are — so a graph of round nodes looks
  exactly as it did.
- **A card is measured at any zoom.** An `html` node's border comes from its own content rather
  than from the placeholder box it was first rendered into, so its edges meet the card's edge
  whatever the zoom was at the time.
- **New on `Node`:** `setBorderBox(width, height)`, `getBorderBox(outset?)` and
  `getBorderDistance(dirX, dirY, outset?)`, with the `NodeBorderBox` type. A custom drawer that
  paints its own shape can declare its border and get the anchoring for free — but
  `setCircleRadius()` **clears** any measured border, so call `setBorderBox()` *after* it, never
  before.

### HTML nodes compose

- **`shape: 'none'`** draws no shape, so an `html` card *is* the node: its measured box drives
  the collision radius and the edge anchors instead of `size`. Previously a card was always
  drawn on top of a shape, and `size` was the smallest the node could be — which left
  `render.renderNode` as the only way to a card standing on its own, and that replaces the
  styling chain for the whole graph. A card is now something you give one type of node
  (`nodeStyleMap[type].html`) or one node, beside every other style channel.
- **A card no longer has to be self-sizing.** It is measured inside a shrink-to-fit box of the
  library's own, so a root declared `width: 100%` — the natural way to write "fill the node" —
  resolves against its own content instead of collapsing onto the placeholder box and being
  squeezed into it. A card returned as a **string** is measured too; it never was.
- **Returning nothing means "not this one".** Both `renderNode` and `html` have always been
  typed to allow it, but a void return left an empty 20×20 card rather than falling through. A
  callback can now card a few nodes and leave the rest their shapes, icons and labels.
- **A card-only node has a selected and a hovered look.** Both are drawn on the node's shape
  element, so a custom node had neither; it now keeps an invisible box, sized to the card, which
  also makes it clickable and draggable over its whole extent.
- **A label with no shape under it stays readable.** It gets the themed label colour and pill
  rather than the node text colour, which is white by default — and so was drawn white on the
  canvas. A shapeless node with a `text` and no card is a bare label; with neither, it is
  invisible but still there.

### A selected node keeps its colour

- **Selection draws a ring instead of repainting the node.** A selected node used to have its
  fill replaced by the selection colour, which threw away the one thing the colour was there to
  say — a node encoding its type, its cluster or its score went uniformly lobster the moment you
  clicked it, and in a sidebar's neighbour graph the focal node was indistinguishable from a
  genuinely red one. It now keeps its own `color` and takes the selection colour on its rim, the
  way a highlighted node already did.
- **Selection outranks highlight on the rim they now share.** Both states paint the same edge, so
  a node that is selected *and* highlighted — hovering its table row, following a note's
  `[[node]]` link — keeps the selection colour rather than reading as though it had been let go
  of.
- **A card-only node rings its card.** `shape: 'none'` leaves an invisible box under the card for
  the state looks to land on; a ring is drawn centred on that box's edge, so it clears an opaque
  card where a fill behind it could not. The box stays exactly the card's size, since the badge
  rim and the pointer hit area are measured off it too, and it takes the card's `border-radius`
  so the ring is not a sharp box around a rounded card.
- **`--pvt-node-selected-stroke-opacity` now defaults to `1`.** Zeroing it was what actually hid
  the selection ring; `--pvt-node-selected-stroke-width` never applied, because the pulse
  animation sets a width of its own and an animated declaration wins. Both are still yours to
  override — set the opacity to `0` for the old fill-only look.

### Selecting an edge shows

- **A selected edge is painted again.** It had stopped entirely: the class that carries the
  selected look was only applied while an edge was being *redrawn*, and selecting one
  deliberately does not redraw it — a full redraw recreates the label and loses the listeners
  hung off it. So nothing ever added the class, and a selected edge looked exactly like an idle
  one. It is now applied on each render pass, the way a node's selected state already was.
  Deselecting takes it off again, and an edge selected as part of a multi-selection lights up
  too, which it never did.
- **A highlighted edge no longer vanishes in the dark theme.** Edges borrowed
  `--pvt-node-highlighted-stroke-width`, which is `0` there — harmless on a node, whose pulse
  animation overrides it, and fatal on an edge, which has no animation. Edges now have their own
  `--pvt-edge-highlighted-stroke`, `-stroke-width` and `-filter`.
- **A highlighted edge gets its glow.** The rule sat outside the `.pvt-edge-group` block, so it
  tied with that block's own `path` rule and lost on source order — the highlight's `filter` was
  never applied in either theme. Selection still outranks highlight on an edge, as it now does on
  a node.
- **The light theme's selected edge is the selection colour, not orange.** Its glow and its
  label outline were hard-coded `orange` while the dark theme, and every other selected thing,
  used the selection colour.
- **A state look never draws thinner than what it decorates.** The selected and highlighted
  widths were fixed, and these rules *replace* the stroke they land on — so a node with a 12px
  border got a 3px ring, and a 14px edge dropped to 3px on highlight. They are floors now: a
  stroke already past the floor grows by `--pvt-state-stroke-boost` instead. A default-width
  node or edge is unchanged, and the node pulse breathes around the resolved width rather than
  a hard-coded 3.

### The layout tunes itself

- **`Auto` is the new default physics preset.** Rather than applying one fixed bundle of force
  settings to every graph, Pivotick now derives them from what is on screen — node count, node
  size, canvas size, how fragmented the graph is — and re-derives them whenever the visible graph
  changes. Four small nodes get room to breathe; forty large ones get spread far enough apart to
  read as clusters instead of a carpet.
- **Existing configuration is never taken over.** Auto is on only for graphs that configure none of
  the options it drives (`d3LinkDistance`, `d3ManyBodyStrength`, `d3CollideRadiusMultiplier`,
  `d3VelocityDecay`, `d3GravityStrength`, `d3GravityStrengthConnected`, `d3AlphaDecay`,
  `cooldownTime`). The new **`simulation.physics: 'auto' | 'manual'`** forces it either way;
  `'auto'` alongside explicit d3 options is legal — they seed the opening frame and auto takes over.
  Turning any knob by hand (a slider, a `set*` call, a preset) also leaves auto, permanently.
- **Auto only ever moves knobs you can see**, and the flyout sliders follow it as it re-tunes. It is
  force-layout only (inert under `tree` / `egoTree`), coalesces triggers that arrive together, skips
  changes too small to see, and never restarts a simulation that is paused.

#### Breaking

- **`PhysicsKnobs` gained two fields, `centering` and `settleTime`** — a widening, so code reading a
  knob bundle is fine, but code *constructing* one must now supply six values. `centering` drives
  the gravity strengths (`d3GravityStrengthConnected`, with `d3GravityStrength` following as a
  multiple); `settleTime` drives `d3AlphaDecay` **and** `cooldownTime` together, since moving either
  alone does nothing.
- **`PHYSICS_PRESETS.default` is gone**, along with `'default'` from `PhysicsPresetName`. It was an
  alias of `loose` rather than the library's actual defaults, and `Auto` replaces the concept — the
  flyout's preset row is now `[Auto] [Tight] [Loose]`. Both remaining presets gain `centering: 7`,
  reproducing the historical gravity (0.001 / 0.1) exactly; `loose` also keeps its four original
  values and the historical alpha decay (`settleTime: 2.25` → 0.05).
- **`PHYSICS_PRESETS.tight` is re-tuned to `friction: 45`, `settleTime: 3`** (from 58 / 2.25). Its
  old numbers paired the heaviest damping in the set with the shortest settle, which is a
  contradiction — damping is what makes a layout take longer to arrive — and the result was that
  clicking `Tight` moved the graph roughly half way to where `Tight` actually settles. The settled
  look is unaffected (`friction` shapes the approach; at rest, velocity is zero either way), and
  `tight` is still clearly the calmer preset.
- **`PHYSICS_KNOB_RANGES.linkDistance` is now `[40, 600]`** (was `[40, 260]`). The knob maps to
  pixels one-for-one, so every existing value is unchanged; only a UI rendering the slider's `max`
  sees a difference. The old ceiling made it impossible to put visible space between two large
  nodes — 260px leaves 140px between a pair of 120px discs.
- **Removed private API:** `Simulation.scaleSimulationOptions` and
  `Simulation.applyScalledSimulationOptions`, both `@private` and both dead (commented out at all
  three call sites). They were an abandoned earlier attempt at this feature.

### Physics is its own rail mode

- **Layout and simulation moved out of the View flyout into a Physics flyout**, opened by a new
  `Physics` slot on the mode rail. View keeps the grid and canvas switches (snap, highlight,
  freeze-on-drag, fit-on-expand/collapse); Physics carries the layout picker — a tile per layout,
  one click each, replacing the dropdown — and the simulation card (presets, live sliders,
  run/pause). Both are rail modes, so they exclude each other and the pointer-modes exactly as View
  always did.
- **New `UIManager.physicsFlyout` accessor** (`PhysicsFlyout`), alongside the existing
  `viewFlyout`. Both flyouts now share a base class and one DOM slot.
- `ModeStore`: `RailMode` gained `'physics'`, with a `FlyoutMode` union and an `isPointerMode`
  guard for the modes that own pointer tools. `toggleFlyout(mode)` / `isFlyoutActive(mode)`
  replace `toggleView()` / `isViewActive()`, which still work but are deprecated.
- **CSS hooks changed.** The flyout slot is `.pvt-flyout` (was `.pvt-viewflyout`) and each panel
  is `.pvt-flyout-panel.pvt-flyout-view` / `.pvt-flyout-physics`. The shared chrome — header,
  section label, icon, switch rows — is `.pvt-flyout-*` (was `.pvt-viewflyout-*`); the layout and
  simulation controls are `.pvt-physicsflyout-*`.

### The canvas background is a control

- **A `Background` card in the View flyout** picks the canvas pattern — `Grid`, `Dots`, `None`
  or `Image` — and the colours behind it: a neutral swatch row plus a custom picker, for the
  canvas and, under a pattern, for the grid lines. The first swatch is a reset that drops the
  override and hands the colour back to the theme, and the picker opens on the theme's own
  accent, so the row spends no slot reaching for it. Under `Image`, a URL or a file picked from
  the device, sized `Cover`, `Contain` or `Tile`.
- It writes nothing but classes and CSS custom properties on the canvas element —
  `pvt-bg-dots` / `pvt-bg-none` / `pvt-bg-image`, and `--pvt-bg`, `--pvt-graph-grid-color`,
  `--pvt-bg-image-url` / `-size` / `-repeat` — so every one of these looks is reachable from a
  stylesheet without the flyout. `Grid` is the stylesheet's default rather than a class of its
  own, so it is the absence of the other three.
- **Both flyouts now share their chrome.** The card box and the segmented button group hoisted
  into the `Flyout` base as `.pvt-flyout-card*` and `.pvt-flyout-btn-group*`; each flyout keeps
  a class of its own only where script or a spec reaches for the element.
- **Removed `--pvt-graph-grid-color-highlighted`.** *Highlight grid* thickens the grid lines
  rather than recolouring them, so nothing had read the variable and overriding it was a no-op.

### Tree layouts no longer need a perfect hierarchy

- **A cycle no longer costs you the tree layout.** A single back-edge used to disable all three tree
  layouts outright, with a "the graph contains a cycle" warning — which, for most real data, meant
  the feature was unavailable. The hierarchy is now built from a breadth-first **spanning tree**:
  the first edge to reach a node is its parent, an edge arriving at an already-placed node is drawn
  crossing levels like any other, and a node with two parents is claimed by exactly one instead of
  being laid out twice.
- **Disconnected graphs lay out too.** Each component the root cannot reach gets its own root
  (preferring one with no incoming edges) and the components are drawn side by side. Previously such
  nodes had no place in the hierarchy at all, and the tree forces — which fall back to `0` for a
  node they have no position for — quietly piled them onto the origin.
- **Nodes with no edges at all are parked out of the way.** Giving them a slot in the hierarchy put
  them on the root's own row, packed tight against it, reading as the root's children. They now fill
  the dead space beside the shallow levels at the trailing edge of the layout — space a tree leaves
  empty because it widens as it descends, and which is *inside* the layout's bounding box, so parking
  them there does not zoom the tree out. The radial layout gives them a ring of their own outside the
  last. Only nodes with no edges in *either* direction qualify, so no edge is left stretching from
  the tree to the parking area.
- **`Collision radius` stays live under a tree layout.** It is the one force a tree does not zero,
  and it goes on keeping neighbours apart along whichever axis the layout leaves free, so disabling
  it with the rest was wrong. Still disabled under the radial layout, which pins both axes.
- **Fixed: a node with no usable radius no longer blanks the layout.** A non-numeric
  `getCircleRadius()` — a custom node that has not measured itself yet — turned a measured gap into
  `NaN`, and from there the spacing multiplier and every coordinate derived from it.

### A tree can be re-rooted, and its shape declared

- **The Physics flyout picks the tree's root.** The `Root` row is a named menu — each finder,
  saying what it does, plus "the node I have selected", greyed out until exactly one node is
  selected — and once a node is pinned the row shows its label rather than a finder's name.
  `simulation.setTreeRoot({ rootId })` / `({ algorithm })` and `getTreeRoot()` are the runtime
  equivalent. A `rootId` naming a node that is not being laid out (filtered out, deleted, inside
  a collapsed cluster) is ignored for as long as that is true, and re-roots the tree the moment
  it comes back.
- **A named `rootId` is walked ignoring edge direction**, so any node can root a whole tree:
  pick a leaf and the graph re-hangs beneath it, with its former parent one level down.
  Following the arrows from a leaf would reach nothing and lay the rest of the graph out beside
  it as a second component. The edges are still drawn exactly as they are, so a link used the
  other way round renders as an arrow pointing up a level.
- **A layout whose arrows are not a hierarchy stops reading direction.** On data that
  *converges* — every leaf a source, all of them pointing at a few hubs, which is the shape of
  most provenance and "seen-with" data — no node reaches the graph along the arrows whichever
  finder is asked, and a directed walk leaves a comb of stubs with most edges flying across the
  layout. So when **no node at all** can cover half of its own component by following the
  arrows, the layout walks every edge both ways and re-roots at the middle of the graph. It is a
  fallback, and the test is about the graph rather than the root that was picked: where the
  arrows do form a hierarchy every finder keeps its own answer, and a graph of several separate
  hierarchies still comes out as a forest. This replaces the `flipEdgeDirection` option, which
  no single value could get right for two datasets at once.
- **New `layout.parentKey` / `layout.depthKey` let the data state the hierarchy** instead of it
  being inferred: the `node.data` key holding a node's parent id, and the key holding the row it
  sits on, counting from `0`. Both are unset by default and optional per node — a node with no
  declared parent gets one from the edges, a node with no declared row sits one below its parent
  — so a graph that declares neither is laid out exactly as it always was, and a graph that
  happens to carry a `depth` or `parent` field is unaffected until you name the key.
- A declared parent is honoured **whether or not an edge joins the pair**, which is how a node
  with several incoming edges says which one is its real parent, and how an edgeless node gets a
  place in the tree instead of the parking area — but such a branch is drawn with no line along
  it, because there is no edge there to draw. A declared row can only push a node **further
  down**: a row that is not below its parent's is clamped to `parent + 1` and a warning names
  how many were, and rows the data skips stay empty and take up real space, which is what makes
  a declared row mean anything. Declarations that name a node which is not being laid out, close
  a cycle, or hold something that is not a row number are dropped for that node — which falls
  back to the edges — with one warning tallying them. `rootId` outranks `parentKey`; `egoTree`
  ignores both.

### A tree layout works out its own spacing

- **`Auto` is the default for tree spacing.** A tree layout is sized from the canvas and never looks
  at how big its nodes are, so a tree of 10px dots and a tree of 40px avatars were laid out
  identically — and the second one overlapped. Auto now measures the tightest pair of neighbours on
  each axis, works out what their radii need (plus room for an arrowhead between levels), and scales
  `levelSpacing` / `siblingSpacing` to suit, re-deriving them whenever the graph changes. Exact
  rather than iterative: a gap scales linearly with its multiplier, so one correction pass is enough.
- **It never packs a tree tighter than the fitted layout**, only looser — so a graph that was never
  crowded is laid out exactly as before, bit for bit. And it never takes over a decision: a tree
  that sets either multiplier explicitly keeps it, and dragging either slider leaves auto for good.
  The new **`layout.spacing: 'auto' | 'manual'`** forces it either way, with
  `simulation.enableAutoTreeSpacing()` / `isAutoTreeSpacingEnabled()` to drive it at runtime.
- **In the radial layout both measurements drive the ring gap**, since a level always spans the full
  circle and pushing the rings out is the only way to relieve crowding within one.
- **The spacing ceiling is now `10×`, up from `4×`.** With auto able to report what a tree asks for,
  `4` turned out to be below what ordinary graphs need: 120 nodes want 4.9× between siblings, 200
  want 5.4×, a 100-level chain wants 6.1× between levels, and a 200-node radial tree wants 9.3×
  between rings. It stops at 10 because past that the view is fitted so far out that the extra room
  buys nothing a reader can use.

### A tree layout can be spread out by hand

- **Two spacing sliders for tree layouts.** A tree places its own nodes, so the physics knobs have
  nothing to do — they grey out, and until now that left no way to open up a cramped hierarchy. The
  Physics flyout now offers **Level distance** and **Sibling distance** in their place: multipliers
  on the canvas-fitted geometry (`0.5×`–`10×`), applied live and reframed when the drag ends. The
  inert simulation knobs are hidden rather than greyed while a tree is active; the run/pause toggle,
  which still bites, stays.
- **New tree layout options `levelSpacing` / `siblingSpacing`** (both default `1` — the fitted
  layout, unchanged), plus `simulation.setTreeSpacing()` / `getTreeSpacing()` to drive them at
  runtime. `siblingSpacing` has no meaning under `radial`, where a level always spans the full
  circle, and its slider is disabled there.
- **Fixed: a horizontal tree budgeted both its axes from the wrong canvas dimension** — depth was
  sized from the canvas *height* and breadth from its *width*, then swapped on assignment, so a
  left-to-right tree on a 1280×720 canvas got 720px for its levels and 1280px for its siblings.
- **Fixed: the radial force and the radial layout described different pictures.** The force used a
  hard-coded 100px per level while the layout divided `radialGap` across the tree's depth. It goes
  unnoticed on the main thread (radial pins both axes, so the force never gets a say), but the
  worker path is driven by the force alone — the same options drew two different layouts.
- **Fixed: a re-laid-out tree fought its own forces.** `forceX` / `forceY` / `forceRadial` cache
  their per-node target when initialised, so recomputing tree positions without re-registering them
  left every force pulling nodes back to the previous layout — visible as the pinned axis moving
  while siblings snapped back.

### The filter panel's facets can be declared

- **New `UI.filter.facets` replaces auto-derivation with a declaration** — exactly the fields
  you list, in the order you list them, with your labels used verbatim so they can come from a
  translation layer. Derivation is a good zero-config default for exploratory data but has no
  way of knowing which keys are facets and which are internals: a `uuid` becomes a dropdown with
  one option per node. Declared facets skip it entirely, so nothing churns as the data changes.
  **`UI.filter.excludeKeys`** is the cheap fix where derivation is nearly right.
- A facet's `key` is the key `queryEngine.setFilter(key, …)` uses, so the panel and programmatic
  filtering stay on the same footing. The types are `text`, `regex` (compiled
  case-insensitively, with an uncompilable pattern reported on the field), `select` /
  `multiselect` (options as an array, or a function resolved against the live graph),
  `numberRange` and `boolean`; `order` places a facet explicitly when the set is assembled from
  several places.
- **`accessor` and `predicate` cover the facets that are not a data key at all.** An `accessor`
  reads whatever you like — including a node's children, for "contains an attribute of type X" —
  and returning an array is matched by membership; a `predicate` decides membership itself and
  wins over `accessor` / `matchMode`. Either one that throws stops matching and warns once
  rather than taking the render down. Declared facets are handed down to an expanded cluster's
  subgraph, so they keep working there.

### The filter panel applies itself

- **The `Filter Graph` button is gone from the panel.** A pick or a tick commits the moment you
  make it, a text or pattern field a beat after the last keystroke, and `Enter` applies at once.
  The relationship layers and the canvas legend already worked this way; a form behind an apply
  button read wrong beside them, and it was the only place the panel could show one filter while
  the canvas had another. **Reset** still clears every attribute filter in one go, and the
  header pill that *opens* the panel keeps its name.
- **An unusable pattern is reported while you type**, rather than silently filtering nothing.
  Whatever was already applied stays applied until the pattern compiles.
- **A data change rebuilds the panel in place.** It used to append the rebuilt sections, leaving
  a second, blank copy of the form stacked under the first — the panel read one while you typed
  into the other — and the regenerated controls now come back holding the live filters.

### Every user write goes through a hook

- **Every mutation a user can perform is now proposed to your code first**, asynchronously, and
  the decision may fail: `onBeforeDelete`, `onBeforeNodeCreate`, `onBeforeEdgeCreate`,
  `onBeforeNodeEditCommit` and `onBeforeEdgeEditCommit`. `false` vetoes; a returned object
  narrows what happens. Absent a hook the behaviour is unchanged, and **programmatic** mutation
  (`graph.addNode()`, `removeNode()`, `removeEdge()`) never invokes them, so your own code
  driving the model is not gated by your own hook.
- **`onBeforeDelete` receives the whole consequence of the gesture**, resolved by the library:
  the elements the user named plus `cascadingEdges`, the edges that removing those nodes would
  destroy. The two never overlap, so each can be persisted exactly once. Narrowing is per kind —
  a supplied array replaces that kind's requested set, an omitted key leaves it as requested —
  and a veto removes nothing, fires no `nodeRemove` / `edgeRemove` / `noteRemove`, and leaves
  the selection intact. `ctx.confirm()` opens the library's own confirmation modal (resolving
  `false` on every cancel path) and `ctx.origin` says which affordance asked.
- **`isValidConnection` marks a connect target invalid live**, on every hover while connecting —
  sync and cheap — and the before-create hook is not consulted for a target it rejects.
- **An accepted edit commit announces itself on the data bus** — `nodeChange` / `edgeChange`
  with `previousData` and `nextData` — and repaints straight away; a refused one changes nothing
  at all.
- **`editors.<editor>.enabled` removes an affordance rather than vetoing it**, which is the
  right answer when an operation is *never* allowed: `deletion`, `nodeCreator`, `nodeEditor` and
  `edgeEditor` each drop their buttons and menu entries. `editors.nodeEditor.fields` /
  `edgeEditor.fields` declare the form the default modal builds; a custom body owns the draft
  and mutates `session.draft` as the user types.

### Sidebar panels: a real lifecycle

- **`UI.extraPanels` is now the declarative form of a live registry.** `graph.UIManager.addPanel(panel)`
  registers a panel at any point in the graph's life — before or after `graphReady`, or from a
  plugin's `install` via `ctx.addPanel` — and returns a disposer. Alongside it:
  `removePanel(id)`, `refreshPanel(id?)` and `getPanels()`. `ExtraPanel` gains `id` (auto-generated
  when omitted), `order` and `reactive`; `title` became optional.
- **`ExtraPanel.render` and `ExtraPanel.title` are re-invoked on every selection change**, with the
  selected `Node` / `Edge`, a `Node[]` / `Edge[]` for a multi-selection, or `null` when nothing is
  selected — the contract the interface has always documented. They used to be resolved once, at
  mount, with `null`, so a panel documented as a function of the selection could never see one.
  Each transition renders exactly once. A panel that worked around the old behaviour by caching its
  own element keeps working (a returned element that is already mounted is left in place, so focus
  and scroll position inside a panel survive a re-render); pass `reactive: false` to pin a panel to
  a single render, and refresh it explicitly when its own data changes.
- Both hooks also receive a **handle on the panel itself** (`{ id, refresh(), remove() }`) as a
  second argument, so a panel can re-render or unregister itself from its own event handlers.
- **Extra-panel titles render again.** The B3 chrome hid every sidebar panel header, which silently
  swallowed `ExtraPanel.title`; it is shown whenever it resolves to content (a panel with no title
  has no header row).

### Content renderers can be asynchronous

- **Every consumer content hook may now return a `Promise`.** That is
  `mainHeader.render`, `propertiesPanel.render` / `nodePropertiesMap` / `edgePropertiesMap`,
  `neighborsPanel.render`, `ExtraPanel.title` / `render`, and the tooltip's `render` /
  `renderNodeExtra` / `renderEdgeExtra` / `nodePropertiesMap` / `edgePropertiesMap`. The library
  owns the three parts a consumer cannot: it mounts a placeholder while the promise is pending,
  swaps the content in on resolve, and **drops a result whose slot has since gone away** — so a
  fetch started for one node can never land in a tooltip or panel describing another. Only the most
  recent render for a surface can commit, whatever order they resolve in.
- **Returning a promise used to render the literal text `{}`.** `tryResolveHTMLElement`
  stringified it. Async hooks now render their content; the hooks that remain synchronous
  (`HeaderMapEntry.title` / `subtitle`, `PropertyEntry.name` / `value`) warn on the console
  instead of painting `{}`.
- Every content hook receives a **`RenderContext`** as its last argument — `{ signal, isStale() }`.
  The signal is aborted when a render is superseded or the graph is destroyed, so a forwarded
  `fetch` is cancelled rather than leaked. Existing one-argument callbacks are unaffected.
- **New `UI.asyncContent`** (`{ placeholder, error }`) overrides the themed skeleton and the
  error line, per surface via a factory argument.
- **Synchronous hooks are byte-for-byte unchanged** — same call, same frame, no placeholder and
  no wrapper element.
- Internal: `tryResolveArray` was removed (it had no remaining callers).

### Smaller things

- **A node label can opt out of truncation.** `textTruncate: false` — as a default, per node
  type or per node — draws the whole label instead of shortening it with a middle ellipsis. A
  full label usually spills past the node's shape, so it is drawn on the same themed pill as a
  floated label; pair it with `textVerticalShift` to move it clear. Edge labels are never
  truncated.
- **Plural selection setters:** `graph.selectElements(elements)` replaces the selection,
  `addToSelection(nodes)` / `removeFromSelection(nodes)` amend it. The data table is built on
  them.
- **New exports:** `minimap` and `tableColumns` (both also attached to the browser global), plus
  the types `MinimapOptions`, `MinimapPosition`, `GraphBounds`, `ViewportTarget`, `TableOptions`,
  `TableColumn`, `TableTab`, `TableSortDirection`, `TableExportFormat`, `TableVisibility`,
  `DockTab`, `DockTabHandle` and `NodeBorderBox`.

### Fixed

- **A `styleCb` declared on a *default* style block is finally called.**
  `render.defaultNodeStyle`, `defaultEdgeStyle` and `defaultLabelStyle` each accepted one that
  no drawer ever invoked. There are now two distinct roles, documented on the options: on an
  element's **own** style a `styleCb` wins outright and the style map is skipped; on
  `render.default*Style` it is the *computed form of the default slot* — it fills only what
  nothing narrower set, and loses to both the element's style and the style map. Specificity
  ordering, not callback-beats-static. Inert for a graph that declares none.
- **A style holding a function no longer breaks the simulation worker.** A resolvable channel
  carrying a callback threw `DataCloneError` for the whole `postMessage` payload, taking the
  simulation down with it. Functions are stripped from the node and edge style DTOs — no force
  reads the style anyway.
- **`Filter Graph` no longer wipes filters the form doesn't own.** It called `resetFilters()`
  before writing its own, which cost the legend its toggles on every apply; it now calls
  `replaceFilters(ownedKeys, ...)` and replaces only its own keys.
- **A declared badge colour beats the themed default.** It was written as a `fill` *attribute*,
  which loses to any stylesheet rule, so every badge silently wore the theme's colour.
- **`icons.selectElement` has a real size.** It was a single-quoted template holding
  `${fixedPreviewSize}`, so the placeholder reached the SVG verbatim and the browser rejected
  its `width` and `height` — logged by the tooltip button and the Physics root picker.
- **A scroll-into-view no longer shifts the canvas chrome.** The canvas box clipped with
  `overflow: hidden`, which is still scrollable, so bringing an element inside a closed slide
  panel into view could slide the whole chrome across; it is `overflow: clip` now.
- **Clicking a physics preset now re-lays-out the graph instead of nudging it.** A preset or `Auto`
  click reheats the simulation at full strength, where it used to get half of a fresh layout's heat
  and stop half way — the reason the same preset had to be clicked several times before its effect
  showed. Measured, one click now covers 87-99% of the distance to the preset's own equilibrium,
  against 60% before. Dragging a slider keeps the gentler reheat it always had, and `Auto`'s
  background re-tuning is unchanged.
- **Clicking `Auto` always does something.** Auto skips re-tunes too small to see, which is right
  for a background re-tune fired by a graph change but made the *button* a no-op whenever auto's
  answer happened to sit near the current knobs. An explicit click now always applies and reheats.
- **A simulation run gets the settling time it was promised at any frame rate.** `cooldownTime` was
  compared against wall-clock while `d3AlphaDecay` is per tick, so a graph rendering below 60fps had
  its run truncated — the heavy graphs, which need settling most, got the least of it. The budget is
  now counted in ticks (identical at 60fps), with the wall-clock limit kept as a backstop so a
  hidden or throttled tab still stops.
- **`ForceGravity` skipped nodes at rest.** It guarded its accumulation on `node.vx && node.x`
  rather than on the values being present, so a node sitting exactly on the centring axis, or
  momentarily at rest, silently received no centring pull at all.
- **The physics is tuned against the container, not the canvas.** Chrome opening and closing —
  the dock, the sidebar — could change what a re-layout produced, and a zero-area container
  zeroed every force.
- **The filter pill counted a cluster's children as hidden nodes**, reading "6 hidden" on a graph
  where one node had been filtered out. Only this graph's own nodes are counted.
- **An all-numeric derived filter field renders as a min/max range again**, instead of degrading
  to a free-text box.
- **An off-screen selection no longer dims the canvas.** `Simulation.destroy()` is also wired
  into `Graph.destroy()`, so the container observer is released with the graph.
- **An overlong sidebar scrolls instead of stretching the layout past the viewport** — the grid's
  `1fr` row floored at the sidebar's content height, so `overflow-y` never engaged.
- **`PivotickDropdown` leaked its document listeners:** `destroy()` removed only the root, so
  every scroll went on measuring a detached node.
- **The table's column picker opens where it can be seen.** It anchored to the whole dock and
  landed off-screen behind an overflow clip; it now anchors to its button in viewport
  coordinates, opens upwards, and closes on outside click or `Escape`.
- **A dock pane's controls are rebuilt on `refresh()`, not just its body.** A pane's controls
  usually *are* its view switch, so a body-only refresh left the switch marking the view you had
  just left.
- **The dock's accents follow the theme.** They pointed at an undefined `--pvt-primary-color` and
  so drew a hard-coded blue; they now use `--pvt-theme-primary`.
- **Six dead CSS variables point at ones that exist.** `--pvt-label-font`, `--pvt-modal-text`,
  `--pvt-danger` and `--pvt-text-color` were never declared, so labels ignored the theme font and
  three colours silently inherited; `--pvt-sidebar-collapse-border-color` is now declared, giving
  that control the border it always asked for.
- **The bottom-left legend keeps clear of the mode rail and the sidebar's collapse toggle**,
  capping its height against the rail and cutting the list on a row boundary rather than growing
  up underneath it.
- **A note is added where the menu was opened**, not where its entry was clicked.
- **Note context-menu overrides are merged from `menuNote`**, not `menuCanvas`.
- **An edited edge's label repaints in place** instead of on the next move — a freshly rendered
  label carries no transform until a tick places it.
- **An edit modal's custom body is built once, not twice.**
- **An updated edge's `previousData` is read from the edge map**, not the node map.

## 1.5.0 — 2026-07-29

Two headline changes: a security-hardening pass over everything reachable from untrusted
graph data, and the replacement of the default `full`-mode chrome with the mode-driven
"B3" layout. Both carry breaking changes — see the migration table at the end.

## Security (breaking)

Reported by Jeroen Pinoy. The new [security guide](./docs/security.md) documents the
data → DOM boundary and the options that remain trusted-HTML sinks.

- **A `string` never renders as markup.** `tryResolveHTMLElement` — behind extra panels,
  custom context-menu entries, and the `render` hooks of the main header, properties panel
  and tooltip — parsed any string as HTML and appended it live. Strings now resolve to
  text; return an `HTMLElement` to render your own markup. (Property values already
  changed in 1.4.0; this extends the rule to every `string | HTMLElement` option.)
- `style.svgIcon` is sanitized (DOMPurify SVG profile) before insertion, for node icons
  and UI icons alike, so handlers, `<script>` and `<foreignObject>` are stripped.
- `style.imagePath` and property links are restricted to the `http:`, `https:`, `data:`
  and `blob:` schemes — one shared scheme checker — blocking `javascript:` payloads and
  render-triggered outbound requests.
- Node name and description render as text in the edit-node and inspect-node modals.
- The Markdown node-reference renderer escapes `nodeName`.
- Recursive walks over caller-supplied data are iterative and bounded: `hasCycle`,
  `findMaxReachabilityRoot` and `JsonViewer` no longer overflow the stack on a long path
  or a deep/circular data bag, reachability is capped, and the JSON tab reports cycles
  instead of throwing.
- Node-id lookups in the tree layout and cycle check are keyed by `Map`, so a node named
  `__proto__` or `constructor` is no longer dropped from the layout or resolved to an
  inherited member. Edges whose source is outside the node set are guarded.

## B3 mode-driven chrome (breaking)

The default `full`-mode chrome was replaced with the mode-driven "B3" layout: a left
**mode rail** (Select / Create / View), **contextual tool panels** that swap with the
active mode, a **View flyout** consolidating layout / physics / grid settings, a
restyled top bar and viewport rail, and a selection sidebar with a clear-selection
control and a **bulk-action row**.

### Removed (breaking)

- `GraphControls` and `GraphToolbar` components, their `UIManager.UI_ELEMENTS` rows,
  `Layout` slots, and SCSS.
- `UIManager.graphControls` and `UIManager.graphToolbar` getters.
- The `UI.selectionMenu` option. Per-node actions live in the right-click
  `contextMenu`; multi-selection actions moved to the sidebar bulk-action row.
- The `e` "Edit Graph" toggle (superseded by the Create mode).

### Renamed

- `UIManager.graphNaviation` → `UIManager.graphNavigation` (fixes a long-standing typo).

### Added

- New `UIManager` accessors: `modeRail`, `toolPanel`, `viewFlyout`.
- `Simulation` physics setters, each mapping a 0–100 knob to the real force domain and
  reheating the simulation: `setRepulsion`, `setLinkDistance`, `setCollisionRadius`,
  `setFriction`, plus `applyPhysicsPreset('tight' | 'loose' | 'default')`.
- Sidebar clear-selection control and bulk-action row (Pin / Unpin / Hide / Delete
  functional; Group / Ungroup / Isolate / Bulk-edit shown disabled, "SOON").
- `UI.modeRail` — `{ explore?, enrich? }`, both `false` by default. The not-yet-shipped
  data-zone modes stay hidden from the rail unless opted in, where they appear as
  disabled "SOON" slots.
- A reusable `Typeahead` component, wired to `[[node]]` references in note content.
- Notes snap to the grid while dragging when grid-snapping is on.
- The tool panel is collapsible, and the rail reflects the active tool.
- B3 chrome controls are keyboard-focusable and expose their toggle state.

### Changed

- The Notes and Filters slide panels are mutually exclusive.
- Modals, slide panels, context menus and tooltips are rounded and bordered to match the
  chrome; the top bar is a true transparent overlay with the graph rendering behind it.

### Fixed

- The neighbours panel no longer rebuilds the ego-graph mid-unselect (fixes a zoom crash
  and a shadowlink leak), and the tooltip no longer leaks a shadowlink-container SVG on
  every rebuild.
- The selection list is cleared before `unselect` events are emitted, and the canvas
  repaints when it is cleared.
- The View flyout resyncs its run/pause button when the slow-tick watchdog disables
  physics.
- Lasso outline styling and screen → graph mapping restored, as were the edit-tool canvas
  cursors dropped with the classic toolbar.
- The Edit-node tool is disabled without a selection and reopens after being closed.
- The picker input no longer inherits form styling; its dropdown is themed.
- Body-portaled roots (typeahead, dropdown, context menu) use the themed scrollbar.
- The decorative grid pitch matches the snap `gridSize`.
- The focus icon no longer renders as a black square.

### Performance

- Ego-graph construction is capped at 50 neighbours.
- Dimmed nodes and edges no longer apply a grayscale filter.

### Migration

| Before | After |
|---|---|
| `graph.UIManager.graphControls` | Layout/physics moved to the View flyout — `graph.UIManager.viewFlyout` |
| `graph.UIManager.graphToolbar` | Select/Create tools — `graph.UIManager.toolPanel` / `graph.UIManager.modeRail` |
| `graph.UIManager.graphNaviation` | `graph.UIManager.graphNavigation` |
| `UI.selectionMenu` (per-node) | `UI.contextMenu` |
| `UI.selectionMenu` (multi-select) | Sidebar bulk-action row |
| `render: () => '<b>hi</b>'` on any `string \| HTMLElement` option | Renders as text — return an `HTMLElement` for markup |

See the [UI docs](./docs/ui.md) for the current control surface and the
[security guide](./docs/security.md) for the data → DOM boundary.
