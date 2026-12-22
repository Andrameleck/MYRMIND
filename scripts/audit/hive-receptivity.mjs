// Issue #37: what the response-threshold rule says about how long an agent may stay at rest. Read-only, no model, no clock, no mission: it only calls the engine's own functions.
//   node scripts/audit/hive-receptivity.mjs
// An agent acts on a class of need in an evaluation epoch with probability r = s² / (s² + θ²) (s: strongest signal of the class, θ: its threshold), drawn once per epoch by
// `draw(seed, 'receptive', agent, epoch, class)`; the epoch changes with the number of finished activations and every 30 s of wall clock. With nothing running, the runtime waits at most
// MAX_IDLE (40) times about one second before closing the mission: roughly 40 s, which touches two or three epochs. This prints, for every profile and need, r, and the patience needed
// for an agent to have acted with 90 % and 99 % probability, against the 40 s the runtime grants.
import { receptivity } from '../../strategies/hive/agent.mjs'
import { CATALOGUE } from '../../strategies/hive/profiles.mjs'
import { floor } from '../../strategies/hive/signals.mjs'
import { draw } from '../../core/util.mjs'

const EPOCH_S = 30, GRANTED_S = 40
const rows = []
// `perceive(..., since)` counts the wait from the end of the last activation on the task, and from 0 when there is none: a task never worked on has waited "since 1970" and its floor is 1.
const stimuli = [['first production of a task never worked on (floor 1.0)', floor({ state: 'ready' }, 'opportunity', 1.8e12)], ['ready, just after an activity on it (floor 0.5)', floor({ state: 'ready' }, 'opportunity', 0)],
  ['ready, 1 min after the last activity (floor 0.55)', floor({ state: 'ready' }, 'opportunity', 60000)], ['ready, 5 min after (floor 0.75)', floor({ state: 'ready' }, 'opportunity', 300000)],
  ['a delivery in review, just delivered (floor 0.7)', floor({ state: 'review' }, 'uncertainty', 0)], ['a refused task being repaired (error 0.6)', 0.6], ['critical task (urgency 0.8)', 0.8]]
const classOf = { opportunity: 'build', uncertainty: 'verify', error: 'build', urgency: 'build' }
for (const [label, s] of stimuli) {
  const cls = /review/.test(label) ? 'verify' : 'build'
  for (const [name, th] of Object.entries(CATALOGUE)) {
    const r = receptivity(s, th[cls])
    const n = p => r >= 1 ? 1 : r <= 0 ? Infinity : Math.ceil(Math.log(1 - p) / Math.log(1 - r))
    rows.push({ stimulus: label, class: cls, profile: name, threshold: th[cls], r: +r.toFixed(3), epochs90: n(0.9), epochs99: n(0.99), seconds99: n(0.99) * EPOCH_S })
  }
}
// the draw is uniform: its empirical frequency equals r (checked on the real function)
const sample = 20000; let hits = 0; const r0 = receptivity(0.55, 0.5)
for (let i = 0; i < sample; i++) if (draw(0, 'receptive', 'peer-1', `0.${i}`, 'build') < r0) hits++
console.log(JSON.stringify({ epochSeconds: EPOCH_S, grantedSeconds: GRANTED_S, epochsTouchedByAnIdleWindow: '2 (start phase < 20 s) or 3 (phase >= 20 s)', drawCheck: { r: +r0.toFixed(4), frequency: +(hits / sample).toFixed(4) } }, null, 1))
console.table(rows.filter(x => x.profile === 'generalist' || x.profile === 'builder' || x.profile === 'verifier').map(x => ({ ...x })))
// probability that a single agent never acts in the epochs an idle window of 40 s touches
for (const [label, s] of stimuli.slice(0, 5)) { const r = receptivity(s, 0.5); console.log(`${label}: generalist r=${r.toFixed(3)} ; P(no action in 2 epochs)=${((1 - r) ** 2).toFixed(3)} ; in 3 epochs=${((1 - r) ** 3).toFixed(3)}`) }
