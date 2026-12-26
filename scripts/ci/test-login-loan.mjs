// A login is lent to the client for one call and taken back (issue #131). Fake logins only; no client, no model, no network.
// Run: node --test scripts/ci/test-login-loan.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { lend, giveBack, LOGIN_FILE, LOAN_MARK } = await import('../../adapters/login-loan.mjs')
const logins = await import('../../app/logins.mjs')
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

test('a copy left by an interrupted call is taken back at the next call, its renewal kept', () => {
  const d = fresh()
  lend(d.loginDir, d.configDir)                                  // interrupted: giveBack never ran
  writeFileSync(join(d.configDir, LOGIN_FILE), JSON.stringify({ token: 'FAKE-3' }))
  const later = new Date(Date.now() + 5000)
  utimesSync(join(d.configDir, LOGIN_FILE), later, later)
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
