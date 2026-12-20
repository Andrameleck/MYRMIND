// Structured text search plus one step along the relations. No embedding, no model: every score can be explained.
import { visible } from './knowledge.mjs'

const STOP = new Set('the a an of to in on and or is are be for with by at it this that les des une dans pour sur est sont aux avec par'.split(' '))
export const words = value => (String(value).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(w => w.length > 1 && !STOP.has(w))

export const VALIDITY = { validated: 1, supported: 0.7, disputed: 0.4, candidate: 0.2, stale: 0, rejected: 0, superseded: 0 }
export const WEIGHTS = { relevance: 1, validity: 0.5, freshness: 0.1, distance: 0.3 }
const DEAD = ['rejected', 'stale', 'superseded']

/**
 * history: show rejected, stale and superseded. candidates: show unsupported ones from other missions or agents.
 * @param {any} db @param {any} state @param {string} agent
 * @param {{query: string, paths?: string[], history?: boolean, candidates?: boolean, limit?: number}} options
 */
export function search(db, state, agent, { query, paths = [], history = false, candidates = false, limit = 20 }) {
  const pool = visible(db, state, agent).filter(c => history || !DEAD.includes(c.status))
    .filter(c => candidates || c.status !== 'candidate' || c.mission === state.mission)
  const docs = pool.map(c => ({ claim: c, words: words(`${c.text} ${c.files.map(f => f.path).join(' ')}`) }))
  const wanted = [...new Set(words(`${query} ${paths.join(' ')}`))]
  const frequency = new Map(wanted.map(w => [w, docs.filter(d => d.words.includes(w)).length]))
  const idf = w => Math.log(1 + (docs.length - frequency.get(w) + 0.5) / (frequency.get(w) + 0.5))
  const length = docs.reduce((n, d) => n + d.words.length, 0) / (docs.length || 1)
  const relevance = d => wanted.reduce((sum, w) => {
    const tf = d.words.filter(x => x === w).length
    return sum + (tf ? idf(w) * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * d.words.length / (length || 1))) : 0)
  }, 0)
  const raw = new Map(docs.map(d => [d.claim.id, relevance(d)]))
  const top = Math.max(0, ...raw.values()) || 1
  const neighbours = db.prepare('SELECT source, target FROM links').all()
  // freshness reads the logical position of a claim: events that only describe do not make an older claim look older
  const at = (n) => n
  const latest = Math.max(1, ...pool.map(c => at(c.seq ?? 0)))
  return pool.map(claim => {
    const direct = raw.get(claim.id) / top
    // One step along a relation brings in what words alone would miss.
    const near = Math.max(0, ...neighbours.filter(l => l.source === claim.id || l.target === claim.id)
      .map(l => (raw.get(String(l.source === claim.id ? l.target : l.source)) ?? 0) / top))
    const distance = direct >= near ? 0 : 1
    const parts = { relevance: Math.max(direct, near), validity: VALIDITY[claim.status], freshness: at(claim.seq ?? 0) / latest, distance }
    const score = WEIGHTS.relevance * parts.relevance + WEIGHTS.validity * parts.validity + WEIGHTS.freshness * parts.freshness - WEIGHTS.distance * distance
    return { claim, score, parts }
  }).filter(r => r.parts.relevance > 0).sort((a, b) => b.score - a.score || (a.claim.id < b.claim.id ? -1 : 1)).slice(0, limit)
}
