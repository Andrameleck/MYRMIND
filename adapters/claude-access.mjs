// Claude through the user's own subscription, by the official Claude Code client only (#61). The user signs in through
// Claude Code's own flow; Claude Code alone reads, writes and renews its login. MYRMIND never opens that file: it asks the
// client how it is signed in (`claude auth status`, a documented command).
// The conditions of https://code.claude.com/docs/en/legal-and-compliance and what is still open: docs/configuration.md.

export const CLAUDE_NOTICE = 'You run the unmodified Claude Code and sign in through it with your own Claude account, under your agreement with Anthropic; MYRMIND never collects that sign-in. A claude.ai subscription is used as it is. Anything billed per use, or whose billing is unknown, runs only if you allow it below. Extra usage enabled on your Claude account can not be seen from here.'
export const CLAUDE_MANAGED_ONLY = 'A Claude subscription runs in Managed only: its client gets no tool, so nothing a model does can reach the login.'

export const assertClaudeModality = modality => { if (modality !== 'managed') throw new Error(CLAUDE_MANAGED_ONLY) }

/** How a call would be paid, from what `claude auth status` says and nothing else; null when not signed in. Only a claude.ai
 *  sign-in that names its plan is taken for a subscription; what can not be told is said unknown, never guessed.
 *  @param {any} status @returns {{mode: 'subscription' | 'billed' | 'unknown', text: string} | null} */
export function claudeAccess(status) {
  if (!status || typeof status !== 'object' || !status.loggedIn) return null
  const method = String(status.authMethod ?? '').slice(0, 30), provider = String(status.apiProvider ?? '').slice(0, 30)
  if (method === 'claude.ai' && provider === 'firstParty' && status.subscriptionType) return { mode: 'subscription', text: `claude.ai subscription (${String(status.subscriptionType).slice(0, 20)})` }
  if (method === 'third_party' || (provider && provider !== 'firstParty')) return { mode: 'billed', text: `third-party provider (${provider}), billed by it` }
  if (method === 'api_key' || method === 'api_key_helper') return { mode: 'billed', text: 'API key, billed per use' }
  return { mode: 'unknown', text: `sign-in “${method}”: how it is billed is not known` }
}

/** Why no call may be made with this sign-in, or null. Every way of signing in is accepted; one that is not a recognised
 *  subscription runs only when the person allowed billed use for this provider.
 *  @param {any} status @param {boolean} [allowBilled] */
export function claudeLoginProblem(status, allowBilled = false) {
  if (!status || typeof status !== 'object') return 'claude: Claude Code did not say how it is signed in'
  const access = claudeAccess(status)
  if (!access) return 'claude: not signed in. Use “Sign in” in the MYRMIND settings'
  if (access.mode !== 'subscription' && !allowBilled) return `claude: ${access.text}. Nothing was sent: tick “Allow billed use” for this provider in the MYRMIND settings to authorise it`
  return null
}
