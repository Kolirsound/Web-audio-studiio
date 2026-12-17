// Copyright (c) 2026 KOLAB. All rights reserved.
// MP3 export (CBR, LAME via @breezystack/lamejs, LGPL-3.0, loaded only in the studio worker).
// LAME takes up to 48 kHz, so hi-res masters are resampled first. No React here.
import { Mp3Encoder } from '@breezystack/lamejs'
import { quantize } from './flac'

export type Mp3Kbps = 320 | 256 | 192 | 128

/** Highest rate an MP3 can carry. */
export const MP3_MAX_RATE = 48000

/** Rate the MP3 will be written at: the master's own rate, or 48/44.1 kHz for hi-res masters. */
export function mp3Rate(sampleRate: number): number {
  if (sampleRate <= MP3_MAX_RATE) return sampleRate
  return sampleRate % 44100 === 0 ? 44100 : 48000
}

/** Windowed-sinc (Blackman) resampler with a low-pass just under the new Nyquist. */
export function resample(x: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return x
  const ratio = to / from
  const n = Math.floor(x.length * ratio)
  const out = new Float32Array(n)
  const cutoff = Math.min(1, ratio) * 0.95
  const half = 32 // taps each side, at the lower of the two rates
  const width = half / Math.min(1, ratio)
  for (let i = 0; i < n; i++) {
    const center = i / ratio
    const lo = Math.max(0, Math.ceil(center - width))
    const hi = Math.min(x.length - 1, Math.floor(center + width))
    let acc = 0
    let norm = 0
    for (let j = lo; j <= hi; j++) {
      const d = j - center
      const t = d * cutoff
      const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t)
      const w = 0.42 + 0.5 * Math.cos((Math.PI * d) / width) + 0.08 * Math.cos((2 * Math.PI * d) / width)
      const k = sinc * w
      acc += x[j] * k
      norm += k
    }
    out[i] = norm !== 0 ? acc / norm : 0
  }
  return out
}

/** Float channels (1 or 2) to a CBR MP3 file. */
export function encodeMp3(
  chs: Float32Array[],
  sampleRate: number,
  kbps: Mp3Kbps,
  onProgress?: (p: number) => void,
  rand: () => number = Math.random,
): Uint8Array<ArrayBuffer> {
  const rate = mp3Rate(sampleRate)
  const src = rate === sampleRate ? chs : chs.map((c) => resample(c, sampleRate, rate))
  const pcm = quantize(src, 16, rand).map((c) => Int16Array.from(c))
  const stereo = pcm.length > 1
  const enc = new Mp3Encoder(stereo ? 2 : 1, rate, kbps)
  const parts: Uint8Array[] = []
  const STEP = 1152 * 64
  const n = pcm[0].length
  for (let i = 0; i < n; i += STEP) {
    const l = pcm[0].subarray(i, i + STEP)
    const out = stereo ? enc.encodeBuffer(l, pcm[1].subarray(i, i + STEP)) : enc.encodeBuffer(l)
    if (out.length) parts.push(out.slice())
    onProgress?.(Math.min(1, (i + STEP) / n))
  }
  const tail = enc.flush()
  if (tail.length) parts.push(tail.slice())
  const total = parts.reduce((a, p) => a + p.length, 0)
  const file = new Uint8Array(total)
  let o = 0
  for (const p of parts) {
    file.set(p, o)
    o += p.length
  }
  return file
}
