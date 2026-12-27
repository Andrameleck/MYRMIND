// The rule of scripts/doc-rule.mjs (#127). Run: node --test scripts/ci/test-doc-rule.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { RULES, missing } from '../doc-rule.mjs'

test('a mechanism file without its page is reported; with one of its pages, or with a stated reason, it is not', () => {
  assert.equal(missing(['strategies/hive/index.mjs']).length, 1)
  assert.deepEqual(missing(['strategies/hive/index.mjs', 'docs/science/hive.md']), [])
  assert.deepEqual(missing(['strategies/hive/index.mjs', 'docs/science/parametres-et-formalismes.md']), [])
  assert.equal(missing(['strategies/hive/index.mjs', 'docs/science/team.md']).length, 1, 'the page of another mechanism does not count')
  assert.deepEqual(missing(['core/routing.mjs'], 'Rename a variable\n\nDocs-unchanged: no behaviour changed\n'), [])
  assert.equal(missing(['core/routing.mjs'], 'Docs-unchanged:\n').length, 1, 'a reason is required')
})

test('changes that touch no mechanism are never concerned', () => {
  assert.deepEqual(missing(['vscode/panel.js', 'app/ops.mjs', 'scripts/ci/test-core.mjs', 'core/db.mjs', 'README.md']), [])
})

test('the rule follows the tree: each entry still matches a file, and each page exists', () => {
  const files = ['core', 'strategies', 'strategies/hive', 'strategies/team', 'strategies/delegation'].flatMap(d => readdirSync(d).map(f => `${d}/${f}`))
  for (const [pattern, pages] of RULES) {
    assert.ok(files.some(f => pattern.test(f)), `no file matches ${pattern}`)
    for (const p of pages) assert.ok(existsSync(p), p)
  }
})
