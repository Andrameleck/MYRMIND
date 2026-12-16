// Posts are built when a need appears (TEAM p.5-8): competences that partly overlap, and criteria weighted differently.
export const CRITERIA = ['exactness', 'performance', 'maintainability', 'robustness', 'delay', 'reproducibility']
const weights = values => Object.fromEntries(CRITERIA.map((c, i) => [c, values[i]]))
export const PRIORITIES = {
  scientist: weights([0.35, 0.10, 0.15, 0.20, 0.05, 0.15]),
  developer: weights([0.20, 0.15, 0.35, 0.15, 0.10, 0.05]),
  optimiser: weights([0.15, 0.45, 0.15, 0.10, 0.10, 0.05]),
  quality: weights([0.30, 0.10, 0.15, 0.30, 0.05, 0.10]),
}
export const PROJECT_WEIGHTS = weights([0.30, 0.15, 0.20, 0.20, 0.05, 0.10])

export const appraise = (option, priorities) => CRITERIA.reduce((s, c) => s + (priorities[c] ?? 0) * (option[c] ?? 0), 0)
/** The option a set of weights prefers, among the admissible ones. */
export const preferred = (options, priorities) => Object.keys(options).sort((a, b) => appraise(options[b], priorities) - appraise(options[a], priorities) || (a < b ? -1 : 1))[0]

const ADJACENT = { hydrology: 'numerics', numerics: 'rcpp', rcpp: 'quality', quality: 'hydrology', general: 'quality' }

/** `scope`: what the post may write, taken from the files the plan touches. */
export function post(needs, index, scope = ['src/']) {
  const [domain] = Object.keys(needs)
  const temperament = Object.keys(PRIORITIES)[index % 4]
  const competencies = { ...Object.fromEntries(Object.entries(needs).map(([d, r]) => [d, Math.min(1, Math.max(0.85, r))])) }
  competencies.general ??= 0.7
  competencies[ADJACENT[domain] ?? 'quality'] ??= 0.6 // partial overlap: enough to review and to stand in
  return {
    position: `${domain}_${temperament}`, temperament, requires: { ...needs }, competencies, priorities: PRIORITIES[temperament],
    mandate: { scope, rights: ['read_wiki', 'edit_scope', 'run_tests'], prohibitions: ['approve_own_critical_change'], version: 1 },
  }
}
