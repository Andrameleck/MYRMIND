// A subscription or an API that has used up its quota, and who takes over.

const LIMIT = /(hit your (?:[a-z0-9-]+ )?limit|usage limit|limit reached|out of (?:extra )?usage|rate.?limit|quota (?:exceeded|exhausted)|insufficient_quota|too many requests|\b429\b)/i
export const isLimit = text => LIMIT.test(String(text ?? ''))

// The quota error carried by one line of an agent's output, if any. Only error events count: what an agent
// reads or writes may well speak of limits.
export function limitError(line) {
  let e
  try { e = JSON.parse(line) } catch { return '' }
  const message = e?.type === 'result' && e.is_error ? e.result
    : e?.type === 'assistant' && e.error ? `${e.error} ${(e.message?.content ?? []).map(b => b.text ?? '').join(' ')}`
    : e?.type === 'error' || e?.type === 'turn.failed' ? e.error?.message ?? e.message
    : e?.method === 'error' ? e.params?.error?.message
    : e?.method === 'turn/completed' && e.params?.turn?.status === 'failed' ? e.params.turn.error?.message
    : ''
  return isLimit(message) ? String(message).replace(/\s+/g, ' ').trim().slice(0, 200) : ''
}

// Who can stand in for an agent: another provider, the closest level first, a paid API only after
// subscriptions and free models of the same level.
export function replacements(workers, id, out, tierOf) {
  const gone = workers.find(a => a.id === id)
  if (!gone) return []
  const paid = a => a.type === 'openai' && a.cost !== 'free' ? 1 : 0
  const far = a => Math.abs(tierOf(a) - tierOf(gone))
  return workers.filter(a => a.provider !== gone.provider && !out.has(a.provider))
    .sort((x, y) => far(x) - far(y) || paid(x) - paid(y))
}
