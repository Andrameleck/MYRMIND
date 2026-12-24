// The isolation check of the visual fixture (scripts/visual-fixture-check.mjs): it must say ISOLATED only when an engine process of this repository runs with the throwaway folders, and say so with stand-in processes
// (no real engine, no real data). It reads /proc: Linux only. Fake folders only.
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const real = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
// The script is run from a COPY inside a throwaway "repository": the engine path it looks for is then the copy's, so the real engines other tests start in parallel can never be taken for the stand-ins.
const repo = mkdtempSync(join(tmpdir(), 'myrmind-vfc-repo-')); mkdirSync(join(repo, 'scripts')); copyFileSync(join(real, 'scripts', 'visual-fixture-check.mjs'), join(repo, 'scripts', 'visual-fixture-check.mjs'))
const check = root => spawnSync(process.execPath, [join(repo, 'scripts', 'visual-fixture-check.mjs'), root], { encoding: 'utf8', env: { PATH: process.env.PATH } })
const fixture = (providers = [{ id: 'local', baseURL: 'http://127.0.0.1:18997/v1' }]) => { const root = mkdtempSync(join(tmpdir(), 'myrmind-vfc-')); mkdirSync(join(root, 'cfg')); mkdirSync(join(root, 'home')); writeFileSync(join(root, 'cfg', 'config.json'), JSON.stringify({ providers })); return root }
// a stand-in "engine": a node process whose arguments hold the engine path, with the variables given; it does nothing
const standIn = (env, cli = join(repo, 'app', 'cli.mjs')) => spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)', cli], { env: { PATH: process.env.PATH, ...env }, stdio: 'ignore' })
const settle = () => new Promise(r => setTimeout(r, 400))

test('isolation check: no engine process of this repository is NOT established', { skip: process.platform !== 'linux' }, () => {
  const r = check(fixture()); assert.equal(r.status, 1); assert.match(r.stdout, /NOT ESTABLISHED/)
})
test('isolation check: an engine of this repository with the throwaway folders is ISOLATED; with another data folder, or an unset one, it is not', { skip: process.platform !== 'linux' }, async () => {
  const root = fixture(); const good = { MYRMIND_HOME: join(root, 'home'), MYRMIND_CONFIG_HOME: join(root, 'cfg') }
  for (const [env, expected] of [[good, 0], [{ ...good, MYRMIND_HOME: join(tmpdir(), 'elsewhere') }, 1], [{ MYRMIND_CONFIG_HOME: good.MYRMIND_CONFIG_HOME }, 1], [{}, 1]]) {
    const p = standIn(env); await settle()
    try { const r = check(root); assert.equal(r.status, expected, r.stdout); if (expected === 0) assert.match(r.stdout, /ISOLATED/); else assert.match(r.stdout, /NOT ESTABLISHED/) } finally { p.kill() }
  }
})
test('isolation check: a provider list with anything but the fake local one is not isolated; an engine of another path is only listed', { skip: process.platform !== 'linux' }, async () => {
  const root = fixture([{ id: 'local', baseURL: 'http://127.0.0.1:18997/v1' }, { id: 'real', baseURL: 'https://example.invalid/v1' }]); const env = { MYRMIND_HOME: join(root, 'home'), MYRMIND_CONFIG_HOME: join(root, 'cfg') }
  const p = standIn(env), other = standIn({}, '/somewhere/else/app/cli.mjs'); await settle()
  try { const r = check(root); assert.equal(r.status, 1); assert.match(r.stdout, /other pid \d+/); assert.match(r.stdout, /FAIL providers/) } finally { p.kill(); other.kill() }
})
