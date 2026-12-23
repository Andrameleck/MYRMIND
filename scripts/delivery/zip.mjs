// A strict, read-only reader of ZIP archives, scoped to what a VSIX is (an archive written by the packaging tool). It refuses what it can not interpret instead of guessing.
// Supported: one disk, stored (0) and deflated (8) entries, UTF-8 names (or ASCII), optional data descriptors, an archive comment.
// Refused on purpose: ZIP64, multi-disk archives, encryption (flag bits 0 and 6), other compression methods, non-ASCII names not flagged UTF-8, invalid UTF-8, truncated or inconsistent
// structures, overlapping entries, local headers that disagree with the central directory, wrong CRC-32 or sizes, duplicated names, ambiguous paths (empty, `.`, `..`, absolute,
// backslash, control characters), more than MAX_ENTRIES entries, more than MAX_ENTRY or MAX_TOTAL decompressed bytes. It is not a general ZIP library and does not extract anything to disk.
// The reader was kept (rather than a third-party library) to add no dependency to a release-integrity tool; the limits above and the negative tests carry the risk instead.
import { readFileSync } from 'node:fs'
import { inflateRawSync, crc32 } from 'node:zlib'

export const MAX_ENTRIES = 20000
export const MAX_ENTRY = 256 * 1024 * 1024
export const MAX_TOTAL = 1024 * 1024 * 1024
const fail = why => { throw new Error(`zip: ${why}`) }
const utf8 = new TextDecoder('utf-8', { fatal: true })

/** A path inside an archive, as a ZIP name: refuses what is ambiguous. A trailing `/` (a directory) is allowed once. */
export function checkName(name) {
  const body = name.endsWith('/') ? name.slice(0, -1) : name
  if (!body) fail(`empty name: ${JSON.stringify(name)}`)
  if (/[\u0000-\u001f\u007f]/.test(name)) fail(`control character in a name: ${JSON.stringify(name)}`)
  if (name.includes('\\')) fail(`backslash in a name: ${JSON.stringify(name)}`)
  if (body.startsWith('/') || /^[A-Za-z]:/.test(body)) fail(`absolute path: ${JSON.stringify(name)}`)
  if (body.split('/').some(s => s === '' || s === '.' || s === '..')) fail(`ambiguous path (empty, . or .. component): ${JSON.stringify(name)}`)
}

/** @param {Buffer} buf @returns {{name: string, data: Buffer, directory: boolean}[]} in the order of the central directory */
export function readZip(buf) {
  const u16 = p => { if (p < 0 || p + 2 > buf.length) fail('truncated archive'); return buf.readUInt16LE(p) }
  const u32 = p => { if (p < 0 || p + 4 > buf.length) fail('truncated archive'); return buf.readUInt32LE(p) }
  if (buf.length < 22) fail('too short to be an archive')
  // The end record: the last signature whose comment length reaches exactly the end of the file (a signature inside a comment does not count).
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50 && i + 22 + buf.readUInt16LE(i + 20) === buf.length) { eocd = i; break }
  if (eocd < 0) fail('end of central directory not found (or the archive is truncated)')
  const disk = u16(eocd + 4), cdDisk = u16(eocd + 6), here = u16(eocd + 8), count = u16(eocd + 10), size = u32(eocd + 12), offset = u32(eocd + 16)
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) fail('ZIP64 is not supported')
  if (disk !== 0 || cdDisk !== 0 || here !== count) fail('multi-disk archives are not supported')
  if (count > MAX_ENTRIES) fail(`more than ${MAX_ENTRIES} entries`)
  if (offset + size !== eocd) fail('the central directory does not end where the end record begins')
  const entries = [], ranges = [], seen = new Set()
  let p = offset, total = 0
  for (let i = 0; i < count; i++) {
    if (u32(p) !== 0x02014b50) fail('bad central directory entry')
    const flags = u16(p + 8), method = u16(p + 10), crc = u32(p + 16), csize = u32(p + 20), usize = u32(p + 24)
    const nlen = u16(p + 28), elen = u16(p + 30), clen = u16(p + 32), diskStart = u16(p + 34), local = u32(p + 42)
    if (csize === 0xffffffff || usize === 0xffffffff || local === 0xffffffff) fail('ZIP64 is not supported')
    if (flags & 0x41) fail('encrypted entries are not supported')
    if (diskStart !== 0) fail('multi-disk archives are not supported')
    if (p + 46 + nlen + elen + clen > offset + size) fail('central directory entry outside the directory')
    const rawName = buf.subarray(p + 46, p + 46 + nlen)
    if (!(flags & 0x800) && rawName.some(b => b > 0x7f)) fail('a non-ASCII name that is not flagged UTF-8 (legacy code page) is not supported')
    let name
    try { name = utf8.decode(rawName) } catch { fail('a name is not valid UTF-8') }
    checkName(name)
    if (seen.has(name)) fail(`duplicate entry: ${name}`)
    seen.add(name)
    if (method !== 0 && method !== 8) fail(`unsupported compression method ${method} for ${name}`)
    if (method === 0 && csize !== usize) fail(`stored entry with different sizes: ${name}`)
    if (usize > MAX_ENTRY) fail(`entry larger than ${MAX_ENTRY} bytes: ${name}`)
    total += usize
    if (total > MAX_TOTAL) fail(`more than ${MAX_TOTAL} decompressed bytes in all`)
    if (u32(local) !== 0x04034b50) fail(`bad local header for ${name}`)
    const lflags = u16(local + 6), lmethod = u16(local + 8), lnlen = u16(local + 26), lelen = u16(local + 28)
    if (lmethod !== method || (lflags & 0x41) || lnlen !== nlen || !buf.subarray(local + 30, local + 30 + lnlen).equals(rawName)) fail(`the local header of ${name} disagrees with the central directory`)
    const start = local + 30 + lnlen + lelen
    if (start + csize > offset) fail(`data of ${name} outside the file or overlapping the central directory`)
    ranges.push([local, start + csize, name])
    const raw = buf.subarray(start, start + csize)
    let data
    if (method === 0) data = Buffer.from(raw)
    else { try { data = inflateRawSync(raw, { maxOutputLength: usize + 1 }) } catch (e) { fail(`cannot inflate ${name}: ${e.code ?? e.message}`) } }
    if (data.length !== usize) fail(`size mismatch for ${name}`)
    if (crc32(data) !== crc) fail(`CRC-32 mismatch for ${name}`)
    entries.push({ name, data, directory: name.endsWith('/') })
    p += 46 + nlen + elen + clen
  }
  if (p !== offset + size) fail('the central directory has bytes that no entry accounts for')
  ranges.sort((a, b) => a[0] - b[0])
  for (let i = 1; i < ranges.length; i++) if (ranges[i][0] < ranges[i - 1][1]) fail(`overlapping entries: ${ranges[i - 1][2]} and ${ranges[i][2]}`)
  return entries
}
export const readZipFile = path => readZip(readFileSync(path))
