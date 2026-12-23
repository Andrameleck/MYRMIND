// Online check of docs/science/references.bib against Crossref (DOI) and arXiv (eprint): does the identifier resolve to the recorded title?
// Usage: node scripts/docs/bibliography-verify.mjs [out.json]   — network required, not part of the CI. Sends only public identifiers.
// A match says the reference exists as described; it does NOT say a source supports any claim.
import { readFileSync, writeFileSync } from 'node:fs'

const norm = s => String(s ?? '').toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const bib = readFileSync(new URL('../../docs/science/references.bib', import.meta.url), 'utf8')
const entries = [...bib.matchAll(/^@(\w+)\{([^,\s]+),([\s\S]*?)\n\}/gm)].map(m => {
  const f = Object.fromEntries([...m[3].matchAll(/^\s*(\w+)\s*=\s*\{([\s\S]*?)\},?\s*$/gm)].map(x => [x[1], x[2]]))
  return { key: m[2], doi: f.doi, eprint: f.eprint, title: f.title?.replace(/^\{|\}$/g, '') }
}).filter(e => e.doi || e.eprint)
const headers = { 'user-agent': 'bibliography-check/1.0' }
const out = []
for (const e of entries) {
  let found = null
  try {
    if (e.doi) { const r = await fetch(`https://api.crossref.org/works/${encodeURIComponent(e.doi)}`, { headers }); if (r.ok) found = ((await r.json()).message.title ?? [])[0] }
    else { const t = await (await fetch(`https://export.arxiv.org/api/query?id_list=${e.eprint}`, { headers })).text(); found = ((t.split('<entry>')[1] ?? '').match(/<title>([\s\S]*?)<\/title>/) ?? [])[1]?.replace(/\s+/g, ' ') }
  } catch { /* reported as not found */ }
  const a = norm(found), b = norm(e.title)
  out.push({ key: e.key, id: e.doi ?? e.eprint, recorded: e.title, found, match: !found ? 'not found' : a === b ? 'exact' : a.includes(b) || b.includes(a) ? 'partial' : 'MISMATCH' })
  await new Promise(r => setTimeout(r, 400))
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out, null, 1))
for (const o of out.filter(o => o.match !== 'exact')) console.log(o.match, o.key, '|', o.found)
console.log(`${out.length} checked, ${out.filter(o => o.match === 'exact').length} exact`)
