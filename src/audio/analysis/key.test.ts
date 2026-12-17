// Copyright (c) 2026 KOLAB. All rights reserved.
import { describe, expect, it } from 'vitest'
import { camelot, camelotCompatible, detectKey, keyName, parseCamelot } from './key'
import { detectBeats } from './bpm'

const SR = 44100

/** A rich tone (6 harmonics, falling), like a synth pad or a piano. */
function addNote(out: Float32Array, midi: number, from: number, len: number, amp: number) {
  const f = 440 * 2 ** ((midi - 69) / 12)
  const s = Math.floor(from * SR)
  const n = Math.floor(len * SR)
  for (let i = 0; i < n && s + i < out.length; i++) {
    const t = i / SR
    const env = Math.min(1, t * 50) * Math.exp(-t * 0.8)
    let v = 0
    for (let h = 1; h <= 6; h++) v += Math.sin(2 * Math.PI * f * h * t) / h
    out[s + i] += amp * env * v
  }
}

/**
 * A cadence in a key: I–IV–V–I (major) or i–iv–V–i (minor), with a bass note and a short melody,
 * plus a kick drum on every beat, as in a club track. Original, synthesized.
 */
function song(tonic: number, mode: 'major' | 'minor', seconds = 24): Float32Array {
  const out = new Float32Array(SR * seconds)
  const third = mode === 'major' ? 4 : 3
  const chords = [
    [0, third, 7],
    [5, 5 + (mode === 'major' ? 4 : 3), 12],
    [7, 11, 14],
    [0, third, 7],
  ]
  const scale = mode === 'major' ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10]
  const bar = 2
  for (let b = 0; b * bar < seconds; b++) {
    const ch = chords[b % 4]
    const root = 48 + tonic
    for (const iv of ch) addNote(out, root + 12 + iv, b * bar, bar, 0.05)
    addNote(out, root - 12 + ch[0], b * bar, bar, 0.08)
    for (let q = 0; q < 4; q++) addNote(out, root + 24 + scale[(b * 3 + q * 2) % 7], b * bar + q * 0.5, 0.45, 0.03)
  }
  const beat = 0.5
  for (let t = 0; t < seconds; t += beat) {
    const s = Math.floor(t * SR)
    for (let i = 0; i < SR * 0.15 && s + i < out.length; i++) {
      const tt = i / SR
      out[s + i] += 0.4 * Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-tt * 30)) * tt) * Math.exp(-tt * 14)
    }
  }
  return out
}

describe('camelot', () => {
  it('maps keys to the wheel', () => {
    expect(camelot(0, 'major')).toBe('8B')
    expect(camelot(9, 'minor')).toBe('8A')
    expect(camelot(7, 'major')).toBe('9B')
    expect(camelot(4, 'minor')).toBe('9A')
    expect(camelot(6, 'major')).toBe('2B')
    expect(camelot(5, 'minor')).toBe('4A')
    expect(camelot(11, 'major')).toBe('1B')
    expect(camelot(8, 'minor')).toBe('1A')
    expect(keyName(1, 'minor')).toBe('C#m')
    expect(keyName(10, 'major')).toBe('Bb')
  })

  it('every one of the 24 keys gets its own code', () => {
    const codes = new Set<string>()
    for (let t = 0; t < 12; t++) for (const m of ['major', 'minor'] as const) codes.add(camelot(t, m))
    expect(codes.size).toBe(24)
  })

  it('knows which keys mix harmonically', () => {
    expect(camelotCompatible('8A', '8A')).toBe(true)
    expect(camelotCompatible('8A', '9A')).toBe(true)
    expect(camelotCompatible('8A', '7A')).toBe(true)
    expect(camelotCompatible('8A', '8B')).toBe(true)
    expect(camelotCompatible('12B', '1B')).toBe(true)
    expect(camelotCompatible('8A', '10A')).toBe(false)
    expect(camelotCompatible('8A', '9B')).toBe(false)
    expect(camelotCompatible('8A', 'Am')).toBe(false)
    expect(parseCamelot('13A')).toBeNull()
  })
})

describe('detectKey', () => {
  const cases: [number, 'major' | 'minor'][] = [
    [9, 'minor'], // Am
    [0, 'major'], // C
    [7, 'major'], // G
    [4, 'minor'], // Em
    [2, 'minor'], // Dm
    [6, 'minor'], // F#m
    [3, 'major'], // Eb
    [10, 'major'], // Bb
    [1, 'minor'], // C#m
    [5, 'major'], // F
  ]
  for (const [tonic, mode] of cases) {
    it(`finds ${keyName(tonic, mode)} (${camelot(tonic, mode)})`, () => {
      const k = detectKey(song(tonic, mode), SR)
      expect(k).not.toBeNull()
      expect(k!.camelot).toBe(camelot(tonic, mode))
    })
  }

  it('works at 48 kHz too', () => {
    // Resample the 44.1 kHz song crudely by index stretching: pitch must stay put.
    const src = song(9, 'minor')
    const n = Math.floor((src.length * 48000) / SR)
    const dst = new Float32Array(n)
    for (let i = 0; i < n; i++) dst[i] = src[Math.min(src.length - 1, Math.round((i * SR) / 48000))]
    expect(detectKey(dst, 48000)?.camelot).toBe('8A')
  })

  it('silence and too-short audio give no key', () => {
    expect(detectKey(new Float32Array(SR * 4), SR)).toBeNull()
    expect(detectKey(new Float32Array(1000), SR)).toBeNull()
  })

  it('BPM and key both come out of the same track', () => {
    const x = song(9, 'minor', 30)
    expect(Math.abs(detectBeats(x, SR).bpm - 120)).toBeLessThan(0.3)
    expect(detectKey(x, SR)?.camelot).toBe('8A')
  })
})

describe('detectKey without harmony', () => {
  it('drums and noise give no key rather than a random one', () => {
    const n = SR * 20
    const x = new Float32Array(n)
    let seed = 3
    for (let i = 0; i < n; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      x[i] = ((seed / 0x7fffffff) * 2 - 1) * 0.1
    }
    for (let t = 0; t < 19.5; t += 0.5) {
      const s = Math.floor(t * SR)
      for (let i = 0; i < SR * 0.15; i++) {
        const tt = i / SR
        x[s + i] += 0.5 * Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-tt * 30)) * tt) * Math.exp(-tt * 14)
      }
    }
    expect(detectKey(x, SR)).toBeNull()
  })
})
