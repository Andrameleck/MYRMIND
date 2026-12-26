// The texts of the permission levels (#82): one source (vscode/permission-levels.json), consistent with the engine, free of claims the code contradicts,
// and the places that repeat them (extension README, docs/configuration.md) use the same names. The consent dialog and the stored values are checked in test-extension.mjs.
// Run: node --test scripts/ci/test-permission-texts.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PERMISSIONS, MODALITIES, modalitiesOf } from '../../app/userconfig.mjs'

const texts = JSON.parse(readFileSync('vscode/permission-levels.json', 'utf8'))
const read = f => readFileSync(f, 'utf8')
const level = id => texts.levels.find(l => l.id === id)

test('the levels of the texts are the levels of the engine, with the same modalities (the stored identifiers do not change)', () => {
  assert.deepEqual(texts.levels.map(l => l.id), PERMISSIONS)
  assert.deepEqual(PERMISSIONS, ['project', 'auto', 'full'])
  for (const l of texts.levels) assert.deepEqual(l.modalities, MODALITIES[l.id], `${l.id}: modalities`)
  assert.deepEqual(Object.keys(texts.modalities), ['managed', 'hybrid', 'native'])
  assert.deepEqual(modalitiesOf('full'), ['managed', 'hybrid', 'native'])
})

test('the platform and the evidence wording: Linux with bubblewrap is told, untested platforms are said untested, the absence of observed leak is not offered as proof', () => {
  assert.match(texts.platform, /Linux with bubblewrap/); assert.match(texts.platform, /not been tested/); assert.match(texts.platform, /not been established|have not been established/)
  assert.match(texts.limit, /used no real credential/); assert.match(texts.limit, /not evidence that there is no risk/)
  assert.match(read('vscode/README.md'), /Linux with bubblewrap/); assert.match(read('docs/configuration.md'), /bwrap/)
  // what the code does without the sandbox: the clients refuse to run (so the text may say so)
  for (const client of ['claude', 'codex']) assert.match(read(['adapters', 'backends', `${client}.mjs`].join('/')), /needs the Linux sandbox \(bubblewrap\)/)
  assert.match(read('adapters/sandbox.mjs'), /process\.platform === 'linux' && existsSync\('\/usr\/bin\/bwrap'\)/)
})

test('the names shown: the three decided names, short enough for the selector, distinct', () => {
  assert.deepEqual(texts.levels.map(l => l.name), ['Managed access', 'Hybrid access allowed', 'Native access allowed'])
  for (const l of texts.levels) assert.ok(l.name.length <= 28, `${l.id}: the name fits the selector`)
  assert.equal(new Set(texts.levels.map(l => l.name)).size, 3)
})

test('each description says what the modality really is: copy kind, own approvals off, authorised channel, and the limit on credentials where client tools are allowed', () => {
  const all = texts.levels.map(l => `${l.description} ${l.consent ?? ''}`).join('\n')
  assert.match(level('project').description, /not a general guarantee of safety/)
  assert.match(level('project').description, /no tools of their own/)
  assert.match(level('auto').description, /read-only copy/); assert.match(level('auto').description, /cannot change your project/)
  assert.match(level('auto').description, /approval prompts are off/); assert.match(level('auto').description, /not a full isolation/)
  assert.match(level('full').description, /writable copy/); assert.match(level('full').description, /authorised channel/)
  assert.match(level('full').description, /not a check that they are correct or safe/); assert.match(level('full').description, /does not oblige/)
  for (const id of ['auto', 'full']) assert.ok(level(id).consent, `${id} has a consent text`)
  assert.equal(level('project').consent, null, 'the narrowest level asks nothing')
  assert.match(texts.limit, /issue #61/); assert.match(texts.limit, /not been evaluated/); assert.match(texts.limit, /No leak of real credentials has been observed/)
  assert.doesNotMatch(all, /no sandbox|any file of this computer|no approval|full access|approve for me|project only/i, 'the former claims are gone')
  assert.doesNotMatch(all, /\b(secure|safe from|guaranteed|always safe|cannot leak)\b/i)
})

test('the places that repeat the names agree with the source; no former name is left in the application', () => {
  const readme = read('vscode/README.md'), conf = read('docs/configuration.md')
  for (const l of texts.levels) { assert.ok(readme.includes(`**${l.name}**`), `README: ${l.name}`); assert.ok(conf.includes(l.name), `configuration.md: ${l.name}`); assert.ok(conf.includes(`\`${l.id}\``)) }
  assert.match(readme, /issue #61/)
  for (const f of ['vscode/README.md', 'vscode/media/main.js', 'vscode/panel.js', 'vscode/package.json', 'docs/configuration.md']) assert.doesNotMatch(read(f), /Project only|Approve for me|Full access/, f)
  for (const [id, name] of Object.entries(texts.modalities)) assert.ok(read('vscode/media/main.js').includes(`['${id}', '${name}']`), `main.js: ${id}`)
})

test('the page takes the levels from the extension: no copy of the names or descriptions in main.js or panel.js', () => {
  const page = read('vscode/media/main.js'), panel = read('vscode/panel.js')
  assert.match(page, /state\.levels/); assert.match(panel, /permission-levels\.json/)
  for (const l of texts.levels) { assert.ok(!page.includes(l.name) && !panel.includes(l.name), `${l.name} is not repeated in code`); assert.ok(!page.includes(l.description.slice(0, 40))) }
})

test('the risk on the client\'s login is shown beside the choice of access whenever a client may run its tools, from the one source, and not when it cannot (#132)', () => {
  const page = read('vscode/media/main.js')
  const m = page.match(/const toolsMayRun = modality => [^\n]+/)
  assert.ok(m, 'the rule is in the page')
  const rule = state => new Function('state', `${m[0]}; return toolsMayRun`)(state)
  // Hybrid or Native chosen: shown at every level the choice is possible; Automatic: shown only when the level allows tools; Managed: never
  for (const level of ['project', 'auto', 'full']) {
    assert.equal(rule({ permissions: level })('hybrid'), true); assert.equal(rule({ permissions: level })('native'), true)
    assert.equal(rule({ permissions: level })('managed'), false)
  }
  assert.equal(rule({ permissions: 'project' })(''), false)
  assert.equal(rule({ permissions: 'auto' })(''), true); assert.equal(rule({ permissions: 'full' })(''), true)
  assert.equal(rule({})(undefined), false, 'no level known: the narrowest')
  assert.match(page, /el\('p', \{ className: 'dim', id: 'toolsRisk', textContent: state\.levels\.limit \}\)/, 'the text is the one of the source, not a copy')
})
