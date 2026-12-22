// Runs the same seeded mission under the four modes, with the same budget, skills and luck.
// Usage: node sim/run.mjs [--seeds=20] [--tasks=8] [--shape=mixed] [--peer=0] [--concurrency=4] [--world=d:0.3,contextSaving:0.05]
import { fileURLToPath } from 'node:url'
import { createEngine } from '../core/engine.mjs'
import { createRuntime } from '../core/runtime.mjs'
import { createScripted, DEFAULT_WORLD } from '../adapters/scripted.mjs'
import { ledger } from '../core/resources.mjs'
import { logicalClock, hash } from '../core/util.mjs'
import { unmet } from '../core/missions.mjs'
import { MODES } from '../strategies/rules.mjs'
import { POLICIES } from './policies.mjs'
import { scenario } from './scenario.mjs'

export const DEFAULTS = {
  seed: 1, tasks: 8, peerShare: 0, criticalShare: 0.25,
  budget: { tokens: 400000, maxActivations: 200, maxConcurrent: 4 },
  model: 'scripted', estimate: 12000,
}

/** Creates the mission: the goal from the user, then the task graph from the engine. */
export function seedMission(engine, mission, mode, options) {
  const problem = scenario(options)
  const run = (key, type, author, payload) => {
    const r = engine.execute({ key: `${mission}:${key}`, type, mission, author, payload })
    if (!r.ok) throw new Error(`${type}: ${r.why}`)
  }
  run('create', 'mission.create', 'user', { mode, objective: `scenario ${options.seed}`, criteria: problem.criteria, budget: options.budget, seed: options.seed, params: { scripted: true, ...options.params } })
  for (const t of problem.tasks) run(`task:${t.task}`, 'task.propose', 'engine', { ...t, requirements: { ...options.requirements, need: t.need, tradeoff: t.tradeoff, competencies: t.competencies } })
  // Notes that are wrong or out of date, but stand as established: only the experiment knows which.
  const notes = options.wrongNotes ?? (options.shape === 'evolving' ? 2 : 0)
  for (let i = 0; i < notes; i++) {
    const claim = `${mission}-outdated-${i}`
    run(claim, 'claim.assert', 'user', { claim, scope: 'project', kind: 'method', text: `${problem.all[i % problem.all.length].title}: outdated advice ${i}` })
    run(`${claim}-proof`, 'evidence.attach', 'user', { claim, type: 'user', ref: 'old note', revision: 1 })
    problem.hidden.wrong.push(claim)
  }
  return problem
}

/** @param {string} mode @param {any} [overrides] @param {{path?: string, world?: any, faults?: any}} [extra] */
export async function simulate(mode, overrides = {}, { path, world = {}, faults } = {}) {
  const options = { ...DEFAULTS, ...overrides, budget: { ...DEFAULTS.budget, ...overrides.budget } }
  const clock = logicalClock()
  const engine = createEngine({ path, clock })
  // A failure while the mission is built or driven must not leave the database open (the caller only gets the engine on success).
  try {
    const mission = `sim-${mode}-${options.seed}`
    const problem = seedMission(engine, mission, mode, options)
    // Discovered tasks carry their requirements like the others.
    const hidden = { ...problem.hidden, discoveries: Object.fromEntries(Object.entries(problem.hidden.discoveries).map(([k, v]) => [k, v.map(t => ({ ...t, requirements: { ...options.requirements, tradeoff: t.tradeoff, competencies: t.competencies } }))])) }
    const adapter = createScripted({ clock, seed: options.seed, world, problem: hidden })
    const runtime = createRuntime({ engine, adapter, mission, policy: POLICIES[mode](options), capabilities: adapter.capabilities(), faults, deadlineMs: 600000, patience: options.patience === true })
    const result = await runtime.drive()
    const view = /** @type {NonNullable<ReturnType<typeof engine.view>>} */ (engine.view(mission))
    const journal = engine.events()
    const done = view.tasks.filter(t => t.state === 'done')
    const metrics = {
      mode, seed: options.seed, status: result.status,
      declared: result.status === 'SUCCESS',
      correct: !unmet(view).length && done.every(t => adapter.correct(t.result?.artifact)),
      accepted: done.length, wrong: done.filter(t => !adapter.correct(t.result?.artifact)).length,
      weightedTokens: ledger(view).spent, activations: view.activations.length, durationMs: clock.now(),
      agents: view.agents.length, peakCalls: peak(journal), revisions: view.tasks.reduce((n, t) => n + t.revision - 1, 0),
      rejectedCommands: journal.filter(e => e.type === 'command.rejected').length,
    }
    return { metrics, engine, mission, journal, options, world: { ...DEFAULT_WORLD, ...world }, journalHash: hash(journal) }
  } catch (error) {
    engine.close()
    throw error
  }
}

/** The most calls in flight at once: the population mobilised, not the population allowed. */
function peak(journal) {
  let now = 0
  let most = 0
  for (const e of journal) {
    if (e.type === 'activation.started') most = Math.max(most, ++now)
    if (e.type === 'activation.finished') now--
  }
  return most
}

export async function compare({ seeds = 20, ...options } = {}, world = {}) {
  const rows = []
  for (const mode of MODES) {
    const runs = []
    for (let seed = 1; seed <= seeds; seed++) {
      const { metrics, engine } = await simulate(mode, { ...options, seed }, { world })
      engine.close()
      runs.push(metrics)
    }
    const mean = key => Math.round(runs.reduce((n, r) => n + Number(r[key]), 0) / runs.length * 100) / 100
    // Cost per success counts every attempt, failed missions included; unknown when nothing succeeded.
    const successes = runs.filter(r => r.declared && r.correct).length
    const costPerSuccess = successes ? Math.round(runs.reduce((n, r) => n + r.weightedTokens, 0) / successes) : null
    rows.push({ mode, costPerSuccess, peakCalls: mean('peakCalls'), declared: mean('declared'), correct: mean('correct'), wrong: mean('wrong'), weightedTokens: Math.round(mean('weightedTokens')),
      minutes: Math.round(mean('durationMs') / 6000) / 10, agents: mean('agents'), revisions: mean('revisions') })
  }
  return rows
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const flags = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=')))
  const options = { seeds: Number(flags.seeds ?? 20), tasks: Number(flags.tasks ?? 8), shape: flags.shape ?? 'mixed', peerShare: Number(flags.peer ?? 0), budget: { ...DEFAULTS.budget, maxConcurrent: Number(flags.concurrency ?? 4) } }
  console.log('Fictitious agents: this measures the hypotheses below, not real models or strategies.')
  const world = Object.fromEntries((flags.world ?? '').split(',').filter(Boolean).map(pair => { const [k, v] = pair.split(':'); return [k, Number(v)] }))
  console.log({ ...options, world: { ...DEFAULT_WORLD, ...world } })
  console.table(await compare(options, world))
}
