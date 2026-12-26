// The arithmetic of the statistics tab (#120): the four parts of a usage (fresh input, cache read, cache written, output) are disjoint, add up to the weighted cost
// the engine charges, never give a negative part or a share above 100 %. The block is read from the page's own source and run on its own. No model, no network.
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { weigh } from '../../core/resources.mjs'

const root = join(import.meta.dirname, '..', '..')
const page = readFileSync(join(root, 'vscode', 'media', 'main.js'), 'utf8')
const block = page.slice(page.indexOf('// <usage-math>'), page.indexOf('// </usage-math>'))
assert.ok(block.length > 100, 'the usage block is marked in the page source')
const short = n => `${n}`
const { total, cost, sum, cacheShare, spent, mixOf } = new Function('short', `${block}; return { total, cost, sum, cacheShare, spent, mixOf }`)(short)

// the figures of a real Team mission measured on 26 Dec 2026 (client Claude: a tiny fresh input, a large cache write)
const claude = [{ input: 4, cacheRead: 5092, cacheWrite: 24452, output: 1120 }, { input: 4, cacheRead: 4982, cacheWrite: 24213, output: 15702 }, { input: 2, cacheRead: 2203, cacheWrite: 16613, output: 699 }]
const row = u => ({ in: u.input, cached: u.cacheRead, written: u.cacheWrite, out: u.output, calls: 1 })

test('Claude-shaped usage: the cost is the one the engine charges, no negative part, a share of at most 100 %', () => {
  const used = total(claude.map(row))
  assert.equal(cost(used), Math.round(claude.reduce((n, u) => n + weigh(u), 0)), 'the same number the budget counts')
  const parts = mixOf(used)
  assert.ok(parts.every(([, n]) => n > 0), 'no negative or empty part')
  assert.equal(parts.reduce((n, [, v]) => n + v, 0), cost(used), 'the parts add up to the cost')
  assert.ok(cacheShare(used) >= 0 && cacheShare(used) <= 100)
  assert.equal(sum(used), 4 + 4 + 2 + 5092 + 4982 + 2203 + 24452 + 24213 + 16613 + 1120 + 15702 + 699)
  assert.match(spent(used), /written to the cache/)
})

test('OpenAI-shaped usage (no cache write) and an empty usage', () => {
  const used = total([{ in: 1000, cached: 3000, out: 200, calls: 1 }])
  assert.equal(cost(used), 1000 + 300 + 1000)
  assert.equal(cacheShare(used), 75)
  assert.deepEqual(mixOf(used).map(([n]) => n), ['cache reads', 'fresh input', 'output'])
  assert.equal(cacheShare(total([])), null, 'nothing read: no share')
  assert.equal(cost(total([])), 0)
})

test('the page counts the messages of the Team missions by mission, not by a thread name the engine never uses', () => {
  const src = page.slice(page.indexOf('// One panel for the Team missions'), page.indexOf('const delegated = requests'))
  assert.match(src, /squads\.has\(m\.mission\)/)
  assert.doesNotMatch(src, /m\.thread === /)
  assert.equal((src.match(/panel\('Team activity'/g) ?? []).length, 1, 'one panel, not one per mission')
  const host = readFileSync(join(root, 'vscode', 'panel.js'), 'utf8')
  assert.match(host, /mission: m\.mission \}\)/, 'every message carries its mission')
})
