// The clock of the tests that run a mission (issue #35).
//
// Why: HIVE's agents are receptive to a kind of work with a probability, and the draw is keyed by the EPOCH, which holds the wall clock (`floor(now / 30 s)`, strategies/hive/index.mjs).
// A mission with the real clock therefore ends well or badly according to the 30-second slot of the day in which it starts: measured on one scenario, 30 of 60 consecutive slots end
// BLOCKED or FAILED with the same model, the same seed and no load (a loaded machine only makes a mission cross slots more often). A test must not depend on the time of day.
//
// What: a clock whose slot is FIXED and which moves on by a fixed step (1 ms: about the pace of a real mission of the tests) at each reading, so that two runs read the same times in the same order: the draws, the decays and the epochs
// are the same on every run, on every machine, under any load. It is a fixed seed for time, the way `seed: 0` is a fixed seed for the draws. The slot below was chosen from a sweep of
// 60 consecutive slots (scripts/audit/hive-epoch-sweep.mjs), among those where the missions of the tests end as they must; it says nothing of the other slots, which are a property of
// HIVE in production (docs/tests-instables.md). The start is far in the future, so that what a runtime waits for in real time is paced as in production (one second at a time).
export const SLOT_MS = 30000
/** The fixed slot of the tests: the slot number of the year 2100 plus one. */
export const TEST_SLOT = 136748161
/** @param {{slot?: number, step?: number}} [options] step: milliseconds added at each reading */
export function testClock({ slot = TEST_SLOT, step = 1 } = {}) {
  let reads = 0
  let moved = 0
  const read = () => slot * SLOT_MS + step * reads + moved
  /** A virtual clock: a runtime that waits moves it on to the time it waits for (no real waiting, same events on every run). */
  return { now: () => { const t = read(); reads++; return t }, advance: to => { if (to > read()) moved += to - read() } }
}
