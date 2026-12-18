// Copyright (c) 2026 KOLAB. All rights reserved.
import { describe, expect, it } from 'vitest'
import { PRESETS, clonePreset, defaultMultiband, master, multibandCompress, sanitizeSettings, splitBands, studioEq } from './master'

const FS = 48000

/** Magnitude (dB) of a real signal at one frequency (single-bin DFT). */
function levelAt(x: Float32Array, f: number): number {
  let re = 0
  let im = 0
  for (let i = 0; i < x.length; i++) {
    re += x[i] * Math.cos((2 * Math.PI * f * i) / FS)
    im -= x[i] * Math.sin((2 * Math.PI * f * i) / FS)
  }
  return 20 * Math.log10(Math.hypot(re, im) + 1e-30)
}

const tone = (f: number, amp: number, seconds = 1) => Float32Array.from({ length: FS * seconds }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / FS))
const rms = (x: Float32Array, from = 0) => Math.sqrt(x.subarray(from).reduce((a, v) => a + v * v, 0) / (x.length - from))

describe('crossover', () => {
  it('the three bands sum back to a flat response (impulse, 20 Hz–20 kHz within 0.05 dB)', () => {
    const imp = new Float32Array(FS)
    imp[0] = 1
    const [l, m, h] = splitBands([imp], FS, 120, 4000)
    const sum = new Float32Array(FS)
    for (let i = 0; i < FS; i++) sum[i] = l[0][i] + m[0][i] + h[0][i]
    for (const f of [20, 60, 120, 300, 1000, 4000, 8000, 16000, 20000]) {
      expect(Math.abs(levelAt(sum, f))).toBeLessThan(0.05)
    }
  })

  it('each band carries its own range', () => {
    const imp = new Float32Array(FS)
    imp[0] = 1
    const [l, m, h] = splitBands([imp], FS, 120, 4000)
    expect(levelAt(l[0], 40)).toBeGreaterThan(-0.5)
    expect(levelAt(l[0], 1000)).toBeLessThan(-40)
    expect(levelAt(m[0], 1000)).toBeGreaterThan(-0.5)
    expect(levelAt(m[0], 40)).toBeLessThan(-30)
    expect(levelAt(m[0], 15000)).toBeLessThan(-25)
    expect(levelAt(h[0], 12000)).toBeGreaterThan(-0.5)
    expect(levelAt(h[0], 1000)).toBeLessThan(-30)
    // at a crossover both neighbours are −6 dB (LR4)
    expect(levelAt(l[0], 120)).toBeCloseTo(-6.02, 1)
    expect(levelAt(m[0], 120)).toBeCloseTo(-6.02, 1)
  })
})

describe('multiband compressor', () => {
  it('turns down only the band that is over its threshold', () => {
    // Loud bass at 60 Hz, quiet hats at 10 kHz.
    const bass = tone(60, 0.8)
    const hats = tone(10000, 0.02)
    const x = bass.map((v, i) => v + hats[i])
    const m = defaultMultiband(true)
    m.bands[0] = { thresholdDb: -20, ratio: 4, attackMs: 5, releaseMs: 100, gainDb: 0 }
    const gr = multibandCompress([x], FS, m)
    expect(gr[0]).toBeGreaterThan(6)
    expect(gr[2]).toBe(0)
    const half = FS / 2
    const tail = x.subarray(half)
    // bass came down by several dB, hats kept their level
    expect(levelAt(tail, 60) - levelAt(bass.subarray(half), 60)).toBeLessThan(-6)
    expect(Math.abs(levelAt(tail, 10000) - levelAt(hats.subarray(half), 10000))).toBeLessThan(0.3)
  })

  it('band gain works as a broad EQ move', () => {
    const x = tone(1000, 0.05)
    const m = defaultMultiband(true)
    m.bands[1] = { ...m.bands[1], gainDb: 3 }
    multibandCompress([x], FS, m)
    expect(20 * Math.log10(rms(x, FS / 2) / rms(tone(1000, 0.05), FS / 2))).toBeCloseTo(3, 1)
  })

  it('off means bit-for-bit untouched', () => {
    const x = tone(440, 0.5)
    const y = Float32Array.from(x)
    expect(multibandCompress([y], FS, defaultMultiband(false))).toEqual([0, 0, 0])
    expect(y).toEqual(x)
  })

  it('settings from older versions (no multiband) are filled in and clamped', () => {
    const old = { ...clonePreset('streaming') } as Partial<ReturnType<typeof clonePreset>>
    delete old.multiband
    const s = sanitizeSettings(old as ReturnType<typeof clonePreset>)
    expect(s.multiband.on).toBe(false)
    const wild = sanitizeSettings({ ...clonePreset('club'), multiband: { on: true, lowHz: 5000, highHz: 100, bands: defaultMultiband().bands } })
    expect(wild.multiband.lowHz).toBe(1000)
    expect(wild.multiband.highHz).toBeGreaterThanOrEqual(2000)
  })

  it('the club preset masters a track with the multiband on and still hits its targets', () => {
    expect(PRESETS.club.multiband.on).toBe(true)
    const n = FS * 6
    const l = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const t = i / FS
      const tb = t % 0.5
      l[i] = 0.3 * Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-tb * 30)) * tb) * Math.exp(-tb * 8) + 0.05 * Math.sin(2 * Math.PI * 330 * t) + 0.02 * Math.sin(2 * Math.PI * 9000 * t) * Math.exp(-((t + 0.25) % 0.5) * 40)
    }
    const r = master([l, Float32Array.from(l)], FS, clonePreset('club'))
    expect(r.mbGrDb[0]).toBeGreaterThan(0)
    expect(Math.abs(r.after.lufs - -8)).toBeLessThan(0.6)
    expect(r.after.truePeakDb).toBeLessThanOrEqual(-0.25)
  })
})

describe('studio EQ', () => {
  it('has six bands: low cut, low shelf, three bells, air shelf', () => {
    const eq = studioEq(30, 1, 2, 3, -1, 0.5)
    expect(eq.map((b) => b.type)).toEqual(['highpass', 'lowshelf', 'peaking', 'peaking', 'peaking', 'highshelf'])
    expect(eq.map((b) => b.gain)).toEqual([0, 1, -1, 0.5, 2, 3])
  })
})
