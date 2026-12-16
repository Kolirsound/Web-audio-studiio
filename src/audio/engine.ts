// Copyright (c) 2026 KOLAB. All rights reserved.
// Аудиодвижок: контекст, мастер-шина (PRO EQ → лимитер → громкость), анализатор, запись микса.
import limiterUrl from './worklets/processors.ts?worker&url'
import { hasGain } from './biquad'
import { effectivePreampDb, flat, type ProEqSettings } from './proEq'

export interface MasterMeters {
  inPeak: number
  outPeak: number
  minGain: number
}

const SMOOTH = 0.015 // постоянная времени плавных изменений, сек (без щелчков в эфире)

export class AudioEngine {
  readonly ctx: AudioContext
  /** Сюда подключаются деки. */
  readonly masterIn: GainNode
  readonly analyser: AnalyserNode
  private readonly preamp: GainNode
  private readonly eq: BiquadFilterNode[]
  private readonly wet: GainNode
  private readonly dry: GainNode
  private readonly sum: GainNode
  private limiter: AudioWorkletNode | null = null
  private fallbackLimiter: DynamicsCompressorNode | null = null
  private readonly volume: GainNode
  private readonly recordDest: MediaStreamAudioDestinationNode
  private recorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  meters: MasterMeters = { inPeak: 0, outPeak: 0, minGain: 1 }
  eqSettings: ProEqSettings = flat()

  private constructor(ctx: AudioContext) {
    this.ctx = ctx
    this.masterIn = ctx.createGain()
    this.preamp = ctx.createGain()
    this.eq = Array.from({ length: 10 }, () => ctx.createBiquadFilter())
    this.wet = ctx.createGain()
    this.dry = ctx.createGain()
    this.dry.gain.value = 0
    this.sum = ctx.createGain()
    this.volume = ctx.createGain()
    this.analyser = ctx.createAnalyser()
    this.analyser.fftSize = 4096
    this.analyser.smoothingTimeConstant = 0.75
    this.recordDest = ctx.createMediaStreamDestination()

    // masterIn → preamp → 10 полос → wet ┐
    // masterIn ───────────────── dry ────┴→ sum → лимитер → громкость → выход/запись/анализатор
    this.masterIn.connect(this.preamp)
    let node: AudioNode = this.preamp
    for (const f of this.eq) {
      node.connect(f)
      node = f
    }
    node.connect(this.wet)
    this.masterIn.connect(this.dry)
    this.wet.connect(this.sum)
    this.dry.connect(this.sum)
    this.volume.connect(ctx.destination)
    this.volume.connect(this.recordDest)
    this.volume.connect(this.analyser)
  }

  /** Создаёт движок. Вызывать из обработчика жеста пользователя (политика автозапуска). */
  static async create(): Promise<AudioEngine> {
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    const engine = new AudioEngine(ctx)
    try {
      await ctx.audioWorklet.addModule(limiterUrl)
      const node = new AudioWorkletNode(ctx, 'kolab-limiter', { outputChannelCount: [2] })
      node.port.onmessage = (ev) => {
        engine.meters = ev.data as MasterMeters
      }
      engine.sum.connect(node)
      node.connect(engine.volume)
      engine.limiter = node
    } catch (e) {
      // Без AudioWorklet (старый браузер) ставим штатный компрессор как защиту от перегруза
      console.warn('AudioWorklet недоступен, используется DynamicsCompressor', e)
      const comp = ctx.createDynamicsCompressor()
      comp.threshold.value = -1
      comp.ratio.value = 20
      comp.attack.value = 0.002
      comp.release.value = 0.08
      engine.sum.connect(comp)
      comp.connect(engine.volume)
      engine.fallbackLimiter = comp
    }
    engine.setEq(engine.eqSettings)
    if (ctx.state !== 'running') await ctx.resume()
    return engine
  }

  async resume() {
    if (this.ctx.state !== 'running') await this.ctx.resume()
  }

  /** Применяет настройки PRO EQ плавно — можно крутить во время эфира. */
  setEq(s: ProEqSettings) {
    this.eqSettings = s
    const t = this.ctx.currentTime
    const nyq = this.ctx.sampleRate * 0.45
    s.bands.forEach((b, i) => {
      const f = this.eq[i]
      if (f.type !== b.type) f.type = b.type
      let freq = b.freq
      let gain = hasGain(b.type) ? b.gain : 0
      if (!b.on) {
        gain = 0
        // Выключенный срез уезжает за край диапазона — исчезает без щелчка
        if (b.type === 'highpass') freq = 10
        if (b.type === 'lowpass') freq = nyq
      }
      f.frequency.setTargetAtTime(Math.min(freq, nyq), t, SMOOTH)
      f.gain.setTargetAtTime(gain, t, SMOOTH)
      f.Q.setTargetAtTime(b.q, t, SMOOTH)
    })
    const pre = Math.pow(10, effectivePreampDb(s, this.ctx.sampleRate) / 20)
    this.preamp.gain.setTargetAtTime(pre, t, SMOOTH)
    this.wet.gain.setTargetAtTime(s.bypass ? 0 : 1, t, SMOOTH)
    this.dry.gain.setTargetAtTime(s.bypass ? 1 : 0, t, SMOOTH)
    this.limiter?.port.postMessage({
      ceiling: Math.pow(10, s.ceilingDb / 20),
      enabled: s.limiter,
      releaseMs: s.releaseMs,
    })
    if (this.fallbackLimiter) this.fallbackLimiter.threshold.value = s.limiter ? s.ceilingDb : 0
  }

  setMasterVolume(v: number) {
    this.volume.gain.setTargetAtTime(v, this.ctx.currentTime, SMOOTH)
  }

  async decode(file: Blob): Promise<AudioBuffer> {
    const data = await file.arrayBuffer()
    return this.ctx.decodeAudioData(data)
  }

  get isRecording() {
    return this.recorder?.state === 'recording'
  }

  startRecording() {
    if (this.isRecording) return
    const types = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/mp4']
    const mimeType = types.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t))
    this.chunks = []
    this.recorder = new MediaRecorder(this.recordDest.stream, mimeType ? { mimeType, audioBitsPerSecond: 256000 } : undefined)
    this.recorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.chunks.push(e.data)
    }
    this.recorder.start(1000)
  }

  stopRecording(): Promise<Blob | null> {
    const rec = this.recorder
    if (!rec || rec.state === 'inactive') return Promise.resolve(null)
    return new Promise((resolve) => {
      rec.onstop = () => {
        resolve(new Blob(this.chunks, { type: rec.mimeType || 'audio/webm' }))
        this.chunks = []
      }
      rec.stop()
    })
  }

  async dispose() {
    if (this.isRecording) await this.stopRecording()
    this.limiter?.disconnect()
    this.limiter?.port.close()
    await this.ctx.close()
  }
}
