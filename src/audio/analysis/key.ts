// Copyright (c) 2026 KOLAB. All rights reserved.
// Musical key detection: a chromagram of the whole track is matched against 24 major/minor key profiles.
// Pure computation, runs in a Web Worker. Result in classic (Am) and Camelot (8A) notation for harmonic mixing.

export interface KeyInfo {
  /** Tonic pitch class, 0 = C … 11 = B. */
  tonic: number
  mode: 'major' | 'minor'
  /** Classic name: C, F#m, Bb, Ebm … */
  name: string
  /** Camelot wheel code: 1A…12A (minor), 1B…12B (major). */
  camelot: string
  /** 0…1: how clearly the best key beats the runner-up that is not its relative. */
  confidence: number
}

const MAJOR_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const MINOR_NAMES = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm']

// Krumhansl–Kessler probe-tone profiles, with the tonic a little stronger and the minor
// leading tone a little weaker: on dance music this fixes most fifth/relative confusions.
const MAJOR_PROFILE = [6.6, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
const MINOR_PROFILE = [6.5, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 2.6]

/** Camelot code for a key. Major C = 8B, minor A = 8A; each fifth up adds one. */
export function camelot(tonic: number, mode: 'major' | 'minor'): string {
  const majorPc = mode === 'major' ? tonic : (tonic + 3) % 12
  const n = (((majorPc * 7) % 12) + 7) % 12 + 1
  return `${n}${mode === 'major' ? 'B' : 'A'}`
}

export function keyName(tonic: number, mode: 'major' | 'minor'): string {
  return (mode === 'major' ? MAJOR_NAMES : MINOR_NAMES)[((tonic % 12) + 12) % 12]
}

/** Parses 8A / 12B; null for anything else. */
export function parseCamelot(code: string): { n: number; letter: 'A' | 'B' } | null {
  const m = /^(1[0-2]|[1-9])([AB])$/.exec(code.trim().toUpperCase())
  return m ? { n: Number(m[1]), letter: m[2] as 'A' | 'B' } : null
}

/** Harmonic mixing: same code, ±1 on the wheel, or the relative major/minor (same number). */
export function camelotCompatible(a: string, b: string): boolean {
  const x = parseCamelot(a)
  const y = parseCamelot(b)
  if (!x || !y) return false
  if (x.n === y.n) return true
  const d = (x.n - y.n + 12) % 12
  return x.letter === y.letter && (d === 1 || d === 11)
}

/** In-place radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    const wr = Math.cos(ang)
    const wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < len / 2; k++) {
        const a = i + k
        const b = a + len / 2
        const tr = re[b] * cr - im[b] * ci
        const ti = re[b] * ci + im[b] * cr
        re[b] = re[a] - tr
        im[b] = im[a] - ti
        re[a] += tr
        im[a] += ti
        const nr = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = nr
      }
    }
  }
}

/** Low-pass (two RBJ biquads, ~1.8 kHz) and decimate to roughly 11 kHz: chroma needs no more. */
function downsample(mono: Float32Array, sampleRate: number): { x: Float32Array; rate: number } {
  const factor = Math.max(1, Math.floor(sampleRate / 11025))
  if (factor === 1) return { x: mono, rate: sampleRate }
  const w0 = (2 * Math.PI * 1800) / sampleRate
  const alpha = Math.sin(w0) / (2 * Math.SQRT1_2)
  const cos = Math.cos(w0)
  const a0 = 1 + alpha
  const b0 = (1 - cos) / 2 / a0
  const b1 = (1 - cos) / a0
  const a1 = (-2 * cos) / a0
  const a2 = (1 - alpha) / a0
  const out = new Float32Array(Math.floor(mono.length / factor))
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0, w1 = 0, w2 = 0
  for (let i = 0; i < out.length * factor; i++) {
    const x = mono[i]
    const y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2
    x2 = x1; x1 = x; y2 = y1; y1 = y
    const w = b0 * y + b1 * z1 + b0 * z2 - a1 * w1 - a2 * w2
    z2 = z1; z1 = y; w2 = w1; w1 = w
    if (i % factor === 0) out[i / factor] = w
  }
  return { x: out, rate: sampleRate / factor }
}

const FFT_SIZE = 8192
const MIN_FIT = 0.55
const MAX_FRAMES = 600

/** Average 12-bin chroma (C…B), normalised to sum 1. Bins from A1 (55 Hz) to ~B6. */
export function chromagram(mono: Float32Array, sampleRate: number): Float64Array {
  const { x, rate } = downsample(mono, sampleRate)
  const chroma = new Float64Array(12)
  if (x.length < FFT_SIZE) return chroma
  // Spread the frames evenly over the track and cap their number, so a 20-minute mix stays fast.
  const count = Math.min(MAX_FRAMES, Math.floor((x.length - FFT_SIZE) / (FFT_SIZE / 2)) + 1)
  const step = count > 1 ? (x.length - FFT_SIZE) / (count - 1) : 0
  const win = new Float64Array(FFT_SIZE)
  for (let i = 0; i < FFT_SIZE; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1))
  // Precompute, per FFT bin, its pitch class and a weight that fades bins between two semitones.
  const lo = Math.ceil((55 * FFT_SIZE) / rate)
  const hi = Math.min(FFT_SIZE / 2 - 1, Math.floor((2000 * FFT_SIZE) / rate))
  const pcs = new Int8Array(hi + 1)
  const wts = new Float64Array(hi + 1)
  for (let k = lo; k <= hi; k++) {
    const midi = 69 + 12 * Math.log2((k * rate) / FFT_SIZE / 440)
    const near = Math.round(midi)
    const dev = Math.abs(midi - near)
    pcs[k] = ((near % 12) + 12) % 12
    wts[k] = Math.max(0, 1 - dev / 0.5) ** 2
  }
  const re = new Float64Array(FFT_SIZE)
  const im = new Float64Array(FFT_SIZE)
  const frame = new Float64Array(12)
  for (let f = 0; f < count; f++) {
    const start = Math.round(f * step)
    for (let i = 0; i < FFT_SIZE; i++) {
      re[i] = x[start + i] * win[i]
      im[i] = 0
    }
    fft(re, im)
    frame.fill(0)
    let energy = 0
    for (let k = lo; k <= hi; k++) {
      const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k])
      frame[pcs[k]] += mag * wts[k]
      energy += mag
    }
    if (energy < 1e-6) continue
    // Each frame votes with its shape, not its loudness; the frame's own floor is removed.
    let mx = 0
    let mn = Infinity
    for (let p = 0; p < 12; p++) {
      mx = Math.max(mx, frame[p])
      mn = Math.min(mn, frame[p])
    }
    if (mx - mn <= 0) continue
    for (let p = 0; p < 12; p++) chroma[p] += (frame[p] - mn) / (mx - mn)
  }
  const sum = chroma.reduce((a, b) => a + b, 0)
  if (sum > 0) for (let p = 0; p < 12; p++) chroma[p] /= sum
  return chroma
}

function correlate(chroma: ArrayLike<number>, profile: number[], tonic: number): number {
  let mc = 0
  let mp = 0
  for (let i = 0; i < 12; i++) {
    mc += chroma[i]
    mp += profile[i]
  }
  mc /= 12
  mp /= 12
  let num = 0, dc = 0, dp = 0
  for (let i = 0; i < 12; i++) {
    const c = chroma[(i + tonic) % 12] - mc
    const p = profile[i] - mp
    num += c * p
    dc += c * c
    dp += p * p
  }
  return dc > 0 && dp > 0 ? num / Math.sqrt(dc * dp) : 0
}

/** Best of 24 keys for a 12-bin chroma vector. */
export function keyFromChroma(chroma: ArrayLike<number>): KeyInfo | null {
  let total = 0
  for (let i = 0; i < 12; i++) total += chroma[i]
  if (!(total > 0)) return null
  const scores: { tonic: number; mode: 'major' | 'minor'; r: number }[] = []
  for (let t = 0; t < 12; t++) {
    scores.push({ tonic: t, mode: 'major', r: correlate(chroma, MAJOR_PROFILE, t) })
    scores.push({ tonic: t, mode: 'minor', r: correlate(chroma, MINOR_PROFILE, t) })
  }
  scores.sort((a, b) => b.r - a.r)
  const best = scores[0]
  const code = camelot(best.tonic, best.mode)
  // The relative major/minor shares every note, so it does not count against confidence.
  const rival = scores.find((s) => camelot(s.tonic, s.mode).slice(0, -1) !== code.slice(0, -1))
  const confidence = Math.max(0, Math.min(1, rival ? (best.r - rival.r) / Math.max(1e-9, 1 - rival.r) * 2 : 1))
  // Drums, noise and speech fit no key profile well (r ≈ 0.4); tonal music fits at r > 0.8.
  if (best.r < MIN_FIT) return null
  return { tonic: best.tonic, mode: best.mode, name: keyName(best.tonic, best.mode), camelot: code, confidence }
}

/** Key of a mono signal; null for silence, noise or pure percussion. */
export function detectKey(mono: Float32Array, sampleRate: number): KeyInfo | null {
  return keyFromChroma(chromagram(mono, sampleRate))
}
