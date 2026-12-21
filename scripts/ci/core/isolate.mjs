// Every test file imports this FIRST (scripts/ci/test-ci-coverage.mjs checks it): a test never reads or writes the person's own folders (issue #47).
// HOME itself is replaced, so that a test which removes a MYRMIND variable falls back to a fake folder, never to the real one. Variables a developer had
// exported are replaced too.
import { mkdtempSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { join, resolve, sep } from 'node:path'

/** The person's real home, from the system and not from the environment. */
const real = resolve(userInfo().homedir)
const base = mkdtempSync(join(tmpdir(), 'myrmind-isolated-'))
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
process.on('exit', () => { try { assertIsolated() } catch (error) { process.stderr.write(`${/** @type {any} */ (error).message}\n`); process.exitCode = 1 } })
