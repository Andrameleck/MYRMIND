// Generates the conceptual schemas of docs/idees/d1/schemas/ from this one file (deterministic, no dependency).
// Usage: node scripts/docs/schemas.mjs [outDir]   — writes organisations.svg and legend.svg
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const out = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'idees', 'd1', 'schemas')
mkdirSync(out, { recursive: true })

const STYLE = `<style>
  .bg{fill:#fff}.panel{fill:none;stroke:#8a94a0;stroke-width:1}.t{font:13px sans-serif;fill:#1b2430}.h{font:bold 15px sans-serif;fill:#1b2430}.s{font:11px sans-serif;fill:#45515f}
  .model{fill:#dbe9fb;stroke:#2f6fb5;stroke-width:1.5}.prog{fill:#dff1e2;stroke:#2e7d45;stroke-width:1.5}.user{fill:#fde7cf;stroke:#c26a12;stroke-width:1.5}
  .store{fill:#eef0f3;stroke:#5a6572;stroke-width:1.5;stroke-dasharray:0}.engine{fill:#dff1e2;stroke:#2e7d45;stroke-width:1.5}
  .direct{stroke:#1b2430;stroke-width:1.6;fill:none;marker-end:url(#a)}.indirect{stroke:#1b2430;stroke-width:1.6;fill:none;stroke-dasharray:6 4;marker-end:url(#a)}
  .rule{stroke:#2e7d45;stroke-width:3;fill:none}
  @media (prefers-color-scheme:dark){.bg{fill:#12171d}.panel{stroke:#6b7683}.t,.h{fill:#e8edf2}.s{fill:#b4bfcb}.model{fill:#1f3d63;stroke:#7db2ee}.prog,.engine{fill:#1d4a2c;stroke:#6cc287}.user{fill:#5b3a14;stroke:#f0a85c}.store{fill:#2a313a;stroke:#9aa6b3}.direct,.indirect{stroke:#e8edf2}.rule{stroke:#6cc287}}
</style>
<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="context-stroke"/></marker></defs>`

const svg = (w, h, title, desc, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-labelledby="t d">
<title id="t">${title}</title><desc id="d">${desc}</desc>
${STYLE}
<rect class="bg" width="${w}" height="${h}"/>
${body}
</svg>
`
const box = (cls, x, y, w, h, label, sub = '') => `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${cls === 'model' ? 10 : 3}"/><text class="t" x="${x + w / 2}" y="${y + h / 2 + (sub ? -2 : 4)}" text-anchor="middle">${label}</text>${sub ? `<text class="s" x="${x + w / 2}" y="${y + h / 2 + 13}" text-anchor="middle">${sub}</text>` : ''}`
const line = (cls, d) => `<path class="${cls}" d="${d}"/>`
const head = (x, y, w, name, tag) => `<rect class="panel" x="${x}" y="${y}" width="${w}" height="330" rx="6"/><text class="h" x="${x + 12}" y="${y + 24}">${name}</text><text class="s" x="${x + 12}" y="${y + 41}">${tag}</text>`

// ---- organisations ----
const W = 4 * 250 + 5 * 12
let b = ''
const px = i => 12 + i * 262
// SOLO
{ const x = px(0)
  b += head(x, 12, 250, 'SOLO', 'one agent, checked')
  b += box('user', x + 85, 62, 80, 30, 'user')
  b += box('model', x + 70, 130, 110, 44, 'agent', 'works alone')
  b += box('prog', x + 70, 215, 110, 40, 'check', 'test or review')
  b += line('direct', `M${x + 125} 92 V128`) + line('direct', `M${x + 125} 174 V213`)
  b += `<text class="s" x="${x + 12}" y="${300}">no sub-agent is created</text>` }
// DELEGATION
{ const x = px(1)
  b += head(x, 12, 250, 'DELEGATION', 'mandates, independent sub-agents')
  b += box('model', x + 70, 62, 110, 40, 'orchestrator')
  ;[0, 1, 2].forEach(i => { const cx = x + 18 + i * 76
    b += box('model', cx, 160, 66, 40, 'sub-agent', `task ${i + 1}`)
    b += line('direct', `M${x + 125} 102 L${cx + 33} 158`) + line('direct', `M${cx + 33} 200 L${x + 125} 250`) })
  b += box('prog', x + 60, 250, 130, 30, 'results gathered')
  b += `<text class="s" x="${x + 12}" y="${305}">sub-agents do not talk to each other</text>` }
// TEAM
{ const x = px(2)
  b += head(x, 12, 250, 'TEAM', 'posts, hierarchy and exchanges')
  b += box('model', x + 70, 62, 110, 40, 'orchestrator', 'assigns posts')
  ;[0, 1, 2].forEach(i => { const cx = x + 18 + i * 76
    b += box('model', cx, 170, 66, 40, 'member', `post ${i + 1}`)
    b += line('direct', `M${x + 125} 102 L${cx + 33} 168`) })
  b += line('direct', `M${x + 84} 190 H${x + 94}`) + line('direct', `M${x + 160} 190 H${x + 170}`)
  b += box('prog', x + 60, 250, 130, 30, 'tickets, messages')
  b += `<text class="s" x="${x + 12}" y="${305}">typed messages, limited threads</text>` }
// HIVE
{ const x = px(3)
  b += head(x, 12, 250, 'HIVE', 'no queen, indirect coordination')
  b += box('store', x + 65, 130, 120, 50, 'shared state', 'signals, traces')
  ;[[x + 20, 62], [x + 160, 62], [x + 20, 215], [x + 160, 215]].forEach(([ax, ay]) => {
    b += box('model', ax, ay, 70, 36, 'agent')
    const toY = ay < 130 ? ay + 36 : ay
    const cx = ax + 35
    b += line('indirect', `M${cx} ${toY} L${ax < x + 100 ? x + 100 : x + 150} ${ay < 130 ? 130 : 180}`) })
  b += `<text class="s" x="${x + 12}" y="${305}">each agent picks its own action</text>` }
// engine bar
b += `<rect class="engine" x="12" y="355" width="${W - 24}" height="46" rx="4"/><text class="t" x="${W / 2}" y="375" text-anchor="middle">deterministic engine, the same under all four: budget · proofs · journal · admissibility rules</text><text class="s" x="${W / 2}" y="391" text-anchor="middle">it regulates and records; it does not decide what an agent does in HIVE</text>`
// legend
b += `<g transform="translate(12 418)"><rect class="model" x="0" y="0" width="22" height="14" rx="5"/><text class="s" x="28" y="11">model (consumes tokens)</text>
<rect class="prog" x="190" y="0" width="22" height="14" rx="2"/><text class="s" x="218" y="11">program or file</text>
<rect class="user" x="320" y="0" width="22" height="14" rx="2"/><text class="s" x="348" y="11">user</text>
<rect class="store" x="410" y="0" width="22" height="14" rx="2"/><text class="s" x="438" y="11">shared state</text>
<path class="direct" d="M540 7 H580"/><text class="s" x="588" y="11">direct message or hand-off</text>
<path class="indirect" d="M770 7 H810"/><text class="s" x="818" y="11">indirect, through shared state</text></g>
<text class="s" x="12" y="452">Conceptual schema of the organisations as implemented. Not a performance ranking: no organisation is “higher” than another. Source: scripts/docs/schemas.mjs</text>`
writeFileSync(join(out, 'organisations.svg'), svg(W, 466, 'The four organisations of MYRMIND', 'Four panels. SOLO: one agent, then a check. DELEGATION: an orchestrator gives independent tasks to sub-agents that do not talk to each other, then results are gathered. TEAM: an orchestrator assigns posts to members who exchange typed messages. HIVE: agents choose their own action and coordinate only through a shared state; there is no queen. Below, one deterministic engine regulates and records all four.', b))
