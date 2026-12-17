// Conversations, follow-up and steering: index only, never the data of the missions.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorise } from './core/home.mjs'
import { open } from '../../app/mission.mjs'
import * as conv from '../../app/conversations.mjs'

process.env.MYRMIND_HOME = mkdtempSync(join(tmpdir(), 'myrmind-home-'))
const project = () => { const dir = mkdtempSync(join(tmpdir(), 'myrmind-conv-')); writeFileSync(join(dir, 'a'), 'x'); authorise(dir, 'project'); return dir }
const seed = (dir, mission, mode = 'agent', close = null) => {
  const engine = open(dir)
  const run = (type, payload, author = 'user') => { const r = engine.execute({ key: `${mission}:${type}:${engine.lastSeq()}`, type, mission, author, payload }); assert.ok(r.ok, r.why) }
  run('mission.create', { mode, objective: `objective of ${mission}`, criteria: [{ id: 'goal' }], budget: { tokens: 1000, maxActivations: 3, maxConcurrent: 1, maxModelCalls: 2 }, params: { resources: [] } })
  run('agent.create', { agent: mode === 'agent' ? 'solo' : 'orch', role: mode === 'agent' ? 'chat' : 'orchestrator' }, 'engine')
  if (close) run('mission.close', { status: close })
  engine.close()
}

test('index: create, follow, rename, archive, forget, with limits', () => {
  const dir = project()
  const id = conv.record(dir, { mission: 'm1', title: '  Fix   the sum \n now ' })
  assert.equal(conv.get(dir, id).title, 'Fix the sum now')
  assert.equal(conv.record(dir, { conversation: id, mission: 'm2' }), id)
  assert.equal(conv.record(dir, { conversation: id, mission: 'm2' }), id)
  assert.deepEqual(conv.get(dir, id).missions, ['m1', 'm2'])
  assert.throws(() => conv.record(dir, { conversation: 'nope', mission: 'm3' }), /unknown/)
  conv.rename(dir, id, 'x'.repeat(500)); assert.equal(conv.get(dir, id).title.length, 100)
  conv.archive(dir, id); assert.equal(conv.list(dir).length, 0); assert.equal(conv.list(dir, { archived: true }).length, 1)
  conv.forget(dir, id); assert.equal(conv.get(dir, id), null)
  assert.throws(() => conv.forget(dir, id), /unknown/)
})

test('follow-up: the request comes first, then a short reminder of the earlier missions; nothing else leaks', () => {
  const dir = project(); seed(dir, 'm1', 'agent', 'CANCELLED')
  const id = conv.record(dir, { mission: 'm1', title: 't' })
  const text = conv.followUp(dir, id, ' now add   tests ')
  assert.match(text, /^now add tests\n\nEarlier in this conversation:\n- "objective of m1" → CANCELLED/)
  assert.throws(() => conv.followUp(dir, id, '   '), /empty/)
  assert.throws(() => conv.followUp(dir, 'nope', 'x'), /unknown/)
})

test('steer: reaches the agent in charge as a user message; refused when empty, long, unknown, over', () => {
  const dir = project(); seed(dir, 'live', 'subagents'); seed(dir, 'done', 'agent', 'CANCELLED')
  assert.deepEqual(conv.steer(dir, 'live', ' prefer   small steps '), { to: 'orch' })
  const engine = open(dir)
  const row = engine.db.prepare("SELECT sender, recipient, content, intent FROM messages WHERE mission = 'live'").get()
  engine.close()
  assert.deepEqual({ ...row }, { sender: 'user', recipient: 'orch', content: 'prefer small steps', intent: 'INFORM' })
  assert.throws(() => conv.steer(dir, 'live', ' '), /empty/)
  assert.throws(() => conv.steer(dir, 'live', 'x'.repeat(601)), /at most 600/)
  assert.throws(() => conv.steer(dir, 'ghost', 'hi'), /unknown mission/)
  assert.throws(() => conv.steer(dir, 'done', 'hi'), /over \(CANCELLED\)/)
})

test('old history: imported once, read-only, hostile entries ignored', () => {
  const dir = project()
  const history = [{ at: 1000, title: 'Old one', missions: 2, tokens: 5, state: { messages: [{ who: 'user', text: 'hello' }] } }, { at: 'x' }, null, { at: 1000, title: 'dup' }]
  assert.equal(conv.importLegacy(dir, history), 1)
  assert.equal(conv.importLegacy(dir, history), 0)
  const [c] = conv.list(dir)
  assert.equal(c.legacy.messages[0].text, 'hello')
  assert.equal(conv.importLegacy(dir, 'junk'), 0)
})
