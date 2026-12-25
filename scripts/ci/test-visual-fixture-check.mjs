// The isolation check of the visual fixture (scripts/visual-fixture-check.mjs) and the `node` shim written by scripts/visual-fixture-prepare.mjs: the check says ISOLATED only from a record of an engine start with this
// repository's engine and the throwaway folders, and fails on no record, a wrong folder, an unset variable, another engine or another provider. The shim is run for real with a stand-in engine path. Fake folders only.
import './core/isolate.mjs'
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { shimText } from '../visual-fixture-shim.mjs'
const made = []   // every temporary folder of this file, removed at the end
const tmp = prefix => { const d = mkdtempSync(join(tmpdir(), prefix)); made.push(d); return d }
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }) })
const real = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
// run from a COPY inside a throwaway "repository", so that vscode/root.txt and the engine path are the copy's
const repo = tmp('myrmind-vfc-repo-'); mkdirSync(join(repo, 'scripts')); mkdirSync(join(repo, 'vscode')); copyFileSync(join(real, 'scripts', 'visual-fixture-check.mjs'), join(repo, 'scripts', 'visual-fixture-check.mjs'))
writeFileSync(join(repo, 'vscode', 'root.txt'), repo + '\n')
const check = root => spawnSync(process.execPath, [join(repo, 'scripts', 'visual-fixture-check.mjs'), root], { encoding: 'utf8', env: { PATH: process.env.PATH } })
const fixture = (records, providers = [{ id: 'local', baseURL: 'http://127.0.0.1:18997/v1' }]) => {
  const root = tmp('myrmind-vfc-'); mkdirSync(join(root, 'cfg')); mkdirSync(join(root, 'home')); writeFileSync(join(root, 'cfg', 'config.json'), JSON.stringify({ providers }))
  if (records) writeFileSync(join(root, 'engine-calls.log'), records(root).join('\n') + '\n'); return root
}
const rec = (root, o = {}) => { const e = { engine: join(repo, 'app', 'cli.mjs'), cwd: repo, home: join(root, 'home'), cfg: join(root, 'cfg'), ...o }; return `engine=${e.engine} cwd=${e.cwd} home=${e.home} cfg=${e.cfg}` }

test('isolation check: no record of an engine start is a failure, never a pass', () => {
  for (const root of [fixture(null), fixture(() => [])]) { const r = check(root); assert.equal(r.status, 1); assert.match(r.stdout, /no engine start recorded/); assert.match(r.stdout, /NOT ESTABLISHED/) }
})
test('isolation check: this repository\'s engine with the throwaway folders is ISOLATED; any other record fails', () => {
  const ok = check(fixture(root => [rec(root)])); assert.equal(ok.status, 0, ok.stdout); assert.match(ok.stdout, /ISOLATED/)
  for (const o of [r => ({ home: '/elsewhere/home' }), r => ({ cfg: '(unset)' }), r => ({ home: '(unset)' }), r => ({ engine: '/other/app/cli.mjs' })]) {
    const r = check(fixture(root => [rec(root), rec(root, o(root))])); assert.equal(r.status, 1, JSON.stringify(o())); assert.match(r.stdout, /NOT ESTABLISHED/)
  }
  assert.equal(check(fixture(() => ['garbage'])).status, 1)
})
test('isolation check: a provider list with anything but the fake local one, or a root.txt naming another folder, is not isolated', () => {
  assert.equal(check(fixture(root => [rec(root)], [{ id: 'local', baseURL: 'http://127.0.0.1:18997/v1' }, { id: 'real', baseURL: 'https://example.invalid/v1' }])).status, 1)
  assert.equal(check(fixture(root => [rec(root)], [{ id: 'real', baseURL: 'https://example.invalid/v1' }])).status, 1)
  writeFileSync(join(repo, 'vscode', 'root.txt'), '/another/folder\n')
  try { assert.equal(check(fixture(root => [rec(root)])).status, 1) } finally { writeFileSync(join(repo, 'vscode', 'root.txt'), repo + '\n') }
})
test('the node shim records ONLY engine, folder and the two variables when an engine is started, passes everything through, and records nothing for other calls', { skip: process.platform === 'win32' }, () => {
  const root = tmp('myrmind-shim-'); const calls = join(root, 'engine-calls.log')
  const shim = join(root, 'node'); const body = shimText(process.execPath, calls)
  writeFileSync(shim, body, { mode: 0o755 })
  const engine = join(root, 'app', 'cli.mjs'); mkdirSync(dirname(engine), { recursive: true }); writeFileSync(engine, 'console.log("stand-in engine")\n')
  const env = { PATH: process.env.PATH, MYRMIND_HOME: '/h', MYRMIND_CONFIG_HOME: '/c', SECRET_TOKEN: 'must-not-appear', OTHER: 'nor-this' }
  assert.equal(spawnSync(shim, ['-p', '1+1'], { encoding: 'utf8', env }).stdout.trim(), '2'); assert.equal(spawnSync('sh', ['-c', `test -e '${calls}'`]).status, 1, 'a version probe records nothing')
  const r = spawnSync(shim, [engine], { encoding: 'utf8', env, cwd: root }); assert.equal(r.stdout.trim(), 'stand-in engine')
  const text = readFileSync(calls, 'utf8'); assert.equal(text, `engine=${engine} cwd=${root} home=/h cfg=/c\n`)
  assert.ok(!text.includes('must-not-appear') && !text.includes('nor-this'), 'no other variable is recorded')
})
