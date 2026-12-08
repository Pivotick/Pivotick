/**
 * The file formats {@link GraphExport} writes. `svg` stays vector and editable; the other
 * three are the same drawing rasterised by the browser.
 *
 * @category Main Options
 */
export type ExportFormat = 'svg' | 'png' | 'jpeg' | 'webp'

/**
 * Which part of the graph an export frames.
 *
 * - `'graph'` — everything drawn, whatever is on screen, with {@link ExportOptions.padding} around it.
 * - `'viewport'` — exactly what the canvas shows right now, at its size.
 *
 * @category Main Options
 */
export type ExportArea = 'graph' | 'viewport'

/**
 * `graph.exporter.toBlob(options)` and its siblings — what to write and how.
 *
 * The export is a picture of the graph *as it is drawn*: the current styles, theme, level
 * of detail, selection and filters. Chrome around the graph (the grid, the toolbars, a
 * shadow edge mid-drag, the selection box) is left out.
 *
 * @category Main Options
 */
export interface ExportOptions {
    /** @default 'png' */
    format?: ExportFormat
    /** @default 'graph' */
    area?: ExportArea
    /**
     * Size of the output relative to the screen: `1` is the size the graph is drawn at now,
     * `2` twice that. A raster format is also multiplied by `devicePixelRatio`, so a PNG
     * taken on a high-density screen is as sharp as the screen.
     *
     * A raster is capped at what a browser canvas can hold (16384px a side); a larger
     * request is scaled down to fit, with a console warning.
     * @default 1
     */
    scale?: number
    /**
     * Room around the graph, in screen pixels. Ignored for `area: 'viewport'`.
     * @default 24
     */
    padding?: number
    /**
     * What is behind the graph. `'canvas'` is the canvas colour the theme (or the View
     * flyout) paints; `'transparent'` is nothing; any other string is a CSS colour.
     * JPEG has no transparency, so `'transparent'` writes white there.
     * @default 'canvas'
     */
    background?: 'canvas' | 'transparent' | string
    /**
     * Encoder quality for `jpeg` and `webp`, from 0 to 1.
     * @default 0.92
     */
    quality?: number
    /**
     * The file name `download` gives the browser, without the extension.
     * @default the graph's app id
     */
    filename?: string
}
