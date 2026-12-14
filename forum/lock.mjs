import { mkdirSync, rmdirSync, statSync } from 'node:fs'

// One writer at a time on a shared file, across processes.
export function locked(file, write) {
  const lock = `${file}.lock`
  const sleeper = new Int32Array(new SharedArrayBuffer(4))
  for (let i = 0; ; i++) {
    try { mkdirSync(lock); break } catch (e) {
      if (e.code !== 'EEXIST' || i > 200) throw e
      try { if (Date.now() - statSync(lock).mtimeMs > 30000) rmdirSync(lock) } catch {}
      Atomics.wait(sleeper, 0, 0, 25)
    }
  }
  try { return write() } finally { rmdirSync(lock) }
}
