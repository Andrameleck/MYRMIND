// The knowledge base (docs/): every relative link of a Markdown page leads to a file that exists, and every folder has its entry page.
// Run: node --test scripts/ci/test-docs.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'

const walk = dir => readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.md') ? [p] : [] })

test('no relative link of a page of docs/ is broken', () => {
  const broken = []
  for (const file of walk('docs')) {
    const text = readFileSync(file, 'utf8').replace(/```[\s\S]*?```/g, '')
    for (const m of text.matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)) {
      if (/^(https?:|mailto:)/.test(m[1])) continue
      if (!existsSync(resolve(dirname(file), m[1]))) broken.push(`${file} -> ${m[1]}`)
    }
  }
  assert.deepEqual(broken, [])
})

test('the entry pages exist: the index of the knowledge base and one per section', () => {
  for (const page of ['README.md', 'connaissance/README.md', 'journal/README.md', 'idees/README.md', 'historique/README.md']) assert.ok(existsSync(join('docs', page)), page)
})

test('what the index promises is there: every section it links to is a folder of docs/', () => {
  const index = readFileSync('docs/README.md', 'utf8')
  for (const dir of ['models', 'connaissance', 'journal', 'idees', 'historique']) assert.ok(index.includes(`(${dir}/`), `${dir} is linked from the index`)
})

test('the positioning is the same in the entry pages (README, science overview) and the efficiency claim stays a research objective', () => {
  const sentence = 'open-source, provider-independent tool for orchestrating agents powered by large language models (LLMs)'
  const tagline = 'Exploring when, how, and whether AI agents should work together.'
  for (const page of ['README.md', 'docs/science/overview.md']) {
    const s = readFileSync(page, 'utf8')
    assert.ok(s.includes(sentence), `${page}: positioning sentence`)
    assert.ok(s.includes(tagline), `${page}: tagline`)
  }
  assert.match(readFileSync('README.md', 'utf8'), /research objective, not a demonstrated benefit/)
})
