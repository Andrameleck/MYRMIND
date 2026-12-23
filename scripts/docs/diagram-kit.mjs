// Shared drawing helpers for the diagrams of docs/diagrams/current (deterministic, no dependency).
// The style has a light and a dark variant; every node carries text, so colour is never the only code.
export const STYLE = `<style>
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

export const esc = x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;')
const f = v => Math.round(v * 10) / 10
export const svg = (w, h, title, desc, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="t d">\n<title id="t">${esc(title)}</title><desc id="d">${esc(desc)}</desc>\n${STYLE}\n<rect class="bg" width="${w}" height="${h}"/>\n${body}\n</svg>\n`
export const text = (x, y, label, cls = 't', anchor = 'middle') => `<text class="${cls}" x="${f(x)}" y="${f(y)}" text-anchor="${anchor}">${esc(label)}</text>`

const wrap = (t, n) => { const out = []; let cur = ''; for (const wd of String(t).split(' ')) { if ((cur + ' ' + wd).trim().length > n) { out.push(cur); cur = wd } else cur = (cur + ' ' + wd).trim() } if (cur) out.push(cur); return out }
export { wrap }

/** nodes: {id, x, y, w, h, cls, lines}; edges: {from, to, label?, dashed?, side?}. Straight arrows between box borders. */
export function flow({ w, title, desc, nodes, edges, notes = [], legend = [] }) {
  nodes = nodes.map(n => ({ ...n, lines: n.lines.filter(Boolean) }))
  const N = Object.fromEntries(nodes.map(n => [n.id, n]))
  // the height follows the content: nodes, then the legend, then the notes (so that nothing overlaps)
  const h = Math.max(...nodes.map(n => n.y + n.h)) + 28 + legend.length * 18 + notes.length * 14 + 10
  const clip = (a, b) => { const cx = a.x + a.w / 2, cy = a.y + a.h / 2, tx = b.x + b.w / 2, ty = b.y + b.h / 2, dx = tx - cx, dy = ty - cy
    const k = Math.min(dx ? (a.w / 2) / Math.abs(dx) : Infinity, dy ? (a.h / 2) / Math.abs(dy) : Infinity); return [cx + dx * k, cy + dy * k] }
  let b = text(16, 24, title, 'h', 'start')
  for (const n of nodes) b += `<rect class="${n.cls ?? 'box'}" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="8"/>` +
    n.lines.map((l, i) => text(n.x + n.w / 2, n.y + n.h / 2 + 4 - (n.lines.length - 1) * 8 + i * 16, l, i === 0 && n.lines.length > 1 ? 'h' : 't')).join('')
  for (const e of edges) { const A = N[e.from], B = N[e.to]; const [x1, y1] = clip(A, B), [x2, y2] = clip(B, A)
    b += `<path class="${e.dashed ? 'darrow' : 'arrow'}" d="M${f(x1)} ${f(y1)} L${f(x2)} ${f(y2)}"/>`
    if (e.label) b += text((x1 + x2) / 2 + (e.dx ?? 0), (y1 + y2) / 2 - 5 + (e.dy ?? 0), e.label, 's') }
  let y = Math.max(...nodes.map(n => n.y + n.h)) + 34
  for (const [cls, label] of legend) { b += `<rect class="${cls}" x="16" y="${y - 10}" width="14" height="12" rx="3"/>` + text(38, y, label, 's', 'start'); y += 18 }
  notes.forEach((n, i) => { b += text(16, y + 4 + i * 14 + (legend.length ? 4 : 0), n, 's', 'start') })
  return svg(w, h, title, desc, b)
}
