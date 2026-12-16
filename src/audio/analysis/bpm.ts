// Copyright (c) 2026 KOLAB. All rights reserved.
// Определение темпа (BPM) и первой доли сетки. Чистые вычисления: запускаются в Web Worker.

export interface BeatInfo {
  bpm: number
  /** Время первой доли сетки, сек. */
  firstBeat: number
  /** Уверенность 0…1: насколько выражен пик автокорреляции. */
  confidence: number
}

const HOP = 256

/** Огибающая атак: положительный прирост энергии (низ усилен — бочка задаёт темп). */
export function onsetEnvelope(mono: Float32Array, sampleRate: number): { env: Float32Array; rate: number } {
  const frames = Math.floor(mono.length / HOP)
  const env = new Float32Array(frames)
  // Однополюсный ФНЧ ~150 Гц выделяет бочку и бас
  const k = 1 - Math.exp((-2 * Math.PI * 150) / sampleRate)
  let lp = 0
  let prevLow = 0
  let prevFull = 0
  for (let f = 0; f < frames; f++) {
    let eLow = 0
    let eFull = 0
    const base = f * HOP
    for (let i = 0; i < HOP; i++) {
      const x = mono[base + i]
      lp += k * (x - lp)
      eLow += lp * lp
      eFull += x * x
    }
    const low = Math.log1p(eLow * 100)
    const full = Math.log1p(eFull * 10)
    env[f] = Math.max(0, low - prevLow) * 2 + Math.max(0, full - prevFull)
    prevLow = low
    prevFull = full
  }
  // Убираем медленный тренд: вычитаем скользящее среднее
  const out = new Float32Array(frames)
  const w = 16
  let acc = 0
  for (let f = 0; f < frames; f++) {
    acc += env[f]
    if (f >= w) acc -= env[f - w]
    const mean = acc / Math.min(f + 1, w)
    out[f] = Math.max(0, env[f] - mean)
  }
  return { env: out, rate: sampleRate / HOP }
}

/** Автокорреляция огибающей с дробным лагом (линейная интерполяция). */
function acf(env: Float32Array, lag: number): number {
  const li = Math.floor(lag)
  const fr = lag - li
  let s = 0
  const n = env.length - li - 1
  for (let i = 0; i < n; i++) {
    const v = env[i + li] * (1 - fr) + env[i + li + 1] * fr
    s += env[i] * v
  }
  return n > 0 ? s / n : 0
}

export function detectBeats(mono: Float32Array, sampleRate: number, minBpm = 70, maxBpm = 180): BeatInfo {
  const { env, rate } = onsetEnvelope(mono, sampleRate)
  if (env.length < rate * 4) return { bpm: 0, firstBeat: 0, confidence: 0 }

  // Грубый поиск с шагом 0.5 BPM и мягким предпочтением клубного диапазона ~125 BPM
  let best = 0
  let bestScore = -Infinity
  const scores: number[] = []
  for (let bpm = minBpm; bpm <= maxBpm; bpm += 0.5) {
    const lag = (60 * rate) / bpm
    // Учитываем и двойной период: настоящий темп даёт пики на 1 и 2 долях
    const raw = acf(env, lag) + 0.5 * acf(env, lag * 2)
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 125) / 0.9, 2))
    const score = raw * (0.7 + 0.3 * prior)
    scores.push(score)
    if (score > bestScore) {
      bestScore = score
      best = bpm
    }
  }
  // Точная подстройка ±0.6 BPM с шагом 0.01
  let fine = best
  let fineScore = -Infinity
  for (let bpm = best - 0.6; bpm <= best + 0.6; bpm += 0.01) {
    const lag = (60 * rate) / bpm
    const s = acf(env, lag) + 0.5 * acf(env, lag * 2) + 0.25 * acf(env, lag * 4)
    if (s > fineScore) {
      fineScore = s
      fine = bpm
    }
  }
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length
  const confidence = Math.max(0, Math.min(1, (bestScore - mean) / (bestScore + 1e-9)))

  // Фаза: сдвиг, при котором сумма огибающей на долях максимальна
  const period = (60 * rate) / fine
  let bestPhase = 0
  let bestPhaseScore = -Infinity
  const steps = Math.max(8, Math.round(period * 2))
  for (let s = 0; s < steps; s++) {
    const phase = (s / steps) * period
    let sum = 0
    for (let t = phase; t < env.length - 1; t += period) {
      const i = Math.floor(t)
      const fr = t - i
      sum += env[i] * (1 - fr) + env[i + 1] * fr
    }
    if (sum > bestPhaseScore) {
      bestPhaseScore = sum
      bestPhase = phase
    }
  }
  // Уточнение по реальным атакам: находим пик огибающей возле каждой ожидаемой доли
  // и строим линейную регрессию «номер доли → время». Так точность — сотые доли BPM.
  let p0 = bestPhase
  let per = period
  for (let iter = 0; iter < 3; iter++) {
    const ks: number[] = []
    const ts: number[] = []
    const maxima: number[] = []
    for (let k = 0; p0 + k * per < env.length - 2; k++) {
      const c = p0 + k * per
      const lo = Math.max(1, Math.floor(c - per * 0.2))
      const hi = Math.min(env.length - 2, Math.ceil(c + per * 0.2))
      let mi = lo
      for (let i = lo; i <= hi; i++) if (env[i] > env[mi]) mi = i
      const a = env[mi - 1], b = env[mi], d = env[mi + 1]
      const den = a - 2 * b + d
      const off = den !== 0 ? (0.5 * (a - d)) / den : 0
      ks.push(k)
      ts.push(mi + Math.max(-0.5, Math.min(0.5, off)))
      maxima.push(b)
    }
    const sorted = [...maxima].sort((x, y) => x - y)
    const thr = (sorted[Math.floor(sorted.length / 2)] ?? 0) * 0.5
    let n = 0, sk = 0, st = 0, skk = 0, skt = 0
    for (let i = 0; i < ks.length; i++) {
      if (maxima[i] < thr || maxima[i] <= 0) continue
      n++; sk += ks[i]; st += ts[i]; skk += ks[i] * ks[i]; skt += ks[i] * ts[i]
    }
    if (n < 8) break
    const slope = (n * skt - sk * st) / (n * skk - sk * sk)
    const icpt = (st - slope * sk) / n
    if (!(slope > 0) || Math.abs(slope - per) > per * 0.05) break
    per = slope
    p0 = icpt
  }
  let bpm = (60 * rate) / per
  // Диапазон как в DJ-софте: 88–176 BPM (87 → 174 для драм-н-бейса, 70 → 140)
  while (bpm < 88) bpm *= 2
  while (bpm > 176) bpm /= 2
  // Огибающая отмечает кадр, в конце которого атака: сдвигаем на полкадра назад
  let firstBeat = (p0 - 0.5) / rate
  const beatSec = 60 / bpm
  firstBeat = ((firstBeat % beatSec) + beatSec) % beatSec
  return { bpm: Math.round(bpm * 100) / 100, firstBeat, confidence }
}

/** Моно-смесь каналов для анализа. */
export function mixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]
  const n = channels[0].length
  const out = new Float32Array(n)
  for (const ch of channels) for (let i = 0; i < n; i++) out[i] += ch[i] / channels.length
  return out
}
