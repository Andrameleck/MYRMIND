// Assertions, evidence, relations, versions and scopes. Statuses are derived from the evidence, never written by hand:
// a text produced by a model can not raise its own standing.
import { need, id, text, list, int } from './validate.mjs'
import { canonical } from './util.mjs'
import { MODEL_KINDS } from './state.mjs'

export const SCOPES = ['agent', 'mission', 'project', 'global']
export const CLAIM_KINDS = ['fact', 'result', 'method', 'decision', 'hypothesis', 'failure']
export const LINKS = ['supports', 'contradicts', 'derived_from', 'related_to']
const EVIDENCE = ['report', 'file', 'source', 'execution', 'user']
const METHODS = { executable_test: 3, user: 3, independent_review: 2, source: 2 }
export const MAX_TEXT = 2000
const ACTIVE = ['candidate', 'supported', 'validated', 'disputed']

export const toClaim = r => r && ({
  id: String(r.id), revision: Number(r.revision), mission: String(r.mission), batch: r.batch, author: String(r.author),
  scope: String(r.scope), kind: String(r.kind), text: String(r.text), conditions: JSON.parse(r.conditions), files: JSON.parse(r.files),
  status: String(r.status), review: r.review ? JSON.parse(r.review) : null, rejected: !!r.rejected, stale: r.stale,
  supersededBy: r.superseded_by, reviewAfter: r.review_after, seq: Number(r.seq),
})
export const getClaim = (db, name) => toClaim(db.prepare('SELECT * FROM claims WHERE id = ?').get(name))
export const allClaims = db => db.prepare('SELECT * FROM claims ORDER BY id').all().map(toClaim)
const links = db => db.prepare('SELECT source, type, target FROM links ORDER BY source, type, target').all()

/** The batch isolating this agent in this mission, or null. */
export const isolation = (state, agent) => state.batchOf(agent) ?? null

/**
 * What an agent may see. A sub-agent of an open batch sees the frozen snapshot and its own additions; pending additions
 * are seen by their author and the orchestrator only.
 */
export function visible(db, state, agent) {
  const batch = agent === 'user' || agent === 'engine' ? null : isolation(state, agent)
  if (batch) {
    const frozen = db.prepare('SELECT data FROM batch_snapshot WHERE mission = ? AND batch = ?').all(state.mission, batch.id).map(r => JSON.parse(r.data))
    const own = allClaims(db).filter(c => c.author === agent && c.mission === state.mission && !frozen.some(f => f.id === c.id))
    return [...frozen, ...own]
  }
  const parent = agent === 'user' || agent === 'engine' || state.agent(agent)?.role === 'orchestrator'
  return allClaims(db).filter(c => {
    if (c.batch) return c.mission === state.mission && (parent || c.author === agent)
    if (c.scope === 'agent') return c.author === agent || agent === 'user'
    if (c.scope === 'mission') return c.mission === state.mission
    return true
  })
}

const seen = (ctx, name) => {
  const claim = getClaim(ctx.db, name)
  need(claim && visible(ctx.db, ctx.state, ctx.author).some(c => c.id === claim.id), `claim: unknown: ${name}`)
  return claim
}
const own = (ctx, claim) => need(claim.author === ctx.author || ctx.author === 'user' || ctx.author === 'engine', 'claim: only its author changes it')
const isolated = ctx => ctx.author !== 'user' && ctx.author !== 'engine' && !!isolation(ctx.state, ctx.author)

const files = value => (value ?? []).map(f => ({ path: text(f?.path, 'file.path'), hash: text(f?.hash, 'file.hash') }))
const conditions = value => {
  need(value === undefined || (value !== null && typeof value === 'object' && !Array.isArray(value)), 'conditions: an object')
  return value ?? {}
}
const body = value => { const t = text(value, 'text'); need(t.length <= MAX_TEXT, `text: at most ${MAX_TEXT} characters`); return t }
export const normal = t => t.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()

/** A finished run without model that this evidence or review may rest on. */
function executed(state, name) {
  const run = state.activation(name)
  need(run && run.state === 'ok' && !MODEL_KINDS.includes(run.kind) && run.kind !== 'human', 'evidence: no finished run of a tool or test')
}

function strengthOf(type, author, claimAuthor) {
  if (type === 'execution' || type === 'user') return 3
  return author === claimAuthor ? 1 : 2
}

const assert = (ctx, payload) => {
  const name = payload.claim === undefined ? `claim-${ctx.seq + 1}` : id(payload.claim, 'claim')
  need(!getClaim(ctx.db, name), `claim: already exists: ${name}`)
  const scope = payload.scope ?? 'mission'
  need(scope === 'agent' || scope === 'mission' || ((scope === 'project') && ctx.author === 'user'), 'claim: an assertion starts in its mission; only the user writes to the project directly')
  need(CLAIM_KINDS.includes(payload.kind), `claim: unknown kind: ${payload.kind}`)
  const text_ = body(payload.text)
  const conds = conditions(payload.conditions)
  const twin = visible(ctx.db, ctx.state, ctx.author).find(c => ACTIVE.includes(c.status) && c.kind === payload.kind && normal(c.text) === normal(text_) && canonical(c.conditions) === canonical(conds))
  need(!twin, `claim: already known as ${twin?.id}; attach evidence to it`)
  return { type: 'claim.asserted', version: 1, payload: {
    claim: name, author: ctx.author, scope, kind: payload.kind, text: text_, conditions: conds, files: files(payload.files),
    batch: isolated(ctx) ? isolation(ctx.state, ctx.author).id : null,
    reviewAfter: payload.reviewAfter === undefined ? null : int(payload.reviewAfter, 'reviewAfter', 0) } }
}

export const knowledgeCommands = {
  'claim.assert': ctx => [assert(ctx, ctx.payload)],

  /** TEAM p.17: options, criteria, evidence, choice and dissent. It goes to the common wiki. */
  'decision.record'(ctx) {
    const { state, payload, author, db, mission } = ctx
    need(state.mode === 'squad' && state.agent(author)?.role === 'orchestrator', 'team: the orchestrator records decisions')
    const name = id(payload.decision, 'decision')
    need(!db.prepare('SELECT 1 FROM decisions WHERE mission = ? AND id = ?').get(mission, name), 'decision: already recorded')
    const options = list(payload.options, 'options')
    need(options.length >= 2 && options.includes(payload.selected), 'decision: the choice is one of at least two options')
    const criteria = list(payload.criteria, 'criteria')
    const evidence = list(payload.evidence, 'evidence')
    need(criteria.length > 0 && evidence.length > 0, 'decision: criteria and evidence are required')
    const task = payload.task ? state.task(payload.task) : null
    const data = { decision: name, task: task?.id ?? null, question: text(payload.question, 'question'), options, criteria, evidence,
      constraints: list(payload.constraints, 'constraints'), selected: payload.selected, dissent: list(payload.dissent, 'dissent'),
      debated: payload.debated === true, reviewTrigger: payload.reviewTrigger ?? null }
    const claim = `${name}-${mission}`
    return [
      { type: 'decision.recorded', version: 1, payload: data },
      { type: 'claim.asserted', version: 1, payload: { claim, author, scope: 'mission', kind: 'decision', batch: null, files: [], reviewAfter: null,
        text: `Decision on ${task ? `"${task.title}"` : data.question}: ${data.selected} (among ${options.join(', ')})${data.dissent.length ? `. Dissent: ${data.dissent.join('; ')}` : ''}`,
        conditions: { mission } } },
      { type: 'evidence.attached', version: 1, payload: { evidence: `evidence-${claim}`, claim, revision: 1, type: 'report', ref: evidence[0], author, strength: 1 } },
    ]
  },

  /** A contradiction is an assertion of its own; it weighs only as much as its evidence. */
  'claim.challenge'(ctx) {
    const target = seen(ctx, ctx.payload.target)
    need(ACTIVE.includes(target.status), `claim: ${target.status}, nothing to challenge`)
    const added = assert(ctx, ctx.payload)
    return [added, { type: 'claim.linked', version: 1, payload: { from: added.payload.claim, type: 'contradicts', to: target.id } }]
  },

  'claim.revise'(ctx) {
    const claim = seen(ctx, ctx.payload.claim)
    own(ctx, claim)
    need(!claim.rejected && !claim.supersededBy, `claim: ${claim.status}, not revised`)
    need(ctx.payload.expected === claim.revision, `claim: revision ${claim.revision} expected, got ${ctx.payload.expected}`)
    return [{ type: 'claim.revised', version: claim.revision + 1, payload: {
      claim: claim.id, revision: claim.revision + 1, text: body(ctx.payload.text), conditions: conditions(ctx.payload.conditions ?? claim.conditions), files: files(ctx.payload.files ?? claim.files) } }]
  },

  'evidence.attach'(ctx) {
    const claim = seen(ctx, ctx.payload.claim)
    const { type } = ctx.payload
    need(EVIDENCE.includes(type), `evidence: unknown type: ${type}`)
    need(!isolated(ctx) || claim.author === ctx.author, 'evidence: a sub-agent in a batch only adds to its own assertions')
    need(type !== 'user' || ctx.author === 'user', 'evidence: only the user gives their own word')
    if (type === 'execution') {
      // Which run proves which assertion is not something a model may state.
      need(ctx.author === 'engine', 'evidence: only the engine reports what it ran')
      executed(ctx.state, ctx.payload.ref)
    }
    need(ctx.payload.revision === claim.revision, `claim: revision ${claim.revision} expected, got ${ctx.payload.revision}`)
    return [{ type: 'evidence.attached', version: claim.revision, payload: {
      evidence: `evidence-${ctx.seq + 1}`, claim: claim.id, revision: claim.revision, type, ref: text(ctx.payload.ref, 'ref'), author: ctx.author,
      strength: strengthOf(type, ctx.author, claim.author) } }]
  },

  /** Whether a reference bears on its assertion is judged, never assumed: by the user, or by an agent who wrote neither. */
  'evidence.judge'(ctx) {
    const row = ctx.db.prepare('SELECT * FROM evidence WHERE id = ?').get(ctx.payload.evidence)
    need(row, `evidence: unknown: ${ctx.payload.evidence}`)
    const claim = seen(ctx, String(row.claim))
    need(['file', 'source'].includes(String(row.type)), 'evidence: only a reference to a file or a source is judged')
    need(['relevant', 'irrelevant'].includes(ctx.payload.verdict), 'judgement: relevant or irrelevant')
    need(Number(row.revision) === claim.revision, 'evidence: it belongs to an older revision')
    if (ctx.author !== 'user') {
      need(ctx.state.agent(ctx.author) && ctx.state.mode !== 'agent', 'judgement: only the user judges here, an agent has no other to ask')
      need(ctx.author !== row.author && ctx.author !== claim.author, 'judgement: not by the author of the reference or of the assertion')
      need(!isolated(ctx), 'judgement: a sub-agent in a batch judges nothing')
    }
    return [{ type: 'evidence.judged', version: claim.revision, payload: { evidence: String(row.id), verdict: ctx.payload.verdict, judge: ctx.author } }]
  },

  /** The engine itself read a file of the perimeter: the assertion declares it with this very fingerprint. Nothing a model
   *  says is involved, so the relation is established without a judge. It demonstrates that the file, at this fingerprint,
   *  contains the literals the assertion quotes (extent 'fingerprint'): not an interpretation of them, not that the assertion is true. */
  'file.observe'(ctx) {
    need(ctx.author === 'engine', 'file: observed by the engine')
    const claim = seen(ctx, ctx.payload.claim)
    const path = text(ctx.payload.path, 'path')
    const hash = text(ctx.payload.hash, 'hash')
    // What a fingerprint can support is an observation, and only what the engine found written in the file.
    need(claim.kind === 'fact', 'file: a fingerprint supports an observation (kind fact), not a method, a decision or a hypothesis')
    const quotes = Array.isArray(ctx.payload.quotes) ? ctx.payload.quotes.map(q => text(q, 'quote')) : []
    need(quotes.length > 0, 'file: the assertion quotes nothing that the engine found in the file; an interpretation needs a judge')
    need(claim.files.some(f => f.path === path && f.hash === hash), 'file: the assertion does not declare this file with this fingerprint')
    need(!ctx.db.prepare("SELECT 1 FROM evidence WHERE claim = ? AND revision = ? AND type = 'file' AND author = 'engine' AND ref LIKE ?").get(claim.id, claim.revision, `${path}@${hash} %`), 'file: already observed')
    return [{ type: 'evidence.attached', version: claim.revision, payload: {
      evidence: `evidence-${ctx.seq + 1}`, claim: claim.id, revision: claim.revision, type: 'file', ref: `${path}@${hash} contains ${quotes.map(q => JSON.stringify(q)).join(', ')}`, author: 'engine', strength: 2, judged: 'relevant' } }]
  },

  'claim.link'(ctx) {
    const from = seen(ctx, ctx.payload.from)
    const to = seen(ctx, ctx.payload.to)
    need(from.id !== to.id, 'claim: no link to itself')
    need(LINKS.includes(ctx.payload.type), `claim: unknown link: ${ctx.payload.type}`)
    need(!isolated(ctx) || from.author === ctx.author, 'claim: a sub-agent in a batch links its own assertions')
    return [{ type: 'claim.linked', version: 1, payload: { from: from.id, type: ctx.payload.type, to: to.id } }]
  },

  'claim.review'(ctx) {
    const claim = seen(ctx, ctx.payload.claim)
    const { method, verdict } = ctx.payload
    need(METHODS[method], `review: unknown method: ${method}`)
    need(verdict === 'validate' || verdict === 'reject', 'review: validate or reject')
    need(ctx.payload.revision === claim.revision, `claim: revision ${claim.revision} expected, got ${ctx.payload.revision}`)
    need(!claim.rejected && !claim.supersededBy, `claim: ${claim.status}, not reviewed`)
    need(!isolated(ctx), 'review: a sub-agent in a batch reviews nothing')
    if (method === 'executable_test') {
      need(ctx.author === 'engine', 'review: only the engine reports a test it ran')
      executed(ctx.state, ctx.payload.execution)
    } else if (method === 'user') need(ctx.author === 'user', 'review: only the user reports their own decision')
    else {
      need(ctx.state.mode !== 'agent', 'review: solo has no independent reviewer')
      need(ctx.state.agent(ctx.author) && ctx.author !== claim.author, 'review: another agent is required')
      if (method === 'source') need(ctx.db.prepare("SELECT 1 FROM evidence WHERE claim = ? AND revision = ? AND type = 'source'").get(claim.id, claim.revision), 'review: no source attached')
    }
    if (verdict === 'reject') {
      need(METHODS[method] >= strength(ctx.db, claim), 'review: weaker than what supports the assertion')
      return [{ type: 'claim.rejected', version: claim.revision, payload: { claim: claim.id, method, reviewer: ctx.author } }]
    }
    need(!claim.stale, 'claim: stale; revise it first')
    need(Object.keys(claim.conditions).length > 0, 'review: a validated assertion states its conditions')
    return [{ type: 'claim.reviewed', version: claim.revision, payload: { claim: claim.id, review: { method, reviewer: ctx.author, strength: METHODS[method] } } }]
  },

  'claim.supersede'(ctx) {
    const claim = seen(ctx, ctx.payload.claim)
    const by = seen(ctx, ctx.payload.by)
    own(ctx, claim)
    need(!claim.supersededBy && claim.id !== by.id && ACTIVE.includes(by.status), 'claim: not a valid replacement')
    // Nothing is replaced by what fewer can see.
    need(!by.batch && SCOPES.indexOf(by.scope) >= SCOPES.indexOf(claim.scope), 'claim: the replacement is not visible where the old one is')
    need(strength(ctx.db, by) >= strength(ctx.db, claim), 'claim: the replacement is weaker than what it replaces')
    return [{ type: 'claim.superseded', version: claim.revision, payload: { claim: claim.id, by: by.id } }]
  },

  /** Fingerprints of files as they are now: what cites another content is stale. */
  'files.changed'(ctx) {
    need(ctx.author === 'engine' || ctx.author === 'user', 'files: reported by the engine or the user')
    const now = new Map(files(ctx.payload.files).map(f => [f.path, f.hash]))
    return allClaims(ctx.db).filter(c => !c.rejected && !c.stale && c.files.some(f => now.has(f.path) && now.get(f.path) !== f.hash))
      .map(c => ({ type: 'claim.staled', version: c.revision, payload: { claim: c.id, reason: `file changed: ${c.files.find(f => now.has(f.path) && now.get(f.path) !== f.hash).path}` } }))
  },

  'claims.expire'(ctx) {
    return allClaims(ctx.db).filter(c => !c.stale && !c.rejected && c.reviewAfter !== null && Number(c.reviewAfter) <= ctx.now)
      .map(c => ({ type: 'claim.staled', version: c.revision, payload: { claim: c.id, reason: 'due for review' } }))
  },

  'claim.promote'(ctx) {
    const claim = seen(ctx, ctx.payload.claim)
    need(ctx.author === 'user', 'claim: only the user promotes by hand')
    need(ctx.payload.scope === 'project' || ctx.payload.scope === 'global', 'claim: promote to project or global')
    need(!claim.batch, 'claim: not integrated yet')
    need(ctx.payload.scope === 'project' || claim.status === 'validated', 'claim: only validated knowledge becomes global')
    return [{ type: 'claim.promoted', version: claim.revision, payload: { format: 2, claim: claim.id, scope: ctx.payload.scope, reason: 'promoted by the user', status: claim.status } }]
  },
}

/** The strength of what supports the current revision: 0 none, 1 a file or source its author cites, 2 cited by another,
 *  3 a test, a verdict or the user. What anyone merely reports is kept and supports nothing. A reference to a file or a
 *  source is only identifiable: the engine can not tell that it proves the assertion, so it supports nothing until a
 *  judge other than its author (another agent, a test, the user) has said it is relevant. */
export function strength(db, claim) {
  // A file or a source counts once someone other than its author has judged that it bears on the assertion.
  const row = db.prepare("SELECT COALESCE(MAX(strength), 0) AS s FROM evidence WHERE claim = ? AND revision = ? AND type <> 'report' AND (type NOT IN ('file', 'source') OR judged = 'relevant')").get(claim.id, claim.revision)
  return Math.max(Number(row?.s), claim.review?.strength ?? 0)
}

/** What an evidence demonstrates, apart from whether it bears on the assertion (judged) and whether the assertion holds
 *  (its status): 'executed' a run happened, 'fingerprint' the engine read the file, 'judged' someone found the reference
 *  relevant, 'cited' a reference nobody has judged, 'reported' what an agent said. */
export const extentOf = row => row.type === 'execution' || row.type === 'verdict' ? 'executed' : row.type === 'user' ? 'stated by the user'
  : row.type === 'file' && row.author === 'engine' && row.judged === 'relevant' ? 'fingerprint' : row.judged === 'relevant' ? 'judged' : row.type === 'report' ? 'reported' : 'cited'

/** Two sets of conditions can both hold unless they give a different value to a same key. */
export const compatible = (a, b) => Object.keys(a).every(k => !(k in b) || canonical(a[k]) === canonical(b[k]))

/** Statuses that no longer follow from the evidence. Order of the commands does not matter. */
export function statusChanges(db) {
  const claims = allClaims(db)
  const byId = new Map(claims.map(c => [c.id, c]))
  const force = new Map(claims.map(c => [c.id, strength(db, c)]))
  const base = c => c.supersededBy ? 'superseded' : c.rejected ? 'rejected' : c.stale ? 'stale'
    : c.review ? 'validated' : force.get(c.id) > 0 && c.kind !== 'hypothesis' ? 'supported' : 'candidate'
  const against = links(db).filter(l => l.type === 'contradicts').map(l => [byId.get(String(l.source)), byId.get(String(l.target))])
  const disputed = c => against.some(([a, b]) => {
    const other = a.id === c.id ? b : b.id === c.id ? a : null
    // An objection nothing supports stays a candidate.
    if (a.id === c.id && force.get(c.id) === 0) return false
    // A pending addition of a batch disputes nothing before the join.
    return other && !other.batch && ACTIVE.includes(base(other)) && force.get(other.id) > 0 &&
      force.get(other.id) >= force.get(c.id) && compatible(c.conditions, other.conditions)
  })
  return claims.flatMap(c => {
    let status = base(c)
    if (ACTIVE.includes(status) && disputed(c)) status = 'disputed'
    return status === c.status ? [] : [{ type: 'claim.status', version: c.revision, payload: { claim: c.id, status, was: c.status } }]
  })
}

/** What survives a mission: supported and validated knowledge, documented failures, open contradictions. */
export function promotions(db, mission) {
  return allClaims(db).filter(c => c.mission === mission && c.scope === 'mission' && !c.batch && ['supported', 'validated', 'disputed'].includes(c.status))
    .map(c => ({ type: 'claim.promoted', version: c.revision, payload: { format: 2, claim: c.id, scope: 'project', reason: 'kept at the close of the mission', status: c.status } }))
}

/**
 * Where a failure comes from, as a claim may say it. Only an origin that is established or judged is asserted; anything else (unknown, uncertain, missing) is said
 * to be NOT ESTABLISHED, so that a later mission does not read an environment failure as a defect of the code, nor the reverse. The conditions keep the raw facts.
 * @param {{origin?: string|null, certainty?: string|null, signature?: string|null}} [diagnosis]
 */
export function originFacts(diagnosis = {}) {
  const origin = typeof diagnosis.origin === 'string' && diagnosis.origin ? diagnosis.origin : 'unknown'
  const certainty = typeof diagnosis.certainty === 'string' && diagnosis.certainty ? diagnosis.certainty : 'uncertain'
  const signature = typeof diagnosis.signature === 'string' && diagnosis.signature ? diagnosis.signature.slice(0, 40) : null
  const stated = origin !== 'unknown' && (certainty === 'established' || certainty === 'judged')
  return { origin, certainty, signature, stated, text: stated ? `Origin: ${origin} (${certainty}).` : 'Origin: not established.' }
}

/** What a claim of failure says of its origin; a claim written before this field existed is read as not established. */
export const originOfClaim = claim => originFacts(claim?.conditions ?? {})

/**
 * A claim as it is READ by an agent, a person or an export. The origin of a failure is read from the STRUCTURED conditions, never from the free text: a claim of failure
 * written before the origin existed has no `origin` condition, and a mention of "Origin:" in its text proves nothing. It is then shown with its historical text,
 * unchanged, followed by the current interpretation, marked as such. A claim that has the structured origin carries its own statement, written from it. The stored claim
 * is not touched (no migration); a claim of any other kind is returned as it is.
 * @template {{kind: string, text: string, conditions?: any}} C @param {C} claim @returns {C}
 */
export function readable(claim) {
  if (claim.kind !== 'failure' || hasOrigin(claim)) return claim
  return { ...claim, text: `${claim.text.trimEnd()} [Interpretation: ${originOfClaim(claim).text}]` }
}

/** Does the claim carry the origin as a structured condition? */
export const hasOrigin = claim => !!claim?.conditions && Object.hasOwn(claim.conditions, 'origin')

/** Recorded without any model: what was refused, under which task and revision, and by which check. */
export function failureClaim(db, { state, task, mission, author, method, evidence, diagnosis }) {
  const facts = originFacts(diagnosis)
  const text_ = `Refused: task "${task.title}" (revision ${task.revision}) failed its ${method} check. ${facts.text}`
  const conds = { mission, task: task.id, revision: task.revision, origin: facts.origin, certainty: facts.certainty, signature: facts.signature }
  const name = `failure-${mission}-${task.id}-${task.revision}`
  if (getClaim(db, name)) return []
  const batch = state.batches.find(b => b.state === 'open' && b.tasks.includes(task.id))
  return [
    { type: 'claim.asserted', version: 1, payload: { claim: name, author: task.producer, scope: 'mission', kind: 'failure', text: text_, conditions: conds,
      files: [], batch: batch?.id ?? null, reviewAfter: null } },
    { type: 'evidence.attached', version: 1, payload: { evidence: `evidence-${name}`, claim: name, revision: 1, type: 'verdict',
      ref: list(evidence, 'evidence')[0] ?? `${method} by ${author}`, author, strength: method === 'test' || method === 'user' ? 3 : author === task.producer ? 1 : 2 } },
  ]
}

/** What a check the engine ran on a delivery establishes: a pass, that this revision passed this command; a failure, that it did not.
 *  Never a positive claim from a failure, never from a model's word; tied to the files it covered, so a later change makes it stale. */
export function checkClaim(db, { task, mission, activation, command, pass, trivial = false, code, files, origin, certainty, signature }) {
  // A trivial command that passed shows nothing about the work: no knowledge is made of it (the journal keeps that it ran).
  if (pass && trivial) return []
  const name = `check-${mission}-${task.id}-${task.revision}`
  if (getClaim(db, name)) return []
  const facts = originFacts({ origin, certainty, signature })
  // A pass has no origin to give; a failure says where it comes from, or that this is not established.
  const conds = pass ? { mission, task: task.id, revision: task.revision, command } : { mission, task: task.id, revision: task.revision, command, origin: facts.origin, certainty: facts.certainty, signature: facts.signature }
  return [
    { type: 'claim.asserted', version: 1, payload: { claim: name, author: task.producer, scope: 'mission', kind: pass ? 'result' : 'failure',
      text: pass ? `Passed: the check \`${command}\`, run by the engine, passed on revision ${task.revision} of task "${task.title}".`
        : `Failed: the check \`${command}\`, run by the engine, failed (exit ${code}) on revision ${task.revision} of task "${task.title}". ${facts.text}`,
      conditions: conds, files: files.map(f => ({ path: text(f?.path, 'file.path'), hash: text(f?.hash, 'file.hash') })), batch: null, reviewAfter: null } },
    { type: 'evidence.attached', version: 1, payload: { evidence: `evidence-${name}`, claim: name, revision: 1, type: 'verdict', ref: activation, author: 'engine', strength: 3 } },
    ...pass ? [{ type: 'claim.reviewed', version: 1, payload: { claim: name, review: { method: 'executable_test', reviewer: 'engine', strength: 3 } } }] : [],
  ]
}

/** What a passed test establishes, and nothing more: that this revision of the task passed it. */
export function resultClaim(db, { state, task, mission, execution }) {
  const name = `result-${mission}-${task.id}-${task.revision}`
  if (getClaim(db, name)) return []
  const batch = state.batches.find(b => b.state === 'open' && b.tasks.includes(task.id))
  return [
    { type: 'claim.asserted', version: 1, payload: { claim: name, author: task.producer, scope: 'mission', kind: 'result',
      text: `Passed: task "${task.title}" (revision ${task.revision}) passed its test check.`, conditions: { mission, task: task.id, revision: task.revision },
      files: [], batch: batch?.id ?? null, reviewAfter: null } },
    { type: 'evidence.attached', version: 1, payload: { evidence: `evidence-${name}`, claim: name, revision: 1, type: 'verdict', ref: execution, author: 'engine', strength: 3 } },
    { type: 'claim.reviewed', version: 1, payload: { claim: name, review: { method: 'executable_test', reviewer: 'engine', strength: 3 } } },
  ]
}

/** Reasons to ask a model to consolidate. The engine never does it after each action. */
export function consolidationDue(db, mission, { maxCandidates = 20 } = {}) {
  const claims = allClaims(db).filter(c => c.mission === mission)
  const why = []
  if (claims.some(c => c.status === 'disputed')) why.push('open contradiction')
  if (claims.filter(c => c.status === 'candidate').length > maxCandidates) why.push('many candidates')
  return why
}
