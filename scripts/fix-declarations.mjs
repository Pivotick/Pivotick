// Make the emitted declarations resolvable by any consumer. tsc copies two kinds
// of import from src/ as written, and both break a consumer that checks them:
// - a stylesheet imported for its side effect points at a .scss the package does
//   not ship (an error under noUncheckedSideEffectImports, on by default in TS 7);
// - a relative import without an extension does not resolve under node16/nodenext,
//   which read these files as ES modules ("type": "module"), so every export would
//   be `any`. It gets `.js` or `/index.js`, whichever declaration file exists.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { dirname, join, resolve } from 'path'

const root = 'dist/types'
const styleImport = /^import\s+['"][^'"]+\.(?:scss|sass|css)['"];?\r?\n/gm
const relativeSpecifier = /(\bfrom\s+|\bimport\s*\(\s*)(['"])(\.{1,2}\/[^'"]*)\2/g
const hasExtension = /\.(?:[cm]?js|json)$/

function declarationFiles(dir) {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) return declarationFiles(path)
        return path.endsWith('.d.ts') ? [path] : []
    })
}

const unresolved = []
for (const file of declarationFiles(root)) {
    const source = readFileSync(file, 'utf8')
    const fixed = source
        .replace(styleImport, '')
        .replace(relativeSpecifier, (match, lead, quote, specifier) => {
            if (hasExtension.test(specifier)) return match
            const target = resolve(dirname(file), specifier)
            if (existsSync(`${target}.d.ts`)) return `${lead}${quote}${specifier}.js${quote}`
            if (existsSync(join(target, 'index.d.ts'))) return `${lead}${quote}${specifier}/index.js${quote}`
            unresolved.push(`${file}: ${specifier}`)
            return match
        })
    if (fixed !== source) writeFileSync(file, fixed)
}

if (unresolved.length) {
    console.error(`fix-declarations: ${unresolved.length} relative import(s) match no declaration file:`)
    for (const entry of unresolved) console.error(`  ${entry}`)
    process.exit(1)
}
