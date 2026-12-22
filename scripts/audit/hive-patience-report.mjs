// Issue #37: compares runtimes on the same missions (same scenario, duration of a call, start instant, scaled clock), from the files written by hive-liveness.mjs
// (<engine>[-low]-<scenario>-k<K>.jsonl):
//   A     the runtime as it was (patience: 40 turns of the idle loop)
//   B     A with a very large idle bound (counterfactual: what a mission could do if the runtime waited)
//   C     the corrected runtime, residual risk 1 % per period of inactivity
//   C001  the same with 0.1 %
//   -low  the same four, with the response thresholds of every profile multiplied by 3 (very low receptivity): a throwaway copy of the engine, nothing of the product changed
// "premature stop": the mission did not end in SUCCESS under this runtime and ended in SUCCESS under B (same start instant).
// A rate is given with its 95 % Wilson interval. The starts must not share their 30-second slots (hive-liveness.mjs --step), or the missions are not independent samples.
// node scripts/audit/hive-patience-report.mjs <dir>
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
const dir = process.argv[2]
const ENGINES = ['A', 'B', 'C', 'C001']
const rows = []
for (const f of readdirSync(dir).filter(f => f.endsWith('.jsonl'))) {
  const m = /^(A|B|C001|C)(-low)?-([a-z]+)-k(\d+)\.jsonl$/.exec(f)
  if (!m) continue
  for (const l of readFileSync(join(dir, f), 'utf8').split('\n').filter(Boolean)) rows.push({ engine: m[1], variant: m[2] ? 'low' : 'normal', scenario: m[3], k: Number(m[4]), ...JSON.parse(l) })
}
const key = r => `${r.variant}|${r.scenario}|${r.durationS}|${r.k}|${r.start}`
const index = Object.fromEntries(ENGINES.map(e => [e, new Map(rows.filter(r => r.engine === e).map(r => [key(r), r]))]))
const wilson = (n, d) => { if (!d) return '-'; const z = 1.96, p = n / d, c = (p + z * z / (2 * d)) / (1 + z * z / d), h = z * Math.sqrt(p * (1 - p) / d + z * z / (4 * d * d)) / (1 + z * z / d); return `${(100 * p).toFixed(0)} % [${(100 * Math.max(0, c - h)).toFixed(0)}-${(100 * Math.min(1, c + h)).toFixed(0)}]` }
const med = xs => { const s = xs.filter(x => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null }
const sec = ms => ms == null ? null : Math.round(ms / 1000)
const groups = new Map()
for (const r of rows.filter(r => r.engine === 'A')) { const g = `${r.variant} | ${r.scenario} | ${r.durationS} s${r.k === 50 ? '' : ` | k=${r.k}`}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r) }
const table = []
for (const [g, as] of [...groups].sort()) {
  const row = { group: g, n: as.length }
  for (const e of ENGINES) {
    const rs = as.map(a => index[e].get(key(a))).filter(Boolean)
    if (!rs.length) continue
    const premature = rs.filter(r => r.status !== 'SUCCESS' && index.B.get(key(r))?.status === 'SUCCESS').length
    row[`${e} success`] = wilson(rs.filter(r => r.status === 'SUCCESS').length, rs.length)
    if (e !== 'B') row[`${e} premature`] = wilson(premature, rs.length)
    row[`${e} end s`] = sec(med(rs.map(r => r.endMs)))
    row[`${e} idle s`] = sec(med(rs.map(r => r.idleMs)))
    row[`${e} epochs`] = med(rs.map(r => r.evaluations))
    row[`${e} waits`] = med(rs.map(r => r.waits))
    row[`${e} calls`] = med(rs.map(r => r.calls))
    row[`${e} agents`] = med(rs.map(r => r.agents))
  }
  table.push(row)
}
// one table per measure, to be readable
for (const m of ['success', 'premature', 'end s', 'idle s', 'epochs', 'waits', 'calls', 'agents']) {
  console.log(`\n== ${m}`)
  console.table(table.map(r => ({ group: r.group, n: r.n, ...Object.fromEntries(ENGINES.filter(e => r[`${e} ${m}`] !== undefined).map(e => [e, r[`${e} ${m}`]])) })))
}
console.log('\n== stop reasons (scenario -> status/cause: count)')
const stops = {}
for (const e of ENGINES) for (const r of rows.filter(r => r.engine === e && r.variant === 'normal' && r.k === 50)) { const k = `${r.scenario} -> ${r.status}${r.cause ? '/' + r.cause : ''}`; (stops[k] ??= {})[e] = (stops[k][e] ?? 0) + 1 }
console.table(stops)
const slower = e => rows.filter(r => r.engine === e && r.status === 'SUCCESS' && index.B.get(key(r))?.status === 'SUCCESS' && r.endMs > index.B.get(key(r)).endMs * 1.5).length
console.log(`successful in both and more than 50 % slower than B: A ${slower('A')}, C ${slower('C')}, C001 ${slower('C001')}`)

// Does the rate of premature stops rise with the duration of a call? (engine A, scenario sum: the missions of `plain` share the same starts and are not independent of it)
const choose = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r }
const fisher = (a, b, c, d) => { const n = a + b + c + d, r1 = a + b, c1 = a + c, p = x => choose(r1, x) * choose(n - r1, c1 - x) / choose(n, c1); const obs = p(a); let t = 0; for (let x = Math.max(0, c1 - (n - r1)); x <= Math.min(r1, c1); x++) if (p(x) <= obs * (1 + 1e-9)) t += p(x); return t }
const prem = d => { const rs = rows.filter(r => r.engine === 'A' && r.variant === 'normal' && r.scenario === 'sum' && r.k === 50 && String(r.durationS) === d); return [rs.filter(r => r.status !== 'SUCCESS' && index.B.get(key(r))?.status === 'SUCCESS').length, rs.length] }
const longest = prem('60'), others = ['0.5', '10', 'emp'].map(prem).reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0])
console.log(`\nA, sum: premature stops by duration of a call: ${['0.5', '10', '60', 'emp'].map(d => `${d} s ${prem(d).join('/')}`).join(', ')}`)
console.log(`60 s against the three others pooled: ${longest.join('/')} against ${others.join('/')}, Fisher exact two-sided p = ${fisher(longest[0], longest[1] - longest[0], others[0], others[1] - others[0]).toFixed(3)}`)
