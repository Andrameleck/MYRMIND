// The extension was called "curia" until 0.4.0: what a person had is still found, nothing of it is moved, deleted or widened.
import './core/isolate.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, statSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFileSync as read } from 'node:fs'

const manifest = JSON.parse(read(new URL('../../vscode/package.json', import.meta.url), 'utf8'))

test('the extension keeps its Marketplace identity (curia) so that it stays an update; everything the person sees and sets is MYRMIND', () => {
  assert.equal(manifest.name, 'curia')
  assert.equal(manifest.displayName, 'MYRMIND')
  assert.doesNotMatch(JSON.stringify({ ...manifest, name: undefined }), /curia/i, 'no other identifier carries the old name')
  const keys = Object.keys(manifest.contributes.configuration.properties)
  assert.ok(keys.length > 5 && keys.every(k => k.startsWith('myrmind.')), 'every setting is under myrmind.*')
})

test('the old configuration folder is copied once, with its permissions, and left untouched', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rename-'))
  const saved = { HOME: process.env.HOME, cfg: process.env.MYRMIND_CONFIG_HOME }
  try {
    process.env.HOME = home
    delete process.env.MYRMIND_CONFIG_HOME
    const old = join(home, '.config', 'curia')
    mkdirSync(join(old, 'skills', 'mine'), { recursive: true, mode: 0o700 })
    writeFileSync(join(old, 'keys.env'), 'MY_KEY=secret-value\n', { mode: 0o600 })
    writeFileSync(join(old, 'config.json'), '{"a":1}')
    writeFileSync(join(old, 'skills', 'mine', 'SKILL.md'), 'description: mine\n')
    const { userDir, keysFile } = await import('../../app/keys.mjs?rename')
    const own = join(home, '.config', 'myrmind')
    assert.equal(userDir(), own)
    assert.equal(readFileSync(join(own, 'keys.env'), 'utf8'), 'MY_KEY=secret-value\n')
    assert.equal(statSync(join(own, 'keys.env')).mode & 0o777, 0o600, 'the keys stay readable by their owner only')
    assert.equal(statSync(own).mode & 0o777, 0o700)
    assert.ok(existsSync(join(own, 'skills', 'mine', 'SKILL.md')))
    assert.equal(keysFile(), join(own, 'keys.env'))
    // The old folder is intact.
    assert.equal(readFileSync(join(old, 'keys.env'), 'utf8'), 'MY_KEY=secret-value\n')
    // A later change of the new folder is never overwritten by the old one.
    writeFileSync(join(own, 'config.json'), '{"a":2}')
    userDir()
    assert.equal(readFileSync(join(own, 'config.json'), 'utf8'), '{"a":2}')
  } finally {
    process.env.HOME = saved.HOME
    if (saved.cfg !== undefined) process.env.MYRMIND_CONFIG_HOME = saved.cfg
    rmSync(home, { recursive: true, force: true })
  }
})

test('MYRMIND_CONFIG_HOME still wins and nothing is copied then; with no old folder nothing is created', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rename-'))
  const saved = { HOME: process.env.HOME, cfg: process.env.MYRMIND_CONFIG_HOME }
  try {
    process.env.HOME = home
    const { userDir } = await import('../../app/keys.mjs?rename2')
    process.env.MYRMIND_CONFIG_HOME = join(home, 'elsewhere')
    assert.equal(userDir(), join(home, 'elsewhere'))
    delete process.env.MYRMIND_CONFIG_HOME
    assert.equal(userDir(), join(home, '.config', 'myrmind'))
    assert.ok(!existsSync(join(home, '.config', 'myrmind')), 'a new person gets no folder until something is saved')
  } finally {
    process.env.HOME = saved.HOME
    if (saved.cfg !== undefined) process.env.MYRMIND_CONFIG_HOME = saved.cfg
    rmSync(home, { recursive: true, force: true })
  }
})
