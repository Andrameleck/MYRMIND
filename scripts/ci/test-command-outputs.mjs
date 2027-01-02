import './core/isolate.mjs'
// A command that generates a file (#149): it runs on a copy, and only what it was declared to generate comes into the project,
// with the agreement the profile asks. When it does not, the person is told what was done, what is missing and what to choose.
// A made-up project; fake backend only: no model.
// Run: node --test scripts/ci/test-command-outputs.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runMission } from './core/mission.mjs'
import { authorise } from './core/home.mjs'
import { confined } from '../../adapters/sandbox.mjs'
import { answerPermission, describe } from '../../app/mission.mjs'

const { standing, standingText, FINISH, RAISE } = createRequire(import.meta.url)('../../vscode/standing.js')
const skip = !confined() && 'no sandbox here'

const BUILD = 'mkdir -p dist && tr a-z A-Z < src/recipe.txt > dist/recipe.out && echo noise > build.log'
const empty = { read: [], files: [], tasks: [], summary: 'built', lesson: '', blocked: '', check: BUILD, outputs: ['dist/recipe.out'], text: 'ok' }

function project() {
  const workspace = mkdtempSync(join(tmpdir(), 'ws-'))
  mkdirSync(join(workspace, 'src'))
  writeFileSync(join(workspace, 'src', 'recipe.txt'), 'flour and water\n')
  authorise(workspace, 'external')
  return workspace
}
async function work(workspace, { answer = {}, profile = 'autonomous', reply = () => true } = {}) {
  const events = []
  const fake = ({ schema }) => schema.properties.files ? { ...empty, ...answer } : { read: [], text: 'ok', verdict: 'pass', reasons: 'ok' }
  const done = await runMission({ workspace, mode: 'agent', objective: 'build the recipe', approval: 'never', modality: 'managed', profile, accesses: [{ id: 'fk', backend: 'fake', model: 'm', answer: fake }], onEvent: e => {
    events.push(e)
    if (e.type === 'permission') answerPermission(workspace, e.mission, e.id, reply(e))
  } })
  return { done, events, shown: describe(workspace, done.mission), asked: events.filter(e => e.type === 'permission') }
}
const out = workspace => join(workspace, 'dist', 'recipe.out')
const untouched = workspace => {
  assert.ok(!existsSync(join(workspace, 'dist')), 'nothing was generated in the project')
  assert.ok(!existsSync(join(workspace, 'build.log')))
  assert.equal(readFileSync(join(workspace, 'src', 'recipe.txt'), 'utf8'), 'flour and water\n')
}

test('only the declared file comes into the project, and nothing else the command wrote', { skip }, async () => {
  const workspace = project()
  const { shown, asked } = await work(workspace)
  assert.equal(asked.length, 0)
  assert.equal(readFileSync(out(workspace), 'utf8'), 'FLOUR AND WATER\n')
  assert.ok(!existsSync(join(workspace, 'build.log')), 'a file that was not declared is discarded')
  assert.equal(readFileSync(join(workspace, 'src', 'recipe.txt'), 'utf8'), 'flour and water\n')
  assert.match(shown.tasks[0].report, /Brought into the project: dist\/recipe\.out\./)
  assert.match(shown.tasks[0].artifacts.join(), /dist\/recipe\.out@[0-9a-f]{16}/)
})

test('in confirm, the command and then the writing are asked; agreed to both, the file is delivered', { skip }, async () => {
  const workspace = project()
  const { asked } = await work(workspace, { profile: 'confirm' })
  assert.deepEqual(asked.slice(0, 2).map(a => a.kind), ['command', 'write'])
  assert.deepEqual(asked[1].files, ['dist/recipe.out'])
  assert.ok(existsSync(out(workspace)))
})

for (const [refusal, kind] of [['the command', 'command'], ['the writing', 'write']]) test(`refusing ${refusal} leaves the project as it was, and says what is missing`, { skip }, async () => {
  const workspace = project()
  const { shown } = await work(workspace, { profile: 'confirm', reply: e => e.kind !== kind })
  untouched(workspace)
  const card = standing(shown)
  assert.ok(card, `status ${shown.status}`)
  assert.match(card.missing.join('\n'), /dist\/recipe\.out/)
  assert.match(card.missing.join('\n'), /you refused it/)
  assert.deepEqual(card.ask.options.slice(0, 1), [FINISH])
  assert.match(standingText(card), /\*\*Done\*\*\n[\s\S]*\*\*Missing\*\*\n[\s\S]*```ask\n/)
})

test('in plan, no command is started and nothing is asked', { skip }, async () => {
  const workspace = project()
  const { asked, events } = await work(workspace, { profile: 'plan' })
  assert.equal(asked.length, 0)
  assert.ok(!events.some(e => e.type === 'tests'), 'no command ran')
  untouched(workspace)
})

for (const [what, answer, said] of [
  ['a command that fails', { check: `${BUILD} && false` }, null],
  ['a file the command did not produce', { check: 'true', outputs: ['dist/recipe.out'] }, /did not produce dist\/recipe\.out/],
  ['a link made by the command', { check: 'mkdir -p dist && ln -s /etc/hostname dist/recipe.out' }, /reached through a link/],
  ['a file that may hold secrets', { check: 'echo K=1 > .env', outputs: ['.env'] }, /may hold secrets/],
  ['a path out of the project', { check: 'true', outputs: ['../outside.txt'] }, /not a plain path/],
]) test(`nothing is brought back for ${what}`, { skip }, async () => {
  const workspace = project()
  const { shown } = await work(workspace, { answer })
  assert.ok(!existsSync(out(workspace)))
  assert.ok(!existsSync(join(workspace, '.env')))
  if (said) assert.match(standing(shown).missing.join('\n'), said)
})

test('a limit reached is told with the figures, what was done and the choice to raise it', () => {
  const card = standing({ status: 'BUDGET_EXHAUSTED', budget: { spent: 820871, limit: 800000, calls: 9, maxModelCalls: 40 }, tasks: [
    { id: 'build', title: 'Build the recipe', state: 'review', files: ['src/recipe.txt'], delivery: { internalChecks: [{ command: 'make', pass: true }] } },
    { id: 'verify', title: 'Check it', state: 'ready' }] })
  assert.deepEqual(card.done, ['build: wrote src/recipe.txt; `make` passed'])
  assert.deepEqual(card.missing, ['build — Build the recipe: delivered, not reviewed', 'verify — Check it: not done', 'The mission reached one of its limits (tokens: 820 871 of 800 000; model calls: 9 of 40)'])
  assert.deepEqual(card.ask.options, [FINISH, RAISE, 'Leave it there'])
})

test('nothing to decide for a mission that got through, was stopped, or waits for its plan', () => {
  for (const m of [{ status: 'SUCCESS', tasks: [] }, { status: 'CANCELLED', tasks: [] }, { status: null, tasks: [{ id: 'a', state: 'ready' }] },
    { status: null, approval: { state: 'waiting' }, tasks: [{ id: 'a', state: 'waiting' }] }]) assert.equal(standing(m), null)
})
