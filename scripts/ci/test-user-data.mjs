// The check of the user's data at delivery (scripts/user-data.mjs): what it covers is said, what it can not read stops it. Fake homes only.
// Run: node --test scripts/ci/test-user-data.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../user-data.mjs', import.meta.url))
function machine(registry) {
  const home = mkdtempSync(join(tmpdir(), 'myrmind-userdata-'))
  const data = join(home, 'data'), project = join(home, 'project')
  for (const d of [data, join(data, 'codex-home'), join(project, '.myrmind', 'engine')]) mkdirSync(d, { recursive: true })
  writeFileSync(join(data, 'codex-home', 'auth.json'), '{}')
  writeFileSync(join(project, '.myrmind', 'engine', 'kept.txt'), 'x')
  if (registry !== null) writeFileSync(join(data, 'projects.json'), registry ?? JSON.stringify({ projects: { a: { path: project } } }))
  return spawnSync(process.execPath, [script], { encoding: 'utf8', env: { ...process.env, HOME: home, MYRMIND_HOME: data } })
}

test('the files are fingerprinted, the providers homes are not, and the scope is said', () => {
  const r = machine()
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /projects\.json/)
  assert.match(r.stdout, /kept\.txt/, 'a folder named engine inside a project is data like any other')
  assert.doesNotMatch(r.stdout, /auth\.json/)
  assert.match(r.stderr, /NOT covered:.*codex-home.*workspaceState/)
  assert.match(r.stderr, /absent .*agent-harness/)
})

test('no registry is a new machine; a registry that can not be read fails the check', () => {
  assert.equal(machine(null).status, 0)
  for (const bad of ['{"projects":', '{}', 'null']) {
    const r = machine(bad)
    assert.equal(r.status, 1, bad)
    assert.match(r.stderr, /registry of projects can not be read/)
  }
})
