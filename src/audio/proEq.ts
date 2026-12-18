// Copyright (c) 2026 KOLAB. All rights reserved.
// Модель профессионального эквалайзера KOLIR PRO EQ (общая с Android-плеером).
import { design, hasGain, magnitudeDb, type FilterType } from './biquad'

export interface EqBand {
  type: FilterType
  freq: number
  gain: number
  q: number
  on: boolean
}

export interface ProEqSettings {
  bands: EqBand[]
  preampDb: number
  autoGain: boolean
  limiter: boolean
  ceilingDb: number
  releaseMs: number
  bypass: boolean
}

export const EQ_LIMITS = {
  minFreq: 20, maxFreq: 20000, minGain: -18, maxGain: 18, minQ: 0.1, maxQ: 12,
  minPreamp: -18, maxPreamp: 12, minCeiling: -6, maxCeiling: 0,
}

export function defaultBands(): EqBand[] {
  return [
    { type: 'highpass', freq: 25, gain: 0, q: 0.71, on: false },
    { type: 'lowshelf', freq: 60, gain: 0, q: 0.71, on: true },
    { type: 'peaking', freq: 120, gain: 0, q: 1, on: true },
    { type: 'peaking', freq: 250, gain: 0, q: 1, on: true },
    { type: 'peaking', freq: 500, gain: 0, q: 1, on: true },
    { type: 'peaking', freq: 1000, gain: 0, q: 1, on: true },
    { type: 'peaking', freq: 2500, gain: 0, q: 1, on: true },
    { type: 'peaking', freq: 5000, gain: 0, q: 1, on: true },
    { type: 'highshelf', freq: 10000, gain: 0, q: 0.71, on: true },
    { type: 'lowpass', freq: 20000, gain: 0, q: 0.71, on: false },
  ]
}

export function flat(): ProEqSettings {
  return { bands: defaultBands(), preampDb: 0, autoGain: true, limiter: true, ceilingDb: -1, releaseMs: 80, bypass: false }
}

function fromGains(g: number[], lowCut?: number): ProEqSettings {
  const s = flat()
  for (let i = 1; i <= 8; i++) s.bands[i] = { ...s.bands[i], gain: g[i - 1] }
  if (lowCut) s.bands[0] = { ...s.bands[0], freq: lowCut, on: true }
  return s
}

export const PRESETS: [string, ProEqSettings][] = [
  ['FLAT', flat()],
  ['CLUB 128', fromGains([5, 2.5, 0, -1.5, -1, 1.5, 2.5, 3.5])],
  ['DEEP BASS', fromGains([7, 4, 1, -2, -1, 0.5, 1, 2], 28)],
  ['ETHNO VOCAL', fromGains([2, 0.5, -1, 1, 3, 3.5, 2, 2.5])],
  ['NIGHT DRIVE', fromGains([4.5, 2, 0, -1, 0, 1, 2, 3])],
  ['TECHNO PUNCH', fromGains([4, 3.5, -1, -2.5, 0, 2, 1.5, 2], 30)],
  ['VOCAL CLARITY', fromGains([-1, -1.5, -2, 0, 2.5, 4, 3, 1.5])],
  ['LOUDNESS', fromGains([6, 3, 0, -2, -1.5, 0, 2, 5])],
  ['PHONE SPEAKER', fromGains([-4, 3, 2, 0, 1, 1.5, 0, 1], 90)],
]

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

export function sanitize(s: ProEqSettings): ProEqSettings {
  const L = EQ_LIMITS
  return {
    ...s,
    bands: s.bands.map((b) => ({
      ...b,
      freq: clamp(b.freq, L.minFreq, L.maxFreq),
      gain: clamp(b.gain, L.minGain, L.maxGain),
      q: clamp(b.q, L.minQ, L.maxQ),
    })),
    preampDb: clamp(s.preampDb, L.minPreamp, L.maxPreamp),
    ceilingDb: clamp(s.ceilingDb, L.minCeiling, L.maxCeiling),
    releaseMs: clamp(s.releaseMs, 10, 1000),
  }
}

export const isActive = (b: EqBand) => b.on && (!hasGain(b.type) || Math.abs(b.gain) > 0.01)

export function logGrid(points: number, min = 20, max = 20000): number[] {
  const a = Math.log(min), z = Math.log(max)
  return Array.from({ length: points }, (_, i) => Math.exp(a + ((z - a) * i) / (points - 1)))
}

/** Суммарная АЧХ полос (дБ) на сетке частот. */
export function responseCurve(s: ProEqSettings, freqs: number[], fs = 48000): number[] {
  const coefs = s.bands.filter(isActive).map((b) => design(b.type, b.freq, b.gain, b.q, fs))
  return freqs.map((f) => coefs.reduce((sum, c) => sum + magnitudeDb(c, f, fs), 0))
}

/** Авто-компенсация: понижаем на пик подъёма АЧХ, чтобы EQ не перегружал и A/B был честным. */
export function autoGainDb(s: ProEqSettings, fs = 48000): number {
  if (!s.autoGain) return 0
  const peak = Math.max(...responseCurve(s, logGrid(160, 25, 18000), fs))
  return -Math.max(0, peak)
}

export const effectivePreampDb = (s: ProEqSettings, fs = 48000) => s.preampDb + autoGainDb(s, fs)
