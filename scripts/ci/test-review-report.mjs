import './core/isolate.mjs'
// Whoever judges a delivery is given what was delivered in words: a delivery with no file is nothing else.
// Fake backend only: no model.
// Run: node --test scripts/ci/test-review-report.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runMission } from './core/mission.mjs'
import { authorise } from './core/home.mjs'

test('the reviewer of a delivery that changes no file reads the answer that was delivered', async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'ws-'))
  authorise(workspace, 'external')
  const prompts = []
  const answer = o => {
    prompts.push(o.prompt)
    return { read: [], files: [], tasks: [], directives: [], summary: 'HELLO-FROM-THE-AUTHOR', note: 'x', lesson: '', blocked: '', check: '', verdict: 'pass', reasons: 'ok' }
  }
  await runMission({ workspace, mode: 'squad', objective: 'say hello', approval: 'never', accesses: [{ id: 'fk', backend: 'fake', model: 'm', modalities: ['managed'], answer }] })
  const reviews = prompts.filter(p => p.includes('What the author delivered'))
  assert.ok(reviews.length, 'a review was asked, with the answer')
  assert.ok(reviews.every(p => p.includes('HELLO-FROM-THE-AUTHOR')))
})
