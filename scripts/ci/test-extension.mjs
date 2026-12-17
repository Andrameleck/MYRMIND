// The extension's door to the new core, without VS Code: the mission process, against a local server that speaks the
// chat completions interface. No account and no network. Run: node --test scripts/ci/test-extension.mjs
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
  process.env.MYRMIND_CONFIG_HOME = join(home, 'cfg'); process.env.MYRMIND_HOME = join(home, 'data')
  const posted = []
  const handlers = {}
  const answers = ['Autoriser']
  const warnings = []
  const config = (section) => ({ get: (k) => k === 'root' ? root : undefined, inspect: () => undefined })
  const webview = { options: {}, cspSource: 'csp', asWebviewUri: u => u, postMessage: m => { posted.push(m); return Promise.resolve(true) }, onDidReceiveMessage: f => { handlers.message = f }, set html(v) { handlers.html = v } }
  const Uri = { file: p => ({ fsPath: p, toString: () => p }), joinPath: (b, ...p) => ({ fsPath: join(b.fsPath ?? b, ...p), toString: () => join(b.fsPath ?? b, ...p) }), parse: s => ({ fsPath: s }) }
  let provider
  const fakeVscode = {
    Uri, ViewColumn: { One: 1 }, ConfigurationTarget: { Global: 1 },
    window: { showInformationMessage: async () => answers.shift(), showWarningMessage: async () => warnings.shift(), registerWebviewViewProvider: (id, p) => { provider = p; return { dispose() {} } }, createWebviewPanel: () => ({ webview, reveal() {}, onDidDispose() {} }), activeTextEditor: null },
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
    const last = type => [...posted].reverse().find(m => m.type === type)
    await send({ type: 'ready' })
    assert.ok(last('state'), 'a state is sent')
    assert.equal(last('state').folder, project)
    assert.equal(last('state').config.config.permissions, 'project')
    // nothing is created in the project, and nothing is imported, before the person answered about the memory
    assert.ok(!existsSync(join(project, '.myrmind')))
    const wider = { version: 1, orchestrator: {}, permissions: 'auto', providers: [{ id: 'local', type: 'openai', baseURL: 'http://localhost:1/v1', apiKeyEnv: 'LOCAL_KEY' }], models: [{ id: 'm1', provider: 'local', model: 'q' }] }
    warnings.push(undefined)
    await send({ type: 'saveConfig', config: wider })
    assert.equal(last('state').config.config.permissions, 'project', 'a wider level is not taken without the confirmation')
    assert.match(last('error').message, /not changed/)
    warnings.push('Allow')
    await send({ type: 'saveConfig', config: { version: 1, orchestrator: {}, permissions: 'auto', providers: [{ id: 'local', type: 'openai', baseURL: 'http://localhost:1/v1', apiKeyEnv: 'LOCAL_KEY' }], models: [{ id: 'm1', provider: 'local', model: 'q' }] } })
    assert.equal(last('state').config.config.permissions, 'auto')
    assert.deepEqual(last('state').config.accesses.map(a => a.id), ['m1'])
    await send({ type: 'saveConfig', config: { version: 1, permissions: 'root', providers: [], models: [] } })
    assert.match(last('error').message, /permission/i)
    assert.equal(last('state').config.config.permissions, 'auto', 'a refused change leaves the level as it was')
    await send({ type: 'storage', action: 'authorise', args: { choice: 'project' } })
    await send({ type: 'ready' })
    assert.equal(last('state').conversations.length, 1, 'the earlier history is in the list')
    assert.equal(last('state').conversations[0].title, 'Earlier talk')
    await send({ type: 'attachData', files: [{ name: 'n.txt', data: Buffer.from('hi').toString('base64') }] })
    assert.deepEqual(last('attached').files, [{ name: 'n.txt', kind: 'text', size: 2 }])
    await send({ type: 'steer', text: 'nothing runs' })
    assert.match(last('error').message, /./)
    await send({ type: 'openConversation', id: last('state').conversations[0].id })
    assert.equal(last('state').conversation.legacy.messages[0].text, 'hello')
    await send({ type: 'forget', id: last('state').conversations[0].id })
    await send({ type: 'unknown-message' })
  } finally { Module._load = load; delete process.env.MYRMIND_CONFIG_HOME; delete process.env.MYRMIND_HOME }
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
