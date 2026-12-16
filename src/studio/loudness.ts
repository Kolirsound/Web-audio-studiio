// Copyright (c) 2026 KOLAB. All rights reserved.
// Loudness metering per ITU-R BS.1770-4 / EBU R128: integrated LUFS, loudness range (LRA),
// true peak (4x oversampled), sample peak. Pure functions over planar Float32Array channels. No React here.

export interface LoudnessReport {
  /** Integrated loudness, LUFS (-Infinity for silence). */
  lufs: number
  /** Loudness range, LU (EBU Tech 3342). */
  lra: number
  /** Max short-term (3 s) loudness, LUFS. */
  maxShortTerm: number
  /** True peak, dBTP (4x oversampling). */
  truePeakDb: number
  /** Sample peak, dBFS. */
  samplePeakDb: number
  /** Whole-file RMS, dBFS (average over channels). */
  rmsDb: number
  duration: number
}

interface Sos {
  b0: number
  b1: number
  b2: number
  a1: number
  a2: number
}

/** K-weighting filters (pre-filter shelf + RLB high-pass) designed for any sample rate. */
export function kWeighting(fs: number): [Sos, Sos] {
  // Stage 1: high shelf, +4 dB above ~1.5 kHz.
  const f0 = 1681.974450955533
  const G = 3.999843853973347
  const Q = 0.7071752369554196
  let K = Math.tan((Math.PI * f0) / fs)
  const Vh = Math.pow(10, G / 20)
  const Vb = Math.pow(Vh, 0.4996667741545416)
  let a0 = 1 + K / Q + K * K
  const shelf: Sos = {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  }
  // Stage 2: RLB high-pass at ~38 Hz.
  const f1 = 38.13547087602444
  const Q1 = 0.5003270373238773
  K = Math.tan((Math.PI * f1) / fs)
  a0 = 1 + K / Q1 + K * K
  const hp: Sos = { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q1 + K * K) / a0 }
  return [shelf, hp]
}

function filterInto(x: Float32Array, s: Sos, out: Float32Array) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i]
    const y0 = s.b0 * x0 + s.b1 * x1 + s.b2 * x2 - s.a1 * y1 - s.a2 * y2
    x2 = x1; x1 = x0; y2 = y1; y1 = y0
    out[i] = y0
  }
}

const toLufs = (meanSquare: number) => (meanSquare > 0 ? -0.691 + 10 * Math.log10(meanSquare) : -Infinity)

/** Mean square of K-weighted samples, summed over channels, for blocks of [blockSec] every [stepSec]. */
function blockPowers(weighted: Float32Array[], fs: number, blockSec: number, stepSec: number): number[] {
  const n = weighted[0]?.length ?? 0
  const block = Math.round(blockSec * fs)
  const step = Math.round(stepSec * fs)
  if (n < block) {
    if (n === 0) return []
    // Shorter than one block: measure what there is.
    let sum = 0
    for (const ch of weighted) for (let i = 0; i < n; i++) sum += ch[i] * ch[i]
    return [sum / n]
  }
  // Prefix sums of squares per step-sized segment, so each block is a sum of segments.
  const segs = Math.floor(n / step)
  const segPow = new Float64Array(segs)
  for (const ch of weighted) {
    for (let s = 0; s < segs; s++) {
      let acc = 0
      const a = s * step
      for (let i = a; i < a + step; i++) acc += ch[i] * ch[i]
      segPow[s] += acc
    }
  }
  const per = Math.round(block / step)
  const out: number[] = []
  for (let s = 0; s + per <= segs; s++) {
    let acc = 0
    for (let k = 0; k < per; k++) acc += segPow[s + k]
    out.push(acc / (per * step))
  }
  return out
}

export function integratedLufs(blocks400: number[]): number {
  const abs = blocks400.filter((p) => toLufs(p) > -70)
  if (!abs.length) return -Infinity
  const rel = toLufs(abs.reduce((a, b) => a + b, 0) / abs.length) - 10
  const gated = abs.filter((p) => toLufs(p) > rel)
  if (!gated.length) return -Infinity
  return toLufs(gated.reduce((a, b) => a + b, 0) / gated.length)
}

export function loudnessRange(blocks3s: number[]): number {
  const abs = blocks3s.filter((p) => toLufs(p) > -70)
  if (abs.length < 2) return 0
  const rel = toLufs(abs.reduce((a, b) => a + b, 0) / abs.length) - 20
  const l = abs.map(toLufs).filter((v) => v > rel).sort((a, b) => a - b)
  if (l.length < 2) return 0
  const pct = (q: number) => l[Math.min(l.length - 1, Math.max(0, Math.round(q * (l.length - 1))))]
  return pct(0.95) - pct(0.1)
}

// 4x oversampling interpolator: windowed sinc, 12 taps per phase.
const TAPS = 12
const PHASES: Float64Array[] = [1, 2, 3].map((p) => {
  const h = new Float64Array(TAPS)
  const frac = p / 4
  for (let k = 0; k < TAPS; k++) {
    const t = k - TAPS / 2 + 1 - frac
    const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t)
    const w = 0.42 + 0.5 * Math.cos((Math.PI * t) / (TAPS / 2)) + 0.08 * Math.cos((2 * Math.PI * t) / (TAPS / 2)) // Blackman
    h[k] = sinc * Math.max(0, w)
  }
  return h
})

export function truePeak(ch: Float32Array): number {
  let peak = 0
  const n = ch.length
  for (let i = 0; i < n; i++) {
    const a = Math.abs(ch[i])
    if (a > peak) peak = a
  }
  // Only look between loud samples: in band-limited audio an intersample peak above the sample peak
  // needs a neighbour within about 3 dB of it.
  const floor = peak * 0.7
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(ch[i]) < floor && Math.abs(ch[i + 1]) < floor) continue
    for (const h of PHASES) {
      let acc = 0
      for (let k = 0; k < TAPS; k++) {
        const j = i + k - TAPS / 2 + 1
        if (j >= 0 && j < n) acc += h[k] * ch[j]
      }
      const a = Math.abs(acc)
      if (a > peak) peak = a
    }
  }
  return peak
}

export const db = (lin: number) => (lin > 0 ? 20 * Math.log10(lin) : -Infinity)
export const fromDb = (d: number) => Math.pow(10, d / 20)

export function measure(channels: Float32Array[], fs: number): LoudnessReport {
  const n = channels[0]?.length ?? 0
  const [shelf, hp] = kWeighting(fs)
  const tmp = new Float32Array(n)
  const weighted = channels.map((ch) => {
    const out = new Float32Array(n)
    filterInto(ch, shelf, tmp)
    filterInto(tmp, hp, out)
    return out
  })
  const momentary = blockPowers(weighted, fs, 0.4, 0.1)
  const shortTerm = blockPowers(weighted, fs, 3, 1)
  let sp = 0
  let tp = 0
  let sq = 0
  for (const ch of channels) {
    for (let i = 0; i < n; i++) {
      const a = Math.abs(ch[i])
      if (a > sp) sp = a
      sq += ch[i] * ch[i]
    }
    tp = Math.max(tp, truePeak(ch))
  }
  return {
    lufs: integratedLufs(momentary),
    lra: loudnessRange(shortTerm),
    maxShortTerm: shortTerm.length ? Math.max(...shortTerm.map(toLufs)) : -Infinity,
    truePeakDb: db(tp),
    samplePeakDb: db(sp),
    rmsDb: n ? db(Math.sqrt(sq / (n * channels.length))) : -Infinity,
    duration: n / fs,
  }
}
