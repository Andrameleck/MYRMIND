// The other end of the socket: the only way out of the client's sandbox.
// real: a CONNECT proxy that accepts the hosts of the subscription and nothing else. The paid API is not one of them.
// fake: a local provider that answers from a script, so that the whole chain runs without any model.
import http from 'node:http'
import net from 'node:net'
import { zstdDecompressSync } from 'node:zlib'

export const ALLOWED = ['chatgpt.com:443', 'auth.openai.com:443']

export function proxy(socket, log = [], allowed = ALLOWED) {
  const server = http.createServer((_, res) => { log.push({ refused: 'plain http' }); res.writeHead(403); res.end() })
  server.on('connect', (req, client, head) => {
    client.on('error', () => {})
    if (!allowed.includes(String(req.url))) { log.push({ refused: req.url }); return client.end('HTTP/1.1 403 Forbidden\r\n\r\n') }
    log.push({ connected: req.url })
    const [host, port] = String(req.url).split(':')
    const remote = net.connect(Number(port), host, () => { client.write('HTTP/1.1 200 Connection Established\r\n\r\n'); remote.write(head); remote.pipe(client); client.pipe(remote) })
    remote.on('error', () => client.destroy())
    client.on('close', () => remote.destroy())
  })
  return new Promise(resolve => server.listen(socket, () => resolve({ log, close: () => { server.closeAllConnections?.(); server.close() } })))
}

/** @param {(request: any, n: number) => any} answer the text of the reply to the n-th request, or a whole output item */
export function fake(socket, answer, requests = []) {
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', d => chunks.push(d))
    req.on('end', () => {
      if (!String(req.url).includes('/responses')) { res.writeHead(404); return res.end() }
      let body = Buffer.concat(chunks)
      if (req.headers['content-encoding'] === 'zstd') body = zstdDecompressSync(body)
      requests.push(JSON.parse(body.toString()))
      const event = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      event('response.created', { response: { id: 'r' } })
      const reply = answer(requests.at(-1), requests.length)
      event('response.output_item.done', { item: typeof reply === 'string' ? { type: 'message', role: 'assistant', id: 'm', content: [{ type: 'output_text', text: reply }] } : reply })
      event('response.completed', { response: { id: 'r', usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 400 }, output_tokens: 100, output_tokens_details: { reasoning_tokens: 40 }, total_tokens: 1100 } } })
      res.end()
    })
  })
  return new Promise(resolve => server.listen(socket, () => resolve({ log: requests, close: () => { server.closeAllConnections?.(); server.close() } })))
}
