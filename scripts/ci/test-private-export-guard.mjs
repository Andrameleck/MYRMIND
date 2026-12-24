// Guard of issue #18: what is private never leaves the private folder through the mechanisms that select what may be shared.
// The mechanisms that exist today are (1) the Git rule of the project's data folder (a WHITELIST: everything is ignored except a few names), (2) the Markdown export of the knowledge
// (writes only under knowledge/), and (3) the location of the clients' folders (outside any project). There is NO operational function that exports, shares or synchronises a whole
// data folder: this test exercises the two selection mechanisms that exist and pins the whitelist; it does not create an export function to forbid it.
// Fake data only: sentinel strings, nothing from the user's real home. A failure here is a data-protection regression.
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { authorise } from './core/home.mjs'
import { PRIVATE_PATHS, clientsDir, gitExposure, home, locate } from '../../app/storage.mjs'
import { storageAction } from '../../app/service.mjs'
import { exportKnowledge } from '../../app/wiki.mjs'
import { open } from '../../app/mission.mjs'

const SENTINEL = 'SENTINEL-PRIVATE-0f3a9c'
const git = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const repo = () => { const dir = mkdtempSync(join(tmpdir(), 'myrmind-guard-')); writeFileSync(join(dir, 'README'), 'x\n'); git(dir, 'init', '-q'); git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', 'first'); return dir }
// Every private name of the policy, the folders of issue #18 and names nobody listed (a whitelist must hold for those too). Contents are sentinels.
const PRIVATE_NAMES = [...PRIVATE_PATHS, 'clients', 'auth', 'credentials', 'keys', 'unlisted-folder', 'newer-private-thing']
// core.sqlite is created by the engine itself when the project is opened (the real database, which is private too): it is not faked here.
const seed = dir => {
  const d = locate(dir).dir
  for (const name of PRIVATE_NAMES) {
    if (name.startsWith('core.sqlite')) continue
    if (/[.]/.test(name)) writeFileSync(join(d, name), SENTINEL)
    else { mkdirSync(join(d, name), { recursive: true }); writeFileSync(join(d, name, 'file.txt'), SENTINEL) }
  }
  for (const name of ['auth.json', 'keys.env', '.credentials.json', 'config.local.json', 'secrets.json']) writeFileSync(join(d, name), SENTINEL)
  mkdirSync(join(d, 'backup', 'nested'), { recursive: true }); writeFileSync(join(d, 'backup', 'nested', 'copy.bak'), SENTINEL)
  return d
}
const list = d => readdirSync(d, { recursive: true }).map(String).map(p => p.split(sep).join('/')).sort()
const cached = dir => git(dir, 'ls-files', '--cached', '--', '.myrmind').split('\n').filter(Boolean).map(p => p.replace(/^\.myrmind\//, ''))

test('Git "share": only the whitelist can be staged; every private name and every unlisted name stays out, with its content', () => {
  const dir = repo(); authorise(dir, 'project', 'share'); seed(dir)
  exportKnowledge(open(dir).db, join(dir, '.myrmind'))
  git(dir, 'add', '-A')
  const staged = cached(dir)
  const allowed = f => ['.gitignore', 'store.json', 'config.json'].includes(f) || f === 'knowledge' || f.startsWith('knowledge/')
  assert.ok(staged.length > 0 && staged.every(allowed), `staged outside the whitelist: ${staged.filter(f => !allowed(f)).join(', ')}`)
  for (const name of [...PRIVATE_NAMES, 'auth.json', 'keys.env', '.credentials.json', 'secrets.json']) assert.ok(!staged.some(f => f === name || f.startsWith(`${name}/`)), `${name} was staged`)
  assert.throws(() => git(dir, 'grep', '--cached', '-q', SENTINEL), 'no staged file holds the private sentinel (git grep finds nothing and exits non-zero)')
  assert.deepEqual(gitExposure(dir).exposed, [], 'the exposure report agrees')
})

test('Git "private": nothing of the data folder can be staged, whatever it holds', () => {
  const dir = repo(); authorise(dir, 'project', 'private'); seed(dir)
  git(dir, 'add', '-A')
  assert.deepEqual(cached(dir), [])
})

test('Git "none" (no rule of ours): the report lists the private paths that are exposed; it covers the declared names only (a limit, stated, not a guarantee)', () => {
  const dir = repo(); authorise(dir, 'project', 'private'); open(dir); seed(dir)
  storageAction(dir, 'git', { git: 'none' })
  const exposed = gitExposure(dir).exposed
  for (const name of ['backup', 'core.sqlite', 'runs']) assert.ok(exposed.includes(name), `${name} should be reported`)
  assert.ok(!exposed.includes('unlisted-folder'), 'documented limit: an undeclared name is not reported (only the whitelist rule protects it)')
})

test('the Markdown export writes only under knowledge/ and none of the private sentinels reaches it', () => {
  const dir = repo(); authorise(dir, 'project', 'share'); const db = open(dir).db; const d = seed(dir)
  const before = list(d)
  const out = exportKnowledge(db, d)
  assert.equal(out.dir, join(d, 'knowledge'))
  const created = list(d).filter(p => !before.includes(p))
  assert.ok(created.every(p => p === 'knowledge' || p.startsWith('knowledge/')), `created outside knowledge/: ${created.filter(p => !p.startsWith('knowledge')).join(', ')}`)
  for (const p of list(join(d, 'knowledge'))) { const f = join(d, 'knowledge', p); if (/[.]md$/.test(p)) assert.ok(!readFileSync(f, 'utf8').includes(SENTINEL), `${p} holds the sentinel`) }
})

test('the clients\' folders are outside every project and outside the data folder that Git can see', () => {
  const dir = repo(); const loc = authorise(dir, 'project', 'share')
  const c = clientsDir('some-client')
  assert.ok(c.startsWith(join(home(), 'clients')), 'clients live under the user\'s MYRMIND home')
  const rel = relative(dir, c)
  assert.ok(rel.startsWith('..'), 'the clients\' folder is not inside the project')
  assert.ok(!existsSync(join(loc.dir, 'clients')) || !gitExposure(dir).exposed.includes('clients'))
  // This is about SHARING. It says nothing about whether the tools run by an agent can read these folders: that is issue #61.
})

test('the exact whitelist is pinned: changing what may be shared is a deliberate, visible change', () => {
  const dir = repo(); authorise(dir, 'project', 'share')
  const rule = readFileSync(join(dir, '.myrmind', '.gitignore'), 'utf8').split('\n').filter(l => l && !l.startsWith('#'))
  assert.deepEqual(rule, ['/*', '!/.gitignore', '!/store.json', '!/config.json', '!/knowledge/', '!/knowledge/**'])
})
