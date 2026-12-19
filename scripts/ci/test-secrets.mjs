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
import { redact, scrub, knownSecrets, registerSecret, MASK } from '../../core/secrets.mjs'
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

test('a secret a command prints is not kept: the output of a check, passed or failed', { skip: !confined() }, async () => {
  for (const check of ['cat notes.txt; [ "$(sh sum.sh 2 3)" = 5 ]', 'cat notes.txt; exit 1', `echo ${KEY}; [ "$(sh sum.sh 2 3)" = 5 ]`]) {
    const dir = project()
    const found = await leaks(onEvent => runMission({ workspace: dir, mode: 'agent', objective: 'make sum.sh add', onEvent,
      accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: o => o.schema.properties.files ? { ...empty, files: [fix], summary: 'adds', check } : model(() => 'fine')(o) }] }), dir)
    assert.deepEqual(found, [], check)
  }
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
