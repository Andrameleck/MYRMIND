// Differential transmission of files (issue #30, mechanism `differential` of ADAPTIVE): a file that the model's conversation already holds, byte for byte, is named instead of repeated.
//
// Four things are kept apart, and nothing here mixes them:
//  - what was TRANSMITTED: the content a call really carried, recorded only once its reply came back (a failed call records nothing);
//  - whether a session was RESUMED: asked for (the core's decision and a handle), then CONFIRMED only when the reply carries the very handle that was asked for;
//  - whether the CONTEXT is KEPT: the backend declares it (`continuity: 'conversation'`); a resumed handle alone is not a proof, and a backend that says nothing is uncertain;
//  - what is IDENTICAL, AVOIDABLE in theory, APPLICABLE and AVOIDED: bytes of unchanged files; the same net of the references that replace them; the part of it that passes every condition;
//    the part that was really not sent. Only the last one is a saving of text, and no saving of tokens is stated here.
// A file is replaced only when ALL of this holds, in `on`, for a `repair` (the only action in scope): the call asks to resume a session, the backend declares that it keeps the context, the
// registry of THAT conversation (backend, model, provider session) holds the file with the same bytes. Any doubt: the full text. The registry is in memory only and never shared between agents.
// Nothing here names an organisation or a provider; it calls no model.
import { registerRecommender } from './adaptive.mjs'

/** The actions the transmission is applied to in `on`. The others are only measured. */
export const SCOPE = ['repair']

/** What stands in place of an unchanged file. @param {string} name @param {string} hash */
export const referenceLine = (name, hash) => `--- ${name}\n(unchanged since the version you were given, sha256 ${hash.slice(0, 12)})`

/**
 * What to do with the files of a call: what is identical (in theory), what could be named (applicable), what is named (only in `on`), and why not.
 * @param {{mode: string, action: string, files: {name: string, chars: number, hash: string}[], taskSent?: Map<string, string>,
 *          continuity: {requested: boolean, declares: boolean, entry?: Map<string, string>, invalidated?: string, withheld?: boolean}}} input
 * @returns {{identical: string[], applicable: string[], referenced: string[], reasons: string[]}}
 */
export function plan({ mode, action, files, taskSent, continuity }) {
  const unchanged = (map, f) => map?.get(f.name) === f.hash
  // A file shorter than the reference that would stand in its place is not worth naming.
  const worth = f => f.chars > referenceLine(f.name, f.hash).length - `--- ${f.name}\n`.length
  const identical = files.filter(f => unchanged(taskSent, f)).map(f => f.name)
  // Why the text can not be shortened for this call, whatever the files.
  const blockers = []
  if (!SCOPE.includes(action)) blockers.push('action-not-in-scope')
  if (continuity.withheld) blockers.push('code-withheld-by-selection')
  if (!continuity.requested) blockers.push('session-not-resumed')
  if (!continuity.declares) blockers.push('context-continuity-not-declared')
  if (continuity.requested && !continuity.entry) blockers.push(continuity.invalidated ? `registry-invalidated:${continuity.invalidated}` : 'no-registry-for-this-conversation')
  const applicable = blockers.length || !continuity.entry ? [] : files.filter(f => unchanged(continuity.entry, f) && worth(f)).map(f => f.name)
  const reasons = [...blockers]
  if (!identical.length) reasons.push(taskSent ? 'no-identical-file' : 'no-previous-transmission')
  else if (!blockers.length && !applicable.length) reasons.push('no-file-in-the-registry-unchanged')
  return { identical, applicable, referenced: mode === 'on' ? applicable : [], reasons }
}

// In observe, the recommendation is what `on` would have done for this call and why not, read from what the call journaled about itself.
registerRecommender('differential', { on: ['activation.finished'], recommend: ({ event }) => {
  const d = event.payload.usage?.differential
  if (!d || d.mode !== 'observe') return null
  return { subject: { activation: event.payload.activation, action: d.action }, recommended: { transmission: d.chars.applicableAvoidable > 0 ? 'differential' : 'full' },
    basis: { identicalChars: d.chars.identical, reasons: d.reasons, continuity: d.continuity },
    estimate: { theoreticalAvoidableChars: d.chars.theoreticalAvoidable, applicableAvoidableChars: d.chars.applicableAvoidable, unit: 'characters of text, net of the references; not tokens, and not a saving' } }
} })
