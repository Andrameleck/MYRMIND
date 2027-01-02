// The extension's door to the new core, without VS Code: the mission process, against a local server that speaks the
// chat completions interface. No account and no network. Run: node --test scripts/ci/test-extension.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import Module, { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import './core/home.mjs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..', '..')
const require = createRequire(import.meta.url)
const load = Module._load
Module._load = (request, ...rest) => request === 'vscode' ? {} : load(request, ...rest)
const engineDoor = require(join(root, 'vscode', 'engine.js'))

const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', d => { body += d })
  req.on('end', () => {
    const prompt = JSON.parse(body).messages[0].content
    const work = { read: [], files: [{ path: 'note.txt', content: 'done\n' }], summary: 'wrote the note', lesson: '', blocked: '', tasks: [] }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '```json\n' + JSON.stringify(prompt.includes('note.txt') || prompt.includes('To change files') ? work : { read: [], text: 'ok' }) + '\n```' } }],
      usage: { prompt_tokens: 100, completion_tokens: 20 } }))
  })
})

test('a mission runs in its own process, waits for the decision and ends on it', async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  const workspace = mkdtempSync(join(tmpdir(), 'myrmind-x-'))
  writeFileSync(join(workspace, 'README'), 'x\n')
  const node = engineDoor.findNode()
  const events = []
  const ask = request => engineDoor.call(node, root, { workspace, ...request }, e => events.push(e)).done
  const accesses = [{ id: 'local', backend: 'openai', model: 'tiny', baseURL: `http://127.0.0.1:${server.address().port}/v1` }]
  // Without a recorded consent, nothing is created in the project.
  await assert.rejects(ask({ op: 'run', mode: 'agent', objective: 'write note.txt', accesses }), /no location for the data of this project is authorised/)
  assert.ok(!existsSync(join(workspace, '.myrmind')))
  assert.deepEqual(await ask({ op: 'list' }), [])
  assert.equal((await ask({ op: 'storage', action: 'authorise', args: { choice: 'project' } })).location.mode, 'project')
  await ask({ op: 'config.save', config: { version: 1, orchestrator: {}, permissions: 'project', profile: 'autonomous', providers: [], models: [] } })
  const first = await ask({ op: 'run', mode: 'agent', objective: 'write note.txt', accesses })
  assert.equal(first.status, 'WAITING_USER', first.halted)
  assert.equal(readFileSync(join(workspace, 'note.txt'), 'utf8'), 'done\n')
  assert.ok(events.some(e => e.type === 'files'))
  await ask({ op: 'decide', mission: first.mission, decision: { action: 'accept', task: 'goal' } })
  const end = await ask({ op: 'run', mission: first.mission, accesses })
  assert.equal(end.status, 'SUCCESS')
  assert.equal((await ask({ op: 'list' })).length, 1)
  await assert.rejects(ask({ op: 'run', mode: 'agent', objective: 'o', accesses: [] }), /no access/)
  server.close()
})

test('logins of subscription accesses default to directories of MYRMIND, never the everyday ones', () => {
  const [codex, api] = engineDoor.accessesOf([{ id: 'a', backend: 'codex', model: 'm' }, { id: 'b', backend: 'openai', model: 'm' }])
  assert.match(codex.loginDir, /myrmind/)
  assert.equal(api.loginDir, undefined)
})

test('the view: the extension activates, the page asks, and the engine answers (consent, configuration, history, attachments, steering refused when nothing runs)', async () => {
  const home = mkdtempSync(join(tmpdir(), 'myrmind-view-'))
  const project = mkdtempSync(join(tmpdir(), 'myrmind-proj-')); writeFileSync(join(project, 'a.txt'), 'x')
  const before = { MYRMIND_CONFIG_HOME: process.env.MYRMIND_CONFIG_HOME, MYRMIND_HOME: process.env.MYRMIND_HOME }
  process.env.MYRMIND_CONFIG_HOME = join(home, 'cfg'); process.env.MYRMIND_HOME = join(home, 'data')
  const posted = []
  const handlers = {}
  const answers = ['Autoriser']
  const warnings = []
  const shown = []
  const errors = []
  let approvalChoice = null
  const config = (section) => ({ get: (k) => k === 'root' ? root : undefined, inspect: k => k === 'approval' && approvalChoice ? { globalValue: approvalChoice } : undefined })
  const webview = { options: {}, cspSource: 'csp', asWebviewUri: u => u, postMessage: m => { posted.push(m); return Promise.resolve(true) }, onDidReceiveMessage: f => { handlers.message = f }, set html(v) { handlers.html = v } }
  const Uri = { file: p => ({ fsPath: p, toString: () => p }), joinPath: (b, ...p) => ({ fsPath: join(b.fsPath ?? b, ...p), toString: () => join(b.fsPath ?? b, ...p) }), parse: s => ({ fsPath: s }) }
  let provider
  const fakeVscode = {
    Uri, ViewColumn: { One: 1 }, ConfigurationTarget: { Global: 1 },
    window: { showInformationMessage: async () => answers.shift(), showWarningMessage: async m => { shown.push(m); return warnings.shift() }, showErrorMessage: async m => { errors.push(m) }, registerWebviewViewProvider: (id, p) => { provider = p; return { dispose() {} } }, createWebviewPanel: () => ({ webview, reveal() {}, onDidDispose() {} }), activeTextEditor: null },
    workspace: { workspaceFolders: [{ uri: { fsPath: project } }], isTrusted: true, getConfiguration: config, getWorkspaceFolder: () => null, createFileSystemWatcher: () => ({ dispose() {}, onDidCreate: () => ({ dispose() {} }), onDidChange: () => ({ dispose() {} }), onDidDelete: () => ({ dispose() {} }) }) },
    commands: { registerCommand: () => ({ dispose() {} }) }, env: { clipboard: {}, openExternal() {} },
  }
  const load = Module._load
  Module._load = (request, ...rest) => request === 'vscode' ? fakeVscode : load(request, ...rest)
  try {
    const extension = require(join(root, 'vscode', 'extension.js'))
    const state = new Map()
    const context = { subscriptions: [], extensionUri: Uri.file(join(root, 'vscode')), globalStorageUri: Uri.file(join(home, 'global')), extension: { packageJSON: { version: '9.9.9' } },
      workspaceState: { get: (k, d) => state.get(k) ?? d, update: async (k, v) => { state.set(k, v) } } }
    state.set('history', [{ at: 42, title: 'Earlier talk', missions: 1, tokens: 10, state: { messages: [{ who: 'user', text: 'hello' }] } }])
    extension.activate(context)
    provider.resolveWebviewView({ webview, onDidDispose() {} })
    assert.match(handlers.html, /Content-Security-Policy/); assert.doesNotMatch(handlers.html, /\{(nonce|csp|css|js|version)\}/)
    assert.match(handlers.html, /v9\.9\.9/)
    const send = async m => { await handlers.message(m); await new Promise(r => setTimeout(r, 50)) }
    const running = async ok => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 100)); assert.ok(ok(), `the mission finished: ${JSON.stringify(errors)}`) }
    const last = type => [...posted].reverse().find(m => m.type === type)
    await send({ type: 'ready' })
    const state1 = last('state')
    assert.ok(state1, 'a state is sent')
    assert.equal(state1.folder, project)
    assert.equal(state1.profile, 'confirm')
    assert.ok(state1.config.agents && state1.config.orchestrator, 'the page gets the configuration in the form it has always read')
    // nothing is created in the project, and nothing is imported, before the person answered about the memory
    assert.ok(!existsSync(join(project, '.myrmind')))
    const provider1 = { id: 'local', type: 'openai', baseURL: 'http://localhost:1/v1', apiKeyEnv: 'LOCAL_KEY' }
    const model1 = { id: 'm1', provider: 'local', model: 'tiny', cost: 'medium' }
    await send({ type: 'save', config: { version: 1, orchestrator: {}, permissions: 'project', providers: [provider1], models: [model1] } })
    assert.deepEqual(last('state').config.agents.map(a => a.id), ['m1'], 'the page sends its agents, the engine keeps the models')
    // autonomy is not taken without the confirmation
    warnings.push(undefined)
    await send({ type: 'permissions', level: 'autonomous' })
    assert.equal(last('state').profile, 'confirm', 'a refusal keeps the profile')
    assert.equal(shown.length, 1)
    assert.match(shown[0], /without asking/); assert.match(shown[0], /not a check/); assert.match(shown[0], /lower this at any time/)
    assert.deepEqual(last('state').levels.profiles.map(l => l.id), ['plan', 'confirm', 'autonomous'], 'the page receives the three profiles with their texts')
    warnings.push('Allow')
    await send({ type: 'permissions', level: 'autonomous' })
    assert.equal(last('state').profile, 'autonomous')
    assert.equal(JSON.parse(readFileSync(join(home, 'cfg', 'config.json'), 'utf8')).profile, 'autonomous')
    assert.equal(JSON.parse(readFileSync(join(home, 'cfg', 'config.json'), 'utf8')).permissions, 'project', 'the former level is kept')
    const asked = shown.length
    await send({ type: 'permissions', level: 'plan' })
    assert.equal(last('state').profile, 'plan'); assert.equal(shown.length, asked, 'a narrower profile needs no confirmation')
    warnings.push('Allow'); await send({ type: 'permissions', level: 'autonomous' })
    // the choice of the model, the routing and the kind of access are kept as the person chose them
    await send({ type: 'orchestrator', agent: 'm1', effort: 'low', mode: 'squad' })
    await send({ type: 'execution', routing: 'fixed' })
    const o = last('state').config.orchestrator
    assert.deepEqual([o.agent, o.mode, o.routing], ['m1', 'squad', 'fixed'])
    await send({ type: 'workers', workers: { m1: false } })
    assert.equal(last('state').config.agents[0].disabled, true)
    // #113: an option is shown at once (before it is saved), confirmed by the state that follows the save; the whole page is not rebuilt for it
    {
      const mark = posted.length
      await send({ type: 'lean', on: true })
      const seen = posted.slice(mark)
      const savedAt = seen.findIndex(m => m.type === 'saved')
      const firstShown = seen.findIndex(m => m.type === 'state' && m.config?.orchestrator?.lean === true)
      assert.ok(firstShown >= 0 && savedAt >= 0 && firstShown < savedAt, 'the option is shown before the save is confirmed')
      assert.equal(seen.find(m => m.type === 'saved').light, true, 'an option does not clear the page\'s model catalogues')
      assert.equal(last('state').config.orchestrator.lean, true)
      assert.equal(JSON.parse(readFileSync(join(home, 'cfg', 'config.json'), 'utf8')).orchestrator.lean, true, 'and it is stored')
      // a profile is never shown before it is saved
      const m2 = posted.length
      await send({ type: 'permissions', level: 'confirm' })
      const after = posted.slice(m2)
      const saved2 = after.findIndex(m => m.type === 'saved')
      const shownLow = after.findIndex(m => m.type === 'state' && m.profile === 'confirm')
      assert.ok(saved2 >= 0 && shownLow > saved2, `the profile appears once saved: ${JSON.stringify(after.map(m => m.type + (m.profile ? ':' + m.profile : '')))}`)
      warnings.push('Allow'); await send({ type: 'permissions', level: 'autonomous' })
    }
    await send({ type: 'storage', action: 'authorise', args: { choice: 'project' } })
    // a conversation, as the page reads it: what was asked, what came back, the request with its agents and consumption
    const srv = http.createServer((req, res) => {
      req.resume(); req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ read: [], files: [{ path: 'note.txt', content: 'done\n' }], summary: 'wrote the note', lesson: '', blocked: '', tasks: [], text: 'ok' }) } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }))
      })
    })
    await new Promise(done => srv.listen(0, '127.0.0.1', done))
    try {
      await send({ type: 'save', config: { version: 1, orchestrator: {}, permissions: 'project', profile: 'autonomous', providers: [{ id: 'local', type: 'openai', baseURL: `http://127.0.0.1:${srv.address().port}/v1` }], models: [model1] } })
      await send({ type: 'orchestrator', agent: '', effort: 'low', mode: 'agent' })
      await send({ type: 'send', text: 'write note.txt' })
      await running(() => !last('state').busy && last('state').session?.messages.length > 1)
      const session = last('state').session
      assert.equal(session.messages[0].who, 'user'); assert.equal(session.messages[0].text, 'write note.txt')
      assert.ok(session.messages.some(m => m.who === 'orchestrator'), 'the orchestrator answers')
      assert.equal(session.requests[0].mode, 'agent')
      // the plan of a team waits for the person's answer, as the question the page has always shown
      approvalChoice = 'always'
      await send({ type: 'reset' })
      await send({ type: 'orchestrator', agent: '', effort: 'low', mode: 'squad' })
      await send({ type: 'send', text: 'a team please' })
      await running(() => !last('state').busy && last('state').session?.messages.some(m => /```ask/.test(m.text ?? '')))
      assert.match(last('state').session.messages.at(-1).text, /Launch this team \(recommended\)[\s\S]*One agent only[\s\S]*Cancel/)
      await send({ type: 'send', text: '1. Launch this team? → Cancel' })
      await running(() => !last('state').busy)
      assert.ok(!last('state').session.messages.at(-1).text.includes('```ask'), 'cancelled: nothing waits any more')
      approvalChoice = null
    } finally { srv.close() }
    await send({ type: 'reset' })
    await send({ type: 'ready' })
    assert.ok(last('state').history.some(h => h.title === 'Earlier talk'), 'the earlier history is in the list')
    const earlier = last('state').history.findIndex(h => h.title === 'Earlier talk')
    await send({ type: 'attachData', files: [{ name: 'n.txt', data: Buffer.from('hi').toString('base64') }] })
    assert.deepEqual(last('attached').files, ['n.txt'])
    await send({ type: 'historyView', index: earlier })
    assert.equal(last('historyView').state.messages[0].text, 'hello')
    await send({ type: 'historyResume', index: earlier })
    assert.equal(last('state').session.messages[0].text, 'hello')
    await send({ type: 'unknown-message' })
    // Nothing typed is lost: a page that still believes something runs, then a comment typed before any mission can take it.
    const slow = http.createServer((req, res) => {
      let body = ''
      req.on('data', d => { body += d }); req.on('end', () => setTimeout(() => {
        const ask = JSON.parse(body).messages[0].content
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ work: false, reply: ask.includes('typed too soon') ? 'second' : 'first' }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
      }, 1500))
    })
    await new Promise(done => slow.listen(0, '127.0.0.1', done))
    try {
      await send({ type: 'save', config: { version: 1, orchestrator: {}, permissions: 'project', profile: 'autonomous', providers: [{ id: 'local', type: 'openai', baseURL: `http://127.0.0.1:${slow.address().port}/v1` }], models: [model1] } })
      await send({ type: 'reset' })
      const first = handlers.message({ type: 'steer', text: 'hello there' })
      await running(() => last('state').busy && last('state').session?.messages.some(m => m.text === 'hello there'))
      await send({ type: 'steer', text: 'typed too soon' })
      await first
      await running(() => !last('state').busy && last('state').session?.messages.length === 4)
      assert.deepEqual(last('state').session.messages.map(m => m.text), ['hello there', 'first', 'typed too soon', 'second'])
    } finally { slow.close() }
    // A mission that can not go on says what is missing and asks; the choice is acted on (#149).
    let calls = 0, stuck = true
    const blocker = http.createServer((req, res) => {
      let body = ''
      req.on('data', d => { body += d }); req.on('end', () => {
        calls++
        const prompt = JSON.parse(body).messages[0].content
        const answer = prompt.includes('To change files') ? { read: [], files: [], tasks: [], summary: 's', lesson: '', blocked: stuck ? 'which colour?' : '', check: '' } : { work: true, read: [], text: 'ok' }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
      })
    })
    await new Promise(done => blocker.listen(0, '127.0.0.1', done))
    try {
      await send({ type: 'save', config: { version: 1, orchestrator: {}, permissions: 'project', profile: 'autonomous', providers: [{ id: 'local', type: 'openai', baseURL: `http://127.0.0.1:${blocker.address().port}/v1` }], models: [model1] } })
      await send({ type: 'reset' })
      const said = () => last('state').session?.messages ?? []
      await send({ type: 'send', text: 'paint the shed' })
      await running(() => !last('state').busy && /\*\*Missing\*\*/.test(said().at(-1)?.text ?? ''))
      assert.match(said().at(-1).text, /which colour\?[\s\S]*```ask\n.*Finish what is missing.*Leave it there/)
      stuck = false
      await send({ type: 'send', text: '1. How do you want to go on? → Finish what is missing' })
      await running(() => !last('state').busy && said().filter(m => m.who === 'user').length === 2)
      assert.match(said().filter(m => m.who === 'user')[1].text, /^Finish what the previous request left undone[\s\S]*which colour\?/)
      stuck = true
      await send({ type: 'reset' })
      await send({ type: 'send', text: 'paint the fence' })
      await running(() => !last('state').busy && /\*\*Missing\*\*/.test(said().at(-1)?.text ?? ''))
      const before = calls
      await send({ type: 'send', text: '1. How do you want to go on? → Leave it there' })
      assert.equal(calls, before, 'leaving it there asks no model')
    } finally { blocker.close() }
    await send({ type: 'reset' })
    // no technical field and no engine diagnostics in what the person is shown
    const page = readFileSync(join(root, 'vscode', 'media', 'index.html'), 'utf8') + readFileSync(join(root, 'vscode', 'media', 'main.js'), 'utf8')
    assert.doesNotMatch(page, /Test command|testCommand/i)
    assert.doesNotMatch(JSON.stringify(posted.flatMap(m => m.session?.messages ?? [])), /providers\.json|\.scratch|migrat/i, 'migration details and internal paths stay out of the conversation')
  } finally { Module._load = load; Object.assign(process.env, before) }   // never deleted: the next tests would use the real folders (issue #47)
})

test('a follow-up carries a reminder of the conversation, an attachment reaches the model as data, and steering is refused once the mission is over', async () => {
  const prompts = []
  const srv = http.createServer((req, res) => {
    let body = ''
    req.on('data', d => { body += d })
    req.on('end', () => {
      const prompt = JSON.parse(body).messages[0].content; prompts.push(prompt)
      const work = { read: [], files: [{ path: 'note.txt', content: 'done\n' }], summary: 'wrote the note', lesson: '', blocked: '', tasks: [] }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(prompt.includes('To change files') ? work : { read: [], text: 'ok' }) } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }))
    })
  })
  await new Promise(done => srv.listen(0, '127.0.0.1', done))
  const workspace = mkdtempSync(join(tmpdir(), 'myrmind-fu-'))
  writeFileSync(join(workspace, 'README'), 'x\n')
  const node = engineDoor.findNode()
  const ask = request => engineDoor.call(node, root, { workspace, ...request }).done
  const accesses = [{ id: 'local', backend: 'openai', model: 'tiny', baseURL: `http://127.0.0.1:${srv.address().port}/v1` }]
  await ask({ op: 'storage', action: 'authorise', args: { choice: 'project' } })
  await ask({ op: 'config.save', config: { version: 1, orchestrator: {}, permissions: 'project', profile: 'autonomous', providers: [], models: [] } })
  const [att] = await ask({ op: 'attachments.save', files: [{ name: 'spec.txt', data: Buffer.from('The note must say done.').toString('base64') }] })
  const one = await ask({ op: 'run', mode: 'agent', objective: 'write note.txt', accesses, attach: [att.name] })
  assert.ok(prompts.some(p => p.includes('Attached by the user') && p.includes('The note must say done.')), 'the attachment is in the prompt, as data')
  const [conversation] = await ask({ op: 'conversations.list' })
  assert.deepEqual(conversation.missions, [one.mission])
  assert.equal(conversation.title, 'write note.txt')
  prompts.length = 0
  const two = await ask({ op: 'run', mode: 'agent', objective: 'now append a line', accesses, conversation: conversation.id })
  assert.ok(prompts.some(p => p.includes('Earlier in this conversation') && p.includes('write note.txt')), 'the follow-up knows the earlier request')
  assert.deepEqual((await ask({ op: 'conversations.list' }))[0].missions, [one.mission, two.mission])
  await ask({ op: 'decide', mission: two.mission, decision: { action: 'stop' } })
  await assert.rejects(ask({ op: 'steer', mission: two.mission, text: 'too late' }), /over/)
  await assert.rejects(ask({ op: 'run', mode: 'agent', objective: 'x', accesses, attach: ['../../etc/passwd'] }), /unknown attachment/)
  srv.close()
})
