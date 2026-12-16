// Copyright (c) 2026 KOLAB. All rights reserved.
// KOLAB Studio mastering chain, offline: trim silence → EQ → compressor → stereo width →
// loudness normalization → true-peak limiter → fades. Pure TypeScript, runs in a worker. No React here.
import { design, type Coefs } from '../audio/biquad'
import { isActive, type EqBand } from '../audio/proEq'
import { LookaheadLimiter } from '../audio/limiterCore'
import { db, fromDb, measure, type LoudnessReport } from './loudness'

export interface CompressorSettings {
  on: boolean
  thresholdDb: number
  ratio: number
  attackMs: number
  releaseMs: number
  kneeDb: number
}

export interface MasterSettings {
  /** Integrated loudness target, LUFS. */
  targetLufs: number
  /** True-peak ceiling, dBTP. */
  ceilingDb: number
  /** Cut silence below -60 dBFS at both ends. */
  trimSilence: boolean
  eq: EqBand[]
  comp: CompressorSettings
  /** Stereo width, 0 = mono, 1 = unchanged, up to 1.5. */
  width: number
  fadeInSec: number
  fadeOutSec: number
  limiterReleaseMs: number
}

export type PresetId = 'streaming' | 'club' | 'radio' | 'podcast'

const band = (type: EqBand['type'], freq: number, gain = 0, q = 0.71, on = true): EqBand => ({ type, freq, gain, q, on })

/** Four musical EQ moves: low cut, low shelf, presence bell, air shelf. */
export function studioEq(lowCutHz: number, lowDb: number, presenceDb: number, airDb: number): EqBand[] {
  return [band('highpass', lowCutHz, 0, 0.71, lowCutHz > 20), band('lowshelf', 90, lowDb), band('peaking', 3000, presenceDb, 0.8), band('highshelf', 11000, airDb)]
}

export const PRESETS: Record<PresetId, MasterSettings> = {
  streaming: {
    targetLufs: -14, ceilingDb: -1, trimSilence: true, eq: studioEq(25, 0, 0, 0),
    comp: { on: true, thresholdDb: -18, ratio: 2, attackMs: 20, releaseMs: 200, kneeDb: 6 },
    width: 1, fadeInSec: 0, fadeOutSec: 0, limiterReleaseMs: 100,
  },
  club: {
    targetLufs: -8, ceilingDb: -0.3, trimSilence: true, eq: studioEq(28, 1.5, 0.5, 1),
    comp: { on: true, thresholdDb: -16, ratio: 3, attackMs: 15, releaseMs: 150, kneeDb: 6 },
    width: 1.05, fadeInSec: 0, fadeOutSec: 0, limiterReleaseMs: 60,
  },
  radio: {
    targetLufs: -23, ceilingDb: -1, trimSilence: true, eq: studioEq(40, 0, 1, 0.5),
    comp: { on: true, thresholdDb: -24, ratio: 2.5, attackMs: 10, releaseMs: 250, kneeDb: 8 },
    width: 1, fadeInSec: 0, fadeOutSec: 0, limiterReleaseMs: 120,
  },
  podcast: {
    targetLufs: -16, ceilingDb: -1, trimSilence: true, eq: studioEq(80, -1, 2, 1),
    comp: { on: true, thresholdDb: -22, ratio: 3, attackMs: 8, releaseMs: 180, kneeDb: 6 },
    width: 0.8, fadeInSec: 0, fadeOutSec: 0, limiterReleaseMs: 100,
  },
}

export const clonePreset = (id: PresetId): MasterSettings => structuredClone(PRESETS[id])

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(Number.isFinite(v) ? v : lo, lo), hi)

export function sanitizeSettings(s: MasterSettings): MasterSettings {
  return {
    ...s,
    targetLufs: clamp(s.targetLufs, -30, -5),
    ceilingDb: clamp(s.ceilingDb, -3, 0),
    eq: s.eq.map((b) => ({ ...b, freq: clamp(b.freq, 20, 20000), gain: clamp(b.gain, -12, 12), q: clamp(b.q, 0.3, 6) })),
    comp: { ...s.comp, thresholdDb: clamp(s.comp.thresholdDb, -40, 0), ratio: clamp(s.comp.ratio, 1, 10), attackMs: clamp(s.comp.attackMs, 0.5, 100), releaseMs: clamp(s.comp.releaseMs, 20, 1000), kneeDb: clamp(s.comp.kneeDb, 0, 12) },
    width: clamp(s.width, 0, 1.5),
    fadeInSec: clamp(s.fadeInSec, 0, 30),
    fadeOutSec: clamp(s.fadeOutSec, 0, 30),
    limiterReleaseMs: clamp(s.limiterReleaseMs, 10, 500),
  }
}

// ---------- building blocks (in place on planar channels) ----------

export function trimSilence(chs: Float32Array[], fs: number, thresholdDb = -60, padSec = 0.05): Float32Array[] {
  const n = chs[0]?.length ?? 0
  const thr = fromDb(thresholdDb)
  const loud = (i: number) => chs.some((c) => Math.abs(c[i]) > thr)
  let a = 0
  while (a < n && !loud(a)) a++
  if (a === n) return chs
  let z = n - 1
  while (z > a && !loud(z)) z--
  const pad = Math.round(padSec * fs)
  a = Math.max(0, a - pad)
  z = Math.min(n, z + 1 + pad)
  return a === 0 && z === n ? chs : chs.map((c) => c.slice(a, z))
}

export function applyBiquad(x: Float32Array, c: Coefs) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i]
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2
    x2 = x1; x1 = x0; y2 = y1; y1 = y0
    x[i] = y0
  }
}

export function applyEq(chs: Float32Array[], fs: number, bands: EqBand[]) {
  const coefs = bands.filter(isActive).map((b) => design(b.type, b.freq, b.gain, b.q, fs))
  for (const ch of chs) for (const c of coefs) applyBiquad(ch, c)
}

/** Static curve with a soft knee: output level for an input level, dB. */
export function compCurve(x: number, t: number, ratio: number, knee: number): number {
  if (knee > 0 && Math.abs(x - t) <= knee / 2) return x + ((1 / ratio - 1) * (x - t + knee / 2) ** 2) / (2 * knee)
  return x > t ? t + (x - t) / ratio : x
}

/** Stereo-linked feed-forward compressor; returns the max gain reduction, dB (positive). */
export function compress(chs: Float32Array[], fs: number, c: CompressorSettings): number {
  if (!c.on || c.ratio <= 1) return 0
  const n = chs[0]?.length ?? 0
  const att = Math.exp(-1 / ((c.attackMs / 1000) * fs))
  const rel = Math.exp(-1 / ((c.releaseMs / 1000) * fs))
  let gr = 0 // current gain reduction, dB (<= 0)
  let maxGr = 0
  for (let i = 0; i < n; i++) {
    let peak = 0
    for (const ch of chs) {
      const a = Math.abs(ch[i])
      if (a > peak) peak = a
    }
    const x = peak > 1e-9 ? 20 * Math.log10(peak) : -180
    const target = compCurve(x, c.thresholdDb, c.ratio, c.kneeDb) - x
    gr = target < gr ? att * gr + (1 - att) * target : rel * gr + (1 - rel) * target
    if (-gr > maxGr) maxGr = -gr
    if (gr > -1e-4) continue
    const g = Math.exp(gr * 0.11512925464970229) // 10^(gr/20)
    for (const ch of chs) ch[i] *= g
  }
  return maxGr
}

export function applyWidth(chs: Float32Array[], width: number) {
  if (chs.length < 2 || Math.abs(width - 1) < 1e-6) return
  const [l, r] = chs
  for (let i = 0; i < l.length; i++) {
    const m = (l[i] + r[i]) * 0.5
    const s = (l[i] - r[i]) * 0.5 * width
    l[i] = m + s
    r[i] = m - s
  }
}

export function applyGain(chs: Float32Array[], gainDb: number) {
  const g = fromDb(gainDb)
  for (const ch of chs) for (let i = 0; i < ch.length; i++) ch[i] *= g
}

/** Sample-peak lookahead limiter (shared with the console). Returns the max gain reduction, dB. */
export function limit(chs: Float32Array[], fs: number, ceilingDb: number, releaseMs: number): number {
  const lim = new LookaheadLimiter(fs, chs.length, 5)
  lim.ceiling = fromDb(ceilingDb)
  lim.setReleaseMs(releaseMs)
  const n = chs[0].length
  const la = lim.lookahead
  // Pad with the lookahead so the delayed tail comes out, then drop the head delay.
  const padded = chs.map((c) => {
    const p = new Float32Array(n + la)
    p.set(c)
    return p
  })
  let minGain = 1
  const block = 4096
  for (let s = 0; s < n + la; s += block) {
    const len = Math.min(block, n + la - s)
    const views = padded.map((p) => p.subarray(s, s + len))
    lim.process(views, len)
    if (lim.minGain < minGain) minGain = lim.minGain
  }
  padded.forEach((p, k) => chs[k].set(p.subarray(la, la + n)))
  return -db(minGain)
}

export function applyFades(chs: Float32Array[], fs: number, inSec: number, outSec: number) {
  const n = chs[0]?.length ?? 0
  const fi = Math.min(n, Math.round(inSec * fs))
  const fo = Math.min(n, Math.round(outSec * fs))
  for (const ch of chs) {
    for (let i = 0; i < fi; i++) ch[i] *= Math.sin((Math.PI / 2) * (i / fi))
    for (let i = 0; i < fo; i++) ch[n - 1 - i] *= Math.sin((Math.PI / 2) * (i / fo))
  }
}

// ---------- the whole chain ----------

/** Level the compressor sees, LUFS. */
export const STAGE_LUFS = -18

export interface MasterResult {
  channels: Float32Array[]
  before: LoudnessReport
  after: LoudnessReport
  /** Total gain applied, dB (staging + final). */
  gainDb: number
  compGrDb: number
  limiterGrDb: number
  passes: number
  /** Loudness ended within 0.5 LU of the target. */
  reached: boolean
}

export function master(input: Float32Array[], fs: number, settings: MasterSettings, onProgress?: (p: number) => void): MasterResult {
  const s = sanitizeSettings(settings)
  const progress = (p: number) => onProgress?.(p)
  const before = measure(input, fs)
  progress(0.15)
  let pre: Float32Array[] = input.map((c) => Float32Array.from(c))
  if (s.trimSilence) pre = trimSilence(pre, fs)
  applyEq(pre, fs, s.eq)
  // Gain staging: bring the mix to -18 LUFS first, so compressor thresholds mean the same for any input level.
  const staged = measure(pre, fs).lufs
  const stageDb = Number.isFinite(staged) ? STAGE_LUFS - staged : 0
  applyGain(pre, stageDb)
  const compGrDb = compress(pre, fs, s.comp)
  applyWidth(pre, s.width)
  progress(0.35)
  const shaped = measure(pre, fs)
  if (!Number.isFinite(shaped.lufs)) {
    return { channels: pre, before, after: shaped, gainDb: 0, compGrDb, limiterGrDb: 0, passes: 0, reached: false }
  }
  // Gain to the target, then limit. Limiting lowers loudness and true peak can overshoot the
  // sample-peak ceiling, so correct both and run again (at most 4 passes).
  let gainDb = s.targetLufs - shaped.lufs
  let ceiling = s.ceilingDb - 0.2
  let out = pre
  let after = shaped
  let limiterGrDb = 0
  let passes = 0
  // Secant steps on gain → loudness: the limiter makes the slope < 1, so plain steps would undershoot.
  let prev: { gain: number; lufs: number } | null = null
  for (; passes < 6; ) {
    passes++
    out = pre.map((c) => Float32Array.from(c))
    applyGain(out, gainDb)
    limiterGrDb = limit(out, fs, ceiling, s.limiterReleaseMs)
    applyFades(out, fs, s.fadeInSec, s.fadeOutSec)
    after = measure(out, fs)
    progress(Math.min(0.95, 0.35 + passes * 0.1))
    const tpOver = after.truePeakDb - s.ceilingDb
    const short = s.targetLufs - after.lufs
    if (tpOver <= 0.05 && Math.abs(short) <= 0.3) break
    if (tpOver > 0.05) ceiling -= tpOver + 0.05
    if (Math.abs(short) > 0.3) {
      let slope = 1
      if (prev && Math.abs(gainDb - prev.gain) > 0.05) slope = (after.lufs - prev.lufs) / (gainDb - prev.gain)
      slope = Math.min(1, Math.max(0.15, slope))
      prev = { gain: gainDb, lufs: after.lufs }
      gainDb += short / slope
    }
    gainDb = Math.min(gainDb, 36)
  }
  progress(1)
  return { channels: out, before, after, gainDb: stageDb + gainDb, compGrDb, limiterGrDb, passes, reached: Math.abs(after.lufs - s.targetLufs) <= 0.5 }
}
