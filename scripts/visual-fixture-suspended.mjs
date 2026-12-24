// Fake data for the visual check of the suspension message (docs/idees/procedure-verification-visuelle-0-6-2.md): a throwaway project with three conversations, a throwaway configuration pointing at the FAKE
// local provider of scripts/visual-fixture-provider.mjs. No real model, no real credential, nothing of the user's.
//   MYRMIND_HOME=<empty folder> MYRMIND_CONFIG_HOME=<empty folder> node scripts/visual-fixture-suspended.mjs <empty project folder> <fake provider port>
// It refuses to run without explicit MYRMIND_HOME and MYRMIND_CONFIG_HOME, or when any of the three folders is not empty.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
const [projectArg, portArg] = process.argv.slice(2)
const empty = d => !existsSync(d) || readdirSync(d).length === 0
if (!process.env.MYRMIND_HOME || !process.env.MYRMIND_CONFIG_HOME) { console.error('give MYRMIND_HOME and MYRMIND_CONFIG_HOME: throwaway folders, never your real data'); process.exit(1) }
if (!projectArg || !Number(portArg) || ![resolve(projectArg), process.env.MYRMIND_HOME, process.env.MYRMIND_CONFIG_HOME].every(empty)) { console.error('give an EMPTY project folder, a port, and empty MYRMIND_HOME and MYRMIND_CONFIG_HOME'); process.exit(1) }
const dir = resolve(projectArg)
mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n'); writeFileSync(join(dir, 'prod.sh'), 'echo $(( $1 + $2 ))\n')
const { authorise } = await import('./ci/core/home.mjs')
const { runMission } = await import('./ci/core/mission.mjs')
const { testClock, TEST_SLOT } = await import('./ci/core/clock.mjs')
const { PATIENCE } = await import('../strategies/hive/index.mjs')
const { describe } = await import('../app/mission.mjs')
const conversations = await import('../app/conversations.mjs')
const userconfig = await import('../app/userconfig.mjs')
authorise(dir)
// the configuration of the fake provider (no key: none is asked)
userconfig.save({ version: 1, orchestrator: { agent: 'fk', mode: 'hive', effort: 'low' }, permissions: 'project',
  providers: [{ id: 'local', type: 'openai', baseURL: `http://127.0.0.1:${portArg}/v1` }], models: [{ id: 'fk', provider: 'local', model: 'fake-model', cost: 'free' }] })
// the first delivery of each file is wrong, so the mission goes on until its patience is used up and the engine leaves it open: SUSPENDED
const wrongThenRight = file => { let n = 0; return ({ schema }) => {
  if (schema.properties.verdict) return { read: [], verdict: 'pass', reasons: 'ok' }
  if (schema.properties.text) return { read: [], text: 'ok' }
  if (!schema.properties.files) return { read: [], tasks: [{ task: 'fix', title: `fix ${file}`, writeSet: [file], deps: [] }] }
  n++; return { read: [], files: [{ path: file, content: n === 1 ? 'echo wrong\n' : file === 'sum.sh' ? 'echo $(( $1 + $2 ))\n' : 'echo $(( $1 * $2 ))\n' }], summary: 'done', lesson: '', blocked: '', tasks: [] } } }
const start = (mission, file, conversation, objective) => {
  const id = conversations.record(dir, { conversation, mission, title: objective })
  return runMission({ workspace: dir, mission, mode: 'hive', objective, approval: 'never', clock: testClock({ slot: TEST_SLOT + 2 }), accesses: [{ id: 'fk', backend: 'fake', model: 'none', answer: wrongThenRight(file) }] }).then(() => id)
}
PATIENCE.maxMs = 10000
const A = await start('visual-1', 'sum.sh', null, 'make sum.sh add')                    // conversation A: first mission left suspended ...
await start('visual-2', 'prod.sh', A, 'make prod.sh multiply')                         // ... then a LATER mission: only the latest suspended mission offers the action
const B = await start('visual-3', 'sum.sh', null, 'make sum.sh add (alone)')           // conversation B: one suspended mission, the action is offered
const out = ['visual-1', 'visual-2', 'visual-3'].map(m => { const d = describe(dir, m); return `${m}: ${d.suspended ? 'suspended' : d.status}` })
console.log(`project ${dir}\nconversation A (${A}): ${out[0]}, ${out[1]}\nconversation B (${B}): ${out[2]}`)
