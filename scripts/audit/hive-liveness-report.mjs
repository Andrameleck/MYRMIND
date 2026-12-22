// node scripts/audit/hive-liveness-report.mjs <dir with dev-<scenario>.jsonl and patient-<scenario>.jsonl>   (written by hive-liveness.mjs; "patient" = the same engine with a much larger idle bound, a throwaway copy)
// Classifies every mission of the grid by comparing it with the same mission run with unlimited patience:
//   completed                  SUCCESS with the production bound
//   premature stop             not SUCCESS with the production bound, SUCCESS with patience: the mission could have ended well if the runtime had waited
//   no solution in the rules   not SUCCESS either way: waiting does not help (the rules, the model or the task, not the wait)
//   budget / dependency        status BUDGET_EXHAUSTED, or WAITING_USER/HALTED (a person or a plan approval, not the runtime's patience)
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
const dir = process.argv[2]
const read = f => readFileSync(join(dir, f), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
const key = r => `${r.scenario}|${r.durationS}|${r.start}`
const scenarios = [...new Set(readdirSync(dir).filter(f => /^dev-.*\.jsonl$/.test(f)).map(f => f.slice(4, -6)))]
const rows = []
for (const sc of scenarios) {
  const dev = read(`dev-${sc}.jsonl`), pat = new Map(read(`patient-${sc}.jsonl`).map(r => [key(r), r]))
  for (const r of dev) {
    const p = pat.get(key(r))
    const cls = r.error ? 'error' : /^(BUDGET_EXHAUSTED)$/.test(r.status) ? 'budget' : /^(HALTED|WAITING_USER|OPEN)/.test(r.status) ? 'dependency/person' : r.status === 'SUCCESS' ? 'completed' : !p ? 'no patient twin' : p.status === 'SUCCESS' ? 'premature stop' : 'no solution in the rules'
    rows.push({ scenario: sc, durationS: r.durationS, phase: r.phaseMs, status: r.status, cls, patientStatus: p?.status ?? null, endS: Math.round(r.endMs / 1000), patientEndS: p ? Math.round(p.endMs / 1000) : null, agents: r.agents, activations: r.activations, evaluations: r.evaluations, firstS: r.firstActivationMs == null ? null : Math.round(r.firstActivationMs / 1000) })
  }
}
const group = (by) => { const m = new Map(); for (const r of rows) { const k = by(r); const g = m.get(k) ?? { n: 0 }; g.n++; g[r.cls] = (g[r.cls] ?? 0) + 1; m.set(k, g) } return Object.fromEntries([...m].sort()) }
console.log('BY SCENARIO AND DURATION OF A MODEL CALL'); console.table(group(r => `${r.scenario} / ${r.durationS} s`))
console.log('BY START PHASE INSIDE THE 30 s SLOT (all scenarios)'); console.table(group(r => `${String(Math.floor(r.phase / 5000) * 5).padStart(2)}-${Math.floor(r.phase / 5000) * 5 + 5} s`))
const prem = rows.filter(r => r.cls === 'premature stop')
console.log(`premature stops: ${prem.length} of ${rows.length}`)
if (prem.length) console.table(prem.slice(0, 12))
const late = rows.filter(r => r.cls === 'completed' && r.endS > 40)
console.log(`completed missions: ${rows.filter(r => r.cls === 'completed').length}; of these, ending after 40 s: ${late.length} (the idle bound is not the cause of their length)`)
