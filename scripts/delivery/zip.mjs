// A minimal, read-only reader of ZIP archives (a VSIX is one): the entries and their decompressed content. No dependency, no ZIP64, no encryption: anything else is refused, never guessed.
import { readFileSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'

/** @param {Buffer} buf @returns {{name: string, data: Buffer, directory: boolean}[]} in the order of the central directory */
export function readZip(buf) {
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new Error('zip: end of central directory not found')
  const count = buf.readUInt16LE(eocd + 10), size = buf.readUInt32LE(eocd + 12), offset = buf.readUInt32LE(eocd + 16)
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) throw new Error('zip: ZIP64 is not supported')
  const entries = []
  let p = offset
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip: bad central directory entry')
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24)
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42)
    if (flags & 1) throw new Error('zip: encrypted entries are not supported')
    // The name is UTF-8 when bit 11 is set, and is read as UTF-8 in every case (a VSIX writes ASCII names).
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8')
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error(`zip: bad local header for ${name}`)
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const raw = buf.subarray(start, start + csize)
    let data
    if (method === 0) data = Buffer.from(raw)
    else if (method === 8) data = inflateRawSync(raw)
    else throw new Error(`zip: unsupported compression method ${method} for ${name}`)
    if (data.length !== usize) throw new Error(`zip: size mismatch for ${name}`)
    entries.push({ name, data, directory: name.endsWith('/') })
    p += 46 + nlen + elen + clen
  }
  return entries
}
export const readZipFile = path => readZip(readFileSync(path))
