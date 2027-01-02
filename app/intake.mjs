// Before any organisation: is this a conversation or a piece of work? One call to the orchestrator's model. A conversation is
// answered by it alone: no mission, no agent, no task, no review. Anything else, and any doubt about the answer, is work.
import { BACKENDS } from './mission.mjs'

export const SCHEMA = { type: 'object', additionalProperties: false, required: ['work', 'reply'], properties: { work: { type: 'boolean' }, reply: { type: 'string' } } }

export const ASK = `You are the orchestrator of MYRMIND and a person writes to you. Decide what this needs. You have no tool and see no file here.
- "work": true when they ask to change, create, run or check something, or when a good answer needs reading the project's files. Agents will then do it: leave "reply" empty.
- "work": false for a greeting, a discussion, a general question or an opinion. Answer them yourself in "reply", in their language. If you can not tell what they want done, "work": false and ask them.
- A question about what was just done ("did it work?", "what did you change?") is "work": false: answer from what is recorded below, and say that it is what was reported and that you did not check it again. It is work only when they ask you to verify or to look.`

/** @returns {Promise<{reply: string, access: string, model: string, usage: any} | null>} null: it is work, the organisation takes it.
 *  @param {{accesses: any[], objective: string, signal?: AbortSignal}} o the first access is the orchestrator's */
export async function intake({ accesses, objective, signal }) {
  const access = accesses[0]
  const make = BACKENDS[access?.backend]
  if (!make) return null
  const out = await make({ ...access }).ask({ prompt: `${ASK}\n\nWhat they wrote:\n${objective}`, schema: SCHEMA, modality: 'managed', signal, timeoutMs: 120000 })
  let answer = null
  try { answer = JSON.parse(out.text) } catch {}
  const reply = String(answer?.reply ?? '').trim()
  return answer?.work === false && reply ? { reply: reply.slice(0, 8000), access: access.id, model: access.model, usage: out.usage ?? null } : null
}
