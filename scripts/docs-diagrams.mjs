// Draws docs/diagrams/*.txt as SVG, character by character so that everything stays aligned.
// "[ x ]" is a model, "( x )" a program or a file (spaces inside the brackets), YOU is the human.
//   node scripts/docs-diagrams.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const dir = fileURLToPath(new URL('../docs/diagrams/', import.meta.url))
const W = 8.4, H = 18, PAD = 16
const C = { bg: '#0f1419', line: '#6b7a8c', text: '#c9d1d9', agent: ['#132f4c', '#4ea1ff'], program: ['#0f2e2b', '#2dd4bf'], you: ['#3a2a0a', '#f5a524'], arrow: '#9fb0c3' }
// Which sides of the cell a box-drawing character reaches: left, right, up, down.
const JOINS = { '─': 'lr', '│': 'ud', '┌': 'rd', '┐': 'ld', '└': 'ru', '┘': 'lu', '├': 'udr', '┤': 'udl', '┬': 'lrd', '┴': 'lru', '┼': 'lrud' }
const HEADS = { '▼': 'd', '▲': 'u', '►': 'r', '◄': 'l' }
const xml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function draw(source) {
  const rows = source.replace(/\n+$/, '').split('\n').map(r => [...r])
  const cols = Math.max(...rows.map(r => r.length))
  const boxes = [], lines = [], texts = []
  rows.forEach((row, y) => {
    const line = row.join('')
    const tag = Array(row.length).fill(null)
    for (const [re, kind] of [[/\[ [^\][]*? \]/g, 'agent'], [/\( [^()]*?(?:\([^()]*\)[^()]*?)* \)/g, 'program'], [/\bYOU\b/g, 'you']]) {
      for (const m of line.matchAll(re)) {
        const from = [...line.slice(0, m.index)].length, size = [...m[0]].length
        boxes.push({ x: from, y, size, kind })
        for (let i = from; i < from + size; i++) tag[i] = kind
        if (kind !== 'you') { row[from] = ' '; row[from + size - 1] = ' ' }
      }
    }
    let run = null
    const flush = () => { if (run) texts.push(run); run = null }
    row.forEach((c, x) => {
      const cx = PAD + x * W + W / 2, cy = PAD + y * H + H / 2
      if (JOINS[c]) {
        flush()
        const ends = { l: [cx - W / 2, cy], r: [cx + W / 2, cy], u: [cx, cy - H / 2], d: [cx, cy + H / 2] }
        for (const side of JOINS[c]) lines.push(`M${cx} ${cy}L${ends[side].join(' ')}`)
      } else if (HEADS[c]) {
        flush()
        const p = { d: [[-4, -5], [4, -5], [0, 5]], u: [[-4, 5], [4, 5], [0, -5]], r: [[-4, -4], [-4, 4], [5, 0]], l: [[4, -4], [4, 4], [-5, 0]] }[HEADS[c]]
        if ('ud'.includes(HEADS[c])) lines.push(`M${cx} ${cy - H / 2}L${cx} ${cy + H / 2}`)
        else lines.push(`M${cx - W / 2} ${cy}L${cx + W / 2} ${cy}`)
        texts.push({ head: p.map(([dx, dy]) => `${cx + dx},${cy + dy}`).join(' ') })
      } else if (c === ' ') {
        flush()
      } else {
        if (!run || run.kind !== tag[x]) { flush(); run = { x, y, kind: tag[x], text: '' } }
        run.text += c
      }
    })
    flush()
  })
  const width = Math.ceil(PAD * 2 + cols * W), height = PAD * 2 + rows.length * H
  return [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,'DejaVu Sans Mono',monospace" font-size="13">`,
    `<rect width="100%" height="100%" fill="${C.bg}"/>`,
    `<path d="${lines.join('')}" stroke="${C.line}" stroke-width="1.4" fill="none"/>`,
    ...boxes.map(b => `<rect x="${PAD + b.x * W + (b.kind === 'you' ? -W / 2 : 1)}" y="${PAD + b.y * H + 0.5}" width="${b.size * W + (b.kind === 'you' ? W : -2)}" height="${H - 1}" fill="${C[b.kind][0]}" stroke="${C[b.kind][1]}"/>`),
    ...texts.map(t => t.head ? `<polygon points="${t.head}" fill="${C.arrow}"/>`
      // Words keep their exact width whatever the font of the reader.
      : `<text x="${PAD + t.x * W}" y="${PAD + t.y * H + 13}" textLength="${([...t.text].length * W).toFixed(1)}" lengthAdjust="spacingAndGlyphs" fill="${t.kind ? C[t.kind][1] : C.text}"${t.kind ? ' font-weight="600"' : ''}>${xml(t.text)}</text>`),
    '</svg>', ''].join('\n')
}

for (const file of readdirSync(dir).filter(f => f.endsWith('.txt'))) writeFileSync(dir + file.replace(/txt$/, 'svg'), draw(readFileSync(dir + file, 'utf8')))
