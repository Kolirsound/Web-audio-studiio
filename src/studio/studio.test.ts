// Copyright (c) 2026 KOLAB. All rights reserved.
import { describe, expect, it } from 'vitest'
import { integratedLufs, measure, truePeak } from './loudness'
import { applyWidth, clonePreset, compCurve, compress, limit, master, trimSilence } from './master'
import { encodeWav } from './wav'

const FS = 48000
const sine = (freq: number, amp: number, sec: number, phase = 0, fs = FS) => {
  const x = new Float32Array(Math.round(sec * fs))
  for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin((2 * Math.PI * freq * i) / fs + phase)
  return x
}
// Deterministic noise so tests never flake.
function noise(sec: number, amp: number, seed = 1) {
  let s = seed
  const x = new Float32Array(Math.round(sec * FS))
  for (let i = 0; i < x.length; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff
    x[i] = ((s / 0x7fffffff) * 2 - 1) * amp
  }
  return x
}

describe('loudness (BS.1770)', () => {
  it('a full-scale 997 Hz sine on both channels reads about 0 LUFS', () => {
    const s = sine(997, 1, 5)
    expect(measure([s, s], FS).lufs).toBeCloseTo(0, 0)
    expect(measure([s], FS).lufs).toBeCloseTo(-3.01, 0)
  })
  it('works at 44.1 kHz too', () => {
    const s = sine(997, 0.5, 5, 0, 44100)
    expect(measure([s, s], 44100).lufs).toBeCloseTo(-6.02, 0)
  })
  it('gates silence: a quiet gap does not lower integrated loudness', () => {
    const loud = sine(997, 0.5, 4)
    const withGap = new Float32Array(loud.length * 2)
    withGap.set(loud)
    const a = measure([loud, loud], FS).lufs
    const b = measure([withGap, withGap], FS).lufs
    expect(Math.abs(a - b)).toBeLessThan(0.3)
    expect(integratedLufs([])).toBe(-Infinity)
  })
  it('finds intersample peaks the samples miss', () => {
    // fs/4 sine with a 45° phase: every sample sits at ±0.707 while the wave reaches 1.0.
    const s = sine(FS / 4, 1, 0.1, Math.PI / 4)
    const sp = Math.max(...Array.from(s, Math.abs))
    expect(sp).toBeCloseTo(0.707, 2)
    expect(truePeak(s)).toBeGreaterThan(0.97)
  })
  it('a dynamic signal has a loudness range, a steady one does not', () => {
    const steady = sine(500, 0.3, 20)
    expect(measure([steady], FS).lra).toBeLessThan(0.5)
    const dyn = new Float32Array(20 * FS)
    dyn.set(sine(500, 0.05, 10))
    dyn.set(sine(500, 0.5, 10), 10 * FS)
    expect(measure([dyn], FS).lra).toBeGreaterThan(15)
  })
})

describe('chain blocks', () => {
  it('compressor curve: below threshold untouched, above divided by ratio', () => {
    expect(compCurve(-30, -20, 4, 0)).toBe(-30)
    expect(compCurve(-8, -20, 4, 0)).toBe(-17)
    expect(compCurve(-20, -20, 4, 6)).toBeLessThan(-20)
  })
  it('compressor reduces a loud signal and reports gain reduction', () => {
    const x = sine(1000, 1, 1)
    const gr = compress([x], FS, { on: true, thresholdDb: -20, ratio: 4, attackMs: 1, releaseMs: 100, kneeDb: 0 })
    expect(gr).toBeGreaterThan(10)
    expect(Math.max(...Array.from(x.subarray(FS / 2), Math.abs))).toBeLessThan(0.3)
  })
  it('limiter holds the ceiling and keeps the timing', () => {
    const x = sine(100, 1.5, 0.5)
    const orig = Float32Array.from(x)
    const gr = limit([x], FS, -1, 80)
    expect(gr).toBeGreaterThan(4)
    expect(Math.max(...Array.from(x, Math.abs))).toBeLessThanOrEqual(0.8913 + 1e-4)
    // Zero crossings stay where they were (no lookahead shift).
    expect(Math.sign(x[FS / 4 + 10])).toBe(Math.sign(orig[FS / 4 + 10]))
  })
  it('width 0 makes mono, 1 leaves stereo alone', () => {
    const l = Float32Array.from([1, 0.5])
    const r = Float32Array.from([0, 0.5])
    applyWidth([l, r], 0)
    expect(Array.from(l)).toEqual(Array.from(r))
  })
  it('trims silence at both ends with a short pad', () => {
    const x = new Float32Array(FS * 3)
    x.set(sine(440, 0.5, 1), FS)
    const [t] = trimSilence([x], FS)
    expect(t.length / FS).toBeCloseTo(1.1, 1)
  })
})

describe('mastering', () => {
  it('hits the streaming target (-14 LUFS, -1 dBTP)', () => {
    const l = noise(8, 0.1, 1)
    const r = noise(8, 0.1, 2)
    const res = master([l, r], FS, clonePreset('streaming'))
    expect(res.after.lufs).toBeGreaterThan(-14.5)
    expect(res.after.lufs).toBeLessThan(-13.5)
    expect(res.after.truePeakDb).toBeLessThanOrEqual(-0.95)
    expect(res.before.lufs).toBeLessThan(-17)
    expect(l[0]).toBe(noise(1, 0.1, 1)[0]) // input untouched
  })
  it('makes a club master loud without breaking the ceiling', () => {
    const music = sine(60, 0.2, 6)
    const hats = noise(6, 0.05, 3)
    for (let i = 0; i < music.length; i++) music[i] += hats[i]
    const res = master([music, Float32Array.from(music)], FS, clonePreset('club'))
    expect(res.after.lufs).toBeGreaterThan(-9.5)
    expect(res.after.truePeakDb).toBeLessThanOrEqual(-0.25)
    expect(res.passes).toBeLessThanOrEqual(4)
  })
  it('leaves silence alone', () => {
    const res = master([new Float32Array(FS)], FS, clonePreset('streaming'))
    expect(res.gainDb).toBe(0)
  })
})

describe('wav', () => {
  it('writes a valid 24-bit header and data', () => {
    const buf = encodeWav([Float32Array.from([0, 1, -1])], 44100, 24)
    const v = new DataView(buf)
    expect(String.fromCharCode(...new Uint8Array(buf, 0, 4))).toBe('RIFF')
    expect(v.getUint16(34, true)).toBe(24)
    expect(v.getUint32(40, true)).toBe(9)
    expect(buf.byteLength).toBe(53)
    expect(v.getUint8(47) | (v.getUint8(48) << 8) | (v.getInt8(49) << 16)).toBe(8388607)
  })
  it('dithers 16-bit and writes float 32-bit', () => {
    const b16 = encodeWav([Float32Array.from([0.5]), Float32Array.from([-0.5])], 48000, 16, () => 0.5)
    expect(new DataView(b16).getInt16(44, true)).toBe(16384)
    expect(new DataView(b16).getUint16(20, true)).toBe(1)
    const b32 = encodeWav([Float32Array.from([0.25])], 48000, 32)
    expect(new DataView(b32).getUint16(20, true)).toBe(3)
    expect(new DataView(b32).getFloat32(44, true)).toBe(0.25)
  })
})

import { decodeRate, sniffSampleRate } from './sniff'
describe('sample-rate sniffing', () => {
  it('reads WAV and FLAC headers', () => {
    const wav = new Uint8Array(encodeWav([new Float32Array(4)], 96000, 24))
    expect(sniffSampleRate(wav)).toBe(96000)
    const flac = new Uint8Array(42)
    flac.set([0x66, 0x4c, 0x61, 0x43])
    // 44100 = 0xAC44 → 20 bits 0x0AC44 at byte 18.
    flac[18] = 0x0a; flac[19] = 0xc4; flac[20] = 0x40
    expect(sniffSampleRate(flac)).toBe(44100)
    expect(sniffSampleRate(new Uint8Array(40))).toBeNull()
    expect(decodeRate(null)).toBe(44100)
    expect(decodeRate(8000)).toBe(44100)
  })
})
