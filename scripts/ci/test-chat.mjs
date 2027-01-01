import './core/isolate.mjs'
// A discussion is answered by the orchestrator alone, whatever the mode; work goes to the organisation. The app's own door,
// against a stand-in server on this machine: no model.
// Run: node --test scripts/ci/test-chat.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as conversations from '../../app/conversations.mjs'
import { missions } from '../../app/mission.mjs'
import { authorise } from './core/home.mjs'

const cli = new URL('../../app/cli.mjs', import.meta.url).pathname

async function standIn(answer) {
  const prompts = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', d => { body += d })
    req.on('end', () => {
      const prompt = JSON.parse(body || '{}').messages?.map(m => m.content).join('\n') ?? ''
      prompts.push(prompt)
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer(prompt)) } }], usage: { prompt_tokens: 5, completion_tokens: 5 } }))
    })
  })
  await new Promise(done => server.listen(0, '127.0.0.1', () => done(null)))
  return { prompts, accesses: [{ id: 'local', backend: 'openai', model: 'm', baseURL: `http://127.0.0.1:${/** @type {any} */ (server.address()).port}/v1`, modalities: ['managed'] }], close: () => server.close() }
}

const ask = request => new Promise((done, fail) => {
  const child = spawn(process.execPath, [cli], { stdio: ['pipe', 'pipe', 'pipe'] })
  let out = ''
  child.stdout.on('data', d => { out += d })
  child.on('close', () => {
    const lines = out.trim().split('\n').map(l => JSON.parse(l))
    const last = lines.at(-1)
    last?.type === 'result' ? done({ lines, result: last.result }) : fail(new Error(out))
  })
  child.stdin.end(`${JSON.stringify(request)}\n`)
})
const workspace = () => { const ws = mkdtempSync(join(tmpdir(), 'ws-')); authorise(ws, 'external'); return ws }

for (const mode of ['agent', 'subagents', 'squad', 'hive']) {
  test(`${mode}: a discussion gets one call, no mission and no agent, and the next message knows it`, async () => {
    const server = await standIn(() => ({ work: false, reply: 'Hello, what would you like to do?' }))
    const ws = workspace()
    try {
      const first = await ask({ op: 'run', chat: true, workspace: ws, mode, objective: 'hey ?', accesses: server.accesses })
      assert.equal(first.result.reply, 'Hello, what would you like to do?')
      assert.equal(server.prompts.length, 1)
      assert.deepEqual(missions(ws), [])
      const id = first.result.conversation
      await ask({ op: 'run', chat: true, workspace: ws, mode, objective: 'and you?', conversation: id, accesses: server.accesses })
      assert.match(server.prompts[1], /They said "hey \?" and you answered "Hello/)
      const kept = conversations.get(ws, id)
      assert.deepEqual([kept?.missions, /** @type {any} */ (kept).chats.map(c => [c.ask, c.after])], [[], [['hey ?', 0], ['and you?', 0]]])
    } finally { server.close() }
  })
}

test('work goes to the organisation, and an answer that does not say is taken as work', async () => {
  for (const first of [{ work: true, reply: '' }, { nonsense: 1 }]) {
    const server = await standIn(prompt => prompt.includes('What they wrote:') ? first : { read: [], files: [], tasks: [], summary: 'done', lesson: '', blocked: '', check: '' })
    const ws = workspace()
    try {
      const out = await ask({ op: 'run', chat: true, workspace: ws, mode: 'agent', objective: 'write a note', accesses: server.accesses })
      assert.ok(out.result.mission)
      assert.equal(missions(ws).length, 1)
      assert.ok(server.prompts.length >= 2)
    } finally { server.close() }
  }
})
