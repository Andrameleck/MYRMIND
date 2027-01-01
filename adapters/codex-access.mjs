// Provisional (#61): a Codex subscription runs in Managed only, because its login file sits in the same sandbox as the
// tools the client runs in Hybrid and Native. Not the target: the three levels come back once the login is out of reach of
// the tools. Settings, permission level and sessions are left as they are.
export const CODEX_TOOLS_OFFERED = false
export const CODEX_TOOLS_CLOSED = 'Codex runs in Managed only in this version of MYRMIND: Hybrid and Native are suspended until its login is kept out of reach of its tools. Your settings and sessions are kept.'

/** The last gate, at the client itself: no call with tools, however it was asked. @param {string} modality */
export function assertCodexModality(modality) {
  if (!CODEX_TOOLS_OFFERED && modality !== 'managed') throw new Error(CODEX_TOOLS_CLOSED)
}
