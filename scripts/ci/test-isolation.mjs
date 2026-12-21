import './core/isolate.mjs'
// The tests leave the person's own data as it is (issue #47). A stand-in "real" home, with a registry and a configuration in it, and variables pointing at it
// as a developer might have exported them. Run: node --test scripts/ci/test-isolation.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertIsolated } from './core/isolate.mjs'

const isolate = new URL('./core/isolate.mjs', import.meta.url).href
const storage = new URL('../../app/storage.mjs', import.meta.url).href
function person() {
  const home = mkdtempSync(join(tmpdir(), 'myrmind-person-'))
  for (const [dir, name, body] of [['.local/share/myrmind', 'projects.json', '{"version":2,"projects":{"u-mine":{"path":"/mine","choice":"external"}}}'], ['.config/myrmind', 'config.json', '{"version":1,"providers":[],"models":[]}']]) {
    mkdirSync(join(home, dir), { recursive: true })
    writeFileSync(join(home, dir, name), body)
  }
  const env = { ...process.env, HOME: home, USERPROFILE: home, MYRMIND_HOME: join(home, '.local/share/myrmind'), MYRMIND_CONFIG_HOME: join(home, '.config/myrmind') }
  delete env.NODE_TEST_CONTEXT
  const snapshot = () => readdirSync(home, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => `${join(e.parentPath, e.name)} ${readFileSync(join(e.parentPath, e.name), 'base64')}`).sort()
  return { home, env, snapshot, before: snapshot() }
}
const run = (env, code) => spawnSync(process.execPath, ['--input-type=module', '-e', code], { env, encoding: 'utf8' })

test('the test file that wrote in the real registry now leaves a stand-in one byte for byte, with nothing added, run twice', () => {
  const p = person()
  for (let i = 0; i < 2; i++) {
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('./test-extension.mjs', import.meta.url))], { env: p.env, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stdout.slice(-2000) + r.stderr.slice(-2000))
  }
  assert.deepEqual(p.snapshot(), p.before)
})

test('a test that removes the MYRMIND variables still does not reach the person\'s folders', () => {
  const p = person()
  const r = run(p.env, `await import(${JSON.stringify(isolate)}); delete process.env.MYRMIND_HOME; delete process.env.MYRMIND_CONFIG_HOME
    const s = await import(${JSON.stringify(storage)}); const { mkdtempSync } = await import('node:fs'); const { tmpdir } = await import('node:os')
    s.choose(mkdtempSync(tmpdir() + '/w-'), 'external'); console.log(s.home())`)
  assert.equal(r.status, 0, r.stderr)
  assert.ok(!r.stdout.startsWith(p.home))
  assert.deepEqual(p.snapshot(), p.before)
})

test('isolation that is lost fails the run explicitly', () => {
  const r = run(person().env, `await import(${JSON.stringify(isolate)}); const { userInfo } = await import('node:os'); process.env.HOME = process.env.USERPROFILE = userInfo().homedir`)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /test isolation lost: HOME is the real one/)
  assert.doesNotThrow(assertIsolated)
})
