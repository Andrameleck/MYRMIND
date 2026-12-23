// Deterministic contrast check (WCAG 2.x relative luminance) of the colours of the diagrams: every text class on the background and on each filled node, in the light and in the dark scheme,
// and the line colours on the background. Reads the style of scripts/docs/diagram-kit.mjs. Exit 1 when a text pair is below 4.5:1 or a line below 3:1.
// It checks the palette, not each drawing: it does not detect overlapping or clipped text.
import { STYLE } from './diagram-kit.mjs'
const parse = css => { const m = {}; for (const [, sel, body] of css.matchAll(/([.\w,]+)\{([^}]*)\}/g)) for (const s of sel.split(',')) for (const [, k, v] of body.matchAll(/([\w-]+):(#[0-9a-fA-F]{3,6})\b/g)) (m[s.replace('.', '')] ??= {})[k] = v.length === 4 ? '#' + [...v.slice(1)].map(c => c + c).join('') : v; return m }
const [light, dark] = [STYLE.split('@media')[0], STYLE.split('@media')[1] ?? '']
const L = parse(light), D = { ...L }; for (const [k, v] of Object.entries(parse(dark))) D[k] = { ...(L[k] ?? {}), ...v }
const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] }
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
let bad = 0; const rows = []
for (const [scheme, P] of [['light', L], ['dark', D]]) {
  const bg = P.bg.fill
  for (const t of ['t', 'h', 's']) for (const surface of ['bg', 'box', 'det', 'store', 'ext', 'mod']) {
    const r = ratio(P[t].fill, P[surface].fill); const ok = r >= 4.5; if (!ok) bad++; rows.push(`${scheme} text .${t} on .${surface}: ${r.toFixed(2)}:1 ${ok ? 'ok' : 'BELOW 4.5'}`)
  }
  for (const l of ['l0', 'l1', 'l2', 'l3', 'arrow', 'axis']) { const r = ratio(P[l].stroke, bg); const ok = r >= 3; if (!ok) bad++; rows.push(`${scheme} line .${l} on background: ${r.toFixed(2)}:1 ${ok ? 'ok' : 'BELOW 3'}`) }
  for (const k of ['box', 'det', 'store', 'ext', 'mod']) { const r = ratio(P[k].stroke, bg); const ok = r >= 3; if (!ok) bad++; rows.push(`${scheme} node border .${k} on background: ${r.toFixed(2)}:1 ${ok ? 'ok' : 'BELOW 3'}`) }
}
console.log(rows.join('\n')); console.log(bad ? `${bad} pair(s) below threshold` : 'all pairs pass'); process.exit(bad ? 1 : 0)
