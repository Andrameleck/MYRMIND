// Read-only fingerprint of the user's MYRMIND data, taken before and after an installation: one line per file, `sha256  path`, on stdout. The scope (what is read,
// what is not) is said on stderr. Nothing is opened for writing. Anything that can not be read stops the check: a part silently skipped would look unchanged.
import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { userDataScope } from './user-data-scope.mjs'

const absent = e => e.code === 'ENOENT' || e.code === 'ENOTDIR'
let scope
try { scope = userDataScope() } catch (e) { console.error(`user-data: ${e.message}`); process.exit(1) }
const { roots, excluded } = scope

let files = 0, links = 0
function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (excluded.has(p)) continue
    if (e.isDirectory()) walk(p)
    else if (e.isFile()) { files++; console.log(`${createHash('sha256').update(readFileSync(p)).digest('hex')}  ${p}`) }
    else if (e.isSymbolicLink()) links++
  }
}
for (const r of roots) {
  try { if (!lstatSync(r).isSymbolicLink() || statSync(r).isDirectory()) walk(r); console.error(`user-data: read ${r}`) } catch (e) {
    if (!absent(e)) { console.error(`user-data: can not be read: ${r}: ${e.message}`); process.exit(1) }
    console.error(`user-data: absent ${r}`)
  }
}
console.error(`user-data: ${files} files fingerprinted; ${links} symbolic links not followed`)
console.error(`user-data: NOT covered: ${[...excluded].join(', ')}; the state VS Code keeps itself (workspaceState, globalState, secret storage, settings), on this machine or on the client of a remote session; projects the registry does not know`)
