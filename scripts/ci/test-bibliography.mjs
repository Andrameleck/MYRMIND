// The bibliography file (docs/science/references.bib): structure only. It checks keys, required fields, identifiers, duplicates and that
// every `[@key]` of docs/science/*.md exists. It does NOT check that a source supports a claim, nor that an identifier resolves.
// Run: node --test scripts/ci/test-bibliography.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const bib = readFileSync('docs/science/references.bib', 'utf8')
const entries = [...bib.matchAll(/^@(\w+)\{([^,\s]+),([\s\S]*?)\n\}/gm)].map(m => {
  const fields = Object.fromEntries([...m[3].matchAll(/^\s*(\w+)\s*=\s*(\{[\s\S]*?\}|\d+),?\s*$/gm)].map(f => [f[1], f[2].replace(/^\{|\}$/g, '')]))
  return { type: m[1], key: m[2], fields }
})

test('the file holds entries, each with a unique key', () => {
  assert.ok(entries.length > 30)
  const keys = entries.map(e => e.key)
  assert.deepEqual(keys.filter((k, i) => keys.indexOf(k) !== i), [])
})

test('every entry has author, title, year, an identifier and a consultation level', () => {
  const bad = []
  for (const { key, fields } of entries) {
    for (const f of ['author', 'title', 'year', 'note']) if (!fields[f]) bad.push(`${key}: no ${f}`)
    if (!fields.doi && !fields.eprint && !fields.howpublished) bad.push(`${key}: no identifier`)
    if (fields.note && !/consultation: (F|A|M|B|N|P)\b/.test(fields.note)) bad.push(`${key}: no consultation level`)
    if (fields.doi && !/^10\.\d{4,9}\/\S+$/.test(fields.doi)) bad.push(`${key}: malformed doi`)
    if (fields.eprint && !/^\d{4}\.\d{4,5}$/.test(fields.eprint)) bad.push(`${key}: malformed arXiv id`)
    if (fields.year && !/^(19|20)\d\d$/.test(fields.year)) bad.push(`${key}: malformed year`)
  }
  assert.deepEqual(bad, [])
})

test('no identifier or title appears twice', () => {
  for (const f of ['doi', 'eprint', 'title']) {
    const seen = entries.map(e => e.fields[f]?.toLowerCase()).filter(Boolean)
    assert.deepEqual(seen.filter((v, i) => seen.indexOf(v) !== i), [], `duplicate ${f}`)
  }
})

test('every [@key] cited in docs/science/*.md exists in the bibliography', () => {
  const known = new Set(entries.map(e => e.key))
  const missing = []
  for (const file of readdirSync('docs/science').filter(f => f.endsWith('.md'))) {
    for (const m of readFileSync(`docs/science/${file}`, 'utf8').matchAll(/\[@([A-Za-z0-9_:-]+)\]/g)) if (!known.has(m[1])) missing.push(`${file}: ${m[1]}`)
  }
  assert.deepEqual(missing, [])
})
