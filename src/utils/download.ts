/**
 * Hand a file to the browser's download.
 *
 * Returns `false` when the download could not be started — a sandboxed iframe (which is
 * how the docs gallery embeds examples) can block `<a download>` outright, and a button
 * that silently does nothing is worse than one that says so.
 */
export function downloadBlob(filename: string, blob: Blob): boolean {
    try {
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = filename
        anchor.style.display = 'none'
        document.body.appendChild(anchor)
        anchor.click()
        anchor.remove()
        // Revoked on a later task so the navigation has taken the URL first.
        setTimeout(() => URL.revokeObjectURL(url), 0)
        return true
    } catch (error) {
        console.warn(`Pivotick: the download of ${filename} could not start.`, error)
        return false
    }
}
