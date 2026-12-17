// A subscription or an API that has used up its quota. Only the text of a failure is judged here: what an agent reads or
// writes may well speak of limits and is never looked at. Nothing takes over automatically: the mission stops and says so.
const LIMIT = /(hit your (?:[a-z0-9-]+ )?limit|usage limit|limit reached|out of (?:extra )?usage|rate.?limit|quota (?:exceeded|exhausted)|insufficient_quota|too many requests|\b429\b)/i
export const isLimit = (/** @type {unknown} */ text) => LIMIT.test(String(text ?? ''))
