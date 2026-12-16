// Any server that speaks the chat completions interface: a local model, a free tier, a paid API. No tool is offered:
// the model returns text, MYRMIND acts. The key is read from the environment and never written anywhere.

/** @param {{baseURL: string, model: string, apiKeyEnv?: string, env?: Record<string, string|undefined>}} config */
export function openaiBackend({ baseURL, model, apiKeyEnv, env = process.env }) {
  if (apiKeyEnv && !env[apiKeyEnv]) throw new Error(`${apiKeyEnv} is not set`)
  return {
    async ask({ prompt, schema, signal }) {
      const started = Date.now()
      const response = await fetch(`${baseURL.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST', signal,
        headers: { 'content-type': 'application/json', ...(apiKeyEnv ? { authorization: `Bearer ${env[apiKeyEnv]}` } : {}) },
        body: JSON.stringify({ model, stream: false, messages: [{ role: 'user', content: `${prompt}\n\nAnswer with one JSON object only, matching this schema:\n${JSON.stringify(schema)}` }] }),
      })
      // The body of an error may quote the request: only the status is kept.
      if (!response.ok) throw Object.assign(new Error(`provider answered ${response.status}`), { limit: response.status === 429 })
      const data = await response.json()
      const u = data.usage
      const cached = u?.prompt_tokens_details?.cached_tokens ?? 0
      return { text: data.choices?.[0]?.message?.content ?? '', raw: JSON.stringify(data),
        usage: { durationMs: Date.now() - started, source: 'measured', providerRequests: 1,
          ...(typeof u?.prompt_tokens === 'number' ? { input: u.prompt_tokens - cached, cacheRead: cached, output: u.completion_tokens ?? 0 } : {}),
          ...(typeof u?.completion_tokens_details?.reasoning_tokens === 'number' ? { reasoning: u.completion_tokens_details.reasoning_tokens } : {}) } }
    },
  }
}
