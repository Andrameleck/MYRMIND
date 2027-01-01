// What MYRMIND may do on the person's behalf (#149), whatever the provider or the organisation. The model asks; the engine
// decides here, at the moment it acts. A mission has a ceiling; an agent's task (its write set) can only narrow it.

/** From the narrowest to the widest. */
export const PROFILES = /** @type {const} */ (['plan', 'confirm', 'autonomous'])
/** @typedef {typeof PROFILES[number]} Profile */

/** The narrowest of the profiles given; an unknown value counts as the narrowest. @param {...(string | null | undefined)} given @returns {Profile} */
export function narrowest(...given) {
  const ranks = given.filter(v => v !== undefined && v !== null).map(v => Math.max(0, PROFILES.indexOf(/** @type {Profile} */ (v))))
  return PROFILES[ranks.length ? Math.min(...ranks) : 0]
}

// Files that run by themselves later, outside MYRMIND's sandbox: never changed without the person's agreement.
const SENSITIVE = /(^|\/)(\.github|\.vscode|\.husky|\.devcontainer)\/|(^|\/)\.envrc$/

/**
 * @param {Profile} profile @param {{kind: 'write', files: string[]} | {kind: 'command', command: string}} action
 * @returns {{verdict: 'allow' | 'ask' | 'deny', why: string}}
 */
export function judge(profile, action) {
  if (profile === 'plan') return { verdict: 'deny', why: 'the Plan profile changes no file and runs no command' }
  if (profile === 'confirm') return { verdict: 'ask', why: 'the profile asks before every change and command' }
  if (profile !== 'autonomous') return { verdict: 'deny', why: 'unknown permission profile' }
  if (action.kind === 'write' && action.files.some(f => SENSITIVE.test(f))) return { verdict: 'ask', why: 'a file that runs by itself is changed' }
  return { verdict: 'allow', why: '' }
}
