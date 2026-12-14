// Steering of a headless run. The extension appends one JSON string per line to
// the file named by $HARNESS_STEER; before each step of the main agent, the
// lines not seen yet are added to the messages entering that step.
import { closeSync, openSync, readSync, fstatSync } from 'node:fs'
import { createUserMessage } from '@deepseek-ai/dsh-llm'

export const name = 'steer'

// Bytes already consumed; a partial last line waits for its newline.
function reader(file) {
  let offset = 0
  let pending = ''
  return () => {
    let fd
    try {
      fd = openSync(file, 'r')
      const size = fstatSync(fd).size
      if (size <= offset) return []
      const buf = Buffer.alloc(size - offset)
      readSync(fd, buf, 0, buf.length, offset)
      offset = size
      const lines = (pending + buf.toString('utf8')).split('\n')
      pending = lines.pop()
      return lines.flatMap(line => {
        try { const t = JSON.parse(line); return typeof t === 'string' && t.trim() ? [t.trim()] : [] } catch { return [] }
      })
    } catch { return [] } finally { if (fd !== undefined) closeSync(fd) }
  }
}

export function apply(ctx) {
  const file = process.env.HARNESS_STEER
  if (!file) return
  const take = reader(file)
  let main // only the first agent seen (the orchestrator) is steered, never its in-process subagents
  ctx.on('agent/pre-step', async function (payload, next) {
    const decision = await next()
    main ??= payload.agent
    if (payload.agent !== main || decision?.kind !== 'enter') return decision
    const comments = take()
    if (!comments.length) return decision
    const extra = comments.map(text => createUserMessage({
      // MYRMIND's own notices say so themselves; anything else is the user's.
      content: [{ type: 'text', text: text.startsWith('[MYRMIND]') ? text : `[Comment from the user, written while you were working. Take it into account now, then carry on.]\n${text}` }],
      source: { kind: 'user' },
    }))
    return { ...decision, messages: [...decision.messages, ...extra] }
  })
}
