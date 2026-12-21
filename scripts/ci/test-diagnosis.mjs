// Non-regression of the stage-1 findings: `localhost` must resolve in the engine's test sandbox (and nothing else), and a failed check
// says whether the fault looks like the environment or the product, with the real output.
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { diagnose, describeFailure } from '../../core/diagnosis.mjs'
import { testsArgs, run, confined } from '../../adapters/sandbox.mjs'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('a passing command has no diagnosis', () => assert.equal(diagnose({ code: 0, output: '' }), null))
test('name resolution failures are the environment, with the code and what it means', () => {
  for (const output of ['TypeError: fetch failed\n cause: Error: getaddrinfo EAI_AGAIN localhost', 'Error: getaddrinfo ENOTFOUND example.org', 'connect ENETUNREACH 1.2.3.4:443']) {
    const d = diagnose({ code: 1, output })
    assert.equal(d?.origin, 'environment', output); assert.ok(d.signals.length); assert.match(d.hint, /environment/)
  }
})
test('an ordinary assertion failure is the product', () => assert.equal(diagnose({ code: 1, output: 'AssertionError: expected 3 to equal 4' })?.origin, 'product'))
test('a failure with no positive sign of either side is unknown, never a guess', () => { const d = diagnose({ code: 1, output: 'something went wrong' }); assert.equal(d?.origin, 'unknown'); assert.equal(d.certainty, 'uncertain'); assert.match(describeFailure({ command: 'x', code: 1, output: 'something went wrong' }).text, /NOT established/) })
test('permission errors are told apart', () => assert.equal(diagnose({ code: 1, output: 'Error: EACCES: permission denied, open \'/etc/x\'' })?.origin, 'permission'))
test('a refused connection alone is unknown (a failing test beside it makes it the product); it explains IPv4 against IPv6', () => {
  const d = diagnose({ code: 1, output: 'Error: connect ECONNREFUSED ::1:3000' })
  assert.equal(d?.origin, 'unknown', 'a refused connection alone does not show who is at fault'); assert.match(d.signals[0].meaning, /IPv4 against IPv6/)
  assert.equal(diagnose({ code: 1, output: 'not ok 3 - serves\nError: connect ECONNREFUSED 127.0.0.1:3000' })?.origin, 'product')
})
test('a timeout is told apart', () => assert.equal(diagnose({ code: null, output: '', timedOut: true })?.origin, 'timeout'))
test('what the agent is told carries the command, the exit code, the diagnosis and the output', () => {
  const t = describeFailure({ command: 'npm test', code: 1, output: 'x EAI_AGAIN y', ms: 2500 }).text
  assert.match(t, /`npm test` exited with code 1 after 2\.5 s/); assert.match(t, /Diagnosis by the engine \(environment\)/); assert.match(t, /x EAI_AGAIN y/)
})
test('the test sandbox resolves localhost, reaches a local server, and still has no outside network', { skip: !confined() }, async () => {
  const copy = mkdtempSync(join(tmpdir(), 'diag-'))
  writeFileSync(join(copy, 't.mjs'), `import http from 'node:http'; import dns from 'node:dns/promises'
const srv = http.createServer((q, r) => r.end('ok')).listen(0, '127.0.0.1', async () => {
  const out = {}
  out.local = await (await fetch('http://localhost:' + srv.address().port + '/')).text()
  for (const h of ['example.org', 'localhost.example']) { try { await dns.lookup(h); out[h] = 'resolved' } catch (e) { out[h] = e.code } }
  console.log(JSON.stringify(out)); srv.close() })`)
  try {
    const r = await run(testsArgs(copy, ['/usr/bin/bash', '-c', 'node t.mjs']), { timeoutMs: 20000 })
    const out = JSON.parse(r.stdout.trim().split('\n').pop())
    assert.equal(out.local, 'ok'); assert.notEqual(out['example.org'], 'resolved'); assert.notEqual(out['localhost.example'], 'resolved')
  } finally { rmSync(copy, { recursive: true, force: true }) }
})
