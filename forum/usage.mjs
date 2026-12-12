// What an agent consumes for its task, in Team and Hive modes. An agent that consumes much is told and goes on:
// nobody is asked or stopped.
import { readFileSync } from 'node:fs'

// Tokens are weighted by what they roughly cost: a cache read counts a tenth of a fresh input token, a written one
// five times. Providers differ; these are approximate ratios.
export const weighted = u => Math.round((u.in || 0) - (u.cached || 0) * 0.9 + (u.out || 0) * 5)
// What a task of medium difficulty may consume, weighted, before its agent is told (a chosen value, not a measured
// one); the other levels are proportional. "low" to "high" are a team member's reasoning levels, the others a hive
// task's.
const TASK_TOKENS = Number(process.env.HIVE_TASK_TOKENS) || 150000
const SHARE = { low: 0.6, simple: 0.6, medium: 1, high: 1.5, hard: 1.5, expert: 2 }
export const allowance = level => Math.round(TASK_TOKENS * (SHARE[level] ?? 1))

// Tokens used by each agent, from the events the extension collects (running totals, one per process). Only the
// orchestrator's server is given the file: it records its path for the agents' servers.
export function spent(file) {
  const runs = new Map()
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!line.includes('"usage"')) continue
      let e
      try { e = JSON.parse(line) } catch { continue }
      if (e.event === 'usage' && e.instance) runs.set(e.key, e)
    }
  } catch {}
  const total = new Map()
  for (const e of runs.values()) total.set(e.instance, (total.get(e.instance) ?? 0) + weighted(e))
  return total
}

export function overspent(french, who, task, used, allowed) {
  const k = n => `${Math.round(n / 1000)} k`
  return french
    ? `⚠️ ${who}, ${k(used)} tokens pondérés sur ${task}, pour environ ${k(allowed)} attendus. Va au plus court : lis seulement le nécessaire, messages brefs, livre, et dis ce qui n'a pas été fait.`
    : `⚠️ ${who}, ${k(used)} tokens (weighted) on ${task}, where about ${k(allowed)} were expected. Take the shortest way: read only what you need, short messages, deliver, and say what was left out.`
}
// Such a message is for the agent that just received it: it must not wake it again.
export const isOverspent = entry => /\n⚠️ [^\n]+ tokens (\(weighted\) on|pondérés sur) /.test(entry)
