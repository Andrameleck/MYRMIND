// A FAKE local model server for the visual check of #67 (docs/idees/procedure-verification-visuelle-0-6-2.md). It speaks the `openai-completions` protocol on 127.0.0.1 only and answers every request
// with a canned reply built from the JSON schema the engine puts in the prompt: no real model, no network beyond loopback, no key. Logs the NUMBER of requests only (never prompts).
//   node scripts/visual-fixture-provider.mjs <port>
import { createServer } from 'node:http'
const port = Number(process.argv[2] ?? 0)
const RIGHT = { 'sum.sh': 'echo $(( $1 + $2 ))\n', 'prod.sh': 'echo $(( $1 * $2 ))\n' }
let requests = 0
const reply = prompt => {
  const schema = JSON.parse(prompt.slice(prompt.lastIndexOf('matching this schema:\n') + 'matching this schema:\n'.length))
  const file = (/\b(sum|prod)\.sh\b/.exec(prompt) ?? ['sum.sh'])[0]
  const p = schema.properties ?? {}
  if (p.verdict) return { read: [], verdict: 'pass', reasons: 'ok' }
  if (p.text) return { read: [], text: 'ok' }
  if (!p.files) return { read: [], tasks: [{ task: 'fix', title: `fix ${file}`, writeSet: [file], deps: [] }] }
  return { read: [], files: [{ path: file, content: RIGHT[file] ?? RIGHT['sum.sh'] }], summary: file === 'sum.sh' ? 'documented `sum.sh` with `$(( $1 + $2 ))`\n```\nunclosed fence and a ``` inside' : 'done', lesson: '', blocked: '', tasks: [] }
}
const server = createServer((req, res) => {
  let body = ''
  req.on('data', d => { body += d })
  req.on('end', () => {
    if (req.method === 'GET' && /\/models$/.test(req.url)) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'fake-model' }] })) }
    try {
      const prompt = JSON.parse(body).messages.at(-1).content
      requests++; console.log(`fake provider: request #${requests}`)
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply(prompt)) } }], usage: { prompt_tokens: 10, completion_tokens: 10 } }))
    } catch { res.statusCode = 400; res.end('{}') }
  })
})
server.listen(port, '127.0.0.1', () => console.log(`fake provider listening on http://127.0.0.1:${server.address().port}/v1 (loopback only; Ctrl-C to stop)`))
