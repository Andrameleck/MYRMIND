// Issue #35: how the end of a HIVE mission depends on the 30-second slot of the clock in which it starts. No model, no network: a stand-in model, the real sandbox.
// Each mission runs on the deterministic clock of the tests, with a different slot; the others (model, seed 0, files) are the same. Read-only: it writes in temporary folders only.
// Usage: node scripts/audit/hive-epoch-sweep.mjs [first-slot-offset=0] [count=60]   (a slot that ends BLOCKED waits about 40 s: the whole sweep can take ten minutes)
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runMission, open } from '../../app/mission.mjs'
import { authorise } from '../ci/core/home.mjs'
import { testClock, TEST_SLOT } from '../ci/core/clock.mjs'

const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }
const model = () => { let delivered = 0
  return ({ schema }) => {
    if (schema.properties.verdict) return { read: [], verdict: 'pass', reasons: 'ok' }
    if (schema.properties.text) return { read: [], text: 'ok' }
    if (!schema.properties.files) return { read: [], tasks: [{ task: 'fix', title: 'fix sum', writeSet: ['sum.sh'], deps: [] }] }
    delivered++
    return { ...empty, files: [{ path: 'sum.sh', content: delivered === 1 ? 'echo $(( $1 * $2 ))\n' : 'echo $(( $1 + $2 ))\n' }] }
  } }
const first = Number(process.argv[2] ?? 0), count = Number(process.argv[3] ?? 60)
const tally = {}
for (let slot = TEST_SLOT + first; slot < TEST_SLOT + first + count; slot++) {
  const dir = mkdtempSync(join(tmpdir(), 'hive-sweep-')); writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n'); authorise(dir)
  const done = await runMission({ clock: testClock({ slot }), workspace: dir, mode: 'hive', objective: 'make sum.sh add', accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: model() }] })
  const evals = open(dir).events().filter(e => e.type === 'population.evaluated').length
  tally[done.status] = (tally[done.status] ?? 0) + 1
  console.log(`slot +${slot - TEST_SLOT}: ${done.status} (evaluations: ${evals})`)
}
console.log(JSON.stringify(tally))
