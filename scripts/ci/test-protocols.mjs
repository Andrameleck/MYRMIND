// The four API protocols: each is called as its provider expects (path, key in a header, body) and its answer is read into text and
// measured usage. Stand-in servers; no real provider is called.
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { openaiBackend } from '../../adapters/backends/openai.mjs'

const serve = async answer => {
  const seen = []
  const srv = http.createServer((req, res) => {
    let body = ''
    req.on('data', d => { body += d })
    req.on('end', () => { seen.push({ url: req.url, headers: req.headers, body: JSON.parse(body) }); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(answer)) })
  })
  await new Promise(done => srv.listen(0, '127.0.0.1', done))
  return { seen, base: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() }
}
const ask = (api, base, extra = {}) => openaiBackend({ baseURL: base, model: 'm/1', apiKeyEnv: 'K', api, env: { K: 'secret-key' }, ...extra }).ask({ prompt: 'hello', schema: { type: 'object' }, signal: undefined })

test('chat completions', async () => {
  const s = await serve({ choices: [{ message: { content: '{"a":1}' } }], usage: { prompt_tokens: 10, completion_tokens: 3, prompt_tokens_details: { cached_tokens: 4 } } })
  const r = await ask('openai-completions', `${s.base}/v1`)
  assert.equal(r.text, '{"a":1}'); assert.deepEqual([r.usage.input, r.usage.cacheRead, r.usage.output], [6, 4, 3])
  assert.equal(s.seen[0].url, '/v1/chat/completions'); assert.equal(s.seen[0].headers.authorization, 'Bearer secret-key'); s.close()
})

test('OpenAI responses: the reasoning level is sent, the text is read from the output items', async () => {
  const s = await serve({ output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: '{"b":2}' }] }], usage: { input_tokens: 20, output_tokens: 5, input_tokens_details: { cached_tokens: 8 }, output_tokens_details: { reasoning_tokens: 2 } } })
  const r = await ask('openai-responses', `${s.base}/v1`, { effort: 'high' })
  assert.equal(r.text, '{"b":2}'); assert.deepEqual([r.usage.input, r.usage.cacheRead, r.usage.output, r.usage.reasoning], [12, 8, 5, 2])
  assert.equal(s.seen[0].url, '/v1/responses'); assert.equal(s.seen[0].body.reasoning.effort, 'high'); assert.equal(s.seen[0].body.store, false); s.close()
})

test('Anthropic messages: the key is a header, the version is sent, the address is not doubled', async () => {
  const s = await serve({ content: [{ type: 'text', text: '{"c":3}' }], usage: { input_tokens: 7, output_tokens: 2, cache_read_input_tokens: 1 } })
  for (const base of [s.base, `${s.base}/v1`]) {
    const r = await ask('anthropic-messages', base)
    assert.equal(r.text, '{"c":3}'); assert.deepEqual([r.usage.input, r.usage.cacheRead, r.usage.output], [7, 1, 2])
  }
  assert.deepEqual(s.seen.map(x => x.url), ['/v1/messages', '/v1/messages'])
  assert.equal(s.seen[0].headers['x-api-key'], 'secret-key'); assert.equal(s.seen[0].headers['anthropic-version'], '2023-06-01'); assert.ok(s.seen[0].body.max_tokens > 0); s.close()
})

test('Google generative AI: the key never appears in the address; thoughts are not part of the answer', async () => {
  const s = await serve({ candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: '{"d":4}' }] } }], usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 3, thoughtsTokenCount: 1, cachedContentTokenCount: 2 } })
  const r = await ask('google-generative-ai', `${s.base}/v1beta`)
  assert.equal(r.text, '{"d":4}'); assert.deepEqual([r.usage.input, r.usage.cacheRead, r.usage.output, r.usage.reasoning], [7, 2, 4, 1])
  assert.equal(s.seen[0].url, '/v1beta/models/m%2F1:generateContent'); assert.ok(!s.seen[0].url.includes('secret-key')); assert.equal(s.seen[0].headers['x-goog-api-key'], 'secret-key'); s.close()
})

test('misuse: a missing key, an unknown protocol, a refusal that quotes nothing, a limit that is flagged', async () => {
  assert.throws(() => openaiBackend({ baseURL: 'http://x', model: 'm', apiKeyEnv: 'K', env: {} }), /K is not set/)
  assert.throws(() => openaiBackend({ baseURL: 'http://x', model: 'm', api: 'anthropic-messages', env: {} }), /needs an API key/)
  assert.throws(() => openaiBackend({ baseURL: 'http://x', model: 'm', api: 'nope', env: {} }), /unknown protocol/)
  const srv = http.createServer((req, res) => { req.resume(); res.writeHead(429); res.end('{"error":"prompt was: hello secret-key"}') })
  await new Promise(done => srv.listen(0, '127.0.0.1', done))
  const error = await ask('anthropic-messages', `http://127.0.0.1:${srv.address().port}`).catch(e => e)
  assert.equal(error.limit, true); assert.ok(!/secret-key|hello/.test(error.message)); srv.close()
})
