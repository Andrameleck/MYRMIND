// The bundled skills are the pinned commit, whatever a local copy holds, and a local copy is never changed (scripts/export-skills.sh).
// Run: node --test scripts/ci/test-skills-export.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../export-skills.sh', import.meta.url))
const run = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}
const write = (dir, path, text) => { mkdirSync(join(dir, path, '..'), { recursive: true }); writeFileSync(join(dir, path), text) }

// An upstream with two revisions: A (pinned) and B (later, the one a local copy may sit on).
const upstream = mkdtempSync(join(tmpdir(), 'skills-up-'))
run(upstream, 'init', '-q')
for (const [rev, text] of [['A', 'skill as pinned'], ['B', 'skill as changed later']]) {
  write(upstream, 'LICENSE', 'MIT'); write(upstream, '.claude-plugin/plugin.json', '{}'); write(upstream, 'skills/one/SKILL.md', text)
  run(upstream, 'add', '-A'); run(upstream, 'commit', '-qm', rev); run(upstream, 'tag', rev)
}
const A = run(upstream, 'rev-parse', 'A'), B = run(upstream, 'rev-parse', 'B')

const exportWith = (local, pin) => {
  const dest = mkdtempSync(join(tmpdir(), 'skills-out-'))
  const r = spawnSync('bash', [script, dest], { encoding: 'utf8', env: { ...process.env, SKILLS_DIR: local, SKILLS_URL: upstream, SKILLS_PIN: pin } })
  return { ...r, dest, text: existsSync(join(dest, 'skills/one/SKILL.md')) ? readFileSync(join(dest, 'skills/one/SKILL.md'), 'utf8') : null }
}

test('a local copy on another revision, with uncommitted changes, gives the pinned content and is left as it was', () => {
  const local = mkdtempSync(join(tmpdir(), 'skills-local-'))
  run(tmpdir(), 'clone', '-q', upstream, local)
  run(local, 'checkout', '-q', B)
  write(local, 'skills/one/SKILL.md', 'edited here, not committed'); write(local, 'untracked.txt', 'mine')
  const r = exportWith(local, A)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout.trim(), A)
  assert.equal(r.text, 'skill as pinned')
  assert.equal(run(local, 'rev-parse', 'HEAD'), B, 'the local copy keeps its revision')
  assert.equal(readFileSync(join(local, 'skills/one/SKILL.md'), 'utf8'), 'edited here, not committed')
  assert.equal(readFileSync(join(local, 'untracked.txt'), 'utf8'), 'mine')
})

test('a local copy that does not know the pinned commit is not used, nor changed: the pinned commit is cloned aside', () => {
  const local = mkdtempSync(join(tmpdir(), 'skills-old-'))
  run(local, 'init', '-q'); write(local, 'skills/one/SKILL.md', 'unrelated'); run(local, 'add', '-A'); run(local, 'commit', '-qm', 'x')
  const head = run(local, 'rev-parse', 'HEAD')
  const r = exportWith(local, A)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.text, 'skill as pinned')
  assert.equal(run(local, 'rev-parse', 'HEAD'), head)
})

test('without a local copy the pinned commit is cloned, and an unknown commit is an error', () => {
  assert.equal(exportWith(join(tmpdir(), 'skills-absent-none'), A).text, 'skill as pinned')
  const r = exportWith(join(tmpdir(), 'skills-absent-none'), '0'.repeat(40))
  assert.notEqual(r.status, 0)
  assert.equal(r.text, null)
})

test('the package script takes its skills from the pin, not from whatever is in vendor/', () => {
  const sh = readFileSync(new URL('../package-marketplace.sh', import.meta.url), 'utf8')
  assert.match(sh, /export-skills\.sh/)
  assert.doesNotMatch(sh, /rev-parse HEAD" > vscode\/engine\/build\.json|git clone|checkout/)
})
