// Copyright (c) 2026 KOLAB. All rights reserved.
// "KOLIR player sound" for the studio: the exact processing of the Android player's PRO EQ, offline.
// Preamp (manual + auto gain) → 10 bands → AI Smart EQ layer (5 bells) → look-ahead limiter,
// with the same RBJ formulas, limits and limiter as kolir-audio-player, so a track bounced here
// sounds like it does through the player. Pure TypeScript, runs in the studio worker. No React here.
import { design, magnitudeDb, type Coefs, type FilterType } from '../audio/biquad'
import { defaultBands, isActive, logGrid, PRESETS, sanitize, type ProEqSettings } from '../audio/proEq'
import { LookaheadLimiter } from '../audio/limiterCore'

/** Centres of the player's AI Smart EQ layer, Hz (ProEqSettings.AUTO_LAYER_FREQS). */
export const AI_FREQS = [60, 230, 910, 3600, 14000]
export const AI_Q = 0.9
export const AI_LIMIT_DB = 6

export interface PlayerSound {
  on: boolean
  /** Name of the player preset this came from, or "CUSTOM" for a pasted code. */
  preset: string
  eq: ProEqSettings
  /** AI Smart EQ corrections at AI_FREQS, dB (the player shows and exports them). */
  ai: number[]
}

export const PLAYER_PRESETS = PRESETS

/** The player's first-run preset. */
export const DEFAULT_PLAYER_PRESET = 'CLUB 128'

/**
 * The owner's own player sound, read off the player screen on 2026-12-18 while playing «Перша зірка»:
 * ETHNO VOCAL, auto gain (−6.3 dB), limiter −1 dBFS / 80 ms, AI Smart EQ Бас −2.3, Сер −0.8, Прс +1.6,
 * Верх +3.8 dB. The Суб value was off screen: −1.5 dB is estimated from the drawn curve.
 */
export const KOLAB_SOUND = 'ETHNO VOCAL + AI'
export function kolabSound(): PlayerSound {
  return { ...playerPreset('ETHNO VOCAL'), preset: KOLAB_SOUND, ai: [-1.5, -2.3, -0.8, 1.6, 3.8] }
}

export function playerPreset(name: string, on = true): PlayerSound {
  const p = PRESETS.find(([n]) => n === name) ?? PRESETS.find(([n]) => n === DEFAULT_PLAYER_PRESET)!
  return { on, preset: p[0], eq: structuredClone(p[1]), ai: AI_FREQS.map(() => 0) }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(Number.isFinite(v) ? v : lo, lo), hi)

export function sanitizePlayer(p: PlayerSound | undefined): PlayerSound {
  if (!p || !p.eq || !Array.isArray(p.eq.bands) || p.eq.bands.length !== 10) return playerPreset(DEFAULT_PLAYER_PRESET, !!p?.on)
  return {
    on: !!p.on,
    preset: String(p.preset || 'CUSTOM').slice(0, 40),
    eq: { ...sanitize(p.eq), bypass: false },
    ai: AI_FREQS.map((_, i) => clamp(Number(p.ai?.[i] ?? 0), -AI_LIMIT_DB, AI_LIMIT_DB)),
  }
}

/** All filters of the player chain, in processing order: active bands, then the AI layer. */
export function playerFilters(p: PlayerSound, fs: number): Coefs[] {
  const out = p.eq.bands.filter(isActive).map((b) => design(b.type, b.freq, b.gain, b.q, fs))
  p.ai.forEach((g, i) => {
    if (Math.abs(g) > 0.01) out.push(design('peaking', AI_FREQS[i], g, AI_Q, fs))
  })
  return out
}

/** Preamp the player applies: manual preamp plus auto gain (minus the peak boost, AI layer included). */
export function playerPreampDb(p: PlayerSound, fs = 48000): number {
  if (!p.eq.autoGain) return p.eq.preampDb
  const coefs = playerFilters(p, fs)
  let peak = -Infinity
  for (const f of logGrid(160, 25, 18000)) peak = Math.max(peak, coefs.reduce((a, c) => a + magnitudeDb(c, f, fs), 0))
  return p.eq.preampDb - Math.max(0, peak)
}

/** Processes planar channels in place exactly as the player does; returns the limiter's max gain reduction, dB. */
export function applyPlayerSound(chs: Float32Array[], fs: number, p: PlayerSound): number {
  const n = chs[0]?.length ?? 0
  if (!p.on || n === 0) return 0
  const coefs = playerFilters(p, fs)
  const pre = Math.pow(10, playerPreampDb(p, fs) / 20)
  for (const ch of chs) {
    // Filter states in double precision, like BiquadState in the player.
    const st = coefs.map(() => [0, 0, 0, 0])
    for (let i = 0; i < n; i++) {
      let y = ch[i] * pre
      for (let k = 0; k < coefs.length; k++) {
        const c = coefs[k], s = st[k]
        const o = c.b0 * y + c.b1 * s[0] + c.b2 * s[1] - c.a1 * s[2] - c.a2 * s[3]
        s[1] = s[0]; s[0] = y; s[3] = s[2]; s[2] = o
        y = o
      }
      ch[i] = y
    }
  }
  const lim = new LookaheadLimiter(fs, chs.length)
  lim.enabled = p.eq.limiter
  lim.ceiling = Math.pow(10, p.eq.ceilingDb / 20)
  lim.setReleaseMs(p.eq.releaseMs)
  const lat = lim.lookahead
  // Feed the latency's worth of silence after the end, then drop the delay at the start: no shift in time.
  const padded = chs.map((c) => { const x = new Float32Array(n + lat); x.set(c); return x })
  let minGain = 1
  for (let s = 0; s < n + lat; s += 4096) {
    const len = Math.min(4096, n + lat - s)
    const block = padded.map((c) => c.subarray(s, s + len))
    lim.process(block, len)
    minGain = Math.min(minGain, lim.minGain)
  }
  chs.forEach((c, i) => c.set(padded[i].subarray(lat, lat + n)))
  return minGain < 1 ? -20 * Math.log10(minGain) : 0
}

// ---------- the player's sound code (JSON from "Код звука") ----------

const TYPE_FROM_PLAYER: Record<string, FilterType> = {
  PEAK: 'peaking', LOW_SHELF: 'lowshelf', HIGH_SHELF: 'highshelf', LOW_CUT: 'highpass', HIGH_CUT: 'lowpass',
}

export class PlayerCodeError extends Error {}

/**
 * Reads the code the player shares (ProEqSettings.toJson plus "ai" and "preset"). Lenient about
 * text around it (a shared message), strict about the bands: 10 of them, as in the player.
 */
export function parsePlayerCode(text: string): PlayerSound {
  const a = text.indexOf('{'), z = text.lastIndexOf('}')
  if (a < 0 || z <= a) throw new PlayerCodeError('no-json')
  let o: Record<string, unknown>
  try {
    o = JSON.parse(text.slice(a, z + 1))
  } catch {
    throw new PlayerCodeError('bad-json')
  }
  const arr = o.bands
  if (!Array.isArray(arr) || arr.length !== 10) throw new PlayerCodeError('bands')
  const defaults = defaultBands()
  const bands = arr.map((raw, i) => {
    const b = (raw ?? {}) as Record<string, unknown>
    const d = defaults[i]
    const type = TYPE_FROM_PLAYER[String(b.type)] ?? d.type
    return { type, freq: Number(b.f ?? d.freq), gain: Number(b.g ?? 0), q: Number(b.q ?? d.q), on: b.on === undefined ? true : !!b.on }
  })
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
  const eq: ProEqSettings = {
    bands,
    preampDb: num(o.preamp, 0),
    autoGain: o.autoGain === undefined ? true : !!o.autoGain,
    limiter: o.limiter === undefined ? true : !!o.limiter,
    ceilingDb: num(o.ceiling, -1),
    releaseMs: num(o.release, 80),
    bypass: false,
  }
  const ai = Array.isArray(o.ai) ? (o.ai as unknown[]).map((v) => num(v, 0)) : []
  return sanitizePlayer({ on: true, preset: typeof o.preset === 'string' && o.preset ? o.preset : 'CUSTOM', eq, ai })
}
