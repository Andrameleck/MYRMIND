// The CI runs every deterministic test of scripts/ci, found by name, and no test calls a real model.
// Run: node --test scripts/ci/test-ci-coverage.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..')
const workflow = readFileSync(join(root, '.github', 'workflows', 'test.yml'), 'utf8')
const tests = readdirSync(here).filter(f => /^test-.*\.mjs$/.test(f))

test('the core job runs the tests by pattern, not by a list of files', () => {
  const runs = workflow.split('\n').filter(l => /node --test/.test(l))
  assert.ok(runs.some(l => l.includes('"scripts/ci/test-*.mjs"')), 'a run uses the pattern scripts/ci/test-*.mjs')
  for (const line of runs) assert.doesNotMatch(line, /scripts\/ci\/test-[a-z-]+\.mjs/, `no file named one by one: ${line.trim()}`)
})

test('every test file of scripts/ci is named test-*.mjs, so that the pattern finds it', () => {
  const stray = readdirSync(here).filter(f => f.endsWith('.mjs') && !f.startsWith('test-'))
  // Helpers (not tests) are allowed, but a file that declares tests must carry the name.
  for (const f of stray) assert.doesNotMatch(readFileSync(join(here, f), 'utf8'), /from 'node:test'/, `${f} declares tests but is not named test-*.mjs: the CI would not run it`)
  assert.ok(tests.length > 20)
})

// These two import the real backends to test their arguments and their protocol against a local fake server; none reaches a model.
const WITH_REAL_BACKENDS = new Set(['test-claude-access.mjs', 'test-modalities.mjs', 'test-protocols.mjs'])
test('no test calls a real model: real backends are imported only where they face a local fake', () => {
  for (const f of tests) {
    const text = readFileSync(join(here, f), 'utf8')
    if (!/adapters\/backends\/(codex|claude|openai)\.mjs/.test(text)) continue
    assert.ok(WITH_REAL_BACKENDS.has(f), `${f} imports a real backend: a test with a real model is an experiment, it belongs outside scripts/ci (experiments/, the benchmark repository)`)
  }
})

// A mission of a test reads the deterministic clock of ./core/clock.mjs: HIVE's draws hold the wall clock (issue #35), so a mission on the clock of the day ends according to the time of day.
test('no test runs a mission on the clock of the day: runMission comes from ./core/mission.mjs', () => {
  for (const f of tests) {
    const text = readFileSync(join(here, f), 'utf8')
    const own = /import \{[^}]*\brunMission\b[^}]*\} from '\.\.\/\.\.\/app\/mission\.mjs'/.test(text)
    assert.ok(!own, `${f} imports runMission from app/mission.mjs: import it from './core/mission.mjs' (deterministic clock), or give an explicit clock`)
  }
})

test('every test file is isolated from the person\'s folders before anything else is loaded (issue #47)', () => {
  const dir = new URL('.', import.meta.url)
  for (const name of readdirSync(dir).filter(n => /^test-.*\.mjs$/.test(n)))
    assert.equal(readFileSync(new URL(name, dir), 'utf8').match(/^import .*$/m)?.[0], "import './core/isolate.mjs'", name)
})
