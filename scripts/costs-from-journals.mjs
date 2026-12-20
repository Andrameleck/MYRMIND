// Reads, never writes, the journals of the benchmark campaigns and breaks their cost down with the current report.
// Usage: node scripts/costs-from-journals.mjs <MYRMIND-BENCH/results> [--json]
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { report } from '../core/measures.mjs'

const root = process.argv[2]
if (!root || !existsSync(root)) { console.error('usage: node scripts/costs-from-journals.mjs <results folder> [--json]'); process.exit(2) }
const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])
const rows = []
for (const file of walk(root).filter(f => /events-[a-z]+\.jsonl$/.test(f)).sort()) {
  const dir = file.slice(0, file.lastIndexOf('/'))
  const row = { run: relative(root, dir), compatible: true }
  try {
    const events = readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
    row.events = events.length
    const r = report(events)
    const resultFile = join(dir, file.slice(file.lastIndexOf('/') + 1).replace('events-', 'result-').replace('.jsonl', '.json'))
    const old = existsSync(resultFile) ? JSON.parse(readFileSync(resultFile, 'utf8')) : null
    row.mode = old?.mode ?? null
    row.status = old?.status ?? null
    row.calls = r.calls
    row.categories = Object.fromEntries(Object.entries(r.costCategories).map(([k, c]) => [k, { calls: c.calls, weighted: c.weighted.internalTotal.known, missing: c.weighted.internalTotal.missing }]))
    row.weighted = { known: r.weightedTokens.internalTotal.known, missing: r.weightedTokens.internalTotal.missing }
    row.historical = old ? { spent: old.budget?.spent ?? null, calls: old.budget?.calls ?? null, reportedCalls: old.measures?.calls ?? null } : null
    row.reconciled = r.costReconciliation
    // The historical report's measured tokens, dimension by dimension, against the same dimensions read again from the events.
    const before = old?.measures?.tokens ?? {}
    row.tokensAgree = Object.entries(before).every(([enc, t]) => ['input', 'output', 'reasoning', 'cacheRead', 'cacheWrite'].every(k => (t[k]?.known ?? null) === (r.tokens[enc]?.[k]?.known ?? null)))
    row.encodings = Object.keys(r.tokens)
    row.input = { composed: r.inputComposition.composed, totalOnly: r.inputComposition.totalOnly }
    row.decisions = r.decisions
    row.operations = r.operations
    row.repairs = r.costCategories.repairs?.calls ?? 0
  } catch (error) { row.compatible = false; row.why = String(error?.message ?? error) }
  rows.push(row)
}
if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 1))
else for (const r of rows) console.log(r.run.padEnd(62), r.compatible ? `${r.mode} ${r.status} calls=${r.calls} weighted=${Math.round(r.weighted.known * 10) / 10}(+${r.weighted.missing} unknown) historical=${Math.round(r.historical?.spent * 10) / 10} tokens=${r.tokensAgree} agree=${Math.abs(r.weighted.known - r.historical?.spent) < 1e-6} ${JSON.stringify(Object.fromEntries(Object.entries(r.categories).map(([k, c]) => [k, c.calls])))} ok=${Object.values(r.reconciled).every(Boolean)}` : `INCOMPATIBLE ${r.why}`)
