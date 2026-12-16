// Copyright (c) 2026 KOLAB. All rights reserved.
// Лимитер пиков с упреждением, связанный по каналам. Чистая логика без Web Audio API:
// используется в AudioWorklet и проверяется юнит-тестами.

export class LookaheadLimiter {
  readonly lookahead: number
  private readonly size: number
  private readonly delay: Float32Array[]
  private writePos = 0
  private readonly dqValue: Float32Array
  private readonly dqIndex: Float64Array
  private head = 0
  private tail = 0
  private index = 0
  private gain = 1
  private readonly attackCoef: number
  private releaseCoef = 0
  ceiling = 0.891
  enabled = true
  minGain = 1

  constructor(private readonly sampleRate: number, private readonly channels: number, lookaheadMs = 2) {
    this.lookahead = Math.max(1, Math.floor((sampleRate * lookaheadMs) / 1000))
    this.size = this.lookahead + 1
    this.delay = Array.from({ length: channels }, () => new Float32Array(this.size))
    this.dqValue = new Float32Array(this.size + 1)
    this.dqIndex = new Float64Array(this.size + 1)
    this.attackCoef = 1 - Math.exp(-4.6 / this.lookahead)
    this.setReleaseMs(80)
  }

  setReleaseMs(ms: number) {
    this.releaseCoef = 1 - Math.exp(-1 / ((this.sampleRate * Math.max(1, ms)) / 1000))
  }

  private count() {
    const cap = this.dqValue.length
    return (this.tail - this.head + cap) % cap
  }

  /** Обрабатывает планарные каналы на месте (как в AudioWorklet). */
  process(chs: Float32Array[], frames: number) {
    const cap = this.dqValue.length
    const ceil = this.ceiling
    let blockMin = 1
    for (let f = 0; f < frames; f++) {
      let peak = 0
      for (let c = 0; c < this.channels; c++) {
        const a = Math.abs(chs[c][f])
        if (a > peak) peak = a
      }
      const required = this.enabled && peak > ceil ? ceil / peak : 1
      while (this.count() > 0) {
        const last = (this.tail - 1 + cap) % cap
        if (this.dqValue[last] >= required) this.tail = last
        else break
      }
      this.dqValue[this.tail] = required
      this.dqIndex[this.tail] = this.index
      this.tail = (this.tail + 1) % cap
      while (this.dqIndex[this.head] <= this.index - this.size) this.head = (this.head + 1) % cap
      const target = this.dqValue[this.head]
      this.gain += (target - this.gain) * (target < this.gain ? this.attackCoef : this.releaseCoef)
      if (this.gain < blockMin) blockMin = this.gain
      const readPos = (this.writePos + 1) % this.size
      const limit = this.enabled ? ceil : 1
      for (let c = 0; c < this.channels; c++) {
        const line = this.delay[c]
        line[this.writePos] = chs[c][f]
        let y = line[readPos] * this.gain
        if (y > limit) y = limit
        else if (y < -limit) y = -limit
        chs[c][f] = y
      }
      this.writePos = readPos
      this.index++
    }
    this.minGain = blockMin
  }
}
