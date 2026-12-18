// Copyright (c) 2026 KOLAB. All rights reserved.
// Decodes an audio file at its own sample rate (browsers otherwise resample to 44.1/48 kHz). No React here.
import { decodeRate, sniffSampleRate } from './sniff'

export const MAX_STUDIO_SECONDS = 20 * 60

export interface DecodedAudio {
  /** Up to two planar channels. */
  channels: Float32Array[]
  sampleRate: number
  duration: number
}

/** Throws Error('too-long') past 20 minutes; any other error means the browser can't decode it. */
export async function decodeAudioFile(file: Blob): Promise<DecodedAudio> {
  const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer())
  const rate = decodeRate(sniffSampleRate(head))
  const dec = new OfflineAudioContext(2, 1, rate)
  const audio = await dec.decodeAudioData(await file.arrayBuffer())
  if (audio.duration > MAX_STUDIO_SECONDS) throw new Error('too-long')
  const channels = Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, i) => audio.getChannelData(i).slice())
  return { channels, sampleRate: audio.sampleRate, duration: audio.duration }
}

/** "Track.wav" → "Track (KOLAB master).flac" */
export const masterName = (fileName: string, ext: string) => `${fileName.replace(/\.[^.]+$/, '') || 'track'} (KOLAB master).${ext}`
