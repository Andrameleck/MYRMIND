// Behavioural profiles (HIVE p.12): a caste is a set of thresholds and weights, never an assigned job. Initial values,
// not calibrated. Adaptation of the thresholds is off in this version.

export const CLASSES = ['explore', 'build', 'verify', 'wiki', 'help']
export const CHANNELS = ['urgency', 'opportunity', 'exploration', 'uncertainty', 'error', 'activity', 'validation', 'failure', 'maintenance']

const thresholds = (explore, build, verify, wiki, help) => ({ explore, build, verify, wiki, help })
export const WEIGHTS = { urgency: 0.4, opportunity: 0.6, exploration: 0.3, uncertainty: 0.4, error: 0.7, activity: -0.9, validation: -0.5, failure: -0.3, maintenance: 0.3 }

export const CATALOGUE = {
  generalist: thresholds(0.5, 0.5, 0.5, 0.5, 0.5),
  explorer: thresholds(0.2, 0.65, 0.6, 0.5, 0.45),
  builder: thresholds(0.65, 0.2, 0.5, 0.75, 0.55),
  verifier: thresholds(0.65, 0.55, 0.2, 0.55, 0.5),
  archivist: thresholds(0.55, 0.7, 0.45, 0.2, 0.5),
}

export const profile = (name, seed) => ({ version: 1, baseline: name, seed, thresholds: CATALOGUE[name], weights: WEIGHTS, temperature: 0.3 })

/** The catalogue profile most sensitive to a class of need; the generalist when several are. */
export const mostReceptive = need => Object.keys(CATALOGUE).reduce((best, name) => CATALOGUE[name][need] < CATALOGUE[best][need] ? name : best, 'generalist')
