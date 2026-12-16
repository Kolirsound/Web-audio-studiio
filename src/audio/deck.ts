// Copyright (c) 2026 KOLAB. All rights reserved.
// Дека: воспроизведение AudioBuffer с темпом, cue, хот-кью, лупами и канальной линейкой микшера.
import type { AudioEngine } from './engine'
import { eqKnobDb, faderGain, filterKnob } from '../dj/mixMath'

const SMOOTH = 0.012

export interface DeckLoop {
  start: number
  end: number
}

export class Deck {
  buffer: AudioBuffer | null = null
  private source: AudioBufferSourceNode | null = null
  private anchorTime = 0
  private anchorPos = 0
  private _playing = false
  private _rate = 1
  private bendFactor = 1
  loop: DeckLoop | null = null
  cuePoint = 0
  hotCues: (number | null)[] = [null, null, null, null]
  onEnded: (() => void) | null = null

  // Канальная линейка: trim → EQ (низ/середина/верх) → фильтр → фейдер → кроссфейдер
  private readonly trim: GainNode
  private readonly low: BiquadFilterNode
  private readonly mid: BiquadFilterNode
  private readonly high: BiquadFilterNode
  private readonly hp: BiquadFilterNode
  private readonly lp: BiquadFilterNode
  private readonly fader: GainNode
  private readonly xfade: GainNode
  readonly meter: AnalyserNode
  private readonly meterBuf = new Float32Array(1024)

  constructor(private readonly engine: AudioEngine) {
    const ctx = engine.ctx
    this.trim = ctx.createGain()
    this.low = ctx.createBiquadFilter()
    this.low.type = 'lowshelf'
    this.low.frequency.value = 120
    this.mid = ctx.createBiquadFilter()
    this.mid.type = 'peaking'
    this.mid.frequency.value = 1000
    this.mid.Q.value = 0.7
    this.high = ctx.createBiquadFilter()
    this.high.type = 'highshelf'
    this.high.frequency.value = 6000
    this.hp = ctx.createBiquadFilter()
    this.hp.type = 'highpass'
    this.hp.frequency.value = 10
    this.hp.Q.value = 0.9
    this.lp = ctx.createBiquadFilter()
    this.lp.type = 'lowpass'
    this.lp.frequency.value = 20000
    this.lp.Q.value = 0.9
    this.fader = ctx.createGain()
    this.xfade = ctx.createGain()
    this.meter = ctx.createAnalyser()
    this.meter.fftSize = 1024
    this.trim.connect(this.low).connect(this.mid).connect(this.high).connect(this.hp).connect(this.lp)
    this.lp.connect(this.meter) // индикатор до фейдера (как PFL на пульте)
    this.lp.connect(this.fader).connect(this.xfade).connect(engine.masterIn)
    this.setFader(0.8)
  }

  get playing() {
    return this._playing
  }

  get rate() {
    return this._rate
  }

  get duration() {
    return this.buffer?.duration ?? 0
  }

  /** Текущая позиция в треке, сек (с учётом темпа и лупа). */
  get position(): number {
    if (!this._playing) return this.anchorPos
    const raw = this.anchorPos + (this.engine.ctx.currentTime - this.anchorTime) * this._rate * this.bendFactor
    const l = this.loop
    if (l && this.anchorPos < l.end && raw >= l.end) {
      const len = l.end - l.start
      return l.start + ((raw - l.start) % len)
    }
    return Math.min(raw, this.duration)
  }

  load(buffer: AudioBuffer) {
    this.stopSource()
    this.buffer = buffer
    this._playing = false
    this.anchorPos = 0
    this.cuePoint = 0
    this.loop = null
    this.hotCues = [null, null, null, null]
  }

  play() {
    if (!this.buffer || this._playing) return
    if (this.anchorPos >= this.duration - 0.01) this.anchorPos = 0
    this.startSource(this.anchorPos)
  }

  pause() {
    if (!this._playing) return
    const pos = this.position
    this.stopSource()
    this._playing = false
    this.anchorPos = pos
  }

  toggle() {
    if (this._playing) this.pause()
    else this.play()
  }

  seek(pos: number) {
    const p = Math.max(0, Math.min(pos, this.duration))
    if (this._playing) {
      this.stopSource()
      this.startSource(p)
    } else {
      this.anchorPos = p
    }
  }

  /** CUE как на CDJ: во время игры — вернуться к точке и встать; на паузе — поставить точку. */
  cue() {
    if (this._playing) {
      this.pause()
      this.seek(this.cuePoint)
    } else {
      this.cuePoint = this.anchorPos
    }
  }

  hotCue(i: number) {
    const c = this.hotCues[i]
    if (c === null) this.hotCues[i] = this.position
    else this.seek(c)
  }

  clearHotCue(i: number) {
    this.hotCues[i] = null
  }

  setRate(rate: number) {
    const pos = this.position
    this._rate = rate
    this.reanchor(pos)
    if (this.source) this.source.playbackRate.setValueAtTime(rate * this.bendFactor, this.engine.ctx.currentTime)
  }

  /** Временное подтягивание темпа (как джог-колесо): 1 — без изменений. */
  bend(factor: number) {
    const pos = this.position
    this.bendFactor = factor
    this.reanchor(pos)
    if (this.source) this.source.playbackRate.setValueAtTime(this._rate * factor, this.engine.ctx.currentTime)
  }

  setLoop(loop: DeckLoop | null) {
    const pos = this.position
    this.loop = loop
    this.reanchor(pos)
    if (this.source) {
      if (loop) {
        this.source.loopStart = loop.start
        this.source.loopEnd = loop.end
        this.source.loop = true
      } else {
        this.source.loop = false
      }
    }
  }

  // ---------- канальная линейка ----------

  setTrim(db: number) {
    this.trim.gain.setTargetAtTime(Math.pow(10, db / 20), this.engine.ctx.currentTime, SMOOTH)
  }

  setEq(band: 'low' | 'mid' | 'high', knob: number) {
    const node = band === 'low' ? this.low : band === 'mid' ? this.mid : this.high
    node.gain.setTargetAtTime(eqKnobDb(knob), this.engine.ctx.currentTime, SMOOTH)
  }

  setFilter(knob: number) {
    const { lowpassHz, highpassHz } = filterKnob(knob)
    const t = this.engine.ctx.currentTime
    this.lp.frequency.setTargetAtTime(lowpassHz, t, SMOOTH)
    this.hp.frequency.setTargetAtTime(highpassHz, t, SMOOTH)
  }

  setFader(v: number) {
    this.fader.gain.setTargetAtTime(faderGain(v), this.engine.ctx.currentTime, SMOOTH)
  }

  setCrossfaderGain(g: number) {
    this.xfade.gain.setTargetAtTime(g, this.engine.ctx.currentTime, SMOOTH)
  }

  /** Пиковый уровень канала (линейный) для индикатора. */
  peak(): number {
    this.meter.getFloatTimeDomainData(this.meterBuf)
    let p = 0
    for (let i = 0; i < this.meterBuf.length; i++) {
      const a = Math.abs(this.meterBuf[i])
      if (a > p) p = a
    }
    return p
  }

  dispose() {
    this.stopSource()
    this.trim.disconnect()
    this.lp.disconnect()
    this.fader.disconnect()
    this.xfade.disconnect()
  }

  get input(): AudioNode {
    return this.trim
  }

  // ---------- внутреннее ----------

  private reanchor(pos: number) {
    this.anchorPos = pos
    this.anchorTime = this.engine.ctx.currentTime
  }

  private startSource(pos: number) {
    if (!this.buffer) return
    const src = this.engine.ctx.createBufferSource()
    src.buffer = this.buffer
    src.playbackRate.value = this._rate * this.bendFactor
    if (this.loop) {
      src.loopStart = this.loop.start
      src.loopEnd = this.loop.end
      src.loop = true
    }
    src.connect(this.trim)
    src.onended = () => {
      if (this.source === src) {
        this.source = null
        this._playing = false
        this.anchorPos = this.duration
        this.onEnded?.()
      }
    }
    src.start(0, pos)
    this.source = src
    this._playing = true
    this.reanchor(pos)
  }

  private stopSource() {
    const src = this.source
    this.source = null
    if (src) {
      src.onended = null
      try {
        src.stop()
      } catch {
        // источник уже остановлен
      }
      src.disconnect()
    }
  }
}
