// Any server that speaks the chat completions interface: a local model, a free tier, a paid API. No tool is offered:
// the model returns text, MYRMIND acts. The key is read from the environment and never written anywhere.
import { registerSecret } from '../../core/secrets.mjs'

/** The four ways to talk to an API. Each one turns the same request (a prompt asking for one JSON object) into the call of its
 *  protocol and its answer into text and measured usage; the rest of MYRMIND does not know which one was used.
 *  @typedef {{path: (base: string, model: string) => string, headers: (key: string) => Record<string, string>, body: (model: string, text: string, effort?: string) => unknown,
 *    read: (data: any) => {text: string, input?: number, cached?: number, output?: number, reasoning?: number}}} Protocol */
/** @type {Record<string, Protocol>} */
const PROTOCOLS = {
  'openai-completions': {
    path: () => '/chat/completions',
    headers: key => /** @type {Record<string, string>} */ (key ? { authorization: `Bearer ${key}` } : {}),
    body: (model, text) => ({ model, stream: false, messages: [{ role: 'user', content: text }] }),
    read: data => {
      const u = data.usage
      const cached = u?.prompt_tokens_details?.cached_tokens ?? 0
      return { text: data.choices?.[0]?.message?.content ?? '', ...(typeof u?.prompt_tokens === 'number' ? { input: u.prompt_tokens - cached, cached, output: u.completion_tokens ?? 0 } : {}),
        ...(typeof u?.completion_tokens_details?.reasoning_tokens === 'number' ? { reasoning: u.completion_tokens_details.reasoning_tokens } : {}) }
    },
  },
  'openai-responses': {
    path: () => '/responses',
    headers: key => /** @type {Record<string, string>} */ (key ? { authorization: `Bearer ${key}` } : {}),
    body: (model, text, effort) => ({ model, store: false, input: text, ...(effort ? { reasoning: { effort } } : {}) }),
    read: data => {
      const u = data.usage
      const text = typeof data.output_text === 'string' ? data.output_text
        : (data.output ?? []).filter((/** @type {any} */ o) => o.type === 'message').flatMap((/** @type {any} */ o) => o.content ?? []).filter((/** @type {any} */ c) => c.type === 'output_text').map((/** @type {any} */ c) => c.text).join('')
      const cached = u?.input_tokens_details?.cached_tokens ?? 0
      return { text, ...(typeof u?.input_tokens === 'number' ? { input: u.input_tokens - cached, cached, output: u.output_tokens ?? 0 } : {}),
        ...(typeof u?.output_tokens_details?.reasoning_tokens === 'number' ? { reasoning: u.output_tokens_details.reasoning_tokens } : {}) }
    },
  },
  'anthropic-messages': {
    path: base => (/\/v1$/.test(base) ? '/messages' : '/v1/messages'),
    headers: key => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
    body: (model, text) => ({ model, max_tokens: 16000, messages: [{ role: 'user', content: text }] }),
    read: data => {
      const u = data.usage
      const cached = u?.cache_read_input_tokens ?? 0
      return { text: (data.content ?? []).filter((/** @type {any} */ c) => c.type === 'text').map((/** @type {any} */ c) => c.text).join(''),
        ...(typeof u?.input_tokens === 'number' ? { input: u.input_tokens + (u.cache_creation_input_tokens ?? 0), cached, output: u.output_tokens ?? 0 } : {}) }
    },
  },
  'google-generative-ai': {
    path: (_base, model) => `/models/${encodeURIComponent(model)}:generateContent`,
    // The key goes in a header, never in the address, where a log or an error message could quote it.
    headers: key => ({ 'x-goog-api-key': key }),
    body: (_model, text) => ({ contents: [{ role: 'user', parts: [{ text }] }] }),
    read: data => {
      const u = data.usageMetadata
      const cached = u?.cachedContentTokenCount ?? 0
      return { text: (data.candidates?.[0]?.content?.parts ?? []).filter((/** @type {any} */ p) => !p.thought).map((/** @type {any} */ p) => p.text ?? '').join(''),
        ...(typeof u?.promptTokenCount === 'number' ? { input: u.promptTokenCount - cached, cached, output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) } : {}),
        ...(typeof u?.thoughtsTokenCount === 'number' ? { reasoning: u.thoughtsTokenCount } : {}) }
    },
  },
}
export const API_PROTOCOLS = Object.keys(PROTOCOLS)

/** @param {{baseURL: string, model: string, apiKeyEnv?: string, api?: string, effort?: string, env?: Record<string, string|undefined>}} config */
export function openaiBackend({ baseURL, model, apiKeyEnv, api = 'openai-completions', effort, env = process.env }) {
  const protocol = PROTOCOLS[api]
  if (!protocol) throw new Error(`unknown protocol ${api}`)
  if (apiKeyEnv && !env[apiKeyEnv]) throw new Error(`${apiKeyEnv} is not set`)
  if (apiKeyEnv) registerSecret(env[apiKeyEnv]) // whatever the variable is called, its value is never written down
  if (!apiKeyEnv && ['anthropic-messages', 'google-generative-ai'].includes(api)) throw new Error(`${api} needs an API key (apiKeyEnv)`)
  const base = baseURL.replace(/\/$/, '')
  return {
    async ask({ prompt, schema, signal }) {
      const started = Date.now()
      const text = `${prompt}\n\nAnswer with one JSON object only, matching this schema:\n${JSON.stringify(schema)}`
      const response = await fetch(`${base}${protocol.path(base, model)}`, {
        method: 'POST', signal,
        headers: { 'content-type': 'application/json', ...protocol.headers(apiKeyEnv ? env[apiKeyEnv] ?? '' : '') },
        body: JSON.stringify(protocol.body(model, text, effort)),
      })
      // The body of an error may quote the request: only the status is kept.
      if (!response.ok) throw Object.assign(new Error(`provider answered ${response.status}`), { limit: response.status === 429 })
      const data = await response.json()
      const r = protocol.read(data)
      return { text: r.text, raw: JSON.stringify(data),
        usage: { durationMs: Date.now() - started, source: 'measured', providerRequests: 1,
          ...(typeof r.input === 'number' ? { input: r.input, cacheRead: r.cached ?? 0, output: r.output ?? 0 } : {}),
          ...(typeof r.reasoning === 'number' ? { reasoning: r.reasoning } : {}) } }
    },
  }
}
