import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { acceptanceEnvironment } from '../acceptance/environment.mjs'

test('real VS Code acceptance inherits only system/display paths and replaces every user location', () => {
  const root = join(process.env.HOME, 'acceptance')
  const input = { PATH: '/fake/bin', SystemRoot: 'C:\\Windows', ComSpec: 'C:\\Windows\\cmd.exe', DISPLAY: ':143',
    VSCODE_IPC_HOOK_CLI: '/fake/editor.sock', ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '--require=fake-preload',
    MYRMIND_HOME: '/fake/private-data', MYRMIND_CONFIG_HOME: '/fake/private-config', MYRMIND_ACCESS: 'private-access',
    OPENAI_API_KEY: 'dummy-key-not-a-secret', ARBITRARY_SECRET: 'dummy-secret', GITHUB_TOKEN: 'dummy-token',
    HOME: '/fake/real-home', USERPROFILE: '/fake/real-home', APPDATA: '/fake/private-appdata', TEMP: '/fake/private-temp' }
  const got = acceptanceEnvironment(input, root)
  assert.equal(got.PATH, input.PATH)
  assert.equal(got.SystemRoot, input.SystemRoot)
  assert.equal(got.ComSpec, input.ComSpec)
  assert.equal(got.DISPLAY, ':143')
  for (const key of ['VSCODE_IPC_HOOK_CLI', 'ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'MYRMIND_ACCESS', 'OPENAI_API_KEY', 'ARBITRARY_SECRET', 'GITHUB_TOKEN']) assert.equal(got[key], undefined, key)
  for (const key of ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'TMPDIR', 'XDG_RUNTIME_DIR', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'MYRMIND_HOME', 'MYRMIND_CONFIG_HOME']) assert.ok(got[key].startsWith(root), key)
  assert.equal(input.HOME, '/fake/real-home', 'pure helper never mutates its input')
})
