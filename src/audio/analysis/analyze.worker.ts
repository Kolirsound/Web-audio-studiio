// Copyright (c) 2026 KOLAB. All rights reserved.
// Анализ трека вне главного потока: темп, первая доля, волна.
import { detectBeats, mixToMono } from './bpm'
import { computeWaveform } from './waveform'

export interface AnalyzeRequest {
  id: number
  channels: Float32Array[]
  sampleRate: number
}

self.onmessage = (ev: MessageEvent<AnalyzeRequest>) => {
  const { id, channels, sampleRate } = ev.data
  const mono = mixToMono(channels)
  const beats = detectBeats(mono, sampleRate)
  const overview = computeWaveform(mono, sampleRate, 1200)
  const detail = computeWaveform(mono, sampleRate, Math.min(40000, Math.ceil((mono.length / sampleRate) * 150)))
  ;(self as unknown as Worker).postMessage({ id, beats, overview, detail })
}
