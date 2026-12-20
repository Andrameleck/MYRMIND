// The sequence a decision may draw on, apart from the one the journal counts in.
//
// The journal numbers every event it stores. From journal format 2 it also stores events that only describe (`operation.result`, `efficiency.decision`): they decide nothing and
// must not move anything that does. Identifiers built from a position (`message-12`, `act-30`), the draw that picks an addressee and the freshness of a claim all read the LOGICAL sequence:
// the position among the events that are not of that kind. In a journal of format 1 there are none of them, so the logical sequence is the physical one and nothing changes.
export const DESCRIPTIVE_EVENTS = ['operation.result', 'efficiency.decision', 'recommendation.recorded', 'recommendation.outcome']
const marks = DESCRIPTIVE_EVENTS.map(() => '?').join(', ')

/** The number of the last event that is not a descriptive one, counted without them. @param {any} db */
export function logicalSeq(db) {
  const last = Number(db.prepare('SELECT COALESCE(MAX(seq), 0) AS n FROM events').get()?.n)
  const described = Number(db.prepare(`SELECT COUNT(*) AS n FROM events WHERE type IN (${marks})`).get(...DESCRIPTIVE_EVENTS)?.n)
  return last - described
}

/** The logical position of any physical sequence number. @param {any} db @returns {(seq: number) => number} */
export function logicalOf(db) {
  const described = db.prepare(`SELECT seq FROM events WHERE type IN (${marks}) ORDER BY seq`).all(...DESCRIPTIVE_EVENTS).map(r => Number(r.seq))
  if (!described.length) return seq => seq
  return seq => seq - described.filter(s => s < seq).length
}

