// Copyright (c) 2026 KOLAB. All rights reserved.
// Radio stream player. No React here.
// A stream that allows CORS goes through the master chain (KOLIR PRO EQ, limiter, recording).
// A stream without CORS would play silent through Web Audio, so it falls back to a direct
// <audio> element (no master EQ) and says so through `mode`.

export type RadioState = 'idle' | 'loading' | 'playing' | 'error'
export type RadioMode = 'master' | 'direct'

export interface RadioStatus {
  state: RadioState
  mode: RadioMode
  url: string
  error?: string
}

/** Where routed audio goes: the console's master input. */
export interface RadioSink {
  ctx: AudioContext
  masterIn: AudioNode
}

export class RadioPlayer {
  private routed: HTMLAudioElement | null = null
  private direct: HTMLAudioElement | null = null
  private source: MediaElementAudioSourceNode | null = null
  private sinkCtx: AudioContext | null = null
  private volume = 0.9
  private token = 0
  status: RadioStatus = { state: 'idle', mode: 'master', url: '' }
  onChange: (s: RadioStatus) => void = () => {}

  private emit(patch: Partial<RadioStatus>) {
    this.status = { ...this.status, ...patch }
    this.onChange(this.status)
  }

  private element(kind: 'routed' | 'direct'): HTMLAudioElement {
    const existing = kind === 'routed' ? this.routed : this.direct
    if (existing) return existing
    const a = new Audio()
    a.preload = 'none'
    if (kind === 'routed') a.crossOrigin = 'anonymous'
    a.addEventListener('playing', () => this.emit({ state: 'playing', error: undefined }))
    a.addEventListener('waiting', () => this.status.state === 'playing' && this.emit({ state: 'loading' }))
    if (kind === 'routed') this.routed = a
    else this.direct = a
    return a
  }

  /** Resolves true once audio actually flows; false on an error or after `timeoutMs` without sound. */
  private tryPlay(a: HTMLAudioElement, url: string, token: number, timeoutMs = 9000): Promise<boolean> {
    return new Promise((resolve) => {
      let done = false
      const finish = (ok: boolean) => {
        if (done) return
        done = true
        clearTimeout(timer)
        a.removeEventListener('playing', onPlaying)
        a.removeEventListener('error', onError)
        resolve(ok && token === this.token)
      }
      const onPlaying = () => finish(true)
      const onError = () => finish(false)
      const timer = setTimeout(() => finish(false), timeoutMs)
      a.addEventListener('playing', onPlaying)
      a.addEventListener('error', onError)
      a.src = url
      a.play().catch(() => finish(false))
    })
  }

  /** Starts a stream. With a sink, tries the master chain first, then direct playback. */
  async play(url: string, sink?: RadioSink | null): Promise<void> {
    const token = ++this.token
    this.stopElements()
    this.emit({ state: 'loading', url, error: undefined })
    if (sink) {
      const a = this.element('routed')
      if (!this.source || this.sinkCtx !== sink.ctx) {
        this.source?.disconnect()
        this.source = sink.ctx.createMediaElementSource(a)
        this.sinkCtx = sink.ctx
        this.source.connect(sink.masterIn)
      }
      a.volume = this.volume
      if (sink.ctx.state !== 'running') await sink.ctx.resume().catch(() => {})
      if (await this.tryPlay(a, url, token)) return this.emit({ mode: 'master' })
      if (token !== this.token) return
      this.release(a)
    }
    const d = this.element('direct')
    d.volume = this.volume
    if (await this.tryPlay(d, url, token, 15000)) return this.emit({ mode: 'direct' })
    if (token !== this.token) return
    this.release(d)
    this.emit({ state: 'error', error: 'stream' })
  }

  setVolume(v: number) {
    this.volume = Math.min(1, Math.max(0, v))
    if (this.routed) this.routed.volume = this.volume
    if (this.direct) this.direct.volume = this.volume
  }

  private release(a: HTMLAudioElement) {
    a.pause()
    a.removeAttribute('src')
    a.load()
  }

  private stopElements() {
    for (const a of [this.routed, this.direct]) if (a && a.src) this.release(a)
  }

  stop() {
    this.token++
    this.stopElements()
    this.emit({ state: 'idle', url: '' })
  }

  dispose() {
    this.stop()
    this.source?.disconnect()
    this.source = null
    this.routed = this.direct = null
  }
}
