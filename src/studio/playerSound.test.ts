// Copyright (c) 2026 KOLAB. All rights reserved.
import { describe, expect, it } from 'vitest'
import { magnitudeDb } from '../audio/biquad'
import { master, clonePreset } from './master'
import { measure } from './loudness'
import { applyPlayerSound, parsePlayerCode, playerFilters, playerPreampDb, playerPreset, sanitizePlayer } from './playerSound'

const fs = 48000
const sine = (f: number, amp: number, sec = 2) => {
  const x = new Float32Array(fs * sec)
  for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin((2 * Math.PI * f * i) / fs)
  return x
}
const rmsDb = (x: Float32Array, from = fs / 2) => {
  let s = 0
  for (let i = from; i < x.length; i++) s += x[i] * x[i]
  return 10 * Math.log10(s / (x.length - from))
}

// What the player's ProEqSettings.toJson() writes for CLUB 128, plus the AI layer and name.
const CLUB_CODE = JSON.stringify({
  bands: [
    { type: 'LOW_CUT', f: 25, g: 0, q: 0.71, on: false },
    { type: 'LOW_SHELF', f: 60, g: 5, q: 0.71, on: true },
    { type: 'PEAK', f: 120, g: 2.5, q: 1, on: true },
    { type: 'PEAK', f: 250, g: 0, q: 1, on: true },
    { type: 'PEAK', f: 500, g: -1.5, q: 1, on: true },
    { type: 'PEAK', f: 1000, g: -1, q: 1, on: true },
    { type: 'PEAK', f: 2500, g: 1.5, q: 1, on: true },
    { type: 'PEAK', f: 5000, g: 2.5, q: 1, on: true },
    { type: 'HIGH_SHELF', f: 10000, g: 3.5, q: 0.71, on: true },
    { type: 'HIGH_CUT', f: 20000, g: 0, q: 0.71, on: false },
  ],
  preamp: 0, autoGain: true, limiter: true, ceiling: -1, release: 80,
  ai: [1.2, -0.5, 0, 0.8, 2], preset: 'CLUB 128',
})

describe('KOLIR player sound', () => {
  it('reads the player code into the same curve as the built-in preset', () => {
    const p = parsePlayerCode(`Код звука KOLIR: ${CLUB_CODE}`)
    const ref = playerPreset('CLUB 128')
    expect(p.eq.bands).toEqual(ref.eq.bands)
    expect(p.ai).toEqual([1.2, -0.5, 0, 0.8, 2])
    expect(p.preset).toBe('CLUB 128')
    expect(() => parsePlayerCode('hello')).toThrow()
    expect(() => parsePlayerCode('{"bands":[1,2]}')).toThrow()
  })

  it('clamps a broken code to the player limits', () => {
    const p = parsePlayerCode(CLUB_CODE.replace('"g":5', '"g":99').replace('[1.2,', '[40,'))
    expect(p.eq.bands[1].gain).toBe(18)
    expect(p.ai[0]).toBe(6)
    expect(sanitizePlayer(undefined).on).toBe(false)
  })

  it('auto gain counts the AI layer, like the player', () => {
    const p = playerPreset('FLAT')
    expect(playerPreampDb(p, fs)).toBeCloseTo(0, 5)
    p.ai = [0, 0, 4, 0, 0]
    expect(playerPreampDb(p, fs)).toBeCloseTo(-4, 1)
  })

  it('FLAT passes audio through untouched and in time', () => {
    const x = sine(1000, 0.5)
    const y = Float32Array.from(x)
    applyPlayerSound([y], fs, playerPreset('FLAT'))
    let err = 0
    for (let i = 0; i < x.length; i++) err = Math.max(err, Math.abs(x[i] - y[i]))
    expect(err).toBeLessThan(1e-6)
  })

  it('off does nothing', () => {
    const x = sine(60, 0.5)
    const y = Float32Array.from(x)
    applyPlayerSound([y], fs, { ...playerPreset('CLUB 128'), on: false })
    expect(y).toEqual(x)
  })

  it('CLUB 128 changes each frequency by the curve plus auto gain', () => {
    const p = playerPreset('CLUB 128')
    const pre = playerPreampDb(p, fs)
    for (const f of [60, 1000, 12000]) {
      const x = sine(f, 0.05)
      const y = Float32Array.from(x)
      applyPlayerSound([y], fs, p)
      const want = playerFilters(p, fs).reduce((a, c) => a + magnitudeDb(c, f, fs), 0) + pre
      expect(rmsDb(y) - rmsDb(x)).toBeCloseTo(want, 1)
    }
  })

  it('the limiter keeps peaks under the ceiling', () => {
    const p = playerPreset('FLAT')
    p.eq.preampDb = 12
    p.eq.autoGain = false
    const l = sine(100, 0.9), r = sine(150, 0.9)
    const gr = applyPlayerSound([l, r], fs, p)
    const peak = Math.max(...[l, r].map((c) => c.reduce((m, v) => Math.max(m, Math.abs(v)), 0)))
    expect(peak).toBeLessThanOrEqual(Math.pow(10, -1 / 20) + 1e-6)
    expect(gr).toBeGreaterThan(6)
  })

  it('the "KOLIR player" studio preset masters to −11 LUFS with the owner\'s player sound', () => {
    const s = clonePreset('player')
    expect(s.player.on).toBe(true)
    expect(s.player.preset).toBe('ETHNO VOCAL + AI')
    expect(playerPreampDb(s.player, fs)).toBeCloseTo(-6.3, 1) // what the player screen showed
    const l = sine(80, 0.3, 4), r = sine(2000, 0.1, 4)
    for (let i = 0; i < l.length; i++) { l[i] += r[i]; r[i] = l[i] * 0.9 }
    const out = master([l, r], fs, s)
    expect(out.after.lufs).toBeCloseTo(-11, 0)
    expect(measure(out.channels, fs).truePeakDb).toBeLessThanOrEqual(-0.9)
    for (const id of ['streaming', 'club', 'radio', 'podcast'] as const) expect(clonePreset(id).player.on).toBe(false)
  })
})
