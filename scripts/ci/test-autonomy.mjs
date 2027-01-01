import './core/isolate.mjs'
// Permission profiles (#149): the engine decides at the moment it acts, whatever the model, the provider or the organisation;
// the next message of a conversation carries what the last one left. Fake models and loopback stand-ins only.
// Run: node --test scripts/ci/test-autonomy.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { judge, narrowest } from '../../core/autonomy.mjs'
import { profileOf, save } from '../../app/userconfig.mjs'
import { answerPermission, open, stateDir } from '../../app/mission.mjs'
import { runMission } from './core/mission.mjs'
import { authorise } from './core/home.mjs'

const project = () => { const ws = mkdtempSync(join(tmpdir(), 'ws-')); writeFileSync(join(ws, 'a.txt'), 'before\n'); authorise(ws, 'external'); return ws }
const content = (ws, path = 'a.txt') => readFileSync(join(ws, path), 'utf8')
const none = { summary: '', files: [], tasks: [], read: [], check: '', lesson: '', blocked: '', directives: [], verdict: 'pass', reasons: 'ok' }
const access = answer => ({ id: 'fk', backend: 'fake', model: 'm', modalities: ['managed'], answer })
const fix = { ...none, summary: 'fixed', files: [{ path: 'a.txt', content: 'after\n' }] }

test('the profiles: the narrowest wins, Plan denies, Ask asks, Autonomous asks only for what runs by itself', () => {
  assert.equal(narrowest('autonomous', 'plan', null), 'plan')
  assert.equal(narrowest('autonomous', 'nonsense'), 'plan')
  const write = file => ({ kind: /** @type {const} */ ('write'), files: [file] })
  assert.equal(judge('plan', write('a.txt')).verdict, 'deny')
  assert.equal(judge('plan', { kind: 'command', command: 'true' }).verdict, 'deny')
  assert.equal(judge('confirm', write('a.txt')).verdict, 'ask')
  assert.equal(judge('autonomous', write('a.txt')).verdict, 'allow')
  for (const file of ['.github/workflows/x.yml', 'sub/.vscode/tasks.json', '.husky/pre-commit', '.envrc']) assert.equal(judge('autonomous', write(file)).verdict, 'ask', file)
})

test('settings that existed are not all made autonomous: only what was widened with consent is', () => {
  for (const permissions of ['auto', 'full']) assert.deepEqual(profileOf({ permissions }), { profile: 'autonomous', derived: true })
  for (const config of [{ permissions: 'project' }, {}, null]) assert.deepEqual(profileOf(config), { profile: 'confirm', derived: true })
  assert.equal(profileOf({ permissions: 'full' }, 'always').profile, 'confirm')
  assert.deepEqual(profileOf({ permissions: 'full', profile: 'plan' }), { profile: 'plan', derived: false })
})

test('TEAM: an agent created on the way can not write under Plan, even with a mandate over the whole project', async () => {
  const ws = project()
  let planned = false
  const answer = () => {
    if (!planned) { planned = true; return { ...none, tasks: [{ task: 't1', title: 'fix a.txt', writeSet: ['./'], deps: [] }] } }
    return { ...fix, check: 'touch ran.txt' }
  }
  const events = []
  const done = await runMission({ workspace: ws, mode: 'squad', objective: 'x', approval: 'never', profile: 'plan', test: 'touch tested.txt', accesses: [access(answer)], onEvent: e => events.push(e) })
  assert.equal(content(ws), 'before\n')
  assert.deepEqual(readdirSync(ws).filter(n => n.endsWith('.txt')), ['a.txt'])
  assert.ok(!events.some(e => e.type === 'tests' || e.type === 'permission'), 'no command is run, and nothing is asked')
  assert.match(done.tasks.find(t => t.id === 't1').report, /^Proposed, not applied .*a\.txt/)
  const kept = readdirSync(join(stateDir(ws), 'runs', done.mission)).filter(n => n.endsWith('-proposal.json'))
  assert.ok(kept.length, 'the proposal is kept')
})

for (const [name, reply, change, written] of [
  ['allowed', true, null, true],
  ['refused', false, null, false],
  ['allowed after the conversation became Plan', true, 'plan', false]
]) test(`Ask: a write that waits is ${name}`, async () => {
  const ws = project(), asked = []
  let now = 'confirm'
  await runMission({ workspace: ws, mode: 'agent', objective: 'x', profile: 'confirm', current: () => now, accesses: [access(() => fix)], onEvent: e => {
    if (e.type !== 'permission') return
    asked.push(e)
    assert.equal(content(ws), 'before\n', 'nothing is written before the answer')
    if (change) now = change
    answerPermission(ws, e.mission, e.id, reply)
  } })
  assert.deepEqual(asked.map(e => [e.kind, e.files]), [['write', ['a.txt']]])
  assert.equal(content(ws), written ? 'after\n' : 'before\n')
})

test('Ask: a file edited while the question waits is not written over', async () => {
  const ws = project()
  await runMission({ workspace: ws, mode: 'agent', objective: 'x', profile: 'confirm', accesses: [access(() => fix)], onEvent: e => {
    if (e.type !== 'permission') return
    writeFileSync(join(ws, 'a.txt'), 'edited by the person\n')
    answerPermission(ws, e.mission, e.id, true)
  } })
  assert.equal(content(ws), 'edited by the person\n')
})

test('Ask: no answer is a refusal', async () => {
  const ws = project()
  await runMission({ workspace: ws, mode: 'agent', objective: 'x', profile: 'confirm', answerIn: 50, accesses: [access(() => fix)] })
  assert.equal(content(ws), 'before\n')
})

test('a mission keeps its ceiling when it is taken up again, whatever modality it recorded', async () => {
  const ws = project()
  const first = await runMission({ workspace: ws, mode: 'agent', objective: 'x', profile: 'plan', accesses: [access(() => none)] })
  const engine = open(ws)
  assert.equal(engine.view(first.mission).params.profile, 'plan')
  engine.close()
  await runMission({ workspace: ws, mission: first.mission, profile: 'autonomous', accesses: [access(() => fix)] })
  assert.equal(content(ws), 'before\n')
})

// SOLO, end to end, through the engine process: one conversation, two providers on two protocols.
const cli = fileURLToPath(new URL('../../app/cli.mjs', import.meta.url))
const ask = (workspace, request) => new Promise((done, fail) => {
  const child = spawn(process.execPath, [cli], { env: { ...process.env, FAKE_KEY: 'fake-key', NODE_NO_WARNINGS: '1' } })
  let out = ''
  child.stdout.on('data', d => { out += d })
  child.on('close', () => {
    const events = out.split('\n').filter(Boolean).map(line => JSON.parse(line))
    const last = events.at(-1)
    last?.type === 'result' ? done({ result: last.result, events }) : fail(new Error(last?.message ?? 'no result'))
  })
  child.stdin.end(`${JSON.stringify({ workspace, ...request })}\n`)
})
const provider = async (anthropic, reply) => {
  const prompts = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', d => { body += d })
    req.on('end', () => {
      prompts.push(JSON.parse(body).messages[0].content)
      const text = JSON.stringify(reply)
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(anthropic ? { content: [{ type: 'text', text }] } : { choices: [{ message: { content: text } }] }))
    })
  })
  await new Promise(ready => server.listen(0, '127.0.0.1', ready))
  return { prompts, server, url: `http://127.0.0.1:${/** @type {any} */ (server.address()).port}` }
}

test('SOLO: the next message goes to another provider with what the last one left, under the same profile', async () => {
  const ws = project()
  const a = await provider(false, { ...fix, summary: 'SUMMARY-MARKER: changed the text', lesson: 'LESSON-MARKER: keep one line' })
  const b = await provider(true, { ...none, summary: 'done', files: [{ path: 'a.txt', content: 'third\n' }] })
  const model = (id, url, api) => ({ id, backend: 'openai', model: id, baseURL: url, apiKeyEnv: 'FAKE_KEY', modalities: ['managed'], ...(api ? { api } : {}) })
  try {
    save({ version: 1, orchestrator: {}, providers: [], models: [], profile: 'autonomous' })
    const run = (objective, one, extra = {}) => ask(ws, { op: 'run', mode: 'agent', objective, accesses: [one], ...extra })
    const first = await run('REQUEST-ONE', model('a', `${a.url}/v1`))
    const conversation = first.events.find(e => e.type === 'started').conversation
    assert.equal(content(ws), 'after\n')
    // Another provider, and a new default that does not reach this conversation: it keeps its own profile.
    save({ version: 1, orchestrator: {}, providers: [], models: [], profile: 'plan' })
    await run('REQUEST-TWO', model('b', b.url, 'anthropic-messages'), { conversation })
    const seen = b.prompts[0]
    for (const part of ['REQUEST-ONE', 'Left by the last request', 'SUMMARY-MARKER', 'LESSON-MARKER', 'Files changed: \n- a.txt', 'Checks run: none recorded.']) assert.ok(seen.includes(part), part)
    assert.equal(content(ws), 'third\n')
    await ask(ws, { op: 'conversations.profile', id: conversation, profile: 'plan' })
    writeFileSync(join(ws, 'a.txt'), 'untouched\n')
    await run('REQUEST-THREE', model('b', b.url, 'anthropic-messages'), { conversation, profile: 'autonomous' })
    assert.equal(content(ws), 'untouched\n', 'the caller can not widen what the conversation allows')
  } finally { a.server.close(); b.server.close() }
})
