// `runMission` for the tests: the same function, with the deterministic clock of ./clock.mjs unless a test gives its own (issue #35).
import { runMission as run } from '../../../app/mission.mjs'
import { testClock } from './clock.mjs'

/** @param {Parameters<typeof run>[0]} options */
export const runMission = options => run({ clock: testClock(), ...options })
