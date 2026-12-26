// Issue #16: what learns from the observations reads ONLY the admissible ones (`observations.counted = 1`), never the raw rate of `measures.observed()`
// (every `competency.observed` event, including those the rule of issue #2 excludes). The behavioural half is in test-observations.mjs ('an estimate of competence is made of the admissible
// observations only': the adaptive routing policy weighs the one admissible observation, not the five). This file is the guard that fails when a reader of learning is wired to the raw rate.
// Run: node --test scripts/ci/test-learning-readers.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = new URL('../../', import.meta.url).pathname
const walk = d => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.mjs') ? [p] : [] })
const sources = ['app', 'core', 'adapters', 'strategies'].flatMap(d => walk(join(root, d))).map(p => [relative(root, p), readFileSync(p, 'utf8')])

// The modules whose output feeds a choice (routing, competence of an agent, competence of a member, the selection of a resource): none of them may know the raw rate.
export const LEARNERS = ['core/routing.mjs', 'core/competency.mjs', 'core/agents.mjs', 'core/observations.mjs']

test('the raw rate is produced in one place only and named in no other source file', () => {
  const holders = sources.filter(([, t]) => /\b(rawSuccessRate|rawVerdicts)\b/.test(t)).map(([f]) => f)
  assert.deepEqual(holders, ['core/measures.mjs'], `the raw rate appears in: ${holders.join(', ')}`)
})

test('no reader of learning imports the measures module, directly or by any strategy', () => {
  const importing = sources.filter(([, t]) => /from\s+['"][^'"]*\/measures\.mjs['"]|from\s+['"]\.\/measures\.mjs['"]/.test(t)).map(([f]) => f)
  // the descriptive consumers that exist today: the mission report (report) and the registry of calls (SOURCES, HARDWARE)
  assert.deepEqual(importing.sort(), ['app/mission.mjs', 'core/activations.mjs'], `modules that import measures.mjs: ${importing.join(', ')}`)
  for (const f of LEARNERS) assert.ok(!importing.includes(f), `${f} reads the measures module`)
  assert.ok(!importing.some(f => f.startsWith('strategies/')), 'a strategy reads the measures module')
})

test('the learning readers select only counted observations', () => {
  for (const f of LEARNERS.filter(f => f !== 'core/observations.mjs')) {
    const text = sources.find(([g]) => g === f)[1]
    const queries = [...text.matchAll(/FROM observations[^`'"]*/g)].map(m => m[0])
    assert.ok(queries.length, `${f}: no query of observations found (the guard is out of date)`)
    // directory() reads the excluded ones on purpose, apart (`counted = 0 ... GROUP BY excluded`): listed, never used as a rate
    // Two reads are allowed without `counted = 1`, both on purpose: directory() lists the excluded ones apart (`counted = 0 ... GROUP BY excluded`), and describe() of the routing only COUNTS the
    // observations of a domain to know whether the domain was ever seen (`novel`; a presence, not a rate, and no score reads it today).
    const allowed = [/counted = 1/, /counted = 0 GROUP BY excluded/, /^FROM observations WHERE domain = \?$/]
    for (const q of queries) assert.ok(allowed.some(re => re.test(q.trim())), `${f}: reads observations without selecting the counted ones: ${q}`)
  }
})
