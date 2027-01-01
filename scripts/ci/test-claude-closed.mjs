import './core/isolate.mjs'
// Claude through a subscription is refused everywhere (#61): configured, declared by hand, recorded in a mission, signed in,
// asked for its quota. And, provisionally, a Codex subscription runs in Managed only. What the person has is left as it is; Claude through an API key stays offered. Fake data only, and a
// stand-in `claude` on the PATH that records any start: no real client, no model.
// Run: node --test scripts/ci/test-claude-closed.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CLAUDE_SUBSCRIPTION_CLOSED as CLOSED } from '../../adapters/claude-access.mjs'
import { assertCodexModality, CODEX_TOOLS_CLOSED } from '../../adapters/codex-access.mjs'
import { operate } from '../../app/ops.mjs'
import { accessesOf, configFile, load, save } from '../../app/userconfig.mjs'
import { open, registryOf } from '../../app/mission.mjs'
import { expand } from '../../core/registry.mjs'
import { lend, LOAN_MARK, LOGIN_FILE } from '../../adapters/login-loan.mjs'
import { home } from '../../app/storage.mjs'
import { runMission } from './core/mission.mjs'
import { authorise } from './core/home.mjs'

const bin = mkdtempSync(join(tmpdir(), 'bin-'))
const started = join(bin, 'started.log')
writeFileSync(join(bin, 'claude'), `#!/bin/sh\necho "$@" >> '${started}'\n`)
chmodSync(join(bin, 'claude'), 0o755)
process.env.PATH = `${bin}:${process.env.PATH}`

const login = mkdtempSync(join(tmpdir(), 'login-'))
const SECRET = '{"fake":"not a real token"}'
writeFileSync(join(login, LOGIN_FILE), SECRET)
const config = {
  version: 1, orchestrator: {}, permissions: 'full',
  providers: [{ id: 'sub', type: 'claude', configDir: login }, { id: 'api', type: 'openai', api: 'anthropic-messages', baseURL: 'https://api.anthropic.com', apiKeyEnv: 'ANTHROPIC_API_KEY' }],
  models: [{ id: 'sub-model', provider: 'sub', model: 'm' }, { id: 'api-model', provider: 'api', model: 'm' }]
}
const claude = (id = 'sub-model') => ({ id, backend: 'claude', model: 'm', loginDir: login, modalities: ['managed'] })
const fake = asked => ({ id: 'other', backend: 'fake', model: 'f', modalities: ['managed'], answer: o => { asked.push(o.prompt); return { files: [], note: 'done' } } })
const workspace = () => { const ws = mkdtempSync(join(tmpdir(), 'ws-')); authorise(ws, 'external'); return ws }
const untouched = () => {
  assert.equal(readFileSync(join(login, LOGIN_FILE), 'utf8'), SECRET)
  assert.deepEqual(readdirSync(login), [LOGIN_FILE])
  assert.equal(existsSync(started), false, 'the claude client is never started')
}

test('a configured subscription is set aside with the reason, the API access stays, the file keeps its bytes', () => {
  save(structuredClone(config))
  const before = readFileSync(configFile())
  const { accesses, skipped } = accessesOf(load())
  assert.deepEqual(accesses.map(a => [a.id, a.backend, a.api, a.apiKeyEnv, a.modalities]), [['api-model', 'openai', 'anthropic-messages', 'ANTHROPIC_API_KEY', ['managed']]])
  assert.deepEqual(skipped, [{ id: 'sub-model', why: CLOSED }])
  assert.equal(accessesOf({ ...config, providers: [{ ...config.providers[0], allowEveryday: true }] }).accesses.length, 0)
  assert.deepEqual(readFileSync(configFile()), before)
  untouched()
})

test('the engine refuses an access declared by hand, before anything is lent to a client', async () => {
  for (const options of [
    { accesses: [claude()] },
    { accesses: [claude(), fake([])], routing: { policy: 'fixed', fixed: 'sub-model' } },
    { accesses: [claude()], modality: 'native' }
  ]) await assert.rejects(runMission({ workspace: workspace(), mode: 'agent', objective: 'x', ...options }), { message: CLOSED })
  assert.equal(existsSync(join(home(), 'loans')), false)
  untouched()
})

test('the other accesses go on without it, and the person is told', async () => {
  const asked = [], warnings = []
  await runMission({ workspace: workspace(), mode: 'agent', objective: 'x', accesses: [claude(), fake(asked)], onEvent: e => { if (e.type === 'warning') warnings.push(e.text) } })
  assert.ok(asked.length, 'the other access is asked')
  assert.ok(warnings.includes(`sub-model: ${CLOSED}`))
  untouched()
})

test('a mission recorded with a subscription never chooses it again and keeps what it recorded', async () => {
  const ws = workspace(), mission = 'old'
  const engine = open(ws)
  const resources = expand(registryOf([claude()]))
  const made = engine.execute({ key: 'old:create', type: 'mission.create', mission, author: 'user', payload: { mode: 'agent', objective: 'x', criteria: [{ id: 'goal' }], budget: { tokens: 200000, maxActivations: 10, maxConcurrent: 1, maxModelCalls: 5 }, params: { resources, workspace: true, sessions: 'stateless' } } })
  assert.ok(made.ok, made.why)
  engine.close()
  const asked = [], warnings = []
  const out = await runMission({ workspace: ws, mission, accesses: [fake(asked)], onEvent: e => { if (e.type === 'warning') warnings.push(e.text) } })
  assert.equal(asked.length, 0, 'an access the mission did not record is not substituted')
  assert.ok(warnings.some(w => w.includes('sub-model') && w.includes(CLOSED)), warnings.join())
  assert.notEqual(out.status, 'SUCCEEDED')
  const after = open(ws)
  assert.deepEqual(after.view(mission).params.resources, resources)
  after.close()
  untouched()
})

test('no quota is asked for a subscription, and no client is started', async () => {
  const out = await operate('quotas')
  assert.deepEqual(out.find(q => q.id === 'sub'), { id: 'sub', closed: true, error: CLOSED })
  assert.equal((await operate('config.get')).clients.claude, undefined)
  untouched()
})

test('a copy an interrupted call left is still taken back, and the login is not lost', async () => {
  const client = join(mkdtempSync(join(tmpdir(), 'client-')), 'config')
  lend(login, client)
  // The owner of the loan is no longer running.
  const ledger = join(home(), 'loans', readdirSync(join(home(), 'loans')).find(n => n.endsWith('.json')))
  const record = JSON.parse(readFileSync(ledger, 'utf8'))
  writeFileSync(ledger, JSON.stringify({ ...record, holders: [{ id: 'gone', pid: 2 ** 30, start: null }] }))
  assert.equal((await operate('logins.recover')).recovered, 1)
  assert.equal(existsSync(join(client, LOGIN_FILE)), false)
  assert.equal(existsSync(join(client, LOAN_MARK)), false)
  assert.equal(readFileSync(join(login, LOGIN_FILE), 'utf8'), SECRET)
})

test('the interface offers no sign-in, and says the API needs a key billed separately', () => {
  const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
  assert.doesNotMatch(read('vscode/panel.js'), /claude auth|CLAUDE_CONFIG_DIR/)
  const page = read('vscode/media/main.js')
  assert.match(page, /API key[^\n]*billed separately from a Claude subscription/)
  assert.doesNotMatch(page, /v === 'claude'/)
})

test('provisionally, a Codex subscription is offered in Managed only, whatever the level, and the level is kept', () => {
  const codex = { ...config, providers: [{ id: 'cx', type: 'codex', configDir: login }], models: [{ id: 'cx-model', provider: 'cx', model: 'm' }] }
  for (const permissions of ['project', 'auto', 'full']) assert.deepEqual(accessesOf({ ...codex, permissions }).accesses[0].modalities, ['managed'])
  assert.equal(codex.permissions, 'full')
  assertCodexModality('managed')
  for (const modality of ['hybrid', 'native']) assert.throws(() => assertCodexModality(modality), { message: CODEX_TOOLS_CLOSED })
})

test('a modality with tools chosen for a Codex access is refused with the reason', async () => {
  const access = { id: 'cx', backend: 'codex', model: 'm', loginDir: login, modalities: ['managed', 'hybrid', 'native'] }
  for (const modality of ['hybrid', 'native']) await assert.rejects(runMission({ workspace: workspace(), mode: 'agent', objective: 'x', accesses: [access], modality }), { message: `${CODEX_TOOLS_CLOSED} To go on, set the kind of access to Automatic or Managed.` })
})

test('a mission recorded with Codex tools goes on in Managed, and keeps what it recorded', async () => {
  const ws = workspace(), mission = 'armed'
  const engine = open(ws)
  const resources = expand(registryOf([{ id: 'cx', backend: 'codex', model: 'm', modalities: ['native', 'managed'] }]))
  assert.deepEqual(resources.map(r => r.modality), ['native', 'managed'], 'native comes first: it would be chosen if not closed')
  assert.ok(engine.execute({ key: 'armed:create', type: 'mission.create', mission, author: 'user', payload: { mode: 'agent', objective: 'x', criteria: [{ id: 'goal' }], budget: { tokens: 200000, maxActivations: 10, maxConcurrent: 1, maxModelCalls: 5 }, params: { resources, workspace: true, sessions: 'stateless' } } }).ok)
  engine.close()
  const asked = [], modalities = [], warnings = []
  const stand = { id: 'cx', backend: 'fake', model: 'm', modalities: ['managed'], answer: o => { asked.push(o.prompt); modalities.push(o.modality); return { files: [], note: 'done' } } }
  await runMission({ workspace: ws, mission, accesses: [stand], onEvent: e => { if (e.type === 'warning') warnings.push(e.text) } })
  assert.ok(asked.length, 'the Managed variant is asked')
  assert.deepEqual([...new Set(modalities)], ['managed'])
  assert.ok(warnings.some(w => w.includes(CODEX_TOOLS_CLOSED)))
  const after = open(ws)
  assert.deepEqual(after.view(mission).params.resources, resources)
  after.close()
})

test('a mission that asks for a client tool says what blocks it, and nothing is said when it is not blocked', async () => {
  let planned = false
  const answer = () => {
    const task = planned ? [] : [{ task: 't1', title: 'run a shell', writeSet: ['./'], deps: [], needs: ['shell'] }]
    planned = true
    return { files: [], tasks: task, directives: [], summary: 'done', note: 'done', verdict: 'pass', reasons: 'ok' }
  }
  const done = await runMission({ workspace: workspace(), mode: 'squad', objective: 'x', approval: 'never', accesses: [{ id: 'fk', backend: 'fake', model: 'm', modalities: ['managed'], answer }] })
  assert.equal(done.status, 'BLOCKED')
  const task = done.tasks.find(t => t.id === 't1')
  assert.match(task.blocked, /needs to run commands, which Managed does not offer/)
  assert.ok(!task.blocked.includes('Codex'), 'Codex is named only when the mission used it')
})

test('a mission recorded with Codex tools only says why it can not go on, and what to do', async () => {
  const ws = workspace(), mission = 'armed-only'
  const engine = open(ws)
  const resources = expand(registryOf([{ id: 'cx', backend: 'codex', model: 'm', modalities: ['native'] }]))
  assert.ok(engine.execute({ key: 'only:create', type: 'mission.create', mission, author: 'user', payload: { mode: 'agent', objective: 'x', criteria: [{ id: 'goal' }], budget: { tokens: 200000, maxActivations: 10, maxConcurrent: 1, maxModelCalls: 5 }, params: { resources, workspace: true, sessions: 'stateless' } } }).ok)
  engine.close()
  const asked = []
  const done = await runMission({ workspace: ws, mission, accesses: [{ id: 'cx', backend: 'fake', model: 'm', modalities: ['managed'], answer: o => { asked.push(o); return { files: [] } } }] })
  assert.equal(asked.length, 0, 'nothing is asked through an access with tools')
  const blocked = done.tasks[0].blocked
  assert.ok(blocked.includes('start a new mission') && blocked.includes(CODEX_TOOLS_CLOSED), blocked)
  const after = open(ws)
  assert.deepEqual(after.view(mission).params.resources, resources)
  after.close()
})
