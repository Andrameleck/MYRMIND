// Generates the conceptual schemas of docs/idees/d1/schemas/ from this one file (deterministic, no dependency).
// Usage: node scripts/docs/schemas.mjs [outDir]
// Files written: organisations.svg, agent-model-provider.svg. Nothing else.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const out = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'idees', 'd1', 'schemas')
mkdirSync(out, { recursive: true })

const STYLE = `<style>
  .bg{fill:#fff}.panel{fill:none;stroke:#8a94a0;stroke-width:1}.t{font:13px sans-serif;fill:#1b2430}.h{font:bold 15px sans-serif;fill:#1b2430}.s{font:11px sans-serif;fill:#45515f}
  .agent{fill:#dbe9fb;stroke:#2f6fb5;stroke-width:1.5}.model{fill:#ece3f8;stroke:#6b4aa8;stroke-width:1.5}.cog{fill:#fff;stroke:#2f6fb5;stroke-width:1.5;stroke-dasharray:5 3}
  .det{fill:#dff1e2;stroke:#2e7d45;stroke-width:1.5}.user{fill:#fde7cf;stroke:#c26a12;stroke-width:1.5}.task{fill:#fff6c9;stroke:#9a7b00;stroke-width:1.5}.store{fill:#eef0f3;stroke:#5a6572;stroke-width:1.5}
  .direct{stroke:#1b2430;stroke-width:1.6;fill:none;marker-end:url(#a)}.both{stroke:#1b2430;stroke-width:1.6;fill:none;marker-end:url(#a);marker-start:url(#a)}
  .indirect{stroke:#1b2430;stroke-width:1.6;fill:none;stroke-dasharray:6 4;marker-end:url(#a)}
  @media (prefers-color-scheme:dark){.bg{fill:#12171d}.panel{stroke:#6b7683}.t,.h{fill:#e8edf2}.s{fill:#b4bfcb}.agent{fill:#1f3d63;stroke:#7db2ee}.model{fill:#3a2a5c;stroke:#b79bf0}.cog{fill:#12171d;stroke:#7db2ee}.det{fill:#1d4a2c;stroke:#6cc287}.user{fill:#5b3a14;stroke:#f0a85c}.task{fill:#4a4010;stroke:#e0c64a}.store{fill:#2a313a;stroke:#9aa6b3}.direct,.both,.indirect{stroke:#e8edf2}}
</style>
<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="context-stroke"/></marker></defs>`

const esc = x => x.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const svg = (w, h, title, desc, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="t d">
<title id="t">${esc(title)}</title><desc id="d">${esc(desc)}</desc>
${STYLE}
<rect class="bg" width="${w}" height="${h}"/>
${body}
</svg>
`
const text = (x, y, label, cls = 't', anchor = 'middle') => `<text class="${cls}" x="${x}" y="${y}" text-anchor="${anchor}">${esc(label)}</text>`
// shapes: agent = rounded rectangle; model = hexagon; cognitive operation = dashed ellipse; deterministic = square-cornered rectangle;
// task = folded-corner sheet; shared state = cylinder; user = rectangle with a head
const shape = {
  agent: (x, y, w, h) => `<rect class="agent" x="${x}" y="${y}" width="${w}" height="${h}" rx="12"/>`,
  model: (x, y, w, h) => `<polygon class="model" points="${x + 14},${y} ${x + w - 14},${y} ${x + w},${y + h / 2} ${x + w - 14},${y + h} ${x + 14},${y + h} ${x},${y + h / 2}"/>`,
  cog: (x, y, w, h) => `<ellipse class="cog" cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}"/>`,
  det: (x, y, w, h) => `<rect class="det" x="${x}" y="${y}" width="${w}" height="${h}" rx="2"/>`,
  task: (x, y, w, h) => `<path class="task" d="M${x} ${y} H${x + w - 10} L${x + w} ${y + 10} V${y + h} H${x} Z"/>`,
  store: (x, y, w, h) => `<path class="store" d="M${x} ${y + 8} A${w / 2} 8 0 0 1 ${x + w} ${y + 8} V${y + h - 8} A${w / 2} 8 0 0 1 ${x} ${y + h - 8} Z"/><path class="store" d="M${x} ${y + 8} A${w / 2} 8 0 0 0 ${x + w} ${y + 8}"/>`,
  user: (x, y, w, h) => `<rect class="user" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/><circle class="user" cx="${x + 12}" cy="${y + h / 2}" r="5"/>`,
}
const node = (kind, x, y, w, h, label, sub = '') => shape[kind](x, y, w, h) + text(x + w / 2 + (kind === 'user' ? 8 : 0), y + h / 2 + (sub ? -1 : 4), label) + (sub ? text(x + w / 2, y + h / 2 + 13, sub, 's') : '')
const line = (cls, d) => `<path class="${cls}" d="${d}"/>`
const notes = (x, y, rows) => rows.map((r, i) => text(x, y + i * 14, r, 's', 'start')).join('')
// two parallel dashed arrows between two points, offset by 7 px: [from a to b] and [from b to a]
const pair = (ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, n = Math.hypot(dx, dy), ox = -dy / n * 7, oy = dx / n * 7
  const f = v => Math.round(v * 10) / 10
  return line('indirect', `M${f(ax + ox)} ${f(ay + oy)} L${f(bx + ox)} ${f(by + oy)}`) + line('indirect', `M${f(bx - ox)} ${f(by - oy)} L${f(ax - ox)} ${f(ay - oy)}`) }

// ---------------- organisations: 2 x 2 panels, one shared user entry, one engine band ----------------
const PW = 430, PH = 300, GAP = 14
const W = 2 * PW + 3 * GAP
let b = ''
const entryY = 12
b += node('user', 12, entryY, W - 24, 34, 'user: objective, constraints, validation (common to the four organisations)')
const panelXY = i => [GAP + (i % 2) * (PW + GAP), 60 + Math.floor(i / 2) * (PH + GAP)]
const panel = (i, name, tag) => { const [x, y] = panelXY(i); return `<rect class="panel" x="${x}" y="${y}" width="${PW}" height="${PH}" rx="6"/>${text(x + 12, y + 24, name, 'h', 'start')}${text(x + 12, y + 41, tag, 's', 'start')}` }

// SOLO
{ const [x, y] = panelXY(0)
  b += panel(0, 'SOLO', 'one agent; the individual loop')
  b += node('agent', x + 150, y + 62, 130, 44, 'agent', 'the only decision unit')
  b += node('det', x + 20, y + 170, 170, 40, 'deterministic checks', 'when defined: tests, rules')
  b += node('cog', x + 240, y + 166, 170, 48, 'cognitive review', 'only when requested')
  b += line('direct', `M${x + 215} ${y + 106} L${x + 105} ${y + 168}`) + line('indirect', `M${x + 215} ${y + 106} L${x + 325} ${y + 164}`)
  b += notes(x + 12, y + 250, ['No sub-agent is created.', 'A check is not guaranteed for every task; dashed = optional.']) }
// DELEGATION
{ const [x, y] = panelXY(1)
  b += panel(1, 'DELEGATION', 'mandates to independent sub-agents')
  b += node('agent', x + 150, y + 56, 130, 38, 'orchestrator')
  ;[0, 1, 2].forEach(i => { const cx = x + 20 + i * 134
    b += node('task', cx, y + 112, 112, 26, `mandate ${i + 1}`)
    b += node('agent', cx, y + 150, 112, 38, 'sub-agent')
    b += line('direct', `M${x + 215} ${y + 94} L${cx + 56} ${y + 111}`) + line('direct', `M${cx + 56} ${y + 138} V${y + 149}`)
    b += line('direct', `M${cx + 56} ${y + 188} L${x + 215} ${y + 216}`) })
  b += line('indirect', `M${x + 132} ${y + 125} H${x + 152}`)
  b += node('det', x + 120, y + 216, 190, 30, 'results gathered, integrated')
  b += notes(x + 12, y + 268, ['Independence is organisational, not a security isolation.', 'The orchestrator may do the task itself; at most four sub-agents.', 'Dashed = optional dependency between tasks.']) }
// TEAM
{ const [x, y] = panelXY(2)
  b += panel(2, 'TEAM', 'posts, hierarchy and exchanges')
  b += node('agent', x + 150, y + 56, 130, 38, 'orchestrator', 'assigns, arbitrates')
  ;[0, 1, 2].forEach(i => { const cx = x + 20 + i * 134
    b += node('agent', cx, y + 140, 112, 38, 'member', `post ${i + 1}`)
    b += line('both', `M${x + 215} ${y + 94} L${cx + 56} ${y + 139}`) })
  b += line('both', `M${x + 132} ${y + 159} H${x + 154}`) + line('both', `M${x + 266} ${y + 159} H${x + 288}`)
  b += node('store', x + 130, y + 205, 170, 40, 'shared state', 'tickets, threads, wiki')
  b += line('indirect', `M${x + 215} ${y + 179} V${y + 203}`)
  b += notes(x + 12, y + 258, ['Messages go both ways, within the limits of threads.', 'Verification is asked of a member or run as a deterministic check.']) }
// HIVE
{ const [x, y] = panelXY(3)
  b += panel(3, 'HIVE', 'no queen; indirect coordination')
  b += node('store', x + 135, y + 118, 160, 66, 'shared state', 'signals, needs, traces')
  ;[[x + 20, y + 56, x + 150, y + 122], [x + 300, y + 56, x + 280, y + 122], [x + 20, y + 206, x + 150, y + 180], [x + 300, y + 206, x + 280, y + 180]].forEach(([ax, ay, sx, sy]) => {
    b += node('agent', ax, ay, 110, 38, 'agent')
    const top = ay < y + 150
    b += pair(ax + (ax < x + 200 ? 80 : 30), top ? ay + 38 : ay, sx, sy) })
  b += text(x + 215, y + 76, 'perceive → act → modify', 's')
  b += notes(x + 12, y + 252, ['Each agent perceives the state, then its action changes it.', 'Signals orient; they are not messages, proofs or locks.', 'Other mechanisms may exist.']) }

// engine band
const ey = 60 + 2 * (PH + GAP)
b += `<rect class="det" x="12" y="${ey}" width="${W - 24}" height="62" rx="2"/>` + text(W / 2, ey + 22, 'deterministic engine, common to all four') + text(W / 2, ey + 40, 'admissibility rules · resource regulation (budget, concurrency) · deterministic mechanisms · proofs · journal', 's') + text(W / 2, ey + 55, 'in HIVE it also sizes the population; agents choose their action within the frame it sets', 's')
// legend
const ly = ey + 80
b += `<g transform="translate(12 ${ly})">${shape.agent(0, 0, 26, 14)}${text(32, 11, 'agent', 's', 'start')}${shape.det(90, 0, 26, 14)}${text(122, 11, 'deterministic component', 's', 'start')}${shape.cog(270, 0, 26, 14)}${text(302, 11, 'cognitive operation', 's', 'start')}${shape.task(430, 0, 22, 14)}${text(458, 11, 'task / mandate', 's', 'start')}${shape.store(560, 0, 26, 16)}${text(592, 11, 'shared state', 's', 'start')}${shape.user(690, 0, 30, 14)}${text(726, 11, 'user', 's', 'start')}
<path class="direct" d="M12 36 H52"/>${text(60, 40, 'direct', 's', 'start')}<path class="both" d="M120 36 H160"/>${text(168, 40, 'both ways', 's', 'start')}<path class="indirect" d="M250 36 H290"/>${text(298, 40, 'indirect or optional', 's', 'start')}</g>`
b += text(12, ly + 68, 'Conceptual schema as implemented; agent counts are illustrative. Not a performance ranking.', 's', 'start')
b += text(12, ly + 83, 'A model is not drawn here: see agent-model-provider.svg. Source: scripts/docs/schemas.mjs', 's', 'start')
writeFileSync(join(out, 'organisations.svg'), svg(W, ly + 96, 'The four organisations of MYRMIND', 'Four panels under a common user entry and above a common deterministic engine. SOLO: one agent, with optional deterministic checks and an optional cognitive review, no sub-agent. DELEGATION: an orchestrator gives mandates to independent sub-agents and integrates their results; it may do the task itself. TEAM: an orchestrator assigns posts to members who exchange messages in both directions and share a state of tickets, threads and wiki. HIVE: no queen; each agent perceives a shared state of signals, chooses and acts, and its action modifies the state. The engine regulates all four and in HIVE sizes the population.', b))

// ---------------- agent, model, provider ----------------
{ const W2 = 900
  let c = ''
  c += shape.agent(20, 40, 230, 120) + text(135, 70, 'agent') + text(135, 100, 'identity · profile · role', 's') + text(135, 117, 'mandate · state · sessions', 's') + text(135, 134, 'responsibilities', 's')
  c += node('cog', 300, 60, 140, 80, 'activation', 'a cognitive operation')
  c += node('model', 490, 40, 180, 50, 'cognitive resource')
  c += node('model', 490, 110, 180, 50, 'model')
  c += node('store', 720, 40, 150, 60, 'access method', 'subscription client or API')
  c += node('store', 720, 120, 150, 40, 'provider')
  c += line('direct', 'M250 100 H298') + line('direct', 'M440 90 L488 70') + line('direct', 'M580 90 V108') + line('direct', 'M670 65 H718') + line('direct', 'M795 100 V118')
  c += node('det', 300, 210, 570, 56, 'deterministic engine', 'reserves budget before the call · settles after it · records proofs and journal · applies admissibility rules')
  c += line('direct', 'M370 140 V208')
  c += `<g transform="translate(20 280)">${shape.agent(0, 0, 26, 14)}${text(32, 11, 'agent', 's', 'start')}${shape.cog(90, 0, 26, 14)}${text(122, 11, 'cognitive operation', 's', 'start')}${shape.model(250, 0, 26, 14)}${text(282, 11, 'cognitive resource / model', 's', 'start')}${shape.store(450, 0, 26, 16)}${text(482, 11, 'access method / provider', 's', 'start')}${shape.det(650, 0, 26, 14)}${text(682, 11, 'deterministic', 's', 'start')}</g>`
  c += text(20, 316, 'An agent is not a model: it mobilises a cognitive resource (a model reached through an access method) when an activation is started.', 's', 'start')
  c += text(20, 332, 'Deterministic operations (checks, scripts, rules) need no model. Conceptual schema; source: scripts/docs/schemas.mjs', 's', 'start')
  writeFileSync(join(out, 'agent-model-provider.svg'), svg(W2, 348, 'Agent, model and provider', 'An agent has an identity, profile, role, mandate, state, sessions and responsibilities. An activation is a cognitive operation that mobilises a cognitive resource: a model reached through an access method offered by a provider. The deterministic engine reserves budget before the call and settles afterwards.', c)) }
