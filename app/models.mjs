// The models an API offers (OpenAI-compatible servers such as Ollama, vLLM, OpenRouter; Anthropic; Gemini), to fill the form of
// a provider. A listing is a read of the provider's catalogue: it asks no model anything and costs nothing.
import { loadKeys } from './keys.mjs'

const get = async (url, headers) => {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(8000) })
  if (!response.ok) throw new Error([401, 403].includes(response.status) ? 'API key required or refused' : `HTTP ${response.status}`)
  return response.json()
}
const reason = error => error.name === 'TimeoutError' ? 'no response' : error.cause?.code ?? error.message

/** @param {string} address @param {string} [apiKeyEnv] @param {string} [api] */
export async function listModels(address, apiKeyEnv, api = 'openai-completions') {
  loadKeys()
  // A chat page address (Open WebUI: https://host/c/...) means its server.
  const base = String(address ?? '').trim().replace(/\/+$/, '').replace(/\/c(\/[\w-]+)?$/, '')
  if (!/^https?:\/\/[^\s/]+/.test(base)) throw new Error('address expected: http(s)://…')
  const key = apiKeyEnv ? process.env[apiKeyEnv] : ''
  try {
    if (api === 'anthropic-messages') {
      if (!key) throw new Error('API key required: set the environment variable')
      const data = await get(`${base.replace(/\/v1$/, '')}/v1/models?limit=1000`, { 'x-api-key': key, 'anthropic-version': '2023-06-01' })
      return { baseURL: base, models: (data.data ?? []).map(m => m.id).filter(Boolean).sort() }
    }
    if (api === 'google-generative-ai') {
      if (!key) throw new Error('API key required: set the environment variable')
      const data = await get(`${base}/models?pageSize=1000`, { 'x-goog-api-key': key })
      return { baseURL: base, models: (data.models ?? []).filter(m => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent')).map(m => String(m.name).replace(/^models\//, '')).sort() }
    }
  } catch (error) { throw new Error(reason(error)) }
  const headers = key ? { authorization: `Bearer ${key}` } : {}
  let failure = ''
  // "http://host:11434" is accepted: the "/v1" is then added.
  for (const baseURL of /\/(v1|api)$/.test(base) ? [base] : [base, `${base}/v1`, `${base}/api`]) {
    try {
      const models = (await get(`${baseURL}/models`, headers)).data?.map((/** @type {any} */ m) => m.id).filter((/** @type {unknown} */ id) => typeof id === 'string').sort()
      if (models?.length) return { baseURL, models }
      failure = 'no model listed'
    } catch (error) { failure = reason(error) }
  }
  throw new Error(failure)
}
