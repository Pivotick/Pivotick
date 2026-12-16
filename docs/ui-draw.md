# Drawing

Draw on top of the graph to explain it: frame a group of nodes in a **section**, point at
something with an **arrow**, add a **shape** or a **text**, or draw by hand with the **pen**.
Drawings are annotations: they stay out of the table, the filters and the physics.

Turn it on with `UI.draw`:

```ts
const options = {
    UI: {
        draw: { enabled: true },
    },
}
```

The **Draw** button then appears in the mode rail. Pick a tool, drag on the canvas, and the
tool goes back to **Select** once the drawing is made. The panel styles the selected
drawing: colour, fill (even, hatched or dotted), line width and style, a hand-drawn look,
opacity, shadow, and its text's size, font, alignment and colour. With several drawings
selected, it changes what they share on all of them at once.

## What you can do

- **Sections** hold what is inside them when drawn or resized: nodes, notes, shapes and
  smaller sections move with the section. Drop something in to add it; right-click
  **Take in everything inside** to gather what lies under it.
- **Arrows** join nodes, notes or drawings and follow them. Over a target, its connection
  points show: drop an end on one to fix it there, anywhere else on the target to let it
  float and face the other end. Drag the dot in the middle of a
  segment to add a bend. An **elbow** arrow keeps to level and upright legs, as in
  draw.io: drag the grip in the middle of a leg to slide it across, and double-click a
  grip for the automatic route again. Their heads can be open, filled, a dot, a diamond or a bar, and
  dashes can run along them to show a flow. A pen stroke can carry heads too.
- **Shapes** come in sixteen outlines and can hold a picture, fitted or filling the shape.
- **Text** is written straight on the canvas: double-click a drawing to edit it. It is
  Markdown, as in a note: type `[[` to reference a node, and click the reference to
  select it.
- Right-click a drawing to duplicate, delete or detach it, or to change which one is in
  front. **Bring to front** puts it above the nodes.
- **Shift**+click adds a drawing to the selection; the small arrow on **Select** opens a
  lasso for drawings. Every change can be undone.
- **View → Show drawings** hides them all.

## In data

Drawings are part of the graph data, so they load with it and the JSON export saves them:

```ts
const data = {
    nodes: [{ id: 'a' }, { id: 'b' }],
    edges: [],
    drawings: [
        { id: 'frame', kind: 'section', text: 'Team', x: 0, y: 0, width: 300, height: 200 },
        { id: 'tip', kind: 'arrow', from: { x: -80, y: -60 }, to: { node: 'a' } },
    ],
}
```

From code, use `graph.addDrawing()`, `graph.getDrawing(id)` and `graph.drawingManager`.
The image export includes the drawings.
