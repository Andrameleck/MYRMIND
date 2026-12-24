// A fake suspended mission, for the visual check of the suspension message (docs/idees/procedure-verification-visuelle-0-6-2.md). Fake model, throwaway project: nothing of the user's.
//   MYRMIND_HOME=<empty throwaway folder> node scripts/visual-fixture-suspended.mjs <empty throwaway project folder>
// It refuses to run without an explicit MYRMIND_HOME (never the user's real data) and with a non-empty project folder.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
if (!process.env.MYRMIND_HOME) { console.error('give MYRMIND_HOME: a throwaway folder, never your real data'); process.exit(1) }
const dir = resolve(process.argv[2] ?? '')
if (!process.argv[2] || (existsSync(dir) && readdirSync(dir).length) || (existsSync(process.env.MYRMIND_HOME) && readdirSync(process.env.MYRMIND_HOME).length)) { console.error('give an EMPTY project folder, and an empty MYRMIND_HOME'); process.exit(1) }
mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n')
const { authorise } = await import('./ci/core/home.mjs')
const { runMission } = await import('./ci/core/mission.mjs')
const { testClock, TEST_SLOT } = await import('./ci/core/clock.mjs')
const { PATIENCE } = await import('../strategies/hive/index.mjs')
const { describe } = await import('../app/mission.mjs')
authorise(dir)
let delivered = 0
const answer = ({ schema }) => {
  if (schema.properties.verdict) return { read: [], verdict: 'pass', reasons: 'ok' }
  if (schema.properties.text) return { read: [], text: 'ok' }
  if (!schema.properties.files) return { read: [], tasks: [{ task: 'fix', title: 'fix sum', writeSet: ['sum.sh'], deps: [] }] }
  delivered++
  return { read: [], files: [{ path: 'sum.sh', content: delivered === 1 ? 'echo $(( $1 * $2 ))\n' : 'echo $(( $1 + $2 ))\n' }], summary: 'done', lesson: '', blocked: '', tasks: [] }
}
PATIENCE.maxMs = 10000
await runMission({ workspace: dir, mission: 'visual-1', mode: 'hive', objective: 'make sum.sh add', approval: 'never', clock: testClock({ slot: TEST_SLOT + 2 }), accesses: [{ id: 'a', backend: 'fake', model: 'none', answer }] })
const d = describe(dir, 'visual-1')
console.log(d.suspended ? `suspended mission ready: project ${dir}, mission visual-1, cause ${d.suspended.cause}` : `NOT suspended (status ${d.status})`)
process.exit(d.suspended ? 0 : 1)
