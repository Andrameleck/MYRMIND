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
const experimental = require(join(root, 'vscode', 'experimental.js'))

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
  const node = experimental.findNode()
  const events = []
  const ask = request => experimental.call(node, root, { workspace, ...request }, e => events.push(e)).done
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
  const [codex, api] = experimental.accessesOf([{ id: 'a', backend: 'codex', model: 'm' }, { id: 'b', backend: 'openai', model: 'm' }])
  assert.match(codex.loginDir, /myrmind/)
  assert.equal(api.loginDir, undefined)
})
