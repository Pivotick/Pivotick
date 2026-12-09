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
tool goes back to **Select** once the drawing is made. The panel sets the colour, fill, line,
opacity and text size of the selected drawing.

## What you can do

- **Sections** hold what is inside them when drawn or resized: nodes, notes, shapes and
  smaller sections move with the section. Drop something in to add it; right-click
  **Take in everything inside** to gather what lies under it.
- **Arrows** join nodes, notes or drawings and follow them. Drag the dot in the middle of a
  segment to add a bend.
- **Shapes** come in ten outlines and can hold a picture, fitted or filling the shape.
- **Text** is written straight on the canvas: double-click a drawing to edit it.
- Right-click a drawing to duplicate, delete or detach it, or to change which one is in
  front. **Bring to front** puts it above the nodes.
- The Pivotick lasso selects drawings too, and every change can be undone.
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
