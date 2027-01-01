// The three ways a decision gets done (managed, native, hybrid), the sessions of the clients, and the clients' own
// arguments. A stand-in plays the model, and the confined clients talk to a local fake provider. No account, no network.
// Run: node --test scripts/ci/test-modalities.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createAgentAdapter } from '../../adapters/agent.mjs'
import { fakeBackend } from '../../adapters/backends/fake.mjs'
import { codexBackend, codexArgs, VERIFIED } from '../../adapters/backends/codex.mjs'
import { claudeArgs } from '../../adapters/backends/claude.mjs'
import { CODEX_TOOLS_CLOSED } from '../../adapters/codex-access.mjs'
import { clientArgs, run, confined } from '../../adapters/sandbox.mjs'
import { fake } from '../../adapters/provider.mjs'
import { expand } from '../../core/registry.mjs'
import { route } from '../../core/router.mjs'
import { authorise } from './core/home.mjs'
import { runMission } from './core/mission.mjs'

const project = () => { const dir = mkdtempSync(join(tmpdir(), 'myrmind-m-')); writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n'); authorise(dir); return dir }
const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }
const call = (extra = {}) => ({ activation: 'act-1', agent: 'solo', task: 't', action: 'produce', kind: 'cognitive', model: 'x', prompt: 'p', writeSet: ['sum.sh'], revision: 1, configuration: { group: 'x', modality: 'native' }, ...extra })
async function once(adapter, c) {
  adapter.start(c)
  let done = null
  while (!done) done = await adapter.next(Date.now() + 1000)
  return done
}

test('native: the client works in a copy, and what it changed inside the task is applied', async () => {
  const dir = project()
  writeFileSync(join(dir, '.env'), 'SECRET_VALUE=1\n')
  let seen
  const adapter = createAgentAdapter({ workspace: dir, backends: { x: fakeBackend({ answer: o => {
    seen = { modality: o.modality, secret: existsSync(join(o.workdir, '.env')), own: readFileSync(join(o.workdir, 'sum.sh'), 'utf8') }
    writeFileSync(join(o.workdir, 'sum.sh'), 'echo $(( $1 + $2 ))\n')
    return empty
  } }) } })
  const done = await once(adapter, call())
  assert.equal(done.status, 'ok')
  assert.deepEqual([seen.modality, seen.secret], ['native', false])
  assert.equal(readFileSync(join(dir, 'sum.sh'), 'utf8'), 'echo $(( $1 + $2 ))\n')
  assert.deepEqual(adapter.observe('act-1').modified, ['sum.sh'])
})

test('native: a change outside the task is not applied and is reported for the engine to quarantine', async () => {
  const dir = project()
  const adapter = createAgentAdapter({ workspace: dir, backends: { x: fakeBackend({ answer: o => {
    writeFileSync(join(o.workdir, 'sum.sh'), 'changed\n')
    writeFileSync(join(o.workdir, 'evil.sh'), 'rm -rf\n')
    return empty
  } }) } })
  await once(adapter, call())
  assert.equal(readFileSync(join(dir, 'sum.sh'), 'utf8'), 'echo $(( $1 - $2 ))\n', 'nothing at all was applied')
  assert.ok(!existsSync(join(dir, 'evil.sh')))
  assert.deepEqual(adapter.observe('act-1').created, ['evil.sh'])
})

test('hybrid: the client looks around with its tools, and the changes pass through MYRMIND', async () => {
  const dir = project()
  let mode
  const adapter = createAgentAdapter({ workspace: dir, backends: { x: fakeBackend({ answer: o => {
    mode = o.modality
    return { ...empty, files: [{ path: 'sum.sh', content: 'echo $(( $1 + $2 ))\n' }] }
  } }) } })
  await once(adapter, call({ configuration: { group: 'x', modality: 'hybrid' } }))
  assert.equal(mode, 'hybrid')
  assert.match(readFileSync(join(dir, 'sum.sh'), 'utf8'), /\+/)
  const refused = await once(createAgentAdapter({ workspace: dir, backends: { x: fakeBackend({ answer: () => ({ ...empty, files: [{ path: 'other', content: '' }] }) }) } }), call({ configuration: { group: 'x', modality: 'hybrid' } }))
  assert.equal(refused.status, 'error')
})

test('the router offers tools only to what asks for them, and a mission can run natively', async () => {
  const registry = { models: [{ id: 'm', capabilities: ['code'], contextWindow: 100000 }], accesses: [
    { id: 'plain', model: 'm', provider: 'p', adapter: 'a', kind: 'private', maxParallel: 1 },
    { id: 'rich', model: 'm', provider: 'p', adapter: 'a', kind: 'private', maxParallel: 1, modalities: ['native', 'hybrid'], operational: { tools: true }, security: { sandboxed: true } }] }
  const all = expand(registry)
  assert.deepEqual(all.map(r => r.id), ['plain', 'rich.native', 'rich.hybrid'])
  assert.equal(route({ kind: 'cognitive', capabilities: [] }, all).resource, 'plain')
  assert.equal(route({ kind: 'cognitive', capabilities: ['tools'] }, all).resource, 'rich.native')
  assert.deepEqual(route({ kind: 'cognitive', capabilities: ['tools'], rights: ['write_paths'] }, expand({ ...registry, accesses: [registry.accesses[1]] })).resource, 'rich.native')
  if (!confined()) return
  const dir = project()
  const done = await runMission({ unified: false, workspace: dir, mode: 'agent', objective: 'make sum.sh add', test: '[ "$(sh sum.sh 2 3)" = 5 ]',
    accesses: [{ id: 'rich', backend: 'fake', model: 'm', modalities: ['native'], answer: o => { writeFileSync(join(o.workdir, 'sum.sh'), 'echo $(( $1 + $2 ))\n'); return empty } }] })
  assert.equal(done.status, 'SUCCESS', `${done.halted} ${JSON.stringify(done.tasks)}`)
})

test('a session of a client is resumed by its own identifier, and only when the client keeps them', async () => {
  const dir = project()
  const seen = []
  const adapter = createAgentAdapter({ workspace: dir, backends: { x: fakeBackend({ resume: true, answer: o => { seen.push(o.session); return empty } }) } })
  assert.equal(adapter.capabilities().resume, true)
  await once(adapter, call({ session: { id: 's1', resume: false } }))
  await once(adapter, call({ activation: 'act-2', session: { id: 's1', resume: true } }))
  assert.deepEqual(seen, [{ resume: false, provider: undefined }, { resume: true, provider: 'stand-in-1' }])
  const plain = createAgentAdapter({ workspace: dir, backends: { x: fakeBackend({ answer: o => { seen.push(o.session); return empty } }) } })
  assert.equal(plain.capabilities().resume, false)
})

test('the arguments given to the clients', () => {
  const managed = codexArgs({ model: 'm', effort: 'low', modality: 'managed', fake: false })
  assert.ok(managed.includes('sandbox_mode="read-only"') && managed.includes('shell_tool') && !managed.includes('--dangerously-bypass-approvals-and-sandbox'))
  const native = codexArgs({ model: 'm', effort: 'low', modality: 'native', session: { resume: true, provider: 'abc' }, fake: false })
  assert.deepEqual(native.slice(0, 3), ['exec', 'resume', 'abc'])
  assert.ok(native.includes('--dangerously-bypass-approvals-and-sandbox') && native.includes('multi_agent') && !native.includes('shell_tool'))
  assert.ok(!native.some(a => /api/i.test(a)))
  const c = claudeArgs({ model: 'm', modality: 'managed', schema: {} })
  assert.deepEqual(c.slice(c.indexOf('--tools'), c.indexOf('--tools') + 2), ['--tools', ''])
  const n = claudeArgs({ model: 'm', modality: 'native', schema: {}, session: { resume: true, provider: 'u' } })
  assert.ok(n.includes('--resume') && n.includes('--disallowedTools') && !n.includes('--tools'))
})

test('the workspace of a client is its copy: writable for a native client, read-only for a hybrid one, and nothing else of the host', { skip: !confined() }, async () => {
  const copy = mkdtempSync(join(tmpdir(), 'myrmind-c-'))
  writeFileSync(join(copy, 'a'), 'a\n')
  const socket = join(mkdtempSync(join(tmpdir(), 'myrmind-s-')), 'sock')
  const listener = await (await import('../../adapters/provider.mjs')).proxy(socket)
  const probe = 'echo x > /sandbox/ws/a && echo WRITES; ls /home /mnt 2>/dev/null | grep . && echo SEES_HOST; echo DONE'
  const out = async writable => (await run(clientArgs({ home: mkdtempSync(join(tmpdir(), 'myrmind-h-')), socket, workspace: { path: copy, writable }, command: 'sh -c', args: [probe] }))).stdout
  assert.match(await out(true), /WRITES\nDONE/)
  assert.equal((await out(false)).trim(), 'DONE')
  assert.doesNotMatch(await out(true), /SEES_HOST/)
  listener.close()
})

test('provisionally, the Codex backend refuses a call with tools before it starts anything', { skip: !confined() }, async () => {
  const home = mkdtempSync(join(tmpdir(), 'codex-closed-'))
  // A stand-in `codex`: the backend asks its version and its models before it exists; no client is installed or started.
  const bin = join(home, 'bin'); mkdirSync(bin)
  writeFileSync(join(bin, 'codex'), `#!/bin/sh\nif [ "$1" = --version ]; then echo '${VERIFIED}'; else echo '{"models":[{"slug":"stand-in"}]}'; fi\n`, { mode: 0o755 })
  const path = process.env.PATH
  process.env.PATH = `${bin}:${path}`
  try {
    const backend = codexBackend({ model: 'stand-in', loginDir: home, homeDir: join(home, 'client'), test: { upstream: 'http://127.0.0.1:9' } })
    for (const modality of ['hybrid', 'native']) await assert.rejects(backend.ask({ prompt: 'p', schema: {}, modality }), { message: CODEX_TOOLS_CLOSED })
    assert.equal(existsSync(join(home, 'client')), false)
  } finally { process.env.PATH = path }
})

test('the Codex client against a local provider: managed, no tool offered, session kept and resumed', { skip: !confined() || (() => { try { return execFileSync('codex', ['--version'], { encoding: 'utf8' }).trim() !== VERIFIED } catch { return true } })() }, async () => {
  const requests = []
  const upstream = socket => fake(socket, () => JSON.stringify({ read: [], files: [], summary: 'ok', lesson: '', blocked: '', tasks: [] }), requests)
  const home = mkdtempSync(join(tmpdir(), 'myrmind-k-'))
  const backend = codexBackend({ model: 'gpt-6.1-sol', loginDir: home, homeDir: join(home, 'client'), test: { upstream } })
  const schema = { type: 'object', additionalProperties: false, required: ['read', 'files', 'summary', 'lesson', 'blocked', 'tasks'], properties: { read: { type: 'array', items: { type: 'string' } }, files: { type: 'array', items: { type: 'string' } }, summary: { type: 'string' }, lesson: { type: 'string' }, blocked: { type: 'string' }, tasks: { type: 'array', items: { type: 'string' } } } }
  const first = await backend.ask({ prompt: 'PROMPT-1', schema, session: { resume: false } })
  assert.match(first.text, /"ok"|summary/)
  assert.ok(first.session, 'the client says which session it opened')
  const tools = [...requests[0].tools ?? [], ...requests[0].input.filter(i => i.type === 'additional_tools').flatMap(i => i.tools)].map(t => t.name)
  assert.deepEqual(tools, ['request_user_input'])
  assert.equal(first.usage.input, 600)
  assert.ok(readdirSync(join(home, 'client', '.codex')).includes('sessions'), 'sessions are kept where the mission keeps them')
  const second = await backend.ask({ prompt: 'PROMPT-2', schema, session: { resume: true, provider: first.session } })
  assert.equal(second.session, first.session)
  assert.ok(JSON.stringify(requests.at(-1)).includes('PROMPT-1'), 'the resumed session carries what was said before')
})
