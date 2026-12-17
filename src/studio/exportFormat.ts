// Copyright (c) 2026 KOLAB. All rights reserved.
// Export formats of the studio and one entry point that encodes a master into any of them. No React here.
import { encodeFlac } from './flac'
import { encodeMp3, mp3Rate } from './mp3'
import { encodeWav } from './wav'

export type ExportId = 'wav16' | 'wav24' | 'wav32' | 'flac16' | 'flac24' | 'mp3_320' | 'mp3_256' | 'mp3_192'

export interface ExportFormat {
  id: ExportId
  kind: 'wav' | 'flac' | 'mp3'
  /** Short label for buttons: 24 bit, 32 float, 320 kbps. */
  detail: string
  ext: string
  mime: string
  lossy: boolean
}

export const EXPORT_FORMATS: ExportFormat[] = [
  { id: 'wav16', kind: 'wav', detail: '16 bit', ext: 'wav', mime: 'audio/wav', lossy: false },
  { id: 'wav24', kind: 'wav', detail: '24 bit', ext: 'wav', mime: 'audio/wav', lossy: false },
  { id: 'wav32', kind: 'wav', detail: '32 float', ext: 'wav', mime: 'audio/wav', lossy: false },
  { id: 'flac16', kind: 'flac', detail: '16 bit', ext: 'flac', mime: 'audio/flac', lossy: false },
  { id: 'flac24', kind: 'flac', detail: '24 bit', ext: 'flac', mime: 'audio/flac', lossy: false },
  { id: 'mp3_320', kind: 'mp3', detail: '320 kbps', ext: 'mp3', mime: 'audio/mpeg', lossy: true },
  { id: 'mp3_256', kind: 'mp3', detail: '256 kbps', ext: 'mp3', mime: 'audio/mpeg', lossy: true },
  { id: 'mp3_192', kind: 'mp3', detail: '192 kbps', ext: 'mp3', mime: 'audio/mpeg', lossy: true },
]

export const exportFormat = (id: ExportId): ExportFormat => EXPORT_FORMATS.find((f) => f.id === id) ?? EXPORT_FORMATS[1]

export const isExportId = (v: unknown): v is ExportId => EXPORT_FORMATS.some((f) => f.id === v)

/** A lossy codec adds peaks: masters for MP3 should leave at least this much headroom. */
export const LOSSY_CEILING_DB = -1

/** Sample rate the file will actually carry. */
export const exportRate = (id: ExportId, sampleRate: number) => (exportFormat(id).kind === 'mp3' ? mp3Rate(sampleRate) : sampleRate)

/** Encodes a master; returns the file bytes. */
export function encodeMaster(chs: Float32Array[], sampleRate: number, id: ExportId, onProgress?: (p: number) => void): ArrayBuffer {
  switch (id) {
    case 'wav16': return encodeWav(chs, sampleRate, 16)
    case 'wav24': return encodeWav(chs, sampleRate, 24)
    case 'wav32': return encodeWav(chs, sampleRate, 32)
    case 'flac16': return encodeFlac(chs, sampleRate, 16).buffer
    case 'flac24': return encodeFlac(chs, sampleRate, 24).buffer
    case 'mp3_320': return encodeMp3(chs, sampleRate, 320, onProgress).buffer
    case 'mp3_256': return encodeMp3(chs, sampleRate, 256, onProgress).buffer
    case 'mp3_192': return encodeMp3(chs, sampleRate, 192, onProgress).buffer
  }
}
