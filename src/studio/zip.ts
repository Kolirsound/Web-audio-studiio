// Copyright (c) 2026 KOLAB. All rights reserved.
// Minimal ZIP writer (stored, no compression: audio is already as small as it gets) with UTF-8 names
// and ZIP64-free limits (each file and the archive under 4 GB). Used for batch downloads. No React here.

const CRC_TABLE = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC_TABLE[i] = c >>> 0
}

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export interface ZipEntry {
  name: string
  data: Uint8Array
  /** Modification time; defaults to now. */
  date?: Date
}

/** Makes names unique inside the archive: "a.wav", "a (2).wav", … */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>()
  return names.map((n) => {
    const clean = n.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'file'
    const key = clean.toLowerCase()
    const k = (seen.get(key) ?? 0) + 1
    seen.set(key, k)
    if (k === 1) return clean
    const dot = clean.lastIndexOf('.')
    return dot > 0 ? `${clean.slice(0, dot)} (${k})${clean.slice(dot)}` : `${clean} (${k})`
  })
}

function dosTime(d: Date): [number, number] {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2)
  const date = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  return [time, date]
}

export function zip(entries: ZipEntry[]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder()
  const names = uniqueNames(entries.map((e) => e.name)).map((n) => enc.encode(n))
  const size = entries.reduce((a, e, i) => a + 30 + names[i].length + e.data.length + 46 + names[i].length, 22)
  if (size > 0xffffffff) throw new Error('zip-too-large')
  const out = new Uint8Array(size)
  const v = new DataView(out.buffer)
  let o = 0
  const central: { name: Uint8Array; crc: number; len: number; offset: number; time: number; date: number }[] = []
  entries.forEach((e, i) => {
    const name = names[i]
    const crc = crc32(e.data)
    const [time, date] = dosTime(e.date ?? new Date())
    central.push({ name, crc, len: e.data.length, offset: o, time, date })
    v.setUint32(o, 0x04034b50, true)
    v.setUint16(o + 4, 20, true) // version needed
    v.setUint16(o + 6, 0x0800, true) // UTF-8 names
    v.setUint16(o + 8, 0, true) // stored
    v.setUint16(o + 10, time, true)
    v.setUint16(o + 12, date, true)
    v.setUint32(o + 14, crc, true)
    v.setUint32(o + 18, e.data.length, true)
    v.setUint32(o + 22, e.data.length, true)
    v.setUint16(o + 26, name.length, true)
    v.setUint16(o + 28, 0, true)
    out.set(name, o + 30)
    out.set(e.data, o + 30 + name.length)
    o += 30 + name.length + e.data.length
  })
  const cdStart = o
  for (const c of central) {
    v.setUint32(o, 0x02014b50, true)
    v.setUint16(o + 4, 20, true)
    v.setUint16(o + 6, 20, true)
    v.setUint16(o + 8, 0x0800, true)
    v.setUint16(o + 10, 0, true)
    v.setUint16(o + 12, c.time, true)
    v.setUint16(o + 14, c.date, true)
    v.setUint32(o + 16, c.crc, true)
    v.setUint32(o + 20, c.len, true)
    v.setUint32(o + 24, c.len, true)
    v.setUint16(o + 28, c.name.length, true)
    v.setUint32(o + 42, c.offset, true)
    out.set(c.name, o + 46)
    o += 46 + c.name.length
  }
  v.setUint32(o, 0x06054b50, true)
  v.setUint16(o + 8, central.length, true)
  v.setUint16(o + 10, central.length, true)
  v.setUint32(o + 12, o - cdStart, true)
  v.setUint32(o + 16, cdStart, true)
  return out
}
