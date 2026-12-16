// A seeded mission: a graph of tasks with difficulties, file sets and criteria.
import { draw } from '../core/util.mjs'

export function scenario({ seed, tasks = 8, criticalShare = 0.25, peerShare = 0, dependencyShare = 0.4 }) {
  return Array.from({ length: tasks }, (_, i) => {
    const u = salt => draw('scenario', seed, i, salt)
    const deps = i && u('dep') < dependencyShare ? [`t${1 + Math.floor(u('which') * i)}`] : []
    return {
      task: `t${i + 1}`, deps, criteria: [`c${i + 1}`], writeSet: [`src/m${i + 1}/`], readSet: [],
      difficulty: Math.round((0.5 + 2 * u('difficulty')) * 100) / 100, domain: 'general',
      critical: u('critical') < criticalShare, peerReview: u('peer') < peerShare,
    }
  })
}
