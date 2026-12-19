// Regenerates the experimental references (scripts/ci/references/sim-decisions.json). Deliberate, never automatic: a changed reference must be explained in the
// commit or the pull request that changes it (which decisions moved, and why). No model call; the simulator and its scripted answers only.
import { writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { generate, engineStamp, coverageOf, FILE, FORMAT } from './ci/core/references.mjs'

const commit = (() => { try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim() } catch { return null } })()
const runs = await generate()
const doc = { format: FORMAT, note: 'Decisions of the four organisations on seeded scenarios of the simulator (scripted answers, logical clock). Compared by digest, then decision by decision. Regenerate only on purpose.',
  engine: { ...engineStamp(), commit },
  // What these scenarios can and can not show. Kinds with no decision (for instance loop.decided, routing.decided) are not covered: see docs/references-experimentales.md.
  coverage: coverageOf(runs), runs }
writeFileSync(FILE, `${JSON.stringify(doc)}\n`)
console.log(`${runs.length} cases written to ${FILE.pathname} (${runs.reduce((n, r) => n + r.decisions.length, 0)} decisions)`)
