// Copyright (c) 2026 KOLAB. All rights reserved.
// Чистая математика микшера и дек: проверяется тестами, React и Web Audio здесь не используются.

export type CrossfaderCurve = 'smooth' | 'sharp'

/** Усиление каналов A и B для позиции кроссфейдера x ∈ [-1, 1]. */
export function crossfaderGains(x: number, curve: CrossfaderCurve): [number, number] {
  const p = (Math.min(Math.max(x, -1), 1) + 1) / 2 // 0 = A, 1 = B
  if (curve === 'smooth') {
    // Постоянная мощность: в центре оба канала на −3 дБ
    return [Math.cos((p * Math.PI) / 2), Math.sin((p * Math.PI) / 2)]
  }
  // Резкая кривая для скретча: оба канала полностью открыты почти на всём ходе
  const edge = 0.06
  const a = p >= 1 - edge ? (1 - p) / edge : 1
  const b = p <= edge ? p / edge : 1
  return [Math.max(0, a), Math.max(0, b)]
}

/** Фейдер канала (0…1) → линейное усиление с «аудио»-кривой. */
export function faderGain(v: number): number {
  const x = Math.min(Math.max(v, 0), 1)
  return x === 0 ? 0 : Math.pow(x, 2.2) * 1.0
}

/** Ручка EQ канала (−1…1) → дБ: вниз до полного глушения (kill), вверх до +6 дБ. */
export function eqKnobDb(v: number): number {
  const x = Math.min(Math.max(v, -1), 1)
  return x < 0 ? x * 40 : x * 6
}

/** Ручка фильтра (−1…1): влево — фильтр НЧ (срез сверху), вправо — фильтр ВЧ; в центре выключен. */
export function filterKnob(v: number): { lowpassHz: number; highpassHz: number } {
  const x = Math.min(Math.max(v, -1), 1)
  const dead = 0.03
  if (x < -dead) {
    const t = (-x - dead) / (1 - dead)
    return { lowpassHz: 20000 * Math.pow(80 / 20000, t), highpassHz: 10 }
  }
  if (x > dead) {
    const t = (x - dead) / (1 - dead)
    return { lowpassHz: 20000, highpassHz: 10 * Math.pow(8000 / 10, t) }
  }
  return { lowpassHz: 20000, highpassHz: 10 }
}

/** Скорость воспроизведения деки для синхронизации с мастер-декой. */
export function syncRate(masterBpm: number, masterRate: number, slaveBpm: number): number {
  if (!(masterBpm > 0) || !(slaveBpm > 0)) return 1
  return (masterBpm * masterRate) / slaveBpm
}

/**
 * Сдвиг позиции ведомой деки (сек трека), чтобы её доли совпали с мастер-декой.
 * Позиции — в секундах трека, firstBeat — смещение первой доли сетки.
 */
export function phaseAlignedPosition(
  master: { pos: number; bpm: number; firstBeat: number },
  slave: { pos: number; bpm: number; firstBeat: number },
): number {
  const mBeat = 60 / master.bpm
  const sBeat = 60 / slave.bpm
  const mPhase = (((master.pos - master.firstBeat) / mBeat) % 1 + 1) % 1
  const sPhase = (((slave.pos - slave.firstBeat) / sBeat) % 1 + 1) % 1
  let d = mPhase - sPhase
  if (d > 0.5) d -= 1
  if (d < -0.5) d += 1
  return slave.pos + d * sBeat
}

/** Ближайшая доля сетки к позиции pos (сек). */
export function snapToBeat(pos: number, bpm: number, firstBeat: number): number {
  if (!(bpm > 0)) return pos
  const beat = 60 / bpm
  return firstBeat + Math.round((pos - firstBeat) / beat) * beat
}

/** Луп длиной beats долей, начинающийся с ближайшей доли к pos. */
export function beatLoop(pos: number, bpm: number, firstBeat: number, beats: number): { start: number; end: number } {
  const start = bpm > 0 ? snapToBeat(pos, bpm, firstBeat) : pos
  const len = bpm > 0 ? (60 / bpm) * beats : beats * 0.5
  return { start, end: start + len }
}

/** Диапазон темпа в процентах → скорость. */
export function tempoToRate(percent: number): number {
  return 1 + percent / 100
}

export function formatTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) sec = 0
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

export function linToDb(v: number): number {
  return v <= 1e-6 ? -120 : 20 * Math.log10(v)
}
