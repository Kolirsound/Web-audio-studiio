// Copyright (c) 2026 KOLAB. All rights reserved.
import { describe, expect, it } from 'vitest'
import { beatLoop, crossfaderGains, eqKnobDb, filterKnob, formatTime, phaseAlignedPosition, snapToBeat, syncRate } from './mixMath'

describe('кроссфейдер', () => {
  it('плавная кривая — постоянная мощность', () => {
    for (const x of [-1, -0.5, 0, 0.3, 1]) {
      const [a, b] = crossfaderGains(x, 'smooth')
      expect(a * a + b * b).toBeCloseTo(1, 6)
    }
    expect(crossfaderGains(-1, 'smooth')).toEqual([1, 0])
  })
  it('резкая кривая открывает оба канала в середине', () => {
    expect(crossfaderGains(0, 'sharp')).toEqual([1, 1])
    expect(crossfaderGains(1, 'sharp')[0]).toBe(0)
    expect(crossfaderGains(-1, 'sharp')[1]).toBe(0)
  })
})

describe('ручки', () => {
  it('EQ: kill внизу, +6 вверху', () => {
    expect(eqKnobDb(-1)).toBe(-40)
    expect(eqKnobDb(1)).toBe(6)
    expect(eqKnobDb(0)).toBe(0)
  })
  it('фильтр: центр выключен, края — срезы', () => {
    expect(filterKnob(0)).toEqual({ lowpassHz: 20000, highpassHz: 10 })
    expect(filterKnob(-1).lowpassHz).toBeCloseTo(80, 3)
    expect(filterKnob(1).highpassHz).toBeCloseTo(8000, 3)
  })
})

describe('синхронизация', () => {
  it('скорость ведомой деки выравнивает темп', () => {
    expect(syncRate(128, 1, 124)).toBeCloseTo(128 / 124, 9)
    expect(syncRate(128, 1.02, 128)).toBeCloseTo(1.02, 9)
    expect(syncRate(0, 1, 128)).toBe(1)
  })
  it('выравнивание фазы ставит доли вместе', () => {
    const master = { pos: 10.1, bpm: 120, firstBeat: 0 }
    const slave = { pos: 33.37, bpm: 120, firstBeat: 0.05 }
    const p = phaseAlignedPosition(master, slave)
    const beat = 0.5
    const mPhase = ((master.pos - master.firstBeat) / beat) % 1
    const sPhase = (((p - slave.firstBeat) / beat) % 1 + 1) % 1
    expect(Math.abs(mPhase - sPhase)).toBeLessThan(1e-9)
    expect(Math.abs(p - slave.pos)).toBeLessThanOrEqual(beat / 2)
  })
  it('луп по долям начинается на доле', () => {
    expect(snapToBeat(1.2, 120, 0.01)).toBeCloseTo(1.01, 9)
    const l = beatLoop(1.3, 120, 0, 4)
    expect(l.start).toBeCloseTo(1.5, 9)
    expect(l.end - l.start).toBeCloseTo(2, 9)
  })
})

it('формат времени', () => {
  expect(formatTime(0)).toBe('0:00')
  expect(formatTime(125.9)).toBe('2:05')
  expect(formatTime(NaN)).toBe('0:00')
})
