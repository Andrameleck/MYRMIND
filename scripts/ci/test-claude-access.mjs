import './core/isolate.mjs'
// Claude on the user's own subscription, by the official client only (#61): Claude Code keeps its login, MYRMIND never opens
// it; Managed only; nothing billed per use takes over. And, provisionally, a Codex subscription runs in Managed only.
// Fake data and a stand-in `claude` only: no real client, no model.
// Run: node --test scripts/ci/test-claude-access.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CLAUDE_MANAGED_ONLY, CLAUDE_NOTICE, claudeAccess, claudeLoginProblem } from '../../adapters/claude-access.mjs'
import { claudeBackend } from '../../adapters/backends/claude.mjs'
import { assertCodexModality, CODEX_TOOLS_CLOSED } from '../../adapters/codex-access.mjs'
import { createAgentAdapter } from '../../adapters/agent.mjs'
import { confined } from '../../adapters/sandbox.mjs'
import { proxy } from '../../adapters/provider.mjs'
import { fakeBackend } from '../../adapters/backends/fake.mjs'
import { operate } from '../../app/ops.mjs'
import { accessesOf, load, save } from '../../app/userconfig.mjs'
import { open, paidAfter, registryOf } from '../../app/mission.mjs'
import { expand } from '../../core/registry.mjs'
import { lend, LOAN_MARK, LOGIN_FILE } from '../../adapters/login-loan.mjs'
import { home } from '../../app/storage.mjs'
import { runMission } from './core/mission.mjs'
import { authorise } from './core/home.mjs'

const temp = name => mkdtempSync(join(tmpdir(), `${name}-`))
const SIGNED = { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'pro' }
const ANSWER = { result: 'ok', structured_output: { note: 'done' }, session_id: 'session-1', usage: { input_tokens: 3, output_tokens: 2 } }
/** A stand-in of the client: it says what `status.json` of its login folder says, notes what it was given, renews its login
 *  and keeps a session, as the real one does. */
const bin = temp('bin')
const client = join(bin, 'claude')
writeFileSync(client, `#!/bin/sh
d="$CLAUDE_CONFIG_DIR"
if [ "$1" = auth ]; then if [ -n "\${ANTHROPIC_API_KEY:-}" ] && [ -f "$d/with-key.json" ]; then cat "$d/with-key.json"; else cat "$d/status.json"; fi; exit 0; fi
echo "$*" >> "$d/calls"
echo "key=\${ANTHROPIC_API_KEY:-none} token=\${CLAUDE_CODE_OAUTH_TOKEN:-none}" >> "$d/env"
cat > /dev/null
echo '{"fake":"renewed"}' > "$d/${LOGIN_FILE}"
echo turn >> "$d/projects/session.jsonl"
cat "$d/answer.json"
`)
chmodSync(client, 0o755)
process.env.PATH = `${bin}:${process.env.PATH}`

const SECRET = '{"fake":"not a real token"}'
function signedIn(status = SIGNED, answer = ANSWER) {
  const dir = temp('login')
  writeFileSync(join(dir, LOGIN_FILE), SECRET)
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  writeFileSync(join(dir, 'answer.json'), JSON.stringify(answer))
  return dir
}
const sandbox = { upstream: socket => proxy(socket) }   // accepts no host: nothing can leave
const backend = (loginDir, o = {}) => claudeBackend({ model: 'm', loginDir, test: sandbox, ...o })
const call = { prompt: 'p', schema: {}, timeoutMs: 30000 }
const workspace = () => { const ws = temp('ws'); authorise(ws, 'external'); return ws }
const skip = !confined()

test('every way of signing in is accepted; what is not a recognised subscription needs the person\'s leave, and unknown is not guessed', () => {
  assert.deepEqual(claudeAccess(SIGNED), { mode: 'subscription', text: 'claude.ai subscription (pro)' })
  for (const [change, mode] of [[{ authMethod: 'api_key' }, 'billed'], [{ authMethod: 'api_key_helper' }, 'billed'], [{ authMethod: 'third_party' }, 'billed'],
    [{ apiProvider: 'bedrock' }, 'billed'], [{ authMethod: 'oauth_token' }, 'unknown'], [{ subscriptionType: null }, 'unknown'], [{ authMethod: 'something-new' }, 'unknown']]) {
    const status = { ...SIGNED, ...change }
    assert.equal(claudeAccess(status)?.mode, mode, JSON.stringify(change))
    assert.match(claudeLoginProblem(status) ?? '', /Nothing was sent: tick/)
    assert.equal(claudeLoginProblem(status, true), null)
  }
  assert.equal(claudeLoginProblem(SIGNED), null)
  assert.match(claudeLoginProblem({ loggedIn: false }, true), /not signed in/)
  assert.match(claudeLoginProblem(null, true), /did not say/)
})

test('a key of the environment is used only when billed use is allowed and nothing is signed in: never in place of a subscription', { skip }, async () => {
  process.env.ANTHROPIC_API_KEY = 'fake-key'
  const withKey = { loggedIn: true, authMethod: 'api_key', apiProvider: 'firstParty' }
  try {
    const out = signedIn({ loggedIn: false })
    writeFileSync(join(out, 'with-key.json'), JSON.stringify(withKey))
    await assert.rejects(backend(out).ask(call), /not signed in/)
    const warnings = []
    await backend(out, { allowBilled: true }).ask({ ...call, onWarning: w => warnings.push(w) })
    assert.equal(readFileSync(join(out, 'env'), 'utf8'), 'key=fake-key token=none\n')
    assert.match(warnings.join(), /API key, billed per use; you allowed it/)
    const subscribed = signedIn()
    writeFileSync(join(subscribed, 'with-key.json'), JSON.stringify(withKey))
    await backend(subscribed, { allowBilled: true }).ask(call)
    assert.equal(readFileSync(join(subscribed, 'env'), 'utf8'), 'key=none token=none\n')
  } finally { delete process.env.ANTHROPIC_API_KEY }
})

test('the client uses and renews its own login; MYRMIND keeps no copy, and the session stays with the agent', { skip }, async () => {
  const login = signedIn(), agentHome = temp('agent')
  process.env.ANTHROPIC_API_KEY = 'fake-key'; process.env.CLAUDE_CODE_OAUTH_TOKEN = 'fake-token'
  try {
    const b = backend(login, { homeDir: agentHome })
    const out = await b.ask({ ...call, session: { resume: false } })
    assert.deepEqual([out.text, out.session], ['{"note":"done"}', 'session-1'])
    await b.ask({ ...call, session: { resume: true, provider: 'session-1' } })
  } finally { delete process.env.ANTHROPIC_API_KEY; delete process.env.CLAUDE_CODE_OAUTH_TOKEN }
  assert.equal(readFileSync(join(login, LOGIN_FILE), 'utf8').trim(), '{"fake":"renewed"}', 'the renewal is where the client wrote it')
  assert.equal(readFileSync(join(agentHome, 'config', 'projects', 'session.jsonl'), 'utf8'), 'turn\nturn\n', 'the session is where it always was')
  assert.equal(existsSync(join(agentHome, 'config', LOGIN_FILE)), false)
  assert.equal(existsSync(join(home(), 'loans')), false)
  assert.match(readFileSync(join(login, 'calls'), 'utf8'), /--resume session-1/)
  assert.equal(readFileSync(join(login, 'env'), 'utf8'), 'key=none token=none\n'.repeat(2))
})

test('nothing is sent when billed use is not allowed, the login is missing, or a tool is asked for', { skip }, async () => {
  const api = signedIn({ ...SIGNED, authMethod: 'api_key' })
  await assert.rejects(backend(api).ask(call), /billed per use\. Nothing was sent/)
  assert.equal(existsSync(join(api, 'calls')), false)
  await backend(api, { allowBilled: true }).ask(call)
  assert.ok(existsSync(join(api, 'calls')), 'allowed by the person')
  await assert.rejects(backend(join(temp('none'), 'absent')).ask(call), /not signed in/)
  const login = signedIn()
  for (const modality of ['hybrid', 'native']) await assert.rejects(backend(login).ask({ ...call, modality }), { message: CLAUDE_MANAGED_ONLY })
  assert.equal(existsSync(join(login, 'calls')), false)
})

test('a link left where the session folder was is never mounted', { skip }, async () => {
  const login = signedIn(), agentHome = temp('agent'), elsewhere = temp('elsewhere')
  symlinkSync(elsewhere, join(agentHome, 'config'))
  await assert.rejects(backend(login, { homeDir: agentHome }).ask({ ...call, session: { resume: false } }), /is not a folder; it is left as it is/)
  assert.deepEqual(readdirSync(elsewhere), [])
})

test('a used-up subscription is said as such', { skip }, async () => {
  const login = signedIn(SIGNED, { is_error: true, result: 'You’ve hit your session limit · resets 3pm' })
  await assert.rejects(backend(login).ask(call), e => e.limit === true)
})

const login = signedIn()   // for the tests that need one login folder
const config = loginDir => ({
  version: 1, orchestrator: {}, permissions: 'full',
  providers: [{ id: 'sub', type: 'claude', configDir: loginDir }, { id: 'api', type: 'openai', api: 'anthropic-messages', baseURL: 'https://api.anthropic.com', apiKeyEnv: 'ANTHROPIC_API_KEY' }],
  models: [{ id: 'sub-model', provider: 'sub', model: 'm' }, { id: 'api-model', provider: 'api', model: 'm' }]
})

test('a configured subscription is offered again, in Managed only, whatever the level', () => {
  const login = signedIn()
  save(config(login))
  const { accesses, skipped } = accessesOf(load())
  assert.deepEqual(accesses.map(a => [a.id, a.backend, a.modalities]), [['sub-model', 'claude', ['managed']], ['api-model', 'openai', ['managed']]])
  assert.deepEqual(skipped, [])
  assert.equal(readFileSync(join(login, LOGIN_FILE), 'utf8'), SECRET)
})

test('an access billed per use never takes over from a used-up subscription', async () => {
  const accesses = [{ id: 'sub', backend: 'claude' }, { id: 'paid', backend: 'openai', apiKeyEnv: 'K' }, { id: 'own', backend: 'openai', dataLeaves: false, apiKeyEnv: 'K' }, { id: 'free', backend: 'openai' }]
  assert.deepEqual(paidAfter(accesses), { sub: ['paid'] })
  assert.deepEqual(paidAfter([...accesses, { id: 'cx', backend: 'codex' }, { id: 'api-claude', backend: 'claude', allowBilled: true }]).cx, ['paid', 'api-claude'])
  const dir = temp('lim'); writeFileSync(join(dir, 'a.txt'), 'x')
  const limited = { ask: async () => { throw Object.assign(new Error('claude: You have hit your usage limit'), { limit: true }) } }
  const other = fakeBackend({ answer: () => ({ files: [], note: 'x' }) })
  for (const [backends, goesOn] of [[{ sub: limited, paid: other }, false], [{ sub: limited, paid: other, free: other }, true]]) {
    const events = []
    const adapter = createAgentAdapter({ workspace: dir, backends, fallback: true, paidAfter: { sub: ['paid'] }, onEvent: e => events.push(e) })
    adapter.start({ activation: 'a1', agent: 'a', task: 't', action: 'produce', kind: 'cognitive', model: 'sub', prompt: 'p', writeSet: ['./'], revision: 1, configuration: { group: 'sub', modality: 'managed' } })
    let done = null
    while (!done) done = await adapter.next(Date.now() + 1000)
    assert.ok(goesOn ? !adapter.state.halted : /billed per use and was not used instead/.test(adapter.state.halted), adapter.state.halted ?? '')
    if (goesOn) {
      assert.ok(adapter.state.exhausted.has('paid'))
      assert.ok(events.some(e => e.type === 'warning' && e.text.includes('paid: billed per use')))
    }
  }
})

test('where Claude Code can not run, the other accesses go on, and the person is told', async () => {
  const saved = process.env.PATH
  process.env.PATH = temp('empty')
  const warnings = [], asked = []
  const claude = { id: 'sub', backend: 'claude', model: 'm', loginDir: signedIn(), modalities: ['managed'] }
  const fake = { id: 'other', backend: 'fake', model: 'f', modalities: ['managed'], answer: o => { asked.push(o.prompt); return { files: [], note: 'done' } } }
  try {
    await runMission({ workspace: workspace(), mode: 'agent', objective: 'x', accesses: [claude, fake], onEvent: e => { if (e.type === 'warning') warnings.push(e.text) } })
    await assert.rejects(runMission({ workspace: workspace(), mode: 'agent', objective: 'x', accesses: [claude] }), /claude: /)
  } finally { process.env.PATH = saved }
  assert.ok(asked.length)
  assert.ok(warnings.some(w => w.startsWith('sub: claude: ')), warnings.join())
})

test('a mission recorded with an access that is gone does not choose another in its place, and keeps what it recorded', async () => {
  const ws = workspace(), mission = 'old'
  const engine = open(ws)
  const resources = expand(registryOf([{ id: 'sub', backend: 'claude', model: 'm', modalities: ['managed'] }]))
  assert.ok(engine.execute({ key: 'old:create', type: 'mission.create', mission, author: 'user', payload: { mode: 'agent', objective: 'x', criteria: [{ id: 'goal' }], budget: { tokens: 200000, maxActivations: 10, maxConcurrent: 1, maxModelCalls: 5 }, params: { resources, workspace: true, sessions: 'stateless' } } }).ok)
  engine.close()
  const asked = [], warnings = []
  const fake = { id: 'other', backend: 'fake', model: 'f', modalities: ['managed'], answer: o => { asked.push(o.prompt); return { files: [], note: 'done' } } }
  await runMission({ workspace: ws, mission, accesses: [fake], onEvent: e => { if (e.type === 'warning') warnings.push(e.text) } })
  assert.equal(asked.length, 0)
  assert.ok(warnings.some(w => w.includes('sub') && w.includes('can not be used now')), warnings.join())
  const after = open(ws)
  assert.deepEqual(after.view(mission).params.resources, resources)
  after.close()
})

test('the quota is asked of the client only, and no personal field of its status comes back', async () => {
  const login = signedIn({ ...SIGNED, email: 'someone@example.invalid' })
  writeFileSync(join(login, 'answer.json'), JSON.stringify({ result: 'Current session: 12% used · resets 3pm\nCurrent week (all models): 40% used' }))
  save(config(login))
  const out = await operate('quotas')
  const sub = out.find(q => q.id === 'sub')
  assert.deepEqual(sub.windows.map(w => [w.label, w.used]), [['5 h', 12], ['week', 40]])
  assert.equal(sub.plan, 'pro')
  assert.doesNotMatch(JSON.stringify(out), /example\.invalid/)
})

test('a copy an interrupted call left is still taken back, and the login is not lost', async () => {
  const login = signedIn()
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

test('no code path of a call reads or lends a login, and the interface states the conditions', () => {
  const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
  assert.doesNotMatch(read('adapters/backends/claude.mjs'), /login-loan|readFileSync|cpSync|copyFileSync|\.credentials/)
  assert.match(read('vscode/panel.js'), /sendText\('claude auth login'\)/)
  assert.ok(read('vscode/media/main.js').includes(CLAUDE_NOTICE), 'the same conditions in the settings view')
  // The installed-extension recipe looks for these words: a reworded notice is caught here, not only in CI.
  const looked = [...read('scripts/acceptance/host.cjs').matchAll(/text\.includes\('((?:You run|MYRMIND never)[^']*)'\)/g)].map(m => m[1])
  assert.equal(looked.length, 2)
  for (const words of looked) assert.ok(CLAUDE_NOTICE.includes(words), words)
})

test('provisionally, a Codex subscription is offered in Managed only, whatever the level, and the level is kept', () => {
  const codex = { ...config(login), providers: [{ id: 'cx', type: 'codex', configDir: login }], models: [{ id: 'cx-model', provider: 'cx', model: 'm' }] }
  for (const permissions of ['project', 'auto', 'full']) assert.deepEqual(accessesOf({ ...codex, permissions }).accesses[0].modalities, ['managed'])
  assert.equal(codex.permissions, 'full')
  assertCodexModality('managed')
  for (const modality of ['hybrid', 'native']) assert.throws(() => assertCodexModality(modality), { message: CODEX_TOOLS_CLOSED })
})

test('a modality with tools chosen for a Codex access is refused with the reason', async () => {
  const access = { id: 'cx', backend: 'codex', model: 'm', loginDir: login, modalities: ['managed', 'hybrid', 'native'] }
  for (const modality of ['hybrid', 'native']) await assert.rejects(runMission({ workspace: workspace(), mode: 'agent', objective: 'x', accesses: [access], modality, unified: false }), { message: `${CODEX_TOOLS_CLOSED} To go on, set the kind of access to Automatic or Managed.` })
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
  await runMission({ workspace: ws, mission, accesses: [stand], unified: false, onEvent: e => { if (e.type === 'warning') warnings.push(e.text) } })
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

test('a mission recorded with Codex tools only goes on with the common tools, and keeps what it recorded', async () => {
  const ws = workspace(), mission = 'armed-only'
  const engine = open(ws)
  const resources = expand(registryOf([{ id: 'cx', backend: 'codex', model: 'm', modalities: ['native'] }]))
  assert.ok(engine.execute({ key: 'only:create', type: 'mission.create', mission, author: 'user', payload: { mode: 'agent', objective: 'x', criteria: [{ id: 'goal' }], budget: { tokens: 200000, maxActivations: 10, maxConcurrent: 1, maxModelCalls: 5 }, params: { resources, workspace: true, sessions: 'stateless' } } }).ok)
  engine.close()
  const modalities = []
  await runMission({ workspace: ws, mission, accesses: [{ id: 'cx', backend: 'fake', model: 'm', modalities: ['managed'], answer: o => { modalities.push(o.modality); return { files: [], note: 'done' } } }] })
  assert.deepEqual([...new Set(modalities)], ['managed'])
  const after = open(ws)
  assert.deepEqual(after.view(mission).params.resources, resources)
  after.close()
})
