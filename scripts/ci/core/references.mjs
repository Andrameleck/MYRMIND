// Experimental references: what the four organisations DECIDE on fixed seeded scenarios, frozen so that a later change of the engine shows up as a
// difference in decisions (who takes which task, which resource, which observations feed the estimates), never as a vague "something changed".
// Only the simulator and its scripted answers are used: no real call, no wall clock (logical clock), no randomness outside the seed.
// A reference is NOT part of the engine and constrains nothing in normal use: it is a test fixture, regenerated only on purpose (scripts/update-references.mjs).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { simulate, DEFAULTS } from '../../../sim/run.mjs'
import { SCHEMA_VERSION } from '../../../core/db.mjs'

export const FORMAT = 1
export const FILE = new URL('../references/sim-decisions.json', import.meta.url)

/** TEAM is the organisation the next issues can move (estimates of competence feed its assignments): it gets the widest set. The others keep a lighter one. */
const SHAPES_TEAM = ['mixed', 'interdisciplinary', 'uncertain', 'evolving', 'parallel']
const SHAPES_OTHER = ['mixed', 'interdisciplinary', 'evolving']
export const CASES = [
  ...SHAPES_TEAM.flatMap(shape => [1, 2, 3].map(seed => ({ mode: 'squad', shape, seed, tasks: 8, peerShare: shape === 'interdisciplinary' ? 0.3 : 0 }))),
  ...['agent', 'subagents', 'hive'].flatMap(mode => SHAPES_OTHER.flatMap(shape => [1, 2].map(seed => ({ mode, shape, seed, tasks: 8, peerShare: 0 })))),
]
export const caseId = c => `${c.mode}-${c.shape}-s${c.seed}-n${c.tasks}${c.peerShare ? `-p${c.peerShare}` : ''}`

/** The payload keys that carry a decision, per event type. Identifiers derived from a sequence number, expiry times and the like are left out on purpose. */
const KEYS = {
  'agent.created': ['agent', 'role', 'parent'],
  'task.assigned': ['task', 'agent'],
  'task.leased': ['task', 'agent'],
  'task.accepted': ['task'],
  'task.refused': ['task', 'attempts', 'state', 'method'],
  'task.stalled': ['task'],
  'task.quarantined': ['task'],
  'competency.observed': ['agent', 'model', 'domain', 'difficulty', 'ok', 'quality', 'method', 'task', 'revision'],
  'decision.recorded': ['task', 'selected'],
  'thread.closed': ['outcome'],
  'population.evaluated': ['epoch', 'target', 'above', 'below'],
  'plan.noted': ['kind', 'task', 'reason'],
  'batch.opened': ['batch', 'tasks'],
  'routing.decided': ['policy', 'resource', 'reason'],
  'loop.decided': ['task', 'revision', 'action', 'kind', 'certainty'],
  'mission.closed': ['status'],
}

/** The decisions of a journal, in order: [type, {key: value}]. */
export function project(journal) {
  return journal.filter(e => KEYS[e.type]).map(e => {
    const p = e.payload
    const picked = Object.fromEntries(KEYS[e.type].filter(k => p[k] !== undefined).map(k => [k, p[k]]))
    // A position is a decision of the orchestrator (who is recruited); the rest of a profile is derived from it.
    if (e.type === 'agent.created' && p.profile?.position) picked.position = p.profile.position
    if (e.type === 'task.accepted') { picked.method = p.proof?.method; picked.revision = p.proof?.revision }
    if (e.type === 'batch.joined') { picked.problems = p.checks?.problems }
    return [e.type, picked]
  })
}
export const digest = decisions => createHash('sha256').update(JSON.stringify(decisions)).digest('hex').slice(0, 16)

/** One case, run on the simulator: scripted answers, logical clock. @param {any} c @param {any} [world] */
export async function runCase(c, world = {}) {
  const { metrics, journal } = await simulate(c.mode, { seed: c.seed, shape: c.shape, tasks: c.tasks, peerShare: c.peerShare }, { world })
  const decisions = project(journal)
  return { id: caseId(c), ...c, summary: { status: metrics.status, accepted: metrics.accepted, activations: metrics.activations, revisions: metrics.revisions }, digest: digest(decisions), decisions }
}

export async function generate(cases = CASES, world = {}) {
  const runs = []
  for (const c of cases) runs.push(await runCase(c, world))
  return runs
}

export function engineStamp() {
  const manifest = JSON.parse(readFileSync(new URL('../../../vscode/package.json', import.meta.url), 'utf8'))
  return { extensionVersion: manifest.version, schemaVersion: SCHEMA_VERSION, simulatorDefaults: DEFAULTS, node: process.version }
}

/** Differences between a reference and a fresh run of the same cases: the first differing decision of each case that changed. */
export function differences(reference, fresh) {
  const out = []
  const byId = new Map(fresh.map(r => [r.id, r]))
  for (const ref of reference) {
    const now = byId.get(ref.id)
    if (!now) { out.push({ id: ref.id, what: 'case missing from the fresh run' }); continue }
    if (ref.digest === now.digest) continue
    const at = ref.decisions.findIndex((d, i) => JSON.stringify(d) !== JSON.stringify(now.decisions[i]))
    const index = at === -1 ? Math.min(ref.decisions.length, now.decisions.length) : at
    out.push({ id: ref.id, index, expected: ref.decisions[index] ?? null, actual: now.decisions[index] ?? null, counts: [ref.decisions.length, now.decisions.length] })
  }
  for (const r of fresh) if (!reference.some(x => x.id === r.id)) out.push({ id: r.id, what: 'case absent from the reference' })
  return out
}

export const load = () => JSON.parse(readFileSync(FILE, 'utf8'))
