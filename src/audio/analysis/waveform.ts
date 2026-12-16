// Copyright (c) 2026 KOLAB. All rights reserved.

export interface WaveformData {
  /** Пиковая амплитуда в каждом столбике 0…1. */
  peak: Float32Array
  /** Доля низких частот в столбике 0…1 — для цвета волны (бас/верх). */
  low: Float32Array
}

/** Сжимает трек в [buckets] столбиков для отрисовки волны. */
export function computeWaveform(mono: Float32Array, sampleRate: number, buckets: number): WaveformData {
  const peak = new Float32Array(buckets)
  const low = new Float32Array(buckets)
  const per = Math.max(1, Math.floor(mono.length / buckets))
  const k = 1 - Math.exp((-2 * Math.PI * 200) / sampleRate)
  let lp = 0
  for (let b = 0; b < buckets; b++) {
    let p = 0
    let eAll = 0
    let eLow = 0
    const start = b * per
    const end = Math.min(mono.length, start + per)
    for (let i = start; i < end; i++) {
      const x = mono[i]
      lp += k * (x - lp)
      const a = Math.abs(x)
      if (a > p) p = a
      eAll += x * x
      eLow += lp * lp
    }
    peak[b] = Math.min(1, p)
    low[b] = eAll > 0 ? Math.min(1, eLow / eAll) : 0
  }
  return { peak, low }
}
