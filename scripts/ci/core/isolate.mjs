// Every test file imports this FIRST (scripts/ci/test-ci-coverage.mjs checks it): a test never reads or writes the person's own folders (issue #47).
// HOME itself is replaced, so that a test which removes a MYRMIND variable falls back to a fake folder, never to the real one. Variables a developer had
// exported are replaced too.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { join, resolve, sep } from 'node:path'

/** The person's real home, from the system and not from the environment. */
const real = resolve(userInfo().homedir)
const system = tmpdir()
const base = mkdtempSync(join(system, 'myrmind-isolated-'))
// The temporary folders of this process live INSIDE `base` (tmpdir() reads these variables each time it is called): one removal at the end takes them all, and no test has to clean up after itself.
const scratch = join(base, 'tmp'); mkdirSync(scratch)
process.env.TMPDIR = process.env.TEMP = process.env.TMP = scratch
process.env.HOME = process.env.USERPROFILE = base
process.env.MYRMIND_HOME = join(base, '.local', 'share', 'myrmind')
process.env.MYRMIND_CONFIG_HOME = join(base, '.config', 'myrmind')

const inside = (path, dir) => resolve(path) === dir || resolve(path).startsWith(dir + sep)
/** Throws unless the folders MYRMIND would use now are not the person's. */
export function assertIsolated() {
  const bad = []
  if (resolve(homedir()) === real) bad.push(`HOME is the real one (${real})`)
  for (const name of ['MYRMIND_HOME', 'MYRMIND_CONFIG_HOME']) {
    const value = process.env[name]
    if (value !== undefined && [join(real, '.local', 'share', 'myrmind'), join(real, '.config')].some(d => inside(value, d))) bad.push(`${name} points into the real folders (${value})`)
  }
  if (bad.length) throw new Error(`test isolation lost: ${bad.join('; ')}`)
}
assertIsolated()
// Checked again when the file ends: a test that gave the real folders back to the ones after it fails the run.
process.on('exit', () => {
  try { assertIsolated() } catch (error) { process.stderr.write(`${/** @type {any} */ (error).message}\n`); process.exitCode = 1 }
  removeBase()
})
/** Removes this process's own folder, and only that: a direct child of the system's temporary folder, made by this file a moment ago. Never anything else, never the real folders. */
function removeBase() {
  try { if (resolve(base, '..') === resolve(system) && base.includes('myrmind-isolated-') && !inside(base, real)) rmSync(base, { recursive: true, force: true }) } catch { /* a leftover is not a failure of the test */ }
}
// An interruption ends the process through the same door, so the folder goes too (a SIGKILL or a power cut cannot be handled: its folder stays, and is the one thing to remove by hand).
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) process.on(signal, () => process.exit(code))
