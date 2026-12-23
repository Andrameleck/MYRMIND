// Generates the schemas and the mathematical graphs of docs/diagrams/ (deterministic, no dependency).
// The curves are computed from the IMPLEMENTED functions (strategies/hive/*, core/*): they are theoretical illustrations of equations, never experimental results.
// Usage: node scripts/docs/diagrams-hive.mjs [outDir]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { receptivity, utility, BETA, ALPHA, MU, XI } from '../../strategies/hive/agent.mjs'
import { decayed, HALF_LIFE } from '../../strategies/hive/signals.mjs'
import { evaluate, GROW_AFTER, SHRINK_AFTER } from '../../strategies/hive/homeostasis.mjs'
import { CATALOGUE, WEIGHTS } from '../../strategies/hive/profiles.mjs'
import { PATIENCE } from '../../strategies/hive/index.mjs'

const out = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'diagrams', 'current')
mkdirSync(out, { recursive: true })

const STYLE = `<style>
  .bg{fill:#fff}.t{font:13px sans-serif;fill:#1b2430}.h{font:bold 15px sans-serif;fill:#1b2430}.s{font:11px sans-serif;fill:#45515f}
  .axis{stroke:#5a6572;stroke-width:1.2;fill:none}.grid{stroke:#d5dae0;stroke-width:1;fill:none}.ref{stroke:#8a94a0;stroke-width:1;stroke-dasharray:2 3;fill:none}
  .l0{stroke:#2f6fb5;stroke-width:2.4;fill:none}.l1{stroke:#c26a12;stroke-width:2.4;fill:none;stroke-dasharray:9 4}.l2{stroke:#2e7d45;stroke-width:2.4;fill:none;stroke-dasharray:2 4}.l3{stroke:#6b4aa8;stroke-width:2.4;fill:none;stroke-dasharray:12 3 2 3}
  .f0{fill:#2f6fb5}.f1{fill:#c26a12}.f2{fill:#2e7d45}.f3{fill:#6b4aa8}
  .box{fill:#dbe9fb;stroke:#2f6fb5;stroke-width:1.5}.det{fill:#dff1e2;stroke:#2e7d45;stroke-width:1.5}.store{fill:#eef0f3;stroke:#5a6572;stroke-width:1.5}.ext{fill:#fde7cf;stroke:#c26a12;stroke-width:1.5}.mod{fill:#ece3f8;stroke:#6b4aa8;stroke-width:1.5}.bench{fill:#fff;stroke:#8a94a0;stroke-width:1.5;stroke-dasharray:6 4}
  .arrow{stroke:#1b2430;stroke-width:1.6;fill:none;marker-end:url(#a)}.darrow{stroke:#1b2430;stroke-width:1.6;fill:none;stroke-dasharray:6 4;marker-end:url(#a)}
  @media (prefers-color-scheme:dark){.bg{fill:#12171d}.t,.h{fill:#e8edf2}.s{fill:#b4bfcb}.axis{stroke:#9aa5b1}.grid{stroke:#2c3640}.ref{stroke:#7a8693}
   .l0{stroke:#7db2ee}.l1{stroke:#f0a45c}.l2{stroke:#6fcf8a}.l3{stroke:#b79bf0}.f0{fill:#7db2ee}.f1{fill:#f0a45c}.f2{fill:#6fcf8a}.f3{fill:#b79bf0}
   .box{fill:#1f3d63;stroke:#7db2ee}.det{fill:#1d3f2a;stroke:#6fcf8a}.store{fill:#262e37;stroke:#9aa5b1}.ext{fill:#4a3115;stroke:#f0a45c}.mod{fill:#3a2a5c;stroke:#b79bf0}.bench{fill:#12171d;stroke:#9aa5b1}
   .arrow{stroke:#e8edf2}.darrow{stroke:#e8edf2}}
</style>
<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="context-stroke"/></marker></defs>`
const esc = x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;')
const f = v => Math.round(v * 10) / 10
const svg = (w, h, title, desc, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="t d">\n<title id="t">${esc(title)}</title><desc id="d">${esc(desc)}</desc>\n${STYLE}\n<rect class="bg" width="${w}" height="${h}"/>\n${body}\n</svg>\n`
const text = (x, y, label, cls = 't', anchor = 'middle') => `<text class="${cls}" x="${f(x)}" y="${f(y)}" text-anchor="${anchor}">${esc(label)}</text>`
const box = (cls, x, y, w, h, lines, rx = 8) => `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>` + lines.map((l, i) => text(x + w / 2, y + h / 2 + 4 - (lines.length - 1) * 7 + i * 14, l, i === 0 ? 't' : 's')).join('')
const arrow = (d, dashed = false) => `<path class="${dashed ? 'darrow' : 'arrow'}" d="${d}"/>`
const write = (name, s) => writeFileSync(join(out, name), s)

// ---- line chart: every series has a dash style AND a direct label, so colour is never the only code ----
function chart({ file, title, desc, xlabel, ylabel, x: [x0, x1, xt], y: [y0, y1, yt], series, notes = [], hlines = [], legend = false, w = 640, h = 400 }) {
  const wrap = (t, n = 92) => { const out = []; let cur = ''; for (const wd of t.split(' ')) { if ((cur + ' ' + wd).trim().length > n) { out.push(cur); cur = wd } else cur = (cur + ' ' + wd).trim() } if (cur) out.push(cur); return out }
  const nl = notes.flatMap(n => wrap(n)); h += Math.max(0, nl.length - 1) * 14
  const L = 62, R = 24, T = 44, B = 64 + Math.max(0, nl.length - 1) * 14, pw = w - L - R, ph = h - T - B
  const X = v => L + (v - x0) / (x1 - x0) * pw, Y = v => T + ph - (v - y0) / (y1 - y0) * ph
  let b = text(L, 24, title, 'h', 'start')
  for (let v = y0; v <= y1 + 1e-9; v += yt) b += `<path class="grid" d="M${L} ${f(Y(v))} H${w - R}"/>` + text(L - 8, Y(v) + 4, +v.toFixed(2), 's', 'end')
  for (let v = x0; v <= x1 + 1e-9; v += xt) b += `<path class="grid" d="M${f(X(v))} ${T} V${T + ph}"/>` + text(X(v), T + ph + 16, +v.toFixed(2), 's')
  b += `<path class="axis" d="M${L} ${T} V${T + ph} H${w - R}"/>` + text(L + pw / 2, T + ph + 38, xlabel, 's') + `<text class="s" transform="translate(16 ${T + ph / 2}) rotate(-90)" text-anchor="middle">${esc(ylabel)}</text>`
  for (const [v, label] of hlines) b += `<path class="ref" d="M${L} ${f(Y(v))} H${w - R}"/>` + text(w - R - 4, Y(v) - 4, label, 's', 'end')
  series.forEach((s, i) => {
    b += `<path class="l${i}" d="${s.pts.map(([px, py], k) => `${k ? 'L' : 'M'}${f(X(px))} ${f(Y(py))}`).join(' ')}"/>`
    if (legend) { const ly = Y(y0 + (y1 - y0) * 0.3) + i * 22; b += `<path class="l${i}" d="M${L + pw * 0.45} ${f(ly)} h34"/>` + text(L + pw * 0.45 + 42, ly + 4, s.name, 's', 'start'); return }
    const [lx, ly] = s.label?.at ?? s.pts.at(-1)
    b += text(Math.min(X(lx) + (s.label?.dx ?? -4), w - R - 2), Y(ly) + (s.label?.dy ?? -6), s.name, 's', s.label?.anchor ?? 'end')
  })
  b += nl.map((n, i) => text(L, h - 12 - (nl.length - 1 - i) * 14, n, 's', 'start')).join('')
  write(file, svg(w, h, title, desc, b))
}
const range = (a, bnd, n) => Array.from({ length: n + 1 }, (_, i) => a + (bnd - a) * i / n)

// 1. receptivity: r = s²/(s²+θ²), implemented receptivity(); thresholds = catalogue extremes and the generalist
chart({ file: 'hive-receptivity.svg', title: 'Receptivity r(s) = s² / (s² + θ²)', desc: 'Curves of the implemented receptivity function against the stimulus s in [0,1] for thresholds 0.2, 0.5 and 0.75; every curve passes through 0.5 where s equals its threshold.',
  xlabel: 'stimulus s (dimensionless, in [0, 1])', ylabel: 'receptivity r (probability of being open)', x: [0, 1, 0.2], y: [0, 1, 0.25], hlines: [[0.5, 'r = 0,5 where s = θ']],
  series: [0.2, 0.5, 0.75].map((th, i) => ({ name: `θ = ${th}`, pts: range(0, 1, 100).map(s => [s, receptivity(s, th)]), label: { at: [[0.3, 0.7, 0.9][i], receptivity([0.3, 0.7, 0.9][i], th)], dx: i === 2 ? -4 : 8, dy: 20, anchor: i === 2 ? 'end' : 'start' } })),
  notes: ['Theoretical illustration of the implemented function (strategies/hive/agent.mjs); thresholds 0.2 / 0.5 / 0.75 are those of the catalogue. Not an experimental result.'] })

// 2. signal decay: v(t) = v0 · exp(−ln2 · t / T½)
chart({ file: 'hive-signals-decay.svg', title: 'Evaporation of a deposited signal (value 1 at t = 0)', desc: 'Exponential decay of a signal deposit with the implemented half-lives: 10 minutes for the activity channel and 30 minutes for exploration; the value halves at each half-life.',
  xlabel: 'minutes since the deposit', ylabel: 'remaining value (deposit = 1)', x: [0, 90, 10], y: [0, 1, 0.25], hlines: [[0.5, 'half the deposit']],
  series: [['activity (T½ = 10 min)', 'activity'], ['exploration (T½ = 30 min)', 'exploration']].map(([name, ch], i) => ({ name, pts: range(0, 90, 90).map(t => [t, decayed(1, ch, t * 60000)]), label: { at: i ? [60, decayed(1, ch, 60 * 60000)] : [22, decayed(1, ch, 22 * 60000)], dx: 8, dy: -8, anchor: 'start' } })),
  notes: ['Implemented: decayed() in strategies/hive/signals.mjs. The half-lives are engineering choices, not values from a source. The floor (a red test stays a need) is not drawn.'] })

// 3. softmax over candidates and rest: P(i) = exp((U_i − U_max)/T) / Σ; illustrative utilities
{ const U = [['task A', 0.6], ['task B', 0.35], ['task C', 0.1], ['rest', 0]]
  const dist = T => { const m = Math.max(...U.map(u => u[1])); const w = U.map(u => Math.exp((u[1] - m) / T)); const z = w.reduce((a, c) => a + c, 0); return w.map(x => x / z) }
  const Ts = [0.1, 0.3, 1]; const w = 640, h = 380, L = 62, T0 = 44, pw = w - L - 24, ph = h - T0 - 70
  let b = text(L, 24, 'Choice among open candidates and rest (y: probability of being chosen)', 'h', 'start')
  for (let v = 0; v <= 1.0001; v += 0.25) b += `<path class="grid" d="M${L} ${f(T0 + ph - v * ph)} H${w - 24}"/>` + text(L - 8, T0 + ph - v * ph + 4, v, 's', 'end')
  b += `<path class="axis" d="M${L} ${T0} V${T0 + ph} H${w - 24}"/>`
  const gw = pw / U.length, bw = gw / 4
  U.forEach(([name, u], g) => { b += text(L + g * gw + gw / 2, T0 + ph + 16, `${name} (U = ${u})`, 's')
    Ts.forEach((T, k) => { const p = dist(T)[g], x = L + g * gw + (k + 0.5) * bw + bw / 2, hh = p * ph
      b += `<rect class="f${k}" x="${f(x)}" y="${f(T0 + ph - hh)}" width="${f(bw - 4)}" height="${f(hh)}"${k === 1 ? ' fill-opacity="0.55"' : k === 2 ? ' fill-opacity="0.25"' : ''}/>` + text(x + (bw - 4) / 2, T0 + ph - hh - 4, p.toFixed(2), 's') }) })
  Ts.forEach((T, k) => { b += `<rect class="f${k}" x="${L + k * 150}" y="${h - 36}" width="12" height="12"${k === 1 ? ' fill-opacity="0.55"' : k === 2 ? ' fill-opacity="0.25"' : ''}/>` + text(L + k * 150 + 18, h - 26, `T = ${T}${T === 0.3 ? ' (implemented)' : ''}`, 's', 'start') })
  write('hive-softmax.svg', svg(w, h, 'Softmax choice with rest as a candidate', 'Grouped bars: probability of choosing task A, B, C or resting, for temperatures 0.1, 0.3 and 1; the lower the temperature, the more the best candidate dominates; the bar fill (full, medium, light) and the printed values encode the temperature, not only the colour.', b)) }

// 4. competence estimators: (a0 + s) / (a0 + b0 + n) for s = 0.8 n, three priors of weight 4
{ const est = (q0, n) => (4 * q0 + 0.8 * n) / (4 + n)
  chart({ file: 'competence-estimators.svg', title: 'Smoothed estimators of competence as observations accumulate', desc: 'Three smoothed estimators with a prior weight of 4 pseudo-observations and prior means 0.5, 0.6 and 0 converge toward the observed success rate 0.8 as the number of observations grows.',
    xlabel: 'counted observations n (successes = 0.8 n, illustration)', ylabel: 'estimate', x: [0, 40, 5], y: [0, 1, 0.25], hlines: [[0.8, 'observed rate 0,8 (illustration)']],
    series: [[0.5, 'prior mean 0,5 = Beta(2, 2)'], [0.6, 'prior mean 0,6 = Beta(2,4; 1,6)'], [0, 'prior mean 0 (undeclared domain)']].map(([q0, name], i) => ({ name, pts: range(0, 40, 80).map(n => [n, est(q0, n)]), label: { at: [[22, 6, 14][i], est(q0, [22, 6, 14][i])], dx: 10, dy: [30, -16, 30][i], anchor: 'start' } })),
    legend: true,
    notes: ['Equation (4·q0 + s)/(4 + n), the implemented form (competency.mjs with the declared level as q0; agents.mjs fixes q0 = 0,5; routing.mjs q0 = resource quality or 0,5); the success rate 0.8 is chosen only to draw the curves. Not an experimental result.'], h: 420 }) }

// 5. population: hysteresis computed with the implemented evaluate()
{ const wanted = [3, 3, 3, 3, 3, 3, 2, 2, 2, 2, 2, 2, 2, 2, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4]
  let awake = 1, prev = null; const aw = [], wn = []
  wanted.forEach((N, i) => { const r = evaluate(prev, N, awake); awake += r.change; prev = r; aw.push([i + 1, awake]); wn.push([i + 1, N]) })
  chart({ file: 'hive-population.svg', title: 'Population regulation: grow after 2, shrink after 3 evaluations', desc: 'Illustrative sequence of target sizes and the resulting number of awake agents, computed with the implemented hysteresis: one agent more after two consecutive evaluations above, one agent fewer after three below.',
    xlabel: 'evaluation (one per epoch identifier)', ylabel: 'agents', x: [0, 24, 4], y: [0, 5, 1],
    series: [{ name: 'target N* (illustrative input)', pts: wn, label: { at: [23, 4], dx: 0, dy: -8, anchor: 'end' } }, { name: 'awake agents (computed)', pts: aw, label: { at: [4, 2], dx: 8, dy: 18, anchor: 'start' } }],
    notes: [`Implemented: evaluate() in strategies/hive/homeostasis.mjs (GROW_AFTER = ${GROW_AFTER}, SHRINK_AFTER = ${SHRINK_AFTER}); the sequence of N* is invented for the drawing.`] }) }

// 6. patience: cumulated cost c = −ln(1 − q) per epoch, residual risk exp(−Σc); suspension at Σc ≥ −ln(0.01)
{ const B = -Math.log(PATIENCE.risk)
  const risk = q => range(0, 60, 60).map(n => [n, Math.exp(n * Math.log(1 - q))])
  chart({ file: 'hive-patience.svg', title: 'Patience: residual risk after n epochs without any action', desc: 'Residual risk exp(minus the sum of costs) after n consecutive epochs in which nobody acted, for constant probabilities of acting q of 0.05, 0.15 and 0.30 per epoch; suspension when it falls to 1 percent.',
    xlabel: 'consecutive silent epochs (about 30 s each when nothing is in flight)', ylabel: 'residual risk Π(1 − q)', x: [0, 60, 10], y: [0, 1, 0.25], hlines: [[PATIENCE.risk, 'suspension threshold 0,01']],
    series: [0.05, 0.15, 0.3].map((q, i) => ({ name: `q = ${q}`, pts: risk(q), label: { at: [[40, 22, 12][i], Math.pow(1 - q, [40, 22, 12][i])], dx: 8, dy: -8, anchor: 'start' } })),
    notes: [`Budget B = −ln(${PATIENCE.risk}) = ${B.toFixed(2)}. The residual risk is the probability, under the independence model, of this run of epochs without action: not a mission failure rate. Illustration with constant q.`] }) }

// ---- flow diagrams ----
// 7. HIVE stigmergic loop
{ const w = 760, h = 480; let b = text(20, 24, 'HIVE: the stigmergic loop (no queen; a common deterministic engine)', 'h', 'start')
  b += box('store', 270, 52, 220, 56, ['shared environment', 'tasks · signals · claims · messages · files'])
  b += box('det', 20, 150, 200, 60, ['events accepted by the engine', 'task state changes'])
  b += box('det', 280, 150, 200, 60, ['deposit and evaporation', 'cap 1 · half-lives · floor'])
  b += box('box', 540, 150, 200, 60, ['perception of each agent', 'P = max(evaporated deposit, floor)'])
  b += box('box', 540, 260, 200, 60, ['receptivity per class', 'r = s² / (s² + θ²), one draw per class'])
  b += box('box', 280, 260, 200, 60, ['utility and softmax', 'open candidates + rest'])
  b += box('mod', 20, 260, 200, 60, ['activation of the chosen action', 'a model call only if needed'])
  b += box('det', 20, 370, 220, 60, ['engine: regulation', 'sizes and recruits; no agent assigns'])
  b += box('det', 270, 370, 220, 60, ['engine: rules and conflicts', 'admissibility, holds, checks, patience'])
  b += box('ext', 520, 370, 220, 60, ['user and budget', 'objective, limits, validation'])
  b += arrow('M380 108 V150') + arrow('M220 180 H280') + arrow('M480 180 H540') + arrow('M640 210 V260') + arrow('M540 290 H480') + arrow('M280 290 H220') + arrow('M120 260 V212', true) + arrow('M120 320 V370', true)
  b += text(130, 238, 'result → event', 's', 'start') + text(20, 452, 'Solid arrows: the loop, at each evaluation (the epoch changes when an activation ends or every 30 s).', 's', 'start') + text(20, 466, 'Dashed: effect of the action on the environment (events) and control by the engine.', 's', 'start')
  write('hive-loop.svg', svg(w, h, 'HIVE stigmergic loop', 'Cycle: events deposit signals in the shared environment; signals evaporate and keep a floor from the real state; each agent perceives its local signals, is receptive per class of need, chooses by utility and softmax with rest as a candidate, acts, and its result becomes a new event. The common engine applies admissibility rules, sizes the population, recruits, runs deterministic operations, refuses conflicting holds and suspends or ends the mission; no agent assigns work to another and there is no queen.', b)) }

// 8. general architecture
{ const w = 780, h = 520; let b = text(20, 24, 'General architecture of the distributed extension (BENCH is separate)', 'h', 'start')
  b += box('ext', 20, 44, 740, 44, ['VS Code interface (view, settings, consent)', 'vscode/ — panel.js, media/main.js, permission-levels.json'])
  b += box('det', 20, 108, 740, 52, ['CORE: journal of events, state, permissions, budget, router, checks', 'core/ — missions, tasks, agents, activations, resources, routing, validation'])
  ;[['SOLO', 'one agent'], ['DELEGATION', 'orchestrator + ≤ 4 sub-agents'], ['TEAM', 'roles and arbitration'], ['HIVE', 'autonomous agents, signals']].forEach(([n, d], i) => { b += box('box', 20 + i * 188, 182, 176, 52, [n, d]) })
  b += text(20, 252, 'organisations: strategies/ (rules.mjs: what each mode forbids)', 's', 'start')
  b += box('store', 20, 268, 360, 52, ['Knowledge Engine', 'claims, evidence, statuses derived from evidence (core/knowledge.mjs)'])
  b += box('det', 400, 268, 360, 52, ['ADAPTIVE: off / observe / on', 'context selection, differential transmission, … (core/adaptive.mjs)'])
  b += box('mod', 20, 340, 360, 52, ['adapters: sandbox, clients, protocols', 'adapters/ — bubblewrap, Claude Code, Codex, 4 API protocols'])
  b += box('mod', 400, 340, 360, 52, ['models and providers', 'subscriptions (clients) or APIs'])
  b += box('store', 20, 412, 360, 52, ['persistent data (outside the install folder)', '.myrmind/, ~/.local/share/myrmind, ~/.config/myrmind'])
  b += box('ext', 400, 412, 360, 52, ['project and work environment', 'files, tools, private copies (read-only / writable)'])
  b += box('bench', 20, 482, 740, 30, ['BENCH: separate experimental infrastructure (MYRMIND-BENCH repository), not part of the distributed engine'], 6)
  b += arrow('M390 88 V108') + arrow('M390 160 V182') + arrow('M390 234 V268', true) + arrow('M200 320 V340') + arrow('M580 320 V340', true) + arrow('M200 392 V412', true) + arrow('M580 392 V412', true)
  write('architecture.svg', svg(w, h, 'General architecture', 'Layers from top to bottom: VS Code interface, CORE, the four organisations (SOLO, DELEGATION, TEAM, HIVE), Knowledge Engine and ADAPTIVE, adapters, models and providers, persistent data and the project environment. BENCH is a separate dashed box outside the distributed engine.', b)) }

// 9. knowledge circulation
{ const w = 760, h = 330; let b = text(20, 24, 'Knowledge circulation in a mission (statuses are derived, never written by hand)', 'h', 'start')
  b += box('box', 20, 56, 190, 56, ['agent output', 'report, file, finding']) + box('store', 285, 56, 190, 56, ['claim + evidence', 'kinds: fact, result, method, …'])
  b += box('det', 550, 56, 190, 56, ['status derived by the rule', 'candidate / supported / validated'])
  b += box('det', 285, 160, 190, 56, ['strength of a review method', 'executable test, user: 3; review, source: 2'])
  b += box('ext', 550, 160, 190, 56, ['disputed claim', 'contradicting evidence'])
  b += box('box', 550, 250, 190, 52, ['wiki consolidation', 'candidate action, maintenance 0,6'])
  b += box('store', 20, 250, 450, 52, ['scopes: agent · mission · project · global', 'what persists after the agents change'])
  b += arrow('M210 84 H285') + arrow('M475 84 H550') + arrow('M380 160 V112', true) + arrow('M645 112 V160') + arrow('M645 216 V250')
  write('knowledge-circulation.svg', svg(w, h, 'Knowledge circulation', 'An agent output becomes a claim with evidence; the status is derived by a rule from the weight of the evidence (tests and the user count more than a review or a source); a disputed claim creates a wiki consolidation candidate action; claims have scopes from agent to global.', b)) }

console.log('written to', out)
