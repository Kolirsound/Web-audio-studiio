// Copyright (c) 2026 KOLAB. All rights reserved.
// Mastering runs here, off the main thread, so the page stays smooth during long renders.
import { master, type MasterSettings } from './master'
import { encodeWav, type WavFormat } from './wav'
import { computeWaveform } from '../audio/analysis/waveform'
import { detectBeats, mixToMono } from '../audio/analysis/bpm'
import { detectKey } from '../audio/analysis/key'

export interface StudioRequest {
  kind?: 'master'
  id: number
  channels: Float32Array[]
  sampleRate: number
  settings: MasterSettings
  bits: WavFormat
}

/** Tempo and key of the loaded track, computed while the user sets up the master. */
export interface AnalyzeRequest {
  kind: 'analyze'
  id: number
  channels: Float32Array[]
  sampleRate: number
}

const post = (msg: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer)

self.onmessage = (ev: MessageEvent<StudioRequest | AnalyzeRequest>) => {
  if (ev.data.kind === 'analyze') {
    const { id, channels, sampleRate } = ev.data
    try {
      const mono = mixToMono(channels)
      const beats = detectBeats(mono, sampleRate)
      post({ id, analysis: { bpm: beats.bpm, bpmConfidence: beats.confidence, key: detectKey(mono, sampleRate) } })
    } catch (e) {
      post({ id, error: e instanceof Error ? e.message : String(e) })
    }
    return
  }
  const { id, channels, sampleRate, settings, bits } = ev.data
  try {
    const res = master(channels, sampleRate, settings, (p) => post({ id, progress: p }))
    const wav = encodeWav(res.channels, sampleRate, bits)
    const wave = computeWaveform(mixToMono(res.channels), sampleRate, 1200)
    const { channels: out, ...report } = res
    post({ id, done: true, report, channels: out, wav, wave }, [wav, ...out.map((c) => c.buffer), wave.peak.buffer, wave.low.buffer])
  } catch (e) {
    post({ id, error: e instanceof Error ? e.message : String(e) })
  }
}
