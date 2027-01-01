// The texts of the permission profiles (#149): one source (vscode/permission-levels.json), consistent with the engine, and the
// places that repeat them (extension README, docs/configuration.md) use the same names. The dialog is checked in test-extension.mjs.
// Run: node --test scripts/ci/test-permission-texts.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PROFILES } from '../../core/autonomy.mjs'

const read = f => readFileSync(f, 'utf8')
const texts = JSON.parse(read('vscode/permission-levels.json'))
const profile = id => texts.profiles.find(p => p.id === id)

test('the profiles of the texts are the profiles of the engine, with the decided names', () => {
  assert.deepEqual(texts.profiles.map(p => p.id), [...PROFILES])
  assert.deepEqual(texts.profiles.map(p => p.name), ['Plan', 'Ask for confirmation', 'Autonomous in the project'])
  for (const p of texts.profiles) assert.ok(p.name.length <= 28, `${p.id}: the name fits the selector`)
})

test('only what the engine enforces is promised', () => {
  assert.match(profile('plan').description, /changes no file and runs no command/)
  assert.match(profile('confirm').description, /before every change to a file and before every command/)
  assert.match(profile('confirm').description, /No answer within ten minutes is a refusal/)
  assert.match(profile('autonomous').description, /without network/)
  assert.match(profile('autonomous').consent, /not a check that the changes are correct or safe/)
  assert.doesNotMatch(JSON.stringify(texts), /\b(secure|safe from|guaranteed|always safe|cannot leak)\b/i)
})

test('the places that repeat the names agree with the source, and no modality is offered', () => {
  const readme = read('vscode/README.md'), conf = read('docs/configuration.md')
  for (const p of texts.profiles) { assert.ok(readme.includes(`**${p.name}**`), `README: ${p.name}`); assert.ok(conf.includes(p.name), `configuration.md: ${p.name}`); assert.ok(conf.includes(`\`${p.id}\``)) }
  assert.match(readme, /issue #61/)
  for (const f of ['vscode/media/main.js', 'vscode/panel.js', 'vscode/package.json']) assert.doesNotMatch(read(f), /Hybrid access|Native access|Kind of access|myrmind\.modality/, f)
})

test('the page takes the profiles from the extension: no copy of the names or descriptions in main.js or panel.js', () => {
  const page = read('vscode/media/main.js'), panel = read('vscode/panel.js')
  assert.match(page, /state\.levels/); assert.match(panel, /permission-levels\.json/)
  for (const p of texts.profiles.slice(1)) assert.ok(!page.includes(p.name) && !panel.includes(p.name), `${p.name} is not repeated in code`)
})
