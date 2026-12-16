// Copyright (c) 2026 KOLAB. All rights reserved.
// Формулы RBJ Audio EQ Cookbook: те же, что в Android-плеере KOLIR, чтобы пресеты звучали одинаково.

export type FilterType = 'peaking' | 'lowshelf' | 'highshelf' | 'highpass' | 'lowpass'

export const FILTER_LABEL: Record<FilterType, string> = {
  peaking: 'BELL',
  lowshelf: 'LOW SHELF',
  highshelf: 'HIGH SHELF',
  highpass: 'LOW CUT',
  lowpass: 'HIGH CUT',
}

export const hasGain = (t: FilterType) => t === 'peaking' || t === 'lowshelf' || t === 'highshelf'

export interface Coefs {
  b0: number
  b1: number
  b2: number
  a1: number
  a2: number
}

export const IDENTITY: Coefs = { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 }

export function design(type: FilterType, freq: number, gainDb: number, q: number, fs: number): Coefs {
  const f = Math.min(Math.max(freq, 10), fs * 0.49)
  const qq = Math.min(Math.max(q, 0.1), 24)
  const w0 = (2 * Math.PI * f) / fs
  const cosW = Math.cos(w0)
  const sinW = Math.sin(w0)
  const alpha = sinW / (2 * qq)
  const A = Math.pow(10, gainDb / 40)
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number
  switch (type) {
    case 'peaking':
      b0 = 1 + alpha * A; b1 = -2 * cosW; b2 = 1 - alpha * A
      a0 = 1 + alpha / A; a1 = -2 * cosW; a2 = 1 - alpha / A
      break
    case 'lowshelf': {
      const s = 2 * Math.sqrt(A) * alpha
      b0 = A * (A + 1 - (A - 1) * cosW + s); b1 = 2 * A * (A - 1 - (A + 1) * cosW); b2 = A * (A + 1 - (A - 1) * cosW - s)
      a0 = A + 1 + (A - 1) * cosW + s; a1 = -2 * (A - 1 + (A + 1) * cosW); a2 = A + 1 + (A - 1) * cosW - s
      break
    }
    case 'highshelf': {
      const s = 2 * Math.sqrt(A) * alpha
      b0 = A * (A + 1 + (A - 1) * cosW + s); b1 = -2 * A * (A - 1 + (A + 1) * cosW); b2 = A * (A + 1 + (A - 1) * cosW - s)
      a0 = A + 1 - (A - 1) * cosW + s; a1 = 2 * (A - 1 - (A + 1) * cosW); a2 = A + 1 - (A - 1) * cosW - s
      break
    }
    case 'highpass':
      b0 = (1 + cosW) / 2; b1 = -(1 + cosW); b2 = (1 + cosW) / 2
      a0 = 1 + alpha; a1 = -2 * cosW; a2 = 1 - alpha
      break
    case 'lowpass':
      b0 = (1 - cosW) / 2; b1 = 1 - cosW; b2 = (1 - cosW) / 2
      a0 = 1 + alpha; a1 = -2 * cosW; a2 = 1 - alpha
      break
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 }
}

/** АЧХ фильтра (дБ) на частоте freq. */
export function magnitudeDb(c: Coefs, freq: number, fs: number): number {
  const w = (2 * Math.PI * freq) / fs
  const c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w)
  const nr = c.b0 + c.b1 * c1 + c.b2 * c2
  const ni = -(c.b1 * s1 + c.b2 * s2)
  const dr = 1 + c.a1 * c1 + c.a2 * c2
  const di = -(c.a1 * s1 + c.a2 * s2)
  const num = nr * nr + ni * ni
  const den = dr * dr + di * di
  if (num <= 0 || den <= 0) return -120
  return 10 * Math.log10(num / den)
}
