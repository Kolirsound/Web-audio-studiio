// Copyright (c) 2026 KOLAB. All rights reserved.
// FLAC encoder (lossless): fixed linear predictors of order 0–4, partitioned Rice residuals and the
// best of four stereo modes per block. Pure TypeScript, no dependencies, runs in the studio worker.
// Format: https://www.rfc-editor.org/rfc/rfc9639 . No React here.

import { md5 } from './md5'

export type FlacBits = 16 | 24

const BLOCK = 4096
const MAX_PARTITION_ORDER = 6

/** Float channels to integers: TPDF dither of ±1 LSB for 16 bit, plain rounding for 24 bit (as in the WAV encoder). */
export function quantize(chs: Float32Array[], bits: FlacBits, rand: () => number = Math.random): Int32Array[] {
  const max = bits === 16 ? 32767 : 8388607
  const min = -max - 1
  const n = chs[0]?.length ?? 0
  const out = chs.map(() => new Int32Array(n))
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < chs.length; c++) {
      const d = bits === 16 ? rand() - rand() : 0
      out[c][i] = Math.max(min, Math.min(max, Math.round(chs[c][i] * max + d)))
    }
  }
  return out
}

class BitWriter {
  buf = new Uint8Array(1 << 16)
  pos = 0 // bytes written
  private acc = 0 // pending bits, at most 31
  private n = 0

  private grow(extra: number) {
    if (this.pos + extra <= this.buf.length) return
    let size = this.buf.length * 2
    while (size < this.pos + extra) size *= 2
    const b = new Uint8Array(size)
    b.set(this.buf.subarray(0, this.pos))
    this.buf = b
  }

  /** Writes the low `bits` bits of a non-negative value (bits ≤ 32). */
  write(value: number, bits: number) {
    if (bits > 24) {
      this.write(Math.floor(value / 2 ** 24), bits - 24)
      this.write(value % 2 ** 24, 24)
      return
    }
    this.grow(8)
    this.acc = (this.acc * 2 ** bits + (value & (2 ** bits - 1))) % 2 ** 32
    this.n += bits
    while (this.n >= 8) {
      this.n -= 8
      this.buf[this.pos++] = Math.floor(this.acc / 2 ** this.n) & 0xff
    }
    this.acc %= 2 ** this.n
  }

  writeSigned(value: number, bits: number) {
    this.write(value < 0 ? value + 2 ** bits : value, bits)
  }

  /** q zero bits, then a one. */
  unary(q: number) {
    while (q >= 24) {
      this.write(0, 24)
      q -= 24
    }
    this.write(1, q + 1)
  }

  align() {
    if (this.n > 0) this.write(0, 8 - this.n)
  }

  bytes() {
    return this.buf.subarray(0, this.pos)
  }
}

const CRC8 = new Uint8Array(256)
const CRC16 = new Uint16Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff
  CRC8[i] = c
  let d = i << 8
  for (let k = 0; k < 8; k++) d = d & 0x8000 ? ((d << 1) ^ 0x8005) & 0xffff : (d << 1) & 0xffff
  CRC16[i] = d
}
export const crc8 = (b: Uint8Array) => b.reduce((c, x) => CRC8[c ^ x], 0)
export const crc16 = (b: Uint8Array) => b.reduce((c, x) => ((c << 8) & 0xffff) ^ CRC16[(c >> 8) ^ x], 0)

/** Residual of a fixed predictor of the given order (the first `order` samples are warm-up). */
function residual(x: Int32Array, order: number): Float64Array {
  const n = x.length
  const r = new Float64Array(Math.max(0, n - order))
  for (let i = order; i < n; i++) {
    let p = 0
    switch (order) {
      case 0: p = 0; break
      case 1: p = x[i - 1]; break
      case 2: p = 2 * x[i - 1] - x[i - 2]; break
      case 3: p = 3 * x[i - 1] - 3 * x[i - 2] + x[i - 3]; break
      default: p = 4 * x[i - 1] - 6 * x[i - 2] + 4 * x[i - 3] - x[i - 4]
    }
    r[i - order] = x[i] - p
  }
  return r
}

const zig = (v: number) => (v >= 0 ? 2 * v : -2 * v - 1)

/** Best Rice parameter and its cost in bits for residuals [from, to). */
function riceCost(u: Float64Array, from: number, to: number): { k: number; bits: number } {
  let sum = 0
  for (let i = from; i < to; i++) sum += u[i]
  const n = to - from
  if (n === 0) return { k: 0, bits: 0 }
  const guess = Math.max(0, Math.min(14, Math.floor(Math.log2(sum / n + 1))))
  let best = { k: guess, bits: Infinity }
  for (let k = Math.max(0, guess - 1); k <= Math.min(14, guess + 1); k++) {
    let bits = n * (k + 1)
    const div = 2 ** k
    for (let i = from; i < to; i++) bits += Math.floor(u[i] / div)
    if (bits < best.bits) best = { k, bits }
  }
  return best
}

interface Plan {
  order: number
  partOrder: number
  ks: number[]
  bits: number
  u: Float64Array
}

/** Cheapest fixed predictor and partitioning for one channel of one block. */
function plan(x: Int32Array, sampleBits: number): Plan {
  let best: Plan | null = null
  for (let order = 0; order <= Math.min(4, x.length - 1); order++) {
    const r = residual(x, order)
    const u = r.map(zig)
    for (let po = 0; po <= MAX_PARTITION_ORDER; po++) {
      const parts = 2 ** po
      if (x.length % parts !== 0 || x.length / parts <= order) break
      const per = x.length / parts
      const ks: number[] = []
      let bits = 6 + order * sampleBits + 6 + 4 * parts
      let from = 0
      for (let p = 0; p < parts; p++) {
        const to = (p + 1) * per - order
        const c = riceCost(u, from, to)
        ks.push(c.k)
        bits += c.bits
        from = to
      }
      if (!best || bits < best.bits) best = { order, partOrder: po, ks, bits, u }
    }
  }
  return best!
}

function writeSubframe(w: BitWriter, x: Int32Array, sampleBits: number) {
  let constant = true
  for (let i = 1; i < x.length && constant; i++) constant = x[i] === x[0]
  if (constant) {
    w.write(0, 1)
    w.write(0b000000, 6)
    w.write(0, 1)
    w.writeSigned(x[0], sampleBits)
    return
  }
  const p = plan(x, sampleBits)
  if (p.bits >= x.length * sampleBits + 8) {
    // Noise-like block: verbatim is smaller.
    w.write(0, 1)
    w.write(0b000001, 6)
    w.write(0, 1)
    for (let i = 0; i < x.length; i++) w.writeSigned(x[i], sampleBits)
    return
  }
  w.write(0, 1)
  w.write(0b001000 | p.order, 6)
  w.write(0, 1)
  for (let i = 0; i < p.order; i++) w.writeSigned(x[i], sampleBits)
  w.write(0b00, 2) // Rice, 4-bit parameters
  w.write(p.partOrder, 4)
  const parts = 2 ** p.partOrder
  const per = x.length / parts
  let from = 0
  for (let k = 0; k < parts; k++) {
    const to = (k + 1) * per - p.order
    const rk = p.ks[k]
    w.write(rk, 4)
    const div = 2 ** rk
    for (let i = from; i < to; i++) {
      const v = p.u[i]
      w.unary(Math.floor(v / div))
      if (rk > 0) w.write(v % div, rk)
    }
    from = to
  }
}

/** UTF-8-style coding of the frame number. */
function writeUtf8(w: BitWriter, v: number) {
  if (v < 0x80) return w.write(v, 8)
  const bytes: number[] = []
  let lead = 0xc0
  let cap = 0x1f
  for (;;) {
    bytes.unshift(0x80 | (v & 0x3f))
    v = Math.floor(v / 64)
    if (v <= cap) break
    lead = 0x80 | (lead >> 1)
    cap >>= 1
  }
  bytes.unshift(lead | v)
  for (const b of bytes) w.write(b, 8)
}

const SIZE_CODE: Record<number, number> = { 16: 0b100, 24: 0b110 }

/** Encodes PCM (one Int32Array per channel, 1 or 2 channels) as a FLAC file. */
export function encodeFlacInt(chs: Int32Array[], sampleRate: number, bits: FlacBits): Uint8Array<ArrayBuffer> {
  const nch = chs.length
  if (nch < 1 || nch > 2) throw new Error('FLAC: 1 or 2 channels')
  const total = chs[0].length
  const w = new BitWriter()
  // Header and STREAMINFO.
  for (const c of 'fLaC') w.write(c.charCodeAt(0), 8)
  w.write(1, 1) // last metadata block
  w.write(0, 7) // STREAMINFO
  w.write(34, 24)
  w.write(Math.min(BLOCK, Math.max(16, total)), 16)
  w.write(Math.min(BLOCK, Math.max(16, total)), 16)
  w.write(0, 24) // min frame size: unknown
  w.write(0, 24) // max frame size: unknown
  w.write(sampleRate, 20)
  w.write(nch - 1, 3)
  w.write(bits - 1, 5)
  w.write(total, 36)
  const sum = md5(pcmBytes(chs, bits))
  for (const b of sum) w.write(b, 8)

  let frame = 0
  for (let start = 0; start < total; start += BLOCK, frame++) {
    const n = Math.min(BLOCK, total - start)
    const blocks = chs.map((c) => c.subarray(start, start + n))
    // Stereo: try independent, left/side, right/side and mid/side; keep the smallest.
    let assign = nch - 1
    let subs: { x: Int32Array; bits: number }[] = blocks.map((x) => ({ x, bits }))
    if (nch === 2) {
      const [l, r] = blocks
      const side = new Int32Array(n)
      const mid = new Int32Array(n)
      for (let i = 0; i < n; i++) {
        side[i] = l[i] - r[i]
        mid[i] = Math.floor((l[i] + r[i]) / 2)
      }
      const cost = (x: Int32Array, b: number) => {
        let c = true
        for (let i = 1; i < x.length && c; i++) c = x[i] === x[0]
        return c ? b : Math.min(plan(x, b).bits, x.length * b)
      }
      const cl = cost(l, bits), cr = cost(r, bits), cs = cost(side, bits + 1), cm = cost(mid, bits)
      const opts = [
        { a: 1, c: cl + cr, s: [{ x: l, bits }, { x: r, bits }] },
        { a: 8, c: cl + cs, s: [{ x: l, bits }, { x: side, bits: bits + 1 }] },
        { a: 9, c: cs + cr, s: [{ x: side, bits: bits + 1 }, { x: r, bits }] },
        { a: 10, c: cm + cs, s: [{ x: mid, bits }, { x: side, bits: bits + 1 }] },
      ]
      const best = opts.reduce((a, b) => (b.c < a.c ? b : a))
      assign = best.a
      subs = best.s
    }
    w.align()
    const frameStart = w.pos
    w.write(0b11111111111110, 14)
    w.write(0, 1) // reserved
    w.write(0, 1) // fixed block size
    const sizeCode = n === BLOCK ? 0b1100 : n <= 256 ? 0b0110 : 0b0111
    w.write(sizeCode, 4)
    w.write(0b0000, 4) // sample rate from STREAMINFO
    w.write(assign, 4)
    w.write(SIZE_CODE[bits], 3)
    w.write(0, 1)
    writeUtf8(w, frame)
    if (sizeCode === 0b0110) w.write(n - 1, 8)
    if (sizeCode === 0b0111) w.write(n - 1, 16)
    w.write(crc8(w.buf.subarray(frameStart, w.pos)), 8)
    for (const s of subs) writeSubframe(w, s.x, s.bits)
    w.align()
    w.write(crc16(w.buf.subarray(frameStart, w.pos)), 16)
  }
  return w.bytes().slice()
}

/** Interleaved little-endian PCM bytes, as FLAC's STREAMINFO MD5 expects. */
function pcmBytes(chs: Int32Array[], bits: FlacBits): Uint8Array {
  const bytes = bits / 8
  const n = chs[0].length
  const out = new Uint8Array(n * chs.length * bytes)
  let o = 0
  for (let i = 0; i < n; i++) {
    for (const c of chs) {
      const v = c[i]
      out[o++] = v & 0xff
      out[o++] = (v >> 8) & 0xff
      if (bytes === 3) out[o++] = (v >> 16) & 0xff
    }
  }
  return out
}

/** Float channels to a FLAC file. */
export function encodeFlac(chs: Float32Array[], sampleRate: number, bits: FlacBits, rand: () => number = Math.random): Uint8Array<ArrayBuffer> {
  return encodeFlacInt(quantize(chs, bits, rand), sampleRate, bits)
}
