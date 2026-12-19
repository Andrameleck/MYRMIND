// A secret that gets into a mission must not be written in its journal, in what is kept beside it, nor in what the mission reports (issue #10).
// The secrets here are fake and planted by the test: in the environment, in a file of the project, in what a model says, in what a command prints, in an error.
// Run: node --test scripts/ci/test-secrets.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorise } from './core/home.mjs'
import { runMission, open, decide } from '../../app/mission.mjs'
import { replay } from '../../core/engine.mjs'
import { dump } from '../../core/db.mjs'
import { setup } from './core/setup.mjs'
import { keepSessions, protect, redact, scrub, knownSecrets, registerSecret, MASK } from '../../core/secrets.mjs'
import { confined } from '../../adapters/sandbox.mjs'

const KEY = 'sk-FAKEKEYFORTESTS0123456789abcdef' // looks like a key
const PLAIN = 'plain-secret-9f3a7c1e5b2d' // does not look like anything: only its name in the environment says it is one
const PRIVATE_KEY = '-----BEGIN RSA PRIVATE KEY-----\nMIIFAKEFAKEFAKE\n-----END RSA PRIVATE KEY-----'
process.env.MYRMIND_FAKE_API_KEY = PLAIN

const project = () => {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-s-'))
  writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n')
  writeFileSync(join(dir, 'notes.txt'), `the key is ${KEY}\n`) // a file a model may read and a command may print
  authorise(dir)
  return dir
}
const empty = { read: [], files: [], summary: '', lesson: '', blocked: '', tasks: [] }
const fix = { path: 'sum.sh', content: 'echo $(( $1 + $2 ))\n' }
/** The stand-in model; `say` is what leaks through each field a model can fill. */
const model = say => ({ schema, prompt }) => {
  if (schema.properties.verdict) return { read: [], verdict: 'pass', reasons: say('reasons') }
  if (schema.properties.text) return { read: [], text: say('text') }
  if (!schema.properties.files) return { read: [], tasks: [{ task: 'fix', title: say('title'), writeSet: ['sum.sh'], deps: [] }] }
  return { ...empty, files: [fix], summary: say('summary'), lesson: say('lesson'), check: '[ "$(sh sum.sh 2 3)" = 5 ]' }
}

/** Every file under a folder, as text. */
const texts = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? texts(join(dir, e.name)) : [{ file: join(dir, e.name), text: readFileSync(join(dir, e.name)).toString('latin1') }])

/** Where a secret may not be found after a mission: the events, the data folder (database, wiki, backups), the report, what was shown while it ran. */
async function leaks(run, dir, secrets = [KEY, PLAIN, 'MIIFAKEFAKEFAKE']) {
  const shown = []
  let report
  try { report = await run(e => shown.push(e)) } catch (error) { report = { thrown: String(error?.message ?? error) } }
  const engine = open(dir)
  const places = [['events', JSON.stringify(engine.events())], ['report', JSON.stringify(report)], ['onEvent', JSON.stringify(shown)], ...texts(join(dir, '.myrmind')).map(f => [f.file, f.text])]
  engine.close?.()
  return secrets.flatMap(s => places.filter(([, text]) => text.includes(s)).map(([where]) => `${s.slice(0, 12)}… in ${where}`))
}

const MODES = ['agent', 'subagents', 'squad', 'hive']
const mission = (dir, mode, say) => onEvent => runMission({ workspace: dir, mode, objective: 'make sum.sh add', onEvent, accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: model(say) }] })

for (const field of ['summary', 'lesson', 'reasons', 'text', 'title']) {
  test(`a secret a model writes in ${field} is not kept`, { skip: !confined() }, async () => {
    for (const mode of MODES) {
      const dir = project()
      const found = await leaks(mission(dir, mode, f => f === field ? `see ${KEY} and ${PRIVATE_KEY} and ${PLAIN}` : 'fine'), dir)
      assert.deepEqual(found, [], `${mode}: ${field}`)
    }
  })
}

test('a secret a command PRINTS is masked in what is kept, and the result of the check is the one measured', { skip: !confined() }, async () => {
  for (const check of ['cat notes.txt; [ "$(sh sum.sh 2 3)" = 5 ]', 'cat notes.txt; exit 1']) {
    const dir = project()
    const found = await leaks(onEvent => runMission({ workspace: dir, mode: 'agent', objective: 'make sum.sh add', onEvent,
      accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: o => o.schema.properties.files ? { ...empty, files: [fix], summary: 'adds', check } : model(() => 'fine')(o) }] }), dir)
    assert.deepEqual(found, [], check)
    const checks = open(dir).events().filter(e => e.type === 'check.recorded').map(e => [e.payload.command, e.payload.pass])
    assert.ok(checks.length > 0 && checks.every(([command, pass]) => command === check && pass === check.endsWith('= 5 ]')), `${check}: the command is kept as written and the result is the measured one: ${JSON.stringify(checks)}`)
  }
})

test('a secret IN the command to run is refused, said without its value, and never turned into a recorded result', { skip: !confined() }, async () => {
  const dir = project()
  const found = await leaks(onEvent => runMission({ workspace: dir, mode: 'agent', objective: 'make sum.sh add', onEvent,
    accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: o => o.schema.properties.files ? { ...empty, files: [fix], summary: 'adds', check: `echo ${KEY}; [ "$(sh sum.sh 2 3)" = 5 ]` } : model(() => 'fine')(o) }] }), dir)
  assert.deepEqual(found, [])
  const events = open(dir).events()
  assert.ok(events.some(e => e.type === 'command.rejected' && /secret/.test(e.payload.why) && /executable field/.test(e.payload.why)), 'the refusal is journaled')
  assert.ok(events.every(e => e.type !== 'check.recorded' || !e.payload.command.includes('echo')), 'the refused command is not recorded as a check, passed or failed')
})

test('a secret in the message of an error of the access is not kept, nor in the reason a mission stops', { skip: !confined() }, async () => {
  const dir = project()
  const found = await leaks(onEvent => runMission({ workspace: dir, mode: 'agent', objective: 'make sum.sh add', onEvent,
    accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: () => { throw new Error(`401 invalid key ${KEY} (${PLAIN})`) } }] }), dir)
  assert.deepEqual(found, [])
})

test('a secret given by the person (the objective, the note of a refusal, the test command) is not kept', { skip: !confined() }, async () => {
  const dir = project()
  const found = await leaks(async onEvent => {
    const first = await runMission({ workspace: dir, mode: 'agent', objective: `make sum.sh add, the token is ${KEY}`, onEvent, test: `[ "$(sh sum.sh 2 3)" = 5 ] # ${PLAIN}`,
      accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: model(() => 'fine') }] })
    decide(dir, first.mission, { action: 'refuse', task: 'goal', note: `not yet, ${PLAIN} ${KEY}` })
    return first
  }, dir)
  assert.deepEqual(found, [])
})

test('redaction is by value: shapes, named environment variables and registered keys; structural fields and short values are left alone', () => {
  const env = { OPENAI_API_KEY: 'abcdef1234567890xyz', AUTH_TOKEN: 'tok-1234567890abcd', PATH: '/usr/bin', TOKENS: '1234567890123456', SSH_KEY_PATH: '/home/u/.ssh/id', API_KEY: 'short' }
  assert.deepEqual(knownSecrets(env), ['abcdef1234567890xyz', 'tok-1234567890abcd'], 'a path, a budget called tokens, a value too short to be one: not secrets')
  const secrets = knownSecrets(env)
  assert.equal(scrub('key abcdef1234567890xyz here', secrets), `key ${MASK} here`)
  assert.equal(scrub(`Authorization: Bearer ${'a'.repeat(30)}`, secrets), `Authorization: ${MASK}`)
  assert.equal(scrub('ghp_' + 'a'.repeat(30), secrets), MASK)
  assert.equal(scrub('-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY----- after', secrets), `${MASK} after`)
  assert.equal(scrub('-----BEGIN PRIVATE KEY-----\ntruncated', secrets), MASK, 'a private key cut short is still masked')
  // Plain data keeps its shape; numbers, booleans, null and structural fields called token are untouched.
  const value = { token: 'lease-1', tokens: 5, ok: true, none: null, list: [`x ${KEY}`, 3], nested: { text: `y ${PLAIN}` } }
  assert.deepEqual(redact(value, [PLAIN]), { token: 'lease-1', tokens: 5, ok: true, none: null, list: [`x ${MASK}`, 3], nested: { text: `y ${MASK}` } })
  assert.deepEqual(redact(redact(value, [PLAIN]), [PLAIN]), redact(value, [PLAIN]), 'idempotent')
  // A code that read a key registers it, whatever the name of the variable.
  registerSecret('registered-value-0123456789')
  assert.equal(scrub('see registered-value-0123456789'), `see ${MASK}`)
  assert.equal(redact('no secret here'), 'no secret here')
})

test('the test itself sees a secret when it is there: the scan is not blind', () => {
  const dir = project()
  writeFileSync(join(dir, '.myrmind', 'planted.txt'), KEY)
  assert.ok(texts(join(dir, '.myrmind')).some(f => f.text.includes(KEY)))
})

// ---- Protecting data must not change what the engine does ----

test('fields are classed: descriptive text is masked, structural and executable data are never altered but refuse the command', () => {
  const secrets = [PLAIN]
  const sent = { task: 't1', title: `fix ${KEY}`, command: `echo ${KEY}`, writeSet: [`src/${PLAIN}.js`], result: { report: `see ${PLAIN}`, checks: [{ command: 'npm test', pass: false }] }, [`k-${KEY}`]: 1, tokens: 5, ok: false }
  const r = protect(sent, secrets)
  assert.equal(r.value.title, `fix ${MASK}`)
  assert.equal(r.value.result.report, `see ${MASK}`)
  assert.equal(r.value.command, `echo ${KEY}`, 'an executable field is returned untouched: it will be refused, never run from a masked copy')
  assert.deepEqual(r.value.writeSet, [`src/${PLAIN}.js`])
  assert.deepEqual(r.value.result.checks, [{ command: 'npm test', pass: false }], 'results of a check are untouched')
  assert.deepEqual(r.refused.map(x => `${x.class}:${x.path}`).sort(), ['executable:command', 'structural:[key]', 'structural:writeSet[0]'].sort())
  assert.equal(JSON.stringify(r.refused).includes(PLAIN) || JSON.stringify(r.refused).includes(KEY), false, 'the places are said, never the values')
  assert.deepEqual(protect({ task: 't1', pass: false, code: 1, tokens: 5, nested: [1, null, true] }, secrets), { value: { task: 't1', pass: false, code: 1, tokens: 5, nested: [1, null, true] }, refused: [], masked: 0 })
})

/** The journal as the database holds it: every column of every event. */
const everything = engine => JSON.stringify(engine.db.prepare('SELECT * FROM events').all())

test('the engine refuses a secret in the identity or the structure of a command, journals the refusal without it, and keeps what it measured', () => {
  const s = setup({ mode: 'hive', agents: ['a'], tasks: [{}] })
  s.deliver('t1', 'a', 'act-1')
  const send = (over = {}, payload = {}) => s.run(over.type ?? 'check.record', over.author ?? 'engine', { task: 't1', revision: 1, activation: 'chk', command: 'npm test', pass: false, trivial: false, code: 1, ...payload }, over.key)
  // A failed check with a secret in a DESCRIPTIVE place stays failed; the text is masked.
  const failed = send({}, { output: `leak ${KEY}`, signals: ['x'] })
  assert.equal(failed.ok, true)
  assert.deepEqual(s.engine.events().filter(e => e.type === 'check.recorded').map(e => [e.payload.pass, e.payload.code, e.payload.command]), [[false, 1, 'npm test']])
  // The same command with a secret in what it RUNS is refused, not recorded as anything.
  const refused = send({}, { command: `echo ${KEY}`, pass: true, code: 0 })
  assert.equal(refused.ok, false)
  assert.match(refused.why, /secret in executable field command/)
  assert.ok(!refused.why.includes(KEY))
  assert.equal(s.engine.events().filter(e => e.type === 'check.recorded').length, 1, 'a refused command is not turned into a recorded result, passed or failed')
  // Identity: the key, the author, the mission, the cause, the correlation.
  for (const [field, value] of [['key', `k-${KEY}`], ['author', `a-${KEY}`], ['mission', `m-${KEY}`], ['causedBy', `c-${KEY}`], ['correlation', `r-${KEY}`]]) {
    const result = s.engine.execute({ key: 'ok-key', type: 'check.record', mission: 'm', author: 'engine', payload: {}, ...{ [field]: value } })
    assert.equal(result.ok, false, field)
    assert.match(result.why, new RegExp(`secret in ${field} of the command`), field)
    assert.ok(!result.why.includes(KEY), field)
  }
  // A structural value and the key of an object.
  assert.match(send({}, { activation: `chk-${PLAIN}`.replace(PLAIN, KEY) }).why, /structural field activation/)
  assert.match(send({}, { [`odd-${KEY}`]: 1 }).why, /structural field \[key\]/)
  assert.equal(s.engine.events().filter(e => e.type === 'command.rejected' && /secret/.test(e.payload.why)).length >= 7, true, 'every refusal is in the journal')
  assert.equal(everything(s.engine).includes(KEY), false, 'no column of any event, key and mission included, holds the value')
  // The journal replays to the same state.
  assert.deepEqual(dump(replay(s.engine.events())), dump(s.engine.db))
})

test('idempotence survives the protection: a replayed command is a duplicate, a different one is not', () => {
  const s = setup({ mode: 'hive', agents: ['a'], tasks: [{}] })
  s.deliver('t1', 'a', 'act-1')
  const send = (key, payload) => s.engine.execute({ key, type: 'check.record', author: 'engine', mission: 'm', payload: { task: 't1', revision: 1, activation: 'c1', command: 'npm test', pass: false, trivial: false, code: 1, ...payload } })
  assert.equal(send('same', { output: `x ${KEY}` }).ok, true)
  assert.equal(send('same', { output: `x ${KEY}` }).duplicate, true, 'the same command again is a duplicate')
  assert.match(send('same', { output: 'something else' }).why, /idempotency/, 'a command that differs outside the secret is another command')
  assert.match(send('same', { output: `x ${KEY}`, code: 2 }).why, /idempotency/, 'a different measure is another command')
  // Two refusals for the same secret-bearing command repeat without piling up conflicts.
  const first = send('leaky', { command: `echo ${KEY}` })
  assert.equal(first.ok, false)
  assert.equal(s.engine.events().filter(e => e.type === 'command.rejected').length >= 1, true)
})

/** What a mission DID, not what it said: decisions, results of checks, states, identifiers. */
const trace = (done, events) => ({
  status: done.status, tasks: done.tasks.map(t => [t.id, t.state, t.revision]).sort(),
  decisions: events.filter(e => e.type === 'loop.decided').map(e => [e.payload.task, e.payload.action, e.payload.kind, e.payload.proof]),
  checks: events.filter(e => e.type === 'check.recorded').map(e => [e.payload.task, e.payload.command, e.payload.pass, e.payload.code]),
  accepted: events.filter(e => e.type === 'task.accepted').map(e => [e.payload.task, e.payload.proof.method]),
  ids: [...new Set(events.flatMap(e => [e.payload?.task, e.payload?.agent, e.payload?.activation, e.payload?.claim].filter(Boolean)))].sort(),
  types: events.map(e => e.type),
})

test('a mission with secrets in its descriptive text does what the same mission does without them, in the four organisations, and replays', { skip: !confined() }, async () => {
  for (const mode of MODES) {
    const run = async leaky => {
      const dir = project()
      const done = await runMission({ workspace: dir, mission: 'mfixed', mode, objective: `make sum.sh add${leaky ? ` ${KEY}` : ''}`,
        accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: model(() => leaky ? `see ${KEY} ${PLAIN}` : 'see nothing') }] })
      const engine = open(dir)
      const events = engine.events()
      assert.deepEqual(dump(replay(events)), dump(engine.db), `${mode}: the journal replays to the same state`)
      assert.equal(JSON.stringify(events).includes(KEY), false, mode)
      return { done, events, t: trace(done, events) }
    }
    const clean = await run(false)
    const leaky = await run(true)
    assert.deepEqual(leaky.t, clean.t, `${mode}: protecting the data changed what the mission did`)
    assert.ok(leaky.t.checks.length > 0 || mode !== 'agent', `${mode}: the results of the checks are kept`)
    assert.equal(leaky.done.status, clean.done.status, mode)
  }
})

test('the data a person gave to run (a test command) is executed as written, or refused: never as a masked copy', { skip: !confined() }, async () => {
  const dir = project()
  // The command has no secret: it runs and its measured result decides.
  const ok = await runMission({ workspace: dir, mode: 'agent', objective: 'make sum.sh add', test: '[ "$(sh sum.sh 2 3)" = 5 ]', accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: model(() => 'fine') }] })
  assert.equal(ok.status, 'SUCCESS')
  // A command with a secret in it is not rewritten into another command that could pass: the mission is refused, explicitly, and nothing of it is stored.
  const dir2 = project()
  await assert.rejects(runMission({ workspace: dir2, mode: 'agent', objective: 'make sum.sh add', test: `[ "$(sh sum.sh 2 3)" = 5 ] && echo ${KEY}`, accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: model(() => 'fine') }] }),
    error => /secret in executable field params\.test/.test(error.message) && !error.message.includes(KEY))
  const events = open(dir2).events()
  assert.equal(JSON.stringify(events).includes(KEY), false)
  assert.equal(events.some(e => e.type === 'check.recorded' || e.type === 'task.accepted'), false, 'nothing ran, nothing was recorded or accepted')
  assert.ok(events.some(e => e.type === 'command.rejected' && /secret/.test(e.payload.why)), 'the refusal is journaled')
})

test('sessions are kept as they are, except an entry that holds a secret, which is left out and counted', () => {
  const sessions = new Map([['s1', 'thread-123'], ['s2', `thread-${KEY}`], [`s-${PLAIN}`, 'thread-9']])
  const { kept, dropped } = keepSessions(sessions, [PLAIN])
  assert.deepEqual(kept, { s1: 'thread-123' })
  assert.equal(dropped, 2)
  assert.equal(JSON.stringify(kept).includes(KEY), false)
  assert.deepEqual(keepSessions(new Map([['a', 'b']]), []), { kept: { a: 'b' }, dropped: 0 }, 'a session is never rewritten')
})

test('what a mission returns or throws carries no secret', { skip: !confined() }, async () => {
  const dir = project()
  let thrown
  try { await runMission({ workspace: dir, mode: 'agent', objective: 'x', accesses: [] }) } catch (error) { thrown = error }
  assert.ok(thrown instanceof Error)
  const leaky = Object.assign(new Error(`bad key ${KEY}`), { code: 'E_TEST' })
  try { await runMission({ workspace: dir, mode: 'agent', objective: 'x', accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: () => { throw leaky } }] }) } catch (error) { thrown = error }
  assert.equal(String(thrown?.message ?? '').includes(KEY), false)
  assert.equal(JSON.stringify(readdirSync(join(dir, '.myrmind')).map(f => f)).includes(KEY), false)
})

// ---- The backups ----

test('BACKUPS: a file an agent replaces is kept as it was, secret included, privately: the policy and its limit are explicit', { skip: !confined() }, async () => {
  const dir = project()
  writeFileSync(join(dir, 'sum.sh'), `echo $(( $1 - $2 )) # ${KEY}\n`)
  const done = await runMission({ workspace: dir, mission: 'mb', mode: 'agent', objective: 'make sum.sh add', accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: model(() => 'fine') }] })
  assert.equal(done.status, 'WAITING_USER', 'the mission went on: the backup is made by the delivery')
  const backups = texts(join(dir, '.myrmind', 'backup'))
  assert.equal(backups.length > 0, true, 'the replaced file was saved')
  // FAITHFUL: restoring gives back exactly what was there. The backup is the one place where the secret of the PROJECT is kept, because the project already held it.
  assert.ok(backups.some(f => f.text.includes(KEY) && f.file.endsWith('sum.sh')), 'the backup is a faithful copy: a masked one could not restore the file')
  for (const f of backups) assert.equal(statSync(f.file).mode & 0o077, 0, `${f.file} is readable by its owner only`)
  // ...and nowhere else: not in the journal, the database, the runs, the report.
  const engine = open(dir)
  assert.equal(JSON.stringify(engine.events()).includes(KEY), false)
  for (const f of texts(join(dir, '.myrmind')).filter(f => !f.file.includes('/backup/'))) assert.equal(f.text.includes(KEY), false, f.file)
  // The backup folder is among the private paths of a data folder: a shared (git) store never publishes it.
  const { PRIVATE_PATHS } = await import('../../app/storage.mjs')
  assert.ok(PRIVATE_PATHS.includes('backup') && PRIVATE_PATHS.includes('sessions.json') && PRIVATE_PATHS.includes('runs'))
})
