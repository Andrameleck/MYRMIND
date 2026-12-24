// Guard of issue #18: the NAMES of what is private are not selected by the two mechanisms that choose what may be shared. This is a guard on names and locations only: it does NOT show that the content
// of an allowed file is free of secrets, that a file already tracked by Git stays out, nor anything about which credentials a tool can reach (that is another question, issue #61).
// The mechanisms that exist today are (1) the Git rule of the project's data folder (a WHITELIST: everything is ignored except a few names), (2) the Markdown export of the knowledge
// (writes only under knowledge/), and (3) the location of the clients' folders (outside any project). There is NO operational function that exports, shares or synchronises a whole
// data folder: this test exercises the two selection mechanisms that exist and pins the whitelist; it does not create an export function to forbid it.
// Fake data only: sentinel strings, nothing from the user's real home. A failure here is a data-protection regression.
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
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

// ---- What the whitelist protects, and what it does NOT (pinned, so that nobody believes otherwise) ----
// PROTECTS: the NAMES under the data folder: whatever is not whitelisted is never staged (above).
// DOES NOT PROTECT: the CONTENT of a whitelisted path, a file that Git already tracks, nor what a link points to as a path. A whitelist of paths does not guarantee that the allowed files hold no secret.
test('limit 1: a private-looking file placed in a whitelisted folder IS staged (the whitelist decides by name, not by content)', () => {
  const dir = repo(); authorise(dir, 'project', 'share'); const d = locate(dir).dir
  mkdirSync(join(d, 'knowledge'), { recursive: true }); writeFileSync(join(d, 'knowledge', 'note.md'), `password: ${SENTINEL}\n`)
  git(dir, 'add', '-A')
  assert.ok(cached(dir).includes('knowledge/note.md'), 'the whitelist lets it through')
  assert.doesNotThrow(() => git(dir, 'grep', '--cached', '-q', SENTINEL), 'and its content is staged: only the secret detector of the export (a shape-based heuristic) stands between a claim and this folder')
})

test('limit 2: a file that Git ALREADY tracks stays tracked when the rule is applied later; the exposure report says so', () => {
  const dir = repo(); authorise(dir, 'project', 'none'); open(dir).close(); const d = locate(dir).dir
  mkdirSync(join(d, 'backup'), { recursive: true }); writeFileSync(join(d, 'backup', 'x.txt'), SENTINEL)
  git(dir, 'add', '-f', '.myrmind/backup/x.txt'); git(dir, 'commit', '-q', '-m', 'tracked before the rule')
  storageAction(dir, 'git', { git: 'share' })     // the rule is now the whitelist
  git(dir, 'add', '-A')
  assert.ok(cached(dir).includes('backup/x.txt'), 'a .gitignore does not protect a tracked file')
  assert.ok(gitExposure(dir).exposed.includes('backup'), 'the report names it: the person must `git rm --cached` it')
})

test('links: a link in a whitelisted folder is staged as a PATH (its target text), never as the content it points to; a link that replaces a whitelisted folder is not staged at all', () => {
  const dir = repo(); authorise(dir, 'project', 'share'); const d = locate(dir).dir
  mkdirSync(join(d, 'backup'), { recursive: true }); writeFileSync(join(d, 'backup', 'x.txt'), SENTINEL)
  mkdirSync(join(d, 'knowledge'), { recursive: true }); symlinkSync(join(d, 'backup', 'x.txt'), join(d, 'knowledge', 'leak.md'))
  symlinkSync(join(d, 'backup'), join(d, 'config.json'))   // a whitelisted NAME that is a link to a private folder
  git(dir, 'add', '-A')
  const staged = cached(dir)
  assert.ok(staged.includes('knowledge/leak.md'), 'the link itself is staged (a path in a shared repository: an absolute path of the machine, a limit)')
  assert.throws(() => git(dir, 'grep', '--cached', '-q', SENTINEL), 'the content behind the link is not staged')
  assert.ok(!staged.some(f => f.startsWith('backup/')), 'nothing of backup/ itself')
  assert.ok(staged.includes('config.json'), 'a link carrying a whitelisted name is staged as a link; it holds no content')
})

test('storage policy variations: in "external" mode the data is not in the project, so nothing of it can be staged whatever the Git rule is', () => {
  const dir = repo(); authorise(dir, 'external'); const d = locate(dir).dir
  assert.ok(!d.startsWith(dir)); mkdirSync(join(d, 'backup'), { recursive: true }); writeFileSync(join(d, 'backup', 'x.txt'), SENTINEL)
  git(dir, 'add', '-A'); assert.equal(git(dir, 'ls-files', '--cached').split('\n').filter(Boolean).filter(f => f !== 'README').length, 0)
  assert.deepEqual(gitExposure(dir).exposed, [])
})
