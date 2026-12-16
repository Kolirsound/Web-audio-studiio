// Copyright (c) 2026 KOLAB. All rights reserved.
import { describe, expect, it } from 'vitest'
import { detectBeats } from './bpm'
import { computeWaveform } from './waveform'

/** Синтетический клубный трек: бочка на каждую долю, хэт на офбит, бас. */
function synth(bpm: number, seconds: number, sr = 44100, offset = 0): Float32Array {
  const out = new Float32Array(Math.floor(seconds * sr))
  const beat = 60 / bpm
  for (let t = offset; t < seconds; t += beat) {
    const s = Math.floor(t * sr)
    for (let i = 0; i < sr * 0.18 && s + i < out.length; i++) {
      const tt = i / sr
      out[s + i] += 0.8 * Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-tt * 30)) * tt) * Math.exp(-tt * 14)
    }
    const h = Math.floor((t + beat / 2) * sr)
    for (let i = 0; i < sr * 0.03 && h + i < out.length; i++) {
      out[h + i] += 0.15 * (Math.random() * 2 - 1) * Math.exp(-(i / sr) * 120)
    }
  }
  return out
}

describe('detectBeats', () => {
  for (const bpm of [100, 124, 128, 140, 174]) {
    it(`находит ${bpm} BPM`, () => {
      const r = detectBeats(synth(bpm, 30), 44100)
      expect(Math.abs(r.bpm - bpm)).toBeLessThan(0.3)
    })
  }

  it('находит первую долю', () => {
    const bpm = 128
    const offset = 0.21
    const r = detectBeats(synth(bpm, 30, 44100, offset), 44100)
    const beat = 60 / bpm
    let d = Math.abs(((r.firstBeat - offset) % beat + beat) % beat)
    d = Math.min(d, beat - d)
    expect(d).toBeLessThan(0.025)
  })

  it('тишина даёт 0 BPM без падения', () => {
    const r = detectBeats(new Float32Array(44100 * 2), 44100)
    expect(r.bpm).toBe(0)
  })
})

describe('computeWaveform', () => {
  it('отделяет бас от верха', () => {
    const sr = 44100
    const n = sr
    const x = new Float32Array(n)
    for (let i = 0; i < n / 2; i++) x[i] = 0.5 * Math.sin((2 * Math.PI * 60 * i) / sr)
    for (let i = n / 2; i < n; i++) x[i] = 0.5 * Math.sin((2 * Math.PI * 6000 * i) / sr)
    const w = computeWaveform(x, sr, 10)
    expect(w.low[2]).toBeGreaterThan(0.7)
    expect(w.low[8]).toBeLessThan(0.1)
    expect(w.peak[2]).toBeCloseTo(0.5, 1)
  })
})
