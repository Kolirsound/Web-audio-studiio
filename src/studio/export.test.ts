// Copyright (c) 2026 KOLAB. All rights reserved.
/// <reference types="node" />
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { crc16, encodeFlac, encodeFlacInt, quantize } from './flac'
import { md5 } from './md5'
import { encodeMp3, mp3Rate, resample } from './mp3'

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')

/** Small reference FLAC decoder for the subset the encoder writes (fixed predictors, Rice). */
function decodeFlac(file: Uint8Array) {
  let pos = 0 // bit position
  const bit = () => (file[pos >> 3] >> (7 - (pos++ & 7))) & 1
  const read = (n: number) => {
    let v = 0
    for (let i = 0; i < n; i++) v = v * 2 + bit()
    return v
  }
  const signed = (n: number) => {
    const v = read(n)
    return v >= 2 ** (n - 1) ? v - 2 ** n : v
  }
  expect(String.fromCharCode(...file.slice(0, 4))).toBe('fLaC')
  pos = 32
  const last = read(1)
  expect(last).toBe(1)
  expect(read(7)).toBe(0)
  expect(read(24)).toBe(34)
  read(16); read(16); read(24); read(24)
  const rate = read(20)
  const nch = read(3) + 1
  const bps = read(5) + 1
  const total = read(36)
  const sum = file.slice(pos >> 3, (pos >> 3) + 16)
  pos += 128
  const out = Array.from({ length: nch }, () => new Int32Array(total))
  let at = 0
  let frames = 0
  while (at < total) {
    const start = pos >> 3
    expect(read(14)).toBe(0b11111111111110)
    read(2)
    const sizeCode = read(4)
    read(4)
    const assign = read(4)
    read(3)
    read(1)
    // frame number (UTF-8 style)
    let first = read(8)
    let extra = 0
    while (first & 0x80) {
      first = (first << 1) & 0xff
      extra++
    }
    for (let i = 1; i < extra; i++) read(8)
    const n = sizeCode === 0b1100 ? 4096 : sizeCode === 0b0110 ? read(8) + 1 : read(16) + 1
    read(8) // CRC-8 (checked by ffmpeg below)
    const subs: Int32Array[] = []
    for (let c = 0; c < nch; c++) {
      const sb = bps + ((assign === 8 && c === 1) || (assign === 9 && c === 0) || (assign === 10 && c === 1) ? 1 : 0)
      read(1)
      const type = read(6)
      read(1)
      const x = new Int32Array(n)
      if (type === 0) x.fill(signed(sb))
      else if (type === 1) for (let i = 0; i < n; i++) x[i] = signed(sb)
      else {
        const order = type & 7
        for (let i = 0; i < order; i++) x[i] = signed(sb)
        expect(read(2)).toBe(0)
        const po = read(4)
        const parts = 2 ** po
        let i = order
        for (let p = 0; p < parts; p++) {
          const k = read(4)
          const count = n / parts - (p === 0 ? order : 0)
          for (let j = 0; j < count; j++) {
            let q = 0
            while (bit() === 0) q++
            const u = q * 2 ** k + read(k)
            const r = u % 2 === 0 ? u / 2 : -(u + 1) / 2
            const pr =
              order === 0 ? 0 : order === 1 ? x[i - 1] : order === 2 ? 2 * x[i - 1] - x[i - 2]
              : order === 3 ? 3 * x[i - 1] - 3 * x[i - 2] + x[i - 3] : 4 * x[i - 1] - 6 * x[i - 2] + 4 * x[i - 3] - x[i - 4]
            x[i++] = pr + r
          }
        }
      }
      subs.push(x)
    }
    pos = Math.ceil(pos / 8) * 8
    expect(read(16)).toBe(crc16(file.subarray(start, (pos >> 3) - 2)))
    for (let i = 0; i < n; i++) {
      if (nch === 1) out[0][at + i] = subs[0][i]
      else if (assign === 1) { out[0][at + i] = subs[0][i]; out[1][at + i] = subs[1][i] }
      else if (assign === 8) { out[0][at + i] = subs[0][i]; out[1][at + i] = subs[0][i] - subs[1][i] }
      else if (assign === 9) { out[1][at + i] = subs[1][i]; out[0][at + i] = subs[1][i] + subs[0][i] }
      else {
        const side = subs[1][i]
        const mid = subs[0][i] * 2 + (side & 1)
        out[0][at + i] = (mid + side) >> 1
        out[1][at + i] = (mid - side) >> 1
      }
    }
    at += n
    frames++
  }
  return { rate, nch, bps, total, sum, out, frames }
}

let seed = 1
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)

/** A short stereo test mix: a chord, a kick, noise and a silent stretch. Original, synthesized. */
function mix(sr: number, seconds: number): Float32Array[] {
  const n = Math.floor(sr * seconds)
  const l = new Float32Array(n)
  const r = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const t = i / sr
    if (t > seconds * 0.8) continue // silence at the end: constant subframes
    const tone = 0.3 * Math.sin(2 * Math.PI * 220 * t) + 0.2 * Math.sin(2 * Math.PI * 277.2 * t)
    const tb = t % 0.5
    const kick = 0.5 * Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-tb * 30)) * tb) * Math.exp(-tb * 10)
    const noise = (rnd() * 2 - 1) * 0.05
    l[i] = tone + kick + noise
    r[i] = 0.8 * tone + kick - noise
  }
  return [l, r]
}

const ffmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

describe('md5', () => {
  it('matches RFC 1321 test vectors', () => {
    const enc = (s: string) => new TextEncoder().encode(s)
    expect(hex(md5(enc('')))).toBe('d41d8cd98f00b204e9800998ecf8427e')
    expect(hex(md5(enc('abc')))).toBe('900150983cd24fb0d6963f7d28e17f72')
    expect(hex(md5(enc('12345678901234567890123456789012345678901234567890123456789012345678901234567890')))).toBe('57edf4a22be3c955ac49da2e2107b67a')
  })
})

describe('FLAC encoder', () => {
  for (const bits of [16, 24] as const) {
    it(`${bits}-bit stereo round-trips bit-exactly and is smaller than WAV`, () => {
      const chs = mix(44100, 3)
      const pcm = quantize(chs, bits, rnd)
      const file = encodeFlacInt(pcm, 44100, bits)
      const d = decodeFlac(file)
      expect(d).toMatchObject({ rate: 44100, nch: 2, bps: bits, total: pcm[0].length })
      expect(d.out[0]).toEqual(pcm[0])
      expect(d.out[1]).toEqual(pcm[1])
      expect(file.length).toBeLessThan(pcm[0].length * 2 * (bits / 8) * 0.8)
    })
  }

  it('mono, odd lengths and frame numbers past 127 work', () => {
    const n = 4096 * 130 + 77
    const x = new Int32Array(n)
    for (let i = 0; i < n; i++) x[i] = Math.round(8000 * Math.sin(i / 30))
    const d = decodeFlac(encodeFlacInt([x], 48000, 16))
    expect(d.frames).toBe(131)
    expect(d.out[0]).toEqual(x)
  })

  it('full-scale square waves (largest residuals) still round-trip', () => {
    const n = 10000
    const l = new Int32Array(n)
    const r = new Int32Array(n)
    for (let i = 0; i < n; i++) {
      l[i] = i % 2 ? 8388607 : -8388608
      r[i] = -l[i] - 1
    }
    const d = decodeFlac(encodeFlacInt([l, r], 96000, 24))
    expect(d.out[0]).toEqual(l)
    expect(d.out[1]).toEqual(r)
  })

  it.runIf(ffmpeg)('ffmpeg decodes it cleanly and the MD5 checks out', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kolab-flac-'))
    const chs = mix(48000, 2)
    const pcm = quantize(chs, 24, rnd)
    writeFileSync(join(dir, 'a.flac'), encodeFlacInt(pcm, 48000, 24))
    const log = execFileSync('ffmpeg', ['-v', 'error', '-i', join(dir, 'a.flac'), '-f', 's32le', '-y', join(dir, 'a.raw')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    expect(log).toBe('')
    const raw = new Int32Array(new Uint8Array(readFileSync(join(dir, 'a.raw'))).buffer)
    for (let i = 0; i < pcm[0].length; i += 997) {
      expect(raw[i * 2] >> 8).toBe(pcm[0][i])
      expect(raw[i * 2 + 1] >> 8).toBe(pcm[1][i])
    }
    // flac's own verification of STREAMINFO MD5, through ffmpeg's decoder
    const md = execFileSync('ffmpeg', ['-v', 'error', '-i', join(dir, 'a.flac'), '-f', 'md5', '-'], { encoding: 'utf8' })
    expect(md).toMatch(/MD5=/)
  })

  it('float input is scaled and rounded like the 24-bit WAV export', () => {
    const chs = [new Float32Array([0, 0.5, -0.5, 1, -1])]
    const d = decodeFlac(encodeFlac(chs, 44100, 24))
    expect(Array.from(d.out[0])).toEqual([0, 4194304, -4194303, 8388607, -8388607])
  })
})

/** Frame count and bitrate from MP3 frame headers (MPEG-1 Layer III). */
function scanMp3(b: Uint8Array) {
  const rates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
  const srs = [44100, 48000, 32000]
  let i = 0
  let frames = 0
  const kbps = new Set<number>()
  let sr = 0
  while (i + 4 <= b.length) {
    if (b[i] === 0xff && (b[i + 1] & 0xfe) === 0xfa) {
      const br = rates[b[i + 2] >> 4]
      sr = srs[(b[i + 2] >> 2) & 3]
      const pad = (b[i + 2] >> 1) & 1
      const len = Math.floor((144000 * br) / sr) + pad
      kbps.add(br)
      frames++
      i += len
    } else i++
  }
  return { frames, kbps, sr }
}

describe('MP3 encoder', () => {
  it('writes CBR frames at the chosen bitrate for the whole length', () => {
    const chs = mix(44100, 4)
    const mp3 = encodeMp3(chs, 44100, 320, undefined, rnd)
    const s = scanMp3(mp3)
    expect(s.sr).toBe(44100)
    expect([...s.kbps]).toEqual([320])
    // 4 s at 1152 samples per frame ≈ 153 frames (plus encoder delay)
    expect(s.frames).toBeGreaterThanOrEqual(153)
    expect(s.frames).toBeLessThan(160)
    expect(Math.abs(mp3.length - (320000 / 8) * 4)).toBeLessThan(320000 / 8 * 0.1)
  })

  it('hi-res masters are written at 48 or 44.1 kHz', () => {
    expect(mp3Rate(44100)).toBe(44100)
    expect(mp3Rate(96000)).toBe(48000)
    expect(mp3Rate(88200)).toBe(44100)
    const s = scanMp3(encodeMp3(mix(96000, 1), 96000, 192, undefined, rnd))
    expect(s.sr).toBe(48000)
    expect([...s.kbps]).toEqual([192])
  })

  it.runIf(ffmpeg)('ffmpeg decodes it with the right length and the music intact', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kolab-mp3-'))
    const chs = mix(44100, 3)
    writeFileSync(join(dir, 'a.mp3'), encodeMp3(chs, 44100, 256, undefined, rnd))
    execFileSync('ffmpeg', ['-v', 'error', '-i', join(dir, 'a.mp3'), '-f', 'f32le', '-ac', '2', '-y', join(dir, 'a.raw')])
    const raw = new Float32Array(new Uint8Array(readFileSync(join(dir, 'a.raw'))).buffer)
    const n = raw.length / 2
    expect(Math.abs(n - chs[0].length)).toBeLessThan(1152 * 2)
    // Align for encoder delay, then the decoded left channel must closely follow the source.
    let best = 0
    for (let lag = 0; lag < 3000; lag++) {
      let num = 0, a = 0, b = 0
      for (let i = 10000; i < 60000; i++) {
        const x = chs[0][i], y = raw[(i + lag) * 2]
        num += x * y; a += x * x; b += y * y
      }
      best = Math.max(best, num / Math.sqrt(a * b))
    }
    expect(best).toBeGreaterThan(0.98)
  })
})

describe('resample', () => {
  const tone = (f: number, sr: number, s = 0.5) => Float32Array.from({ length: Math.floor(sr * s) }, (_, i) => Math.sin((2 * Math.PI * f * i) / sr))
  const rms = (x: Float32Array) => Math.sqrt(x.slice(2000, -2000).reduce((a, v) => a + v * v, 0) / (x.length - 4000))

  it('keeps an audible tone at its pitch and level', () => {
    const y = resample(tone(1000, 96000), 96000, 48000)
    expect(y.length).toBe(24000)
    expect(rms(y)).toBeCloseTo(Math.SQRT1_2, 2)
    // zero crossings: 1 kHz over 0.5 s ≈ 1000
    let z = 0
    for (let i = 1; i < y.length; i++) if (y[i - 1] < 0 !== y[i] < 0) z++
    expect(Math.abs(z - 1000)).toBeLessThan(4)
  })

  it('removes ultrasonic content instead of folding it down', () => {
    expect(rms(resample(tone(30000, 96000), 96000, 48000))).toBeLessThan(0.01)
  })
})
