// The version and the identity of the extension (AGENTS.md): one version everywhere, a changelog entry for it, an identifier that never changes.
// Run: node --test scripts/ci/test-version.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = p => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')
const json = p => JSON.parse(read(p))

test('every source of the version says the same, and the changelog has an entry for it', () => {
  const { version } = json('vscode/package.json')
  assert.match(version, /^\d+\.\d+\.\d+$/, 'no alpha, beta or rc suffix')
  assert.equal(json('package.json').version, version)
  assert.equal(json('package-lock.json').version, version)
  assert.equal(json('package-lock.json').packages[''].version, version)
  assert.equal(read('CHANGELOG.md').match(/^## (\d+\.\d+\.\d+)$/m)?.[1], version, 'the latest entry is the current version')
})

test('the identifier of the extension is permanent: changing it would orphan the data tied to it', () => {
  const { publisher, name } = json('vscode/package.json')
  assert.equal(`${publisher}.${name}`.toLowerCase(), 'andrameleck.curia')
})
