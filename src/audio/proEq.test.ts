// Copyright (c) 2026 KOLAB. All rights reserved.
import { describe, expect, it } from 'vitest'
import { design, magnitudeDb } from './biquad'
import { autoGainDb, flat, PRESETS, responseCurve, sanitize } from './proEq'
import { LookaheadLimiter } from './limiterCore'

const fs = 48000

describe('фильтры', () => {
  it('колокол +6 дБ точно на центре', () => {
    const c = design('peaking', 1000, 6, 1, fs)
    expect(magnitudeDb(c, 1000, fs)).toBeCloseTo(6, 1)
    expect(Math.abs(magnitudeDb(c, 40, fs))).toBeLessThan(0.2)
  })
  it('срез НЧ −3 дБ на частоте среза', () => {
    const c = design('highpass', 100, 0, Math.SQRT1_2, fs)
    expect(magnitudeDb(c, 100, fs)).toBeCloseTo(-3, 1)
    expect(magnitudeDb(c, 20, fs)).toBeLessThan(-25)
  })
})

describe('PRO EQ', () => {
  it('кривая и авто-компенсация', () => {
    const s = flat()
    s.bands[5] = { ...s.bands[5], gain: 6 }
    const [r] = responseCurve(s, [1000])
    expect(r).toBeCloseTo(6, 1)
    expect(autoGainDb(s)).toBeCloseTo(-6, 0)
    expect(autoGainDb({ ...s, autoGain: false })).toBe(0)
  })
  it('пределы', () => {
    const s = flat()
    s.bands[3] = { ...s.bands[3], freq: 1e6, gain: 99, q: 0 }
    const c = sanitize(s)
    expect(c.bands[3]).toMatchObject({ freq: 20000, gain: 18, q: 0.1 })
  })
  it('пресеты в безопасных пределах', () => {
    for (const [, p] of PRESETS) {
      expect(p.bands).toHaveLength(10)
      for (const b of p.bands) expect(Math.abs(b.gain)).toBeLessThanOrEqual(12)
    }
  })
})

describe('лимитер', () => {
  it('выход никогда не выше потолка', () => {
    const lim = new LookaheadLimiter(48000, 2)
    lim.ceiling = Math.pow(10, -1 / 20)
    let max = 0
    for (let b = 0; b < 200; b++) {
      const l = new Float32Array(128)
      const r = new Float32Array(128)
      for (let i = 0; i < 128; i++) {
        const v = 2.5 * Math.sin((2 * Math.PI * 80 * (b * 128 + i)) / 48000)
        l[i] = v
        r[i] = v * 0.8
      }
      lim.process([l, r], 128)
      for (let i = 0; i < 128; i++) max = Math.max(max, Math.abs(l[i]), Math.abs(r[i]))
    }
    expect(max).toBeLessThanOrEqual(lim.ceiling + 1e-6)
    expect(lim.minGain).toBeLessThan(0.5)
  })
  it('тихий сигнал проходит без изменений (с задержкой упреждения)', () => {
    const lim = new LookaheadLimiter(48000, 1)
    const x = new Float32Array(512)
    for (let i = 0; i < 512; i++) x[i] = 0.3 * Math.sin(i / 10)
    const y = x.slice()
    lim.process([y], 512)
    const d = lim.lookahead
    for (let i = d + 10; i < 512; i++) expect(y[i]).toBeCloseTo(x[i - d], 5)
  })
})
