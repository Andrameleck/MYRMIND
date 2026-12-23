// The diagrams of docs/diagrams/current are generated: the committed files must be what the generators produce (deterministic), every SVG must have a title and a description
// for assistive technology, and the palette must keep the contrast thresholds. Does not need a browser (the rendering check is a manual script).
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = new URL('../../', import.meta.url).pathname
const run = (script, ...args) => spawnSync('node', [join(root, script), ...args], { encoding: 'utf8' })

test('the committed diagrams are what the generators produce', () => {
  const dir = mkdtempSync(join(tmpdir(), 'diagrams-'))
  for (const g of ['scripts/docs/diagrams-hive.mjs', 'scripts/docs/diagrams-components.mjs']) assert.equal(run(g, dir).status, 0, g)
  const cur = join(root, 'docs/diagrams/current')
  for (const f of readdirSync(dir).filter(x => x.endsWith('.svg'))) assert.equal(readFileSync(join(cur, f), 'utf8'), readFileSync(join(dir, f), 'utf8'), `${f} is out of date: run the generators`)
})

test('every current diagram has a title and a description', () => {
  const cur = join(root, 'docs/diagrams/current')
  for (const f of readdirSync(cur).filter(x => x.endsWith('.svg'))) {
    const s = readFileSync(join(cur, f), 'utf8')
    assert.match(s, /<title id="t">[^<]+<\/title>/, f); assert.match(s, /<desc id="d">[^<]{20,}<\/desc>/, f)
  }
})

test('the palette keeps the contrast thresholds (WCAG 4.5:1 for text, 3:1 for lines)', () => {
  const r = run('scripts/docs/contrast-check.mjs'); assert.equal(r.status, 0, r.stdout)
})
