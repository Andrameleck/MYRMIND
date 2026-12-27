// The two commands of the palette (issues #130 and #131), without VS Code: nothing happens before the person confirms.
// Run: node --test scripts/ci/test-maintenance.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import Module, { createRequire } from 'node:module'
import { resolve } from 'node:path'

const said = [], answers = { pick: true, confirm: undefined }
const fake = { window: {
  showQuickPick: async items => answers.pick ? items[0] : undefined,
  showWarningMessage: async (text, options, button) => { said.push(text); return options?.modal ? answers.confirm && button : undefined },
  showInformationMessage: async text => { said.push(text) }, showErrorMessage: async text => { said.push(text) },
} }
const load = Module._load
Module._load = (request, ...rest) => request === 'vscode' ? fake : load(request, ...rest)
const { create } = createRequire(import.meta.url)(resolve(import.meta.dirname, '..', '..', 'vscode', 'maintenance.js'))
Module._load = load

const asked = []
const replies = {
  'backups.marked': { backups: [{ mission: 'm1', activation: 'a1', at: new Date().toISOString(), indicators: { 'api-key-shape': 1 }, files: ['x.env'], unfinished: false }] },
  'backups.delete': {},
  'logins.legacy': { copies: [{ id: 'p/a', project: 'p', agent: 'a', size: 3, modified: new Date().toISOString() }] },
  'logins.setAside': { id: 'p/a', to: '/private/copy' },
  'logins.recover': { recovered: 1, lost: [{ folder: '/f', why: 'damaged' }], pending: [] },
}
const commands = create({ engine: () => '', folder: () => '/project', ask: async body => { asked.push(body); return replies[body.op] } })
const run = async (name, { pick = true, confirm }) => { asked.length = 0; said.length = 0; Object.assign(answers, { pick, confirm }); await commands[name](); return asked.map(a => a.op) }

test('a backup is deleted only after an explicit confirmation that says what is lost', async () => {
  assert.deepEqual(await run('deleteMarkedBackup', { pick: false }), ['backups.marked'])
  assert.deepEqual(await run('deleteMarkedBackup', { confirm: false }), ['backups.marked'])
  assert.match(said[0], /undo ANY of the changes saved for this activation/)
  assert.deepEqual(await run('deleteMarkedBackup', { confirm: true }), ['backups.marked', 'backups.delete'])
  assert.deepEqual(asked[1], { op: 'backups.delete', workspace: '/project', mission: 'm1', activation: 'a1' })
})

test('a login copy is set aside only on request and confirmation', async () => {
  assert.deepEqual(await run('setAsideLogin', { confirm: false }), ['logins.legacy'])
  assert.deepEqual(await run('setAsideLogin', { confirm: true }), ['logins.legacy', 'logins.setAside'])
})

test('a renewal lost at start is shown to the person', async () => {
  await run('recover', {})
  assert.ok(said.some(t => /could not be kept \(damaged\).*unchanged/.test(t)))
})
