import type { Graph } from '../../Graph'
import type { Note } from '../../Note'
import { renderMarkdown } from './markdown/markdown'
import { bindInteractions } from './markdown/markdownInteractions'
import { resolveReferences } from './markdown/markdownResolvers'


export class NoteContentRenderer {

    private graph: Graph

    constructor(graph: Graph) {
        this.graph = graph
    }

    public render(note: Note, container: HTMLElement): void {
        this.renderText(note.content as string, container)
    }

    /**
     * Render Markdown into `container` as a note's content is: sanitised, its `[[…]]`
     * node references resolved, and live to hover and click. A drawing's text goes
     * through here too, so the two read alike; it keeps the line breaks typed (`breaks`).
     */
    public renderText(text: string, container: HTMLElement, breaks = false): void {
        container.innerHTML = renderMarkdown(text, breaks)

        resolveReferences(
            container,
            this.graph
        )

        bindInteractions(
            container,
            this.graph
        )
    }
}