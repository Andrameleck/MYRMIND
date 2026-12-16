// What counts as a validation: an authorised method, on the delivered revision, backed by an execution that happened
// and whose outcome the engine recorded. An agent saying that it succeeded is never enough on its own.
import { MODEL_KINDS } from './state.mjs'
import { need } from './validate.mjs'

export const METHODS = ['test', 'self', 'independent_review', 'user']

/** The methods that may accept this task. A refusal is always heard; only a pass has to be authorised. */
export function allowed(task) {
  if (task.requirements?.validation?.length) return task.requirements.validation
  if (task.peerReview) return ['independent_review']
  if (task.requirements?.verifiability === 'test') return ['test', 'user']
  if (task.requirements?.verifiability === 'none') return ['user']
  return METHODS
}

/** The finished verification this verdict rests on. Returns its id, or null for a human decision. */
export function proven({ state, task, author, method, verdict, execution }) {
  if (method === 'user') return null
  const run = execution ? state.activation(execution) : null
  need(run && run.task === task.id && run.revision === task.revision && run.action === 'verify' && run.state === 'ok',
    'review: no finished verification of this revision')
  if (method === 'test') need(!MODEL_KINDS.includes(run.kind) && run.kind !== 'human', 'review: a test is run without a model')
  else need(MODEL_KINDS.includes(run.kind) && run.agent === author, 'review: the reviewer did not run this verification')
  need(run.verdict === verdict, 'review: the verdict is not the one the verification returned')
  return run.id
}
