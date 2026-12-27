// A login is lent to the client for one call and taken back (issue #131). Fake logins only; no client, no model, no network.
// Run: node --test scripts/ci/test-login-loan.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { lend, giveBack, recover, LOGIN_FILE, LOAN_MARK, OWNERLESS_AFTER_MS } = await import('../../adapters/login-loan.mjs')
const logins = await import('../../app/logins.mjs')
const { confined, run, testsArgs } = await import('../../adapters/sandbox.mjs')
const { home } = await import('../../app/storage.mjs')

const fresh = () => {
  const root = mkdtempSync(join(tmpdir(), 'myrmind-loan-'))
  const loginDir = join(root, 'login'), configDir = join(root, 'client', 'config')
  mkdirSync(loginDir, { recursive: true })
  writeFileSync(join(loginDir, LOGIN_FILE), JSON.stringify({ token: 'FAKE-1' }), { mode: 0o600 })
  writeFileSync(join(loginDir, 'settings.json'), '{}')
  return { loginDir, configDir }
}
const source = d => JSON.parse(readFileSync(join(d.loginDir, LOGIN_FILE), 'utf8')).token

test('the client gets a copy for the call; after the call no login stays in the kept home, the sessions do', () => {
  const d = fresh()
  const loan = lend(d.loginDir, d.configDir)
  assert.equal(JSON.parse(readFileSync(join(d.configDir, LOGIN_FILE), 'utf8')).token, 'FAKE-1', 'lent during the call')
  mkdirSync(join(d.configDir, 'projects')); writeFileSync(join(d.configDir, 'projects', 's.jsonl'), 'session')
  giveBack(loan)
  assert.ok(!existsSync(join(d.configDir, LOGIN_FILE)), 'no login left')
  assert.ok(!existsSync(join(d.configDir, LOAN_MARK)), 'no mark left')
  assert.ok(existsSync(join(d.configDir, 'projects', 's.jsonl')), 'the session is kept')
  assert.equal(source(d), 'FAKE-1', 'the source is untouched')
})

test('a token renewed by the client goes back to the login folder, owner only', () => {
  const d = fresh()
  const loan = lend(d.loginDir, d.configDir)
  writeFileSync(join(d.configDir, LOGIN_FILE), JSON.stringify({ token: 'FAKE-2' }))
  giveBack(loan)
  assert.equal(source(d), 'FAKE-2')
  assert.equal(statSync(join(d.loginDir, LOGIN_FILE)).mode & 0o777, 0o600)
  assert.ok(readdirSync(d.loginDir).every(n => !n.endsWith('.tmp')), 'no temporary file left')
})

test('a copy the client damaged or emptied never replaces the login', () => {
  for (const bad of ['', 'not json', '{}', 'null']) {
    const d = fresh()
    const loan = lend(d.loginDir, d.configDir)
    writeFileSync(join(d.configDir, LOGIN_FILE), bad)
    giveBack(loan)
    assert.equal(source(d), 'FAKE-1', `kept against ${JSON.stringify(bad)}`)
    assert.ok(!existsSync(join(d.configDir, LOGIN_FILE)))
  }
})

test('a login changed by someone else during the call is not overwritten', () => {
  const d = fresh()
  const loan = lend(d.loginDir, d.configDir)
  writeFileSync(join(d.loginDir, LOGIN_FILE), JSON.stringify({ token: 'FAKE-OTHER' }))
  writeFileSync(join(d.configDir, LOGIN_FILE), JSON.stringify({ token: 'FAKE-2' }))
  giveBack(loan)
  assert.equal(source(d), 'FAKE-OTHER')
})

test('the copy is removed even when the call failed (the caller gives back in a finally)', () => {
  const d = fresh()
  let loan
  assert.throws(() => { try { loan = lend(d.loginDir, d.configDir); throw new Error('client failed') } finally { giveBack(loan) } }, /client failed/)
  assert.ok(!existsSync(join(d.configDir, LOGIN_FILE)))
})

/** A call in another process: it lends, renews if asked, and stays alive until killed (the interrupted call). */
const otherCall = (d, renewed) => new Promise((done, fail) => {
  const code = `const { lend, LOGIN_FILE } = await import(${JSON.stringify(new URL('../../adapters/login-loan.mjs', import.meta.url).href)})
    const { writeFileSync } = await import('node:fs')
    lend(${JSON.stringify(d.loginDir)}, ${JSON.stringify(d.configDir)})
    ${renewed ? `writeFileSync(${JSON.stringify(join(d.configDir, LOGIN_FILE))}, JSON.stringify({ token: ${JSON.stringify(renewed)} }))` : ''}
    console.log('lent'); setInterval(() => {}, 1000)`
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] })
  child.stdout.once('data', () => done(async () => { const gone = new Promise(r => child.once('exit', r)); child.kill('SIGKILL'); await gone }))
  child.once('error', fail)
})
const tmpRoot = () => mkdtempSync(join(tmpdir(), 'myrmind-empty-'))

test('at start, the copy of a running call of another process is left alone; once that process is dead it is taken back, its renewal kept', async () => {
  const d = fresh()
  const kill = await otherCall(d, 'FAKE-3')
  assert.equal(recover({ tmp: tmpRoot() }).recovered, 0)
  assert.ok(existsSync(join(d.configDir, LOGIN_FILE)), 'the running call keeps its copy')
  assert.equal(source(d), 'FAKE-1')
  await kill()
  const out = recover({ tmp: tmpRoot() })
  assert.equal(out.recovered, 1); assert.deepEqual(out.lost, [])
  assert.equal(source(d), 'FAKE-3')
  assert.ok(!existsSync(join(d.configDir, LOGIN_FILE)) && !existsSync(join(d.configDir, LOAN_MARK)))
})

test('two calls share the folder: the copy stays until the last one ends, and a renewal is returned then', async () => {
  const d = fresh()
  const first = lend(d.loginDir, d.configDir), second = lend(d.loginDir, d.configDir)
  writeFileSync(join(d.configDir, LOGIN_FILE), JSON.stringify({ token: 'FAKE-2' }))
  assert.deepEqual(giveBack(first), { kept: true })
  assert.ok(existsSync(join(d.configDir, LOGIN_FILE)), 'still lent to the second call')
  giveBack(second)
  assert.ok(!existsSync(join(d.configDir, LOGIN_FILE)))
  assert.equal(source(d), 'FAKE-2')
  const kill = await otherCall(d)                              // and across processes
  const mine = lend(d.loginDir, d.configDir)
  giveBack(mine)
  assert.ok(existsSync(join(d.configDir, LOGIN_FILE)), 'the other process still uses it')
  await kill(); recover({ tmp: tmpRoot() })
  assert.ok(!existsSync(join(d.configDir, LOGIN_FILE)))
})

test('an interruption while the loan is being made leaves no copy that would pass for an old one', async () => {
  const d = fresh()
  // a process killed between the copy of the login and the end of the call, then one that dies while copying: both are known as lent
  const code = `const { lend } = await import(${JSON.stringify(new URL('../../adapters/login-loan.mjs', import.meta.url).href)})
    const fs = await import('node:fs'); const { syncBuiltinESMExports } = await import('node:module')
    const write = fs.default.writeFileSync
    fs.default.writeFileSync = (file, data, options) => { if (String(file).endsWith(${JSON.stringify(LOGIN_FILE)})) { write(file, String(data).slice(0, 5), options); process.kill(process.pid, 'SIGKILL') } return write(file, data, options) }
    syncBuiltinESMExports()
    lend(${JSON.stringify(d.loginDir)}, ${JSON.stringify(d.configDir)})`
  const ended = await new Promise(r => spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: 'inherit' }).once('exit', (_, signal) => r(signal)))
  assert.equal(ended, 'SIGKILL')
  assert.ok(existsSync(join(d.configDir, LOGIN_FILE)) && existsSync(join(d.configDir, LOAN_MARK)), 'a partial copy, known as lent')
  assert.deepEqual(logins.legacyCopies(), [])
  assert.equal(recover({ tmp: tmpRoot() }).recovered, 1)
  assert.ok(!existsSync(join(d.configDir, LOGIN_FILE)))
  assert.equal(source(d), 'FAKE-1', 'a partial copy never replaces the login')
})

test('a renewal that can not be kept is reported, and the original stays', () => {
  const d = fresh()
  const loan = lend(d.loginDir, d.configDir)
  writeFileSync(join(d.configDir, LOGIN_FILE), 'damaged')
  assert.match(giveBack(loan).lost, /damaged/)
  assert.equal(source(d), 'FAKE-1')
})

test('nothing the client writes in its folder moves where MYRMIND writes or reads: links are never followed', () => {
  const d = fresh()
  const outside = join(d.loginDir, '..', 'outside'); mkdirSync(outside)
  writeFileSync(join(outside, 'victim'), 'untouched')
  writeFileSync(join(outside, LOGIN_FILE), JSON.stringify({ token: 'FAKE-HOST' }))
  // a link planted where the login, or another file of the login folder, will be written
  mkdirSync(d.configDir, { recursive: true }); writeFileSync(join(d.configDir, LOAN_MARK), '')
  symlinkSync(join(outside, 'victim'), join(d.configDir, 'settings.json'))
  let loan = lend(d.loginDir, d.configDir)
  rmSync(join(d.configDir, LOGIN_FILE)); symlinkSync(join(outside, LOGIN_FILE), join(d.configDir, LOGIN_FILE))
  assert.match(giveBack(loan).lost, /plain file/)
  assert.equal(source(d), 'FAKE-1')
  assert.equal(readFileSync(join(outside, 'victim'), 'utf8'), 'untouched')
  // the whole config folder replaced by a link
  loan = lend(d.loginDir, d.configDir)
  rmSync(d.configDir, { recursive: true }); symlinkSync(outside, d.configDir)
  assert.match(giveBack(loan).lost, /no longer a folder/)
  assert.equal(source(d), 'FAKE-1')
  assert.ok(existsSync(join(outside, LOGIN_FILE)), 'nothing removed through the link')
})

test('a link that was there before, without record nor mark, is the user\'s: left as it is', () => {
  const d = fresh()
  mkdirSync(d.configDir, { recursive: true })
  symlinkSync(join(d.loginDir, 'settings.json'), join(d.configDir, LOGIN_FILE))
  giveBack(lend(d.loginDir, d.configDir))
  assert.equal(readlinkSync(join(d.configDir, LOGIN_FILE)), join(d.loginDir, 'settings.json'))
})

// What the settlement of a loan relies on: when a call returns, nothing it started is still writing in its folder.
test('nothing started in the sandbox outlives the call, even detached, ended or past its deadline', { skip: !confined() }, async () => {
  for (const [end, timeoutMs] of [['exit 0', 20000], ['sleep 30', 1500]]) {
    const folder = mkdtempSync(join(tmpdir(), 'myrmind-outlive-'))
    const writer = `setsid sh -c 'while :; do echo x >> /sandbox/ws/tick; sleep 0.05; done' </dev/null >/dev/null 2>&1 & sleep 0.5; ${end}`
    await run(testsArgs(folder, ['/usr/bin/sh', '-c', writer]), { timeoutMs })
    await new Promise(r => setTimeout(r, 300))
    const size = statSync(join(folder, 'tick')).size
    assert.ok(size > 0, 'the detached writer did run')
    await new Promise(r => setTimeout(r, 700))
    assert.equal(statSync(join(folder, 'tick')).size, size, `still writing after the call (${end})`)
  }
})

test('a mark left by 0.6.9 names no owner: taken back only when old, and only when the login it came from is known', () => {
  const d = fresh()
  const config = join(home(), 'clients', 'p-9', 'agent-b', 'config')
  mkdirSync(config, { recursive: true })
  writeFileSync(join(config, LOGIN_FILE), JSON.stringify({ token: 'FAKE-1' })); writeFileSync(join(config, LOAN_MARK), '')
  const later = () => Date.now() + OWNERLESS_AFTER_MS + 1000
  assert.equal(recover({ loginDirs: [d.loginDir], tmp: tmpRoot() }).recovered, 0, 'too recent: it may be in use')
  assert.deepEqual(recover({ loginDirs: [], tmp: tmpRoot(), now: later() }).pending, [config])
  assert.ok(existsSync(join(config, LOGIN_FILE)))
  assert.equal(recover({ loginDirs: [d.loginDir], tmp: tmpRoot(), now: later() }).recovered, 1)
  assert.ok(!existsSync(join(config, LOGIN_FILE)))
  assert.equal(source(d), 'FAKE-1')
})

test('a copy left by an interrupted call is taken back at the next call, its renewal kept', async () => {
  const d = fresh()
  const kill = await otherCall(d, 'FAKE-3')
  await kill()
  const loan = lend(d.loginDir, d.configDir)
  assert.equal(source(d), 'FAKE-3', 'the renewal was returned')
  giveBack(loan)
  assert.ok(!existsSync(join(d.configDir, LOGIN_FILE)))
})

test('a copy an older version left (no mark) is the user\'s: used as it is, never touched or removed', () => {
  const d = fresh()
  mkdirSync(d.configDir, { recursive: true })
  writeFileSync(join(d.configDir, LOGIN_FILE), JSON.stringify({ token: 'FAKE-OLD' }))
  const loan = lend(d.loginDir, d.configDir)
  giveBack(loan)
  assert.equal(JSON.parse(readFileSync(join(d.configDir, LOGIN_FILE), 'utf8')).token, 'FAKE-OLD')
  assert.equal(source(d), 'FAKE-1')
})

test('copies of older versions are listed without being read, set aside only on request, never deleted', () => {
  const dir = join(home(), 'clients', 'p-1', 'agent-a', 'config')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, LOGIN_FILE), JSON.stringify({ token: 'FAKE-LEGACY' }), { mode: 0o600 })
  const listed = logins.legacyCopies()
  assert.deepEqual(listed.map(c => c.id), ['p-1/agent-a'])
  assert.ok(!JSON.stringify(listed).includes('FAKE-LEGACY'), 'the content is never shown')
  assert.ok(existsSync(join(dir, LOGIN_FILE)), 'listing moves nothing')
  assert.throws(() => logins.setAside('p-1/nothing'), /no login copy/)
  const { to } = logins.setAside('p-1/agent-a')
  assert.ok(!existsSync(join(dir, LOGIN_FILE)))
  assert.equal(JSON.parse(readFileSync(to, 'utf8')).token, 'FAKE-LEGACY', 'kept, not deleted')
  assert.equal(statSync(to).mode & 0o777, 0o600)
  assert.deepEqual(logins.legacyCopies(), [])
})
