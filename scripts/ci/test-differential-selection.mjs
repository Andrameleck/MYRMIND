// The differential transmission and the selection of the code together (issue #56): a file that was only LISTED to the model (its code withheld from a reply)
// is never recorded as transmitted; a reading that gives the code back records it; what the conversation really held is kept.
// Run: node --test scripts/ci/test-differential-selection.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAgentAdapter } from '../../adapters/agent.mjs'
import { fakeBackend } from '../../adapters/backends/fake.mjs'

const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }
const NAMES = ['z.js', 'b.js', 'm.js']
const code = prompt => (prompt.match(/const x = 1/g) ?? []).length
const refs = prompt => (prompt.match(/\(unchanged since the version you were given/g) ?? []).length

/** One agent, one task, one resumed conversation of a client that declares it keeps it; `go(action, answer)` runs one activation. */
function rig() {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-diffsel-'))
  for (const n of NAMES) writeFileSync(join(dir, n), `// ${n}\n${'const x = 1\n'.repeat(1000)}`)
  const prompts = []
  const queue = []
  const client = fakeBackend({ resume: true, continuity: true, answer: ({ prompt }) => { prompts.push(prompt); return queue.shift() ?? empty } })
  const adapter = createAgentAdapter({ workspace: dir, backends: { x: client } })
  let n = 0
  const go = async (action, ...answers) => {
    queue.push(...answers)
    const request = 'Messages to you:\n- peer-2 REQUEST: how long do you expect the task to take?'
    const sections = [['objective', 'Objective: make it work'], ['task', 'Task t1 (revision 1): parser'], ...action === 'reply' ? [['messages', request]] : []]
    const before = prompts.length
    adapter.start({ activation: `ds-${++n}`, agent: 'peer-1', kind: 'cognitive', model: 'x', action, task: 't1', revision: 1, brief: 'You are peer-1.', thread: 'th', writeSet: NAMES,
      configuration: { group: 'x', modality: 'managed' }, session: { id: 'S1', resume: n > 1 }, prompt: sections.map(([, t]) => t).join('\n\n'), promptParts: sections.map(([name, t]) => ({ name, chars: t.length })),
      contextSelection: 'on', contextDifferential: 'on' })
    let done = null
    while (!done) done = await adapter.next(Date.now() + 1000)
    return { prompts: prompts.slice(before), usage: done.usage, d: done.usage.differential, s: done.usage.selection }
  }
  return { go }
}

test('a reply whose code was withheld records nothing as transmitted: the repair after it sends every file in full', async () => {
  const r = rig()
  const reply = await r.go('reply', { ...empty, text: 'about an hour' })
  assert.equal(reply.s.applied, true, 'the code of the reply was withheld')
  assert.equal(code(reply.prompts[0]), 0)
  const repair = await r.go('repair')
  assert.equal(refs(repair.prompts[0]), 0, 'nothing is named: the model never received these files')
  assert.equal(code(repair.prompts[0]), 3000, 'every file is sent in full')
  assert.equal(repair.d.applied, false)
  assert.equal(repair.d.files.identical, 0, 'a file never given is not "identical to what was given"')
})

test('a reading that gives the code back records it: the repair after it may name the files', async () => {
  const r = rig()
  const reply = await r.go('reply', { ...empty, read: ['z.js'] }, { ...empty, text: 'done after reading' })
  assert.equal(reply.s.restored, true)
  assert.equal(code(reply.prompts[1]), 3000, 'the reading gave all the code back')
  const repair = await r.go('repair')
  assert.equal(refs(repair.prompts[0]), 3)
  assert.equal(code(repair.prompts[0]), 0)
  assert.equal(repair.d.continuity.confirmation, 'confirmed')
})

test('what the conversation really held is kept when a later reply has its code withheld', async () => {
  const r = rig()
  await r.go('repair')                                  // the three files are really sent here
  const reply = await r.go('reply', { ...empty, text: 'about an hour' })
  assert.equal(reply.s.applied, true)
  assert.equal(code(reply.prompts[0]), 0)
  const repair = await r.go('repair')
  assert.equal(refs(repair.prompts[0]), 3, 'the entries known before the reply are still there')
  assert.equal(code(repair.prompts[0]), 0)
})
