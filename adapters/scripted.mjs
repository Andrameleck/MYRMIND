// Fictitious agents. Success follows logistic(a + b·skill − c·difficulty + d·knowledge) (hypothesis, H p.26).
// Every draw depends on (seed, task, revision, action) only: all modes face the same luck, and a run replays.
// The truth of an artefact is kept here, outside the engine: it is the hidden test of the experiment.
import { draw } from '../core/util.mjs'

export const DEFAULT_WORLD = {
  a: 0.5, b: 3, c: 1,
  d: 0, // effect of knowledge: none unless an experiment says so
  skill: 0.5,
  detect: 0.9, // a wrong artefact is refused: the same for a self-check and for a review by another agent
  falseReject: 0,
  errorRate: 0, hangRate: 0,
  input: 4000, output: 800, durationMs: 60000,
  usageKnown: true,
  /** Fictitious models: what differs from the numbers above, by resource id. */
  resources: {},
}

/** @param {{clock: {now(): number, advance(to: number): void}, seed: number, world?: Partial<typeof DEFAULT_WORLD>}} options */
export function createScripted({ clock, seed, world = {} }) {
  const w = { ...DEFAULT_WORLD, ...world }
  const running = new Map()
  const ended = new Set()
  const truth = new Map()

  function answer(call) {
    const u = salt => draw(seed, call.task, call.revision, call.action, salt)
    const m = { skill: w.skill, inputFactor: 1, outputFactor: 1, durationFactor: 1, ...w.resources[call.model] }
    const noModel = call.kind && call.kind !== 'cognitive' && call.kind !== 'hybrid'
    const usage = noModel || !w.usageKnown ? null
      : { input: Math.round(w.input * m.inputFactor * (0.5 + u('in'))), cacheRead: 0, cacheWrite: 0, output: Math.round(w.output * m.outputFactor * (0.5 + u('out'))), reasoning: null }
    const durationMs = Math.round(w.durationMs * m.durationFactor * (0.5 + u('duration')))
    if (u('hang') < w.hangRate) return { durationMs: Infinity, status: 'timeout', usage }
    if (u('error') < w.errorRate) return { durationMs, status: 'error', usage }
    if (call.action === 'verify') {
      const right = truth.get(call.result?.artifact) === true
      const pass = right ? u('reject') >= w.falseReject : u('detect') >= w.detect
      return { durationMs, status: 'ok', usage, output: { verdict: pass ? 'pass' : 'fail', evidence: [`check:${call.activation}`] } }
    }
    const logit = w.a + w.b * m.skill - w.c * (call.difficulty ?? 1) + w.d * (call.knowledge ?? 0)
    const artifact = `artifact:${call.activation}`
    truth.set(artifact, u('success') < 1 / (1 + Math.exp(-logit)))
    return { durationMs, status: 'ok', usage, output: { artifact } }
  }

  return {
    capabilities: () => ({ shell: false, toolList: true, writeConfinement: 'none', readConfinement: false }),
    start(call) {
      if (running.has(call.activation) || ended.has(call.activation)) throw new Error(`already started: ${call.activation}`)
      const { durationMs, ...rest } = answer(call)
      running.set(call.activation, { endsAt: clock.now() + durationMs, done: { activation: call.activation, ...rest } })
    },
    async next(until) {
      const first = [...running.values()].sort((x, y) => x.endsAt - y.endsAt || (x.done.activation < y.done.activation ? -1 : 1))[0]
      if (!first || first.endsAt > until) { clock.advance(until); return null }
      clock.advance(first.endsAt)
      running.delete(first.done.activation)
      ended.add(first.done.activation)
      return first.done
    },
    probe: activation => running.has(activation) ? 'running' : ended.has(activation) ? 'ended' : 'unknown',
    cancel: activation => { if (running.delete(activation)) ended.add(activation) },
    correct: artifact => truth.get(artifact) === true,
  }
}
