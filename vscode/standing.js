// What the person is told when a mission did not get through (#149): what was done, what is missing, and the choice to make.
// Read from what the engine shows of the mission; nothing here calls a model.
const FINISH = 'Finish what is missing'
const RAISE = 'Raise the limit first'
const LEAVE = 'Leave it there'

const line = (text, max) => { const one = String(text ?? '').replace(/```/g, '').replace(/\s+/g, ' ').trim(); return one.length > max ? `${one.slice(0, max)}…` : one }
const number = n => String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')

/**
 * @returns {null | {done: string[], missing: string[], question: {task: string, text: string} | null, ask: {question: string, options: string[]}, followUp: string}}
 *  null when there is nothing to decide: the mission got through, was stopped or paused by the person, waits for the approval of its plan, or still moves on its own.
 */
function standing(m) {
  if (!m || m.status === 'SUCCESS' || m.status === 'CANCELLED' || m.suspended || m.approval?.state === 'waiting' && !m.status) return null
  const tasks = m.tasks ?? []
  const waiting = tasks.filter(t => t.state === 'waiting')
  if (!m.status && !waiting.length) return null

  const done = []
  for (const t of tasks) {
    const files = t.files?.length ? t.files : (t.artifacts ?? []).filter(a => !/^(report|check|outside):/.test(a)).map(a => a.replace(/@[^@]*$/, ''))
    const checks = (t.delivery?.internalChecks ?? []).map(c => `\`${line(c.command, 120)}\` ${c.pass ? 'passed' : 'failed'}`)
    const parts = [...(files.length ? [`wrote ${files.slice(0, 8).join(', ')}${files.length > 8 ? ` and ${files.length - 8} more` : ''}`] : []), ...checks]
    if (parts.length) done.push(`${t.id}: ${parts.join('; ')}`)
    else if (t.state === 'done') done.push(`${t.id}: done`)
  }

  const reason = t => t.blocked || t.question || t.notice || t.why || (t.state === 'review' ? 'delivered, not reviewed' : 'not done')
  const left = (m.status ? tasks.filter(t => !['done', 'cancelled'].includes(t.state)) : waiting)
  const missing = left.map(t => `${t.id} — ${line(t.title, 160)}: ${line(reason(t), 300)}`)
  const budget = m.status === 'BUDGET_EXHAUSTED'
  if (budget) missing.push(`The mission reached one of its limits${m.budget?.limit ? ` (tokens: ${number(m.budget.spent)} of ${number(m.budget.limit)}; model calls: ${m.budget.calls}${m.budget.maxModelCalls ? ` of ${m.budget.maxModelCalls}` : ''})` : ''}`)
  if (m.stopped) missing.push(`The calls stopped: ${line(m.stopped, 300)}`)
  if (!missing.length) missing.push('The request as a whole was not validated')

  const asked = waiting.find(t => t.question)
  return {
    done, missing,
    question: !m.status && asked ? { task: asked.id, text: asked.question } : null,
    ask: { question: asked && !m.status ? line(asked.question, 300) : 'How do you want to go on?', options: [FINISH, ...(budget ? [RAISE] : []), LEAVE] },
    followUp: `Finish what the previous request left undone. Keep what is already written and do not redo it.\n${missing.map(x => `- ${x}`).join('\n')}`,
  }
}

const standingText = s => `**Done**\n${s.done.length ? s.done.map(x => `- ${x}`).join('\n') : '- Nothing was written to your project.'}\n\n**Missing**\n${s.missing.map(x => `- ${x}`).join('\n')}\n\n\`\`\`ask\n${JSON.stringify([s.ask])}\n\`\`\``

module.exports = { standing, standingText, FINISH, RAISE, LEAVE }
