// Seeded problems of different shapes. What the agents can not know (hidden tasks, wrong notes) is in `hidden`.
// Every mode gets the same tasks, criteria, difficulties and luck.
import { draw } from '../core/util.mjs'

export const SHAPES = ['mixed', 'sequential', 'parallel', 'interdisciplinary', 'uncertain', 'repetitive', 'evolving']
const DOMAINS = ['hydrology', 'numerics', 'rcpp', 'quality']

export function scenario({ seed, shape = 'mixed', tasks = 8, criticalShare = 0.25, peerShare = 0, dependencyShare = 0.4 }) {
  if (!SHAPES.includes(shape)) throw new Error(`unknown shape: ${shape}`)
  const methods = {}
  /** @type {any[]} */
  const list = Array.from({ length: tasks }, (_, i) => {
    const u = salt => draw('scenario', seed, i, salt)
    const deps = shape === 'sequential' ? (i ? [`t${i}`] : []) : shape === 'parallel' ? []
      : i && u('dep') < dependencyShare ? [`t${1 + Math.floor(u('which') * i)}`] : []
    const domain = shape === 'interdisciplinary' ? DOMAINS[i % DOMAINS.length] : 'general'
    const family = shape === 'repetitive' || shape === 'evolving' ? `kernel${i % 2}` : null
    if (family) methods[`t${i + 1}`] = { kind: 'method', text: `method for ${family} solver step, found on task ${i + 1}`, conditions: { family } }
    return {
      task: `t${i + 1}`, title: family ? `${family} solver step ${i + 1}` : `${domain} work item ${i + 1}`,
      deps, criteria: [`c${i + 1}`], writeSet: [`src/m${i + 1}/`], readSet: [],
      difficulty: Math.round((0.5 + 2 * u('difficulty')) * 100) / 100, domain,
      critical: u('critical') < criticalShare, peerReview: u('peer') < peerShare,
      ...(shape === 'interdisciplinary' && i % 3 === 0 ? { tradeoff: options(seed, i) } : {}),
    }
  })
  const hidden = { discoveries: {}, methods, wrong: /** @type {string[]} */ ([]) }
  /** @type {any[]} */
  let visible = list
  if (shape === 'uncertain' || shape === 'evolving') {
    // Only the first task is known: the rest appears when an exploration, then its results, reveal it.
    const [first, ...rest] = list
    visible = [{ ...first, deps: [], need: 'explore' }]
    const half = Math.ceil(rest.length / 2)
    hidden.discoveries[first.task] = rest.slice(0, half).map(t => ({ ...t, deps: [] }))
    if (rest.length > half) hidden.discoveries[rest[0].task] = rest.slice(half).map(t => ({ ...t, deps: [] }))
  }
  return { tasks: visible, criteria: list.map(t => ({ id: t.criteria[0] })), all: list, hidden }
}

/** Two defensible options scored on the criteria of the posts; neither dominates. */
function options(seed, i) {
  const q = (name, k) => Math.round(draw('option', seed, i, name, k) * 100) / 100
  const scores = name => Object.fromEntries(['exactness', 'performance', 'maintainability', 'robustness', 'delay', 'reproducibility'].map(k => [k, q(name, k)]))
  return { question: `design of work item ${i + 1}`, options: { modular: scores('modular'), monolithic: scores('monolithic') } }
}
