// Copyright (c) 2026 KOLAB. All rights reserved.
// Все AudioWorklet-процессоры студии в одном модуле (загружается через ?worker&url).
import { LookaheadLimiter } from '../limiterCore'

interface LimiterParams {
  ceiling?: number
  enabled?: boolean
  releaseMs?: number
}

/** Мастер-лимитер с упреждением + индикаторы уровня (вход, выход, подавление). */
class KolabLimiterProcessor extends AudioWorkletProcessor {
  private limiter: LookaheadLimiter | null = null
  private params: LimiterParams = { ceiling: 0.891, enabled: true, releaseMs: 80 }
  private inPeak = 0
  private outPeak = 0
  private minGain = 1
  private frames = 0

  constructor() {
    super()
    this.port.onmessage = (ev) => {
      this.params = { ...this.params, ...(ev.data as LimiterParams) }
      this.apply()
    }
  }

  private apply() {
    if (!this.limiter) return
    if (this.params.ceiling !== undefined) this.limiter.ceiling = this.params.ceiling
    if (this.params.enabled !== undefined) this.limiter.enabled = this.params.enabled
    if (this.params.releaseMs !== undefined) this.limiter.setReleaseMs(this.params.releaseMs)
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const input = inputs[0]
    const output = outputs[0]
    if (!output || output.length === 0) return true
    const frames = output[0].length
    const channels = output.length
    if (!this.limiter) {
      this.limiter = new LookaheadLimiter(sampleRate, channels)
      this.apply()
    }
    for (let c = 0; c < channels; c++) {
      const src = input && input[c] ? input[c] : input && input[0] ? input[0] : null
      if (src) output[c].set(src)
      else output[c].fill(0)
      for (let i = 0; i < frames; i++) {
        const a = Math.abs(output[c][i])
        if (a > this.inPeak) this.inPeak = a
      }
    }
    this.limiter.process(output, frames)
    for (let c = 0; c < channels; c++) {
      for (let i = 0; i < frames; i++) {
        const a = Math.abs(output[c][i])
        if (a > this.outPeak) this.outPeak = a
      }
    }
    this.minGain = Math.min(this.minGain, this.limiter.minGain)
    this.frames += frames
    // ~30 раз в секунду отправляем уровни в UI
    if (this.frames >= sampleRate / 30) {
      this.port.postMessage({ inPeak: this.inPeak, outPeak: this.outPeak, minGain: this.minGain })
      this.inPeak = 0
      this.outPeak = 0
      this.minGain = 1
      this.frames = 0
    }
    return true
  }
}

registerProcessor('kolab-limiter', KolabLimiterProcessor)
