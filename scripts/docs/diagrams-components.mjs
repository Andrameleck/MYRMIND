// Diagrams of the component pages (CORE, SOLO, DELEGATION, TEAM, Knowledge Engine, ADAPTIVE, BENCH). Deterministic, no dependency.
// They show the rules of the code as read in `dev`; nothing here is measured, and nothing is calibrated.
// Colours: blue = cognitive (model) step, green = deterministic step, grey = stored data, orange = outside the engine, purple = a person.
// Usage: node scripts/docs/diagrams-components.mjs [outDir]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { flow, svg, text, esc } from './diagram-kit.mjs'
import { benefit } from '../../strategies/delegation/benefit.mjs'

const out = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'diagrams', 'current')
mkdirSync(out, { recursive: true })
const write = (name, s) => writeFileSync(join(out, name), s)
const KEY = [['box', 'cognitive step (a model call)'], ['det', 'deterministic step (engine, script)'], ['store', 'stored data'], ['ext', 'outside the engine'], ['mod', 'a person']]
const K = (...i) => i.map(n => KEY[n])
const n = (id, x, y, w, h, cls, ...lines) => ({ id, x, y, w, h, cls, lines })
const e = (from, to, label, extra = {}) => ({ from, to, label, ...extra })

// CORE 1: mission lifecycle
write('core-lifecycle.svg', flow({ w: 760, h: 330, title: 'Life of a mission', desc: 'A mission is created by the user with objective, criteria and budget. The organisation proposes tasks and activations; the engine admits them within budget, runs them, records results and checks. The mission ends with a status, or is left open when suspended, and can be resumed.',
  nodes: [n('c', 20, 50, 130, 50, 'mod', 'Create', 'objective, budget'), n('p', 200, 50, 150, 50, 'box', 'Propose', 'tasks, activations'), n('a', 390, 50, 170, 50, 'det', 'Admit', 'rules, budget, access'),
    n('r', 600, 50, 140, 50, 'det', 'Run', 'call, tool or script'), n('k', 600, 150, 140, 50, 'det', 'Check', 'proof, diagnosis'), n('j', 400, 150, 150, 50, 'store', 'Journal', 'events, state'),
    n('d', 200, 150, 150, 50, 'det', 'Decide', 'accept, repair, stop'), n('s', 20, 250, 220, 44, 'det', 'Closed with a status'), n('u', 300, 250, 260, 44, 'det', 'Left open (suspended): can be resumed')],
  edges: [e('c', 'p'), e('p', 'a'), e('a', 'r'), e('r', 'k'), e('k', 'j'), e('j', 'd'), e('d', 'p', 'repair or next'), e('d', 's'), e('d', 'u')],
  notes: ['A refusal at admission is also a recorded event. Statuses: SUCCESS, PARTIAL, BLOCKED, BUDGET_EXHAUSTED, CANCELLED, FAILED.'], legend: K(0, 1, 2, 4) }))

// CORE 2: journal and state
write('core-journal.svg', flow({ w: 760, h: 300, title: 'Journal of events and reconstruction of the state', desc: 'A command with a key goes through checks and is written as events in one transaction; projections derive the state; replaying the journal without any model rebuilds the same state; playing the same key again changes nothing.',
  nodes: [n('c', 20, 60, 140, 56, 'box', 'Command', 'key, author, payload'), n('k', 210, 60, 150, 56, 'det', 'Checks', 'rules, secrets, budget'), n('v', 410, 60, 140, 56, 'store', 'Events', 'append-only journal'), n('s', 600, 60, 140, 56, 'store', 'State', 'projections'),
    n('r', 410, 170, 140, 56, 'det', 'Replay', 'no model'), n('d', 210, 170, 150, 56, 'det', 'Same key', 'nothing changes')],
  edges: [e('c', 'k'), e('k', 'v'), e('v', 's', 'apply'), e('v', 'r'), e('r', 's', 'same state'), e('c', 'd', 'sent again')],
  notes: ['One transaction per command. The author is set by the receiving code, never read from a model.'], legend: K(0, 1, 2) }))

// CORE 3: relations between tasks, agents, activations, resources
write('core-relations.svg', flow({ w: 760, h: 330, title: 'Tasks, agents, activations and resources', desc: 'Agents hold tasks through leases and run activations; an activation uses a cognitive resource chosen by the router or a deterministic tool; checks produce proofs for tasks; the budget limits activations; knowledge claims are linked to evidence.',
  nodes: [n('g', 20, 40, 140, 50, 'mod', 'Objective', 'criteria'), n('t', 210, 40, 150, 50, 'store', 'Tasks', 'deps, write set'), n('a', 410, 40, 140, 50, 'store', 'Agents', 'profile, state'),
    n('x', 410, 140, 150, 50, 'det', 'Activations', 'one turn'), n('m', 610, 140, 130, 50, 'ext', 'Resource', 'model or tool'), n('r', 610, 40, 130, 50, 'det', 'Router', 'eligibility, utility'),
    n('c', 210, 140, 150, 50, 'det', 'Checks', 'proof level'), n('b', 410, 240, 150, 46, 'det', 'Budget', 'admission'), n('k', 210, 240, 150, 46, 'store', 'Knowledge', 'claims, evidence')],
  edges: [e('g', 't', 'covers'), e('a', 't', 'lease'), e('a', 'x'), e('x', 'm'), e('r', 'm', 'chooses', { dx: 18 }), e('x', 'c'), e('c', 't', 'accept / refuse'), e('b', 'x', 'admits'), e('c', 'k')],
  legend: K(1, 2, 3, 4) }))

// CORE 4: verification, suspension and resume
write('core-resume.svg', flow({ w: 760, h: 300, title: 'Verification, suspension and resume', desc: 'After a delivery the engine runs checks; on a decision it accepts, repairs or stops. When no agent acts for too long the mission is suspended, not closed. A resume replays the journal, does not repeat operations already executed, and does not claim to restore remote context.',
  nodes: [n('d', 20, 50, 140, 50, 'box', 'Delivery', 'task result'), n('k', 210, 50, 140, 50, 'det', 'Check', 'engine, no model'), n('j', 400, 50, 150, 50, 'det', 'Decision', 'accept, repair, stop'), n('s', 600, 50, 140, 50, 'det', 'Suspend', 'cause: inactivity'),
    n('o', 600, 160, 140, 50, 'store', 'Open mission', 'journal kept'), n('r', 400, 160, 150, 50, 'det', 'Resume', 'replay journal'), n('l', 120, 160, 230, 50, 'ext', 'Remote session context', 'not restored by MYRMIND')],
  edges: [e('d', 'k'), e('k', 'j'), e('j', 's', 'no progress'), e('s', 'o'), e('o', 'r'), e('r', 'l', 'may be lost', { dashed: true })],
  notes: ['Resume does not repeat what was executed: commands carry keys. What the remote model remembers is not verifiable.'], legend: K(0, 1, 2, 3) }))

// SOLO loop
write('solo-loop.svg', flow({ w: 760, h: 330, title: 'SOLO: produce, check, repair', desc: 'The single agent produces or modifies deliverables and proposes a check; the engine runs the check without a model, diagnoses the origin of a failure, and decides to accept, repair or stop. A repair gives the agent a compact summary of earlier attempts. Deterministic procedures run without a model call.',
  nodes: [n('a', 20, 50, 160, 56, 'box', 'Agent produces', 'or repairs (model call)'), n('c', 230, 50, 150, 56, 'det', 'Engine checks', 'confined, no model'), n('g', 430, 50, 150, 56, 'det', 'Diagnose', 'origin, signature'), n('d', 620, 50, 120, 56, 'det', 'Decide', 'by rule'),
    n('x', 620, 170, 120, 50, 'det', 'Accept', 'proof level'), n('s', 430, 170, 150, 50, 'det', 'Stop with a kind', 'budget, no progress…'), n('r', 20, 170, 160, 56, 'store', 'Summary of attempts', 'compact brief'), n('p', 230, 170, 150, 50, 'det', 'Deterministic step', 'no model call')],
  edges: [e('a', 'c'), e('c', 'g'), e('g', 'd'), e('d', 'x', 'passed'), e('d', 's', 'limit', { dx: 20 }), e('d', 'r', 'failed: repair', { dx: -120, dy: 6 }), e('r', 'a'), e('p', 'c', 'script', { dashed: true })],
  notes: ['Stop kinds: satisfied, budget, no-progress, repeated-error, environment, permission, human, unknown.'], legend: K(0, 1, 2) }))

// DELEGATION flow
write('delegation-flow.svg', flow({ w: 760, h: 380, title: 'DELEGATION: decompose, mandate, work alone, consolidate', desc: 'The parent decomposes the objective into tasks with dependencies, estimates whether delegating pays, opens a batch and gives each independent task to a sub-agent as a mandate; sub-agents work in isolation and return results; the engine joins and checks them together; a failed join creates a correction task. When delegating does not pay the parent does the task itself.',
  nodes: [n('o', 20, 40, 140, 50, 'mod', 'Objective', ''), n('p', 200, 40, 160, 50, 'box', 'Parent plans', 'tasks, dependencies'), n('b', 400, 40, 160, 50, 'det', 'Worth delegating?', 'gain against cost'), n('d', 600, 40, 140, 50, 'box', 'Parent does it', 'no sub-agent'),
    n('m', 400, 130, 160, 50, 'det', 'Batch of mandates', 'one task each, ≤ 4'), n('w1', 200, 220, 130, 46, 'box', 'Sub-agent 1', 'isolated'), n('w2', 395, 220, 130, 46, 'box', 'Sub-agent 2', 'isolated'), n('w3', 590, 220, 130, 46, 'box', 'Sub-agent 3', 'isolated'),
    n('j', 395, 310, 140, 50, 'det', 'Join and check', 'shape, base, files'), n('f', 620, 310, 110, 46, 'box', 'Fix task', 'if the join fails')],
  edges: [e('o', 'p'), e('p', 'b'), e('b', 'd', 'no'), e('b', 'm', 'yes'), e('m', 'w1'), e('m', 'w2'), e('m', 'w3'), e('w1', 'j'), e('w2', 'j'), e('w3', 'j'), e('j', 'f', 'failed'), e('f', 'w3', '', { dashed: true })],
  notes: ['Sub-agents talk only to the parent. Two tasks are independent when neither depends on the other and their write sets do not overlap.'], legend: K(0, 1, 4) }))

// TEAM organisation
write('team-organisation.svg', flow({ w: 760, h: 380, title: 'TEAM: posts, communication and arbitration', desc: 'An orchestrator creates posts with mandates and assigns tasks by score among eligible members; members talk to each other and to the orchestrator; on a trade-off two members of different temperaments propose and challenge, the project weights decide and the dissent is recorded; a directory records who knows what.',
  nodes: [n('o', 280, 40, 200, 56, 'box', 'Orchestrator', 'posts, assignment, transfer'), n('m1', 40, 170, 170, 56, 'box', 'Member (post A)', 'mandate, competences'), n('m2', 295, 170, 170, 56, 'box', 'Member (post B)', 'other temperament'), n('m3', 550, 170, 170, 56, 'box', 'Member (post C)', ''),
    n('a', 40, 290, 200, 50, 'det', 'Arbitration', 'project weights decide'), n('dsn', 280, 290, 200, 50, 'store', 'Decision + dissent', 'kept on record'), n('t', 520, 290, 200, 50, 'store', 'Directory', 'declared, observed, load')],
  edges: [e('o', 'm1', 'assign'), e('o', 'm2'), e('o', 'm3'), e('m1', 'm2', 'messages', { dy: 10 }), e('m2', 'm3', '', { dy: 10 }), e('m1', 'a', 'propose'), e('m2', 'a', 'challenge', { dx: 20 }), e('a', 'dsn'), e('m3', 't', 'observed')],
  notes: ['Assignment by score among members whose mandate covers the files. No argumentation semantics is implemented.'], legend: K(0, 1, 2) }))

// Knowledge status derivation
write('knowledge-status.svg', flow({ w: 760, h: 330, title: 'Claim lifecycle and derived status', desc: 'A claim starts as a candidate. Evidence from an execution, the user or another agent makes it supported; a review by a qualified method makes it validated; a contradiction with an equally strong compatible claim makes it disputed; it can be superseded, rejected or marked stale. Statuses are derived, never written.',
  nodes: [n('c', 20, 60, 140, 50, 'store', 'candidate', 'no support yet'), n('s', 220, 60, 140, 50, 'store', 'supported', 'evidence strength > 0'), n('v', 420, 60, 140, 50, 'det', 'validated', 'review of a method'), n('p', 610, 60, 130, 50, 'det', 'promoted', 'kept at mission close'),
    n('d', 220, 180, 160, 50, 'ext', 'disputed', 'equal-strength contradiction'), n('x', 440, 180, 300, 50, 'store', 'superseded · rejected · stale', 'by event')],
  edges: [e('c', 's', 'evidence'), e('s', 'v', 'review'), e('v', 'p'), e('s', 'd', 'contradicts'), e('v', 'd', 'contradicts', { dx: 30 }), e('c', 'x', '', { dashed: true })],
  notes: ['Evidence strength: execution or user 3; another agent 2; own 1; a report 0. A claim of kind hypothesis is never supported by evidence alone.'], legend: K(1, 2, 3) }))

// ADAPTIVE flow
write('adaptive-flow.svg', flow({ w: 760, h: 360, title: 'ADAPTIVE: what exists and what does not', desc: 'Activities and decisions are recorded as operation results and efficiency decisions. Qualified observations feed estimates. In observe mode a mechanism writes a recommendation that nothing applies; the existing mechanism decides as before; a later outcome is recorded. Feedback to the decision exists only for the three context mechanisms set to on; routing, estimation and verification mechanisms are not implemented.',
  nodes: [n('a', 20, 50, 150, 50, 'det', 'Activities', 'checks, calls, tools'), n('o', 220, 50, 150, 50, 'store', 'Operation results', 'qualified'), n('r', 420, 50, 150, 50, 'det', 'Estimates', 'admissible only'), n('m', 610, 50, 130, 50, 'det', 'Mechanism', 'recommends'),
    n('e', 20, 170, 190, 50, 'det', 'Existing decision', 'routing, loop, plan…'), n('dd', 260, 170, 190, 50, 'store', 'Efficiency decision', 'common form'), n('rc', 500, 170, 240, 50, 'store', 'Recommendation + outcome', 'applied by nothing (observe)'),
    n('c', 20, 270, 330, 44, 'det', 'on: context order, selection, differential (default off)'), n('ni', 400, 270, 340, 44, 'ext', 'Not implemented: routing, estimation, verification')],
  edges: [e('a', 'o'), e('o', 'r'), e('r', 'm'), e('a', 'e', '', { dashed: true }), e('e', 'dd'), e('m', 'rc'), e('rc', 'dd', 'later', { dashed: true, dy: 22 })],
  notes: ['Feedback loop open by design: recommendations in observe mode are read by no decision.'], legend: K(1, 2, 3) }))

// BENCH cycle
write('bench-cycle.svg', flow({ w: 760, h: 320, title: 'BENCH: from hypothesis to a limited conclusion', desc: 'A hypothesis and a scenario fix a treatment (organisation, model, configuration); a run records the exact version and conditions; independent evaluators produce measures; analysis keeps null and negative results; the conclusion states its scope and what is not generalisable; it may lead to a new hypothesis.',
  nodes: [n('h', 20, 50, 140, 50, 'mod', 'Hypothesis', 'what would be seen'), n('s', 200, 50, 150, 50, 'store', 'Scenario + treatment', 'fixed in advance'), n('r', 390, 50, 150, 50, 'det', 'Run', 'version, commit, conditions'), n('m', 580, 50, 160, 50, 'det', 'Independent measure', 'evaluators, controls'),
    n('a', 580, 170, 160, 50, 'det', 'Analysis', 'repetitions, variance'), n('c', 340, 170, 200, 50, 'store', 'Conclusion', 'scope and limits'), n('n', 100, 170, 190, 50, 'store', 'Negative results', 'kept, never rewritten')],
  edges: [e('h', 's'), e('s', 'r'), e('r', 'm'), e('m', 'a'), e('a', 'c'), e('c', 'n', ''), e('c', 'h', 'new hypothesis', { dashed: true, dy: 40 })],
  notes: ['One run per cell is exploratory: it gives no estimate of variance.'], legend: K(1, 2, 4) }))

// BENCH relation
write('bench-relation.svg', flow({ w: 760, title: 'MYRMIND and MYRMIND-BENCH', desc: 'MYRMIND is the distributed product: extension, engine, adapters. BENCH is a separate local repository that drives the engine through its command line with scenarios, a substitute provider or authorised real models, and independent evaluators; it is not distributed and the extension never depends on it.',
  nodes: [n('x', 20, 50, 220, 56, 'det', 'MYRMIND (distributed)', 'extension, engine, adapters'), n('cli', 20, 150, 220, 46, 'store', 'Command line', 'app/cli.mjs'),
    n('r', 290, 50, 450, 56, 'det', 'BENCH runner', 'plan, authorisation guard'), n('sc', 290, 170, 105, 56, 'store', 'Scenarios', 'datasets'), n('ev', 405, 170, 105, 56, 'det', 'Evaluators', 'independent'),
    n('sp', 520, 170, 105, 56, 'ext', 'Substitute', 'no real model'), n('rm', 635, 170, 105, 56, 'ext', 'Real models', 'if authorised')],
  edges: [e('r', 'cli', 'drives', { dy: -22 }), e('cli', 'x'), e('r', 'sc'), e('r', 'ev'), e('r', 'sp', '', { dashed: true }), e('r', 'rm', '', { dashed: true })],
  notes: ['BENCH is outside the distributed package. Its results are not product features.'], legend: K(1, 2, 3) }))

// Trust boundaries and execution modalities
write('trust-boundaries.svg', flow({ w: 760, h: 380, title: 'Execution modalities and what holds', desc: 'In managed access the model answers and MYRMIND applies changes; in hybrid access the client reads and MYRMIND writes; in native access the client works in a private copy with its own tools. The engine guards (budget, write set, proof) hold in all three; confinement depends on the adapter and is enforced or advisory. Observations of credential separation are limited to the tested conditions.',
  nodes: [n('e', 20, 40, 720, 50, 'det', 'Engine guards (all modalities)', 'budget, write set, proof level, secrecy of the memory'), n('m', 20, 140, 220, 70, 'det', 'Managed', 'model answers; MYRMIND applies'), n('h', 270, 140, 220, 70, 'box', 'Hybrid', 'client reads; MYRMIND writes'), n('n', 520, 140, 220, 70, 'ext', 'Native', 'client with its own tools, private copy'),
    n('c', 270, 260, 220, 60, 'store', 'Confinement', 'enforced or advisory, by adapter'), n('o', 520, 260, 220, 60, 'ext', 'Credentials of the client', 'see the F1b study')],
  edges: [e('e', 'm'), e('e', 'h'), e('e', 'n'), e('h', 'c', '', { dashed: true }), e('n', 'c', '', { dashed: true }), e('n', 'o', 'exposure', { dashed: true })],
  notes: ['The modalities available depend on the permission level (Managed / Hybrid allowed / Native allowed). Not a security guarantee.'], legend: K(1, 2, 3) }))

// Math figure: delegation benefit against the number of independent unit tasks (computed from benefit())
{ const view = { params: { delegation: {} }, budget: { maxConcurrent: 4 } }
  const pts = ks => ks.map(k => { const tasks = Array.from({ length: k }, (_, i) => ({ id: `t${i}`, difficulty: 1, writeSet: [`f${i}.mjs`], deps: [] })); const b = benefit(view, tasks, { estimate: 1 }); return [k, b.gain, b.cost, b.delegate] })
  const data = pts([1, 2, 3, 4, 5, 6, 7, 8]); const w = 640, h = 400, L = 62, R = 24, T = 44, B = 80, pw = w - L - R, ph = h - T - B
  const X = v => L + (v - 1) / 7 * pw, Y = v => T + ph - v / 6 * ph; const f = v => Math.round(v * 10) / 10
  let b = text(L, 24, 'Delegation benefit: unit tasks, all independent (defaults)', 'h', 'start')
  for (let v = 0; v <= 6; v += 1) b += `<path class="grid" d="M${L} ${f(Y(v))} H${w - R}"/>` + text(L - 8, Y(v) + 4, v, 's', 'end')
  for (let k = 1; k <= 8; k++) b += text(X(k), T + ph + 16, k, 's')
  b += `<path class="axis" d="M${L} ${T} V${T + ph} H${w - R}"/>` + text(L + pw / 2, T + ph + 36, 'number of independent tasks (difficulty 1 each; maxConcurrent 4)', 's')
  b += `<text class="s" transform="translate(16 ${T + ph / 2}) rotate(-90)" text-anchor="middle">units of one model call</text>`
  b += `<path class="l0" d="${data.map(([k, g], i) => `${i ? 'L' : 'M'}${f(X(k))} ${f(Y(g))}`).join(' ')}"/>` + `<path class="l1" d="${data.map(([k, , c], i) => `${i ? 'L' : 'M'}${f(X(k))} ${f(Y(c))}`).join(' ')}"/>`
  b += text(X(8) - 4, Y(data[7][1]) - 8, 'gain', 's', 'end') + text(X(8) - 4, Y(data[7][2]) + 16, 'cost = planning + setup · workers', 's', 'end')
  data.forEach(([k, , , d]) => { b += `<circle cx="${f(X(k))}" cy="${f(T + ph + 52)}" r="5" class="${d ? 'f2' : 'f1'}"/>` }); b += text(L, T + ph + 70, 'dot under the axis: green = delegates, orange = parent does it', 's', 'start')
  write('delegation-benefit.svg', svg(w, h, 'Delegation benefit', 'Gain (direct duration minus the longest lane) and cost (planning 1 plus 0.3 per worker) in model-call units for k independent unit tasks, computed from the implemented estimate; delegation pays from 3 tasks.', b)) }
console.log('components diagrams written to', out)
