// Copyright (c) 2026 KOLAB. All rights reserved.
// Mastering runs here, off the main thread, so the page stays smooth during long renders.
import { master, type MasterSettings } from './master'
import { encodeMaster, type ExportId } from './exportFormat'
import { db, truePeak } from './loudness'
import { computeWaveform } from '../audio/analysis/waveform'
import { detectBeats, mixToMono } from '../audio/analysis/bpm'
import { detectKey } from '../audio/analysis/key'

export interface StudioRequest {
  kind?: 'master'
  id: number
  channels: Float32Array[]
  sampleRate: number
  settings: MasterSettings
  format: ExportId
}

/** Re-encode an existing master in another format, without mastering again. */
export interface EncodeRequest {
  kind: 'encode'
  id: number
  channels: Float32Array[]
  sampleRate: number
  format: ExportId
}

/** True peak of decoded audio (an MP3 read back), in dBTP. */
export interface PeakRequest {
  kind: 'peak'
  id: number
  channels: Float32Array[]
}

/** Tempo and key of the loaded track, computed while the user sets up the master. */
export interface AnalyzeRequest {
  kind: 'analyze'
  id: number
  channels: Float32Array[]
  sampleRate: number
}

const post = (msg: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer)

self.onmessage = (ev: MessageEvent<StudioRequest | AnalyzeRequest | EncodeRequest | PeakRequest>) => {
  if (ev.data.kind === 'encode') {
    const { id, channels, sampleRate, format } = ev.data
    try {
      const file = encodeMaster(channels, sampleRate, format, (p) => post({ id, progress: p }))
      post({ id, done: true, file }, [file])
    } catch (e) {
      post({ id, error: e instanceof Error ? e.message : String(e) })
    }
    return
  }
  if (ev.data.kind === 'peak') {
    const { id, channels } = ev.data
    post({ id, done: true, peakDb: db(Math.max(...channels.map(truePeak))) })
    return
  }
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
  const { id, channels, sampleRate, settings, format } = ev.data
  try {
    // Mastering is ~90% of the work; encoding (slow for MP3) takes the rest of the bar.
    const res = master(channels, sampleRate, settings, (p) => post({ id, progress: p * 0.9 }))
    const file = encodeMaster(res.channels, sampleRate, format, (p) => post({ id, progress: 0.9 + p * 0.1 }))
    const wave = computeWaveform(mixToMono(res.channels), sampleRate, 1200)
    const { channels: out, ...report } = res
    post({ id, done: true, report, channels: out, file, wave }, [file, ...out.map((c) => c.buffer), wave.peak.buffer, wave.low.buffer])
  } catch (e) {
    post({ id, error: e instanceof Error ? e.message : String(e) })
  }
}
