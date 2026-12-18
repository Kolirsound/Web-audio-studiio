// Copyright (c) 2026 KOLAB. All rights reserved.
// KOLAB Studio state: the loaded track, mastering settings, the render in a worker, and A/B preview.
import { create } from 'zustand'
import StudioWorker from '../studio/studio.worker.ts?worker'
import { clonePreset, type MasterSettings, type PresetId } from '../studio/master'
import type { LoudnessReport } from '../studio/loudness'
import { exportFormat, isExportId, type ExportId } from '../studio/exportFormat'
import { decodeRate, sniffSampleRate } from '../studio/sniff'
import { computeWaveform, type WaveformData } from '../audio/analysis/waveform'
import { mixToMono } from '../audio/analysis/bpm'
import type { KeyInfo } from '../audio/analysis/key'

export const MAX_STUDIO_SECONDS = 20 * 60

function savedFormat(): ExportId {
  try {
    const v = localStorage.getItem('kolab.studio.format')
    if (isExportId(v)) return v
  } catch {
    // no storage
  }
  return 'wav24'
}

export interface StudioReport {
  before: LoudnessReport
  after: LoudnessReport
  gainDb: number
  compGrDb: number
  /** Low / mid / high gain reduction of the multiband, dB; missing in reports from older versions. */
  mbGrDb?: [number, number, number]
  limiterGrDb: number
  passes: number
  reached: boolean
}

type Side = 'orig' | 'master'

export interface TrackAnalysis {
  /** 0 when the track has no steady beat. */
  bpm: number
  bpmConfidence: number
  /** null when the track has no clear key (drums only, speech, noise). */
  key: KeyInfo | null
}

interface StudioState {
  fileName: string
  sampleRate: number
  duration: number
  origWave: WaveformData | null
  /** Tempo and key of the loaded track; null while analysing. */
  analysis: TrackAnalysis | null
  analyzing: boolean
  masterWave: WaveformData | null
  preset: PresetId
  settings: MasterSettings
  format: ExportId
  busy: boolean
  progress: number
  report: StudioReport | null
  /** Object URL of the encoded master file (WAV, FLAC or MP3). */
  fileUrl: string | null
  /** Size of that file, bytes. */
  fileSize: number
  /** Format the file at fileUrl is in (may lag behind `format` while re-encoding). */
  fileFormat: ExportId | null
  /** Re-encoding in another format, without mastering again. */
  encoding: boolean
  /** True peak of the MP3 as a player decodes it, dBTP; null for lossless or while measuring. */
  lossyPeakDb: number | null
  error: string | null
  playing: boolean
  side: Side
  load(file: File): Promise<void>
  setPreset(id: PresetId): void
  update(patch: Partial<MasterSettings>): void
  setFormat(f: ExportId): void
  render(): Promise<void>
  play(): Promise<void>
  stop(): void
  setSide(side: Side): void
  masterFile(): File | null
  dispose(): void
}

let orig: Float32Array[] | null = null
let mastered: Float32Array[] | null = null
let fileBlob: Blob | null = null
let encodeId = 0
let worker: Worker | null = null
let analyzer: Worker | null = null
let jobId = 0
let analyzeId = 0

// Preview: one AudioContext, created on the first Play (a user gesture).
let ctx: AudioContext | null = null
let source: AudioBufferSourceNode | null = null
let buffers: Partial<Record<Side, AudioBuffer>> = {}
let startedAt = 0
let offset = 0

function toBuffer(chs: Float32Array[], rate: number): AudioBuffer {
  const b = ctx!.createBuffer(chs.length, chs[0].length, rate)
  chs.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i))
  return b
}

export const useStudio = create<StudioState>((set, get) => {
  const stopSource = () => {
    if (source) {
      source.onended = null
      try {
        source.stop()
      } catch {
        // already stopped
      }
      source.disconnect()
      source = null
    }
  }
  const position = () => (ctx && source ? offset + (ctx.currentTime - startedAt) : offset)
  const startAt = (side: Side, at: number) => {
    stopSource()
    const buf = buffers[side]
    if (!ctx || !buf) return
    const from = Math.max(0, Math.min(at, buf.duration - 0.01))
    source = ctx.createBufferSource()
    source.buffer = buf
    source.connect(ctx.destination)
    source.onended = () => {
      stopSource()
      offset = 0
      set({ playing: false })
    }
    source.start(0, from)
    startedAt = ctx.currentTime
    offset = from
    set({ playing: true, side })
  }
  /** Takes a freshly encoded file; for MP3, reads it back to measure the peaks the codec added. */
  const setFile = (bytes: ArrayBuffer, format: ExportId) => {
    const fmt = exportFormat(format)
    const old = get().fileUrl
    if (old) URL.revokeObjectURL(old)
    fileBlob = new Blob([bytes], { type: fmt.mime })
    set({ fileUrl: URL.createObjectURL(fileBlob), fileSize: bytes.byteLength, fileFormat: format, encoding: false, lossyPeakDb: null })
    if (fmt.lossy) void measureLossyPeak(fileBlob, ++encodeId)
  }
  const measureLossyPeak = async (blob: Blob, id: number) => {
    try {
      const dec = new OfflineAudioContext(2, 1, get().sampleRate || 44100)
      const audio = await dec.decodeAudioData(await blob.arrayBuffer())
      const chs = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i).slice())
      if (id !== encodeId || !worker) return
      const peakId = ++jobId
      const peak = await new Promise<number>((resolve) => {
        const w = worker!
        const prev = w.onmessage
        w.onmessage = (ev) => {
          if (ev.data.id !== peakId) return prev?.call(w, ev)
          w.onmessage = prev
          resolve(ev.data.peakDb)
        }
        w.postMessage({ kind: 'peak', id: peakId, channels: chs }, chs.map((c) => c.buffer))
      })
      if (id === encodeId) set({ lossyPeakDb: peak })
    } catch {
      // the browser cannot decode it back: no measurement, the file is still fine
    }
  }
  const encodeAs = (format: ExportId) => {
    if (!mastered || !worker) return Promise.resolve()
    const id = ++jobId
    const mine = ++encodeId
    set({ encoding: true, progress: 0, lossyPeakDb: null })
    return new Promise<void>((resolve) => {
      worker!.onmessage = (ev) => {
        const m = ev.data
        if (m.id !== id) return
        if (typeof m.progress === 'number') return set({ progress: m.progress })
        if (mine !== encodeId) return resolve()
        if (m.error) set({ encoding: false, error: m.error })
        else setFile(m.file, format)
        resolve()
      }
      const copies = mastered!.map((c) => c.slice())
      worker!.postMessage({ kind: 'encode', id, channels: copies, sampleRate: get().sampleRate, format }, copies.map((c) => c.buffer))
    })
  }

  // Analysis runs in its own worker, so it never waits for (or delays) a render.
  const analyzeTrack = (chs: Float32Array[], sampleRate: number) => {
    const id = ++analyzeId
    if (!analyzer) analyzer = new StudioWorker()
    set({ analyzing: true, analysis: null })
    analyzer.onmessage = (ev) => {
      const m = ev.data
      if (m.id !== id) return
      set({ analyzing: false, analysis: m.analysis ?? null })
    }
    const copies = chs.map((c) => c.slice())
    analyzer.postMessage({ kind: 'analyze', id, channels: copies, sampleRate }, copies.map((c) => c.buffer))
  }
  const clearResult = () => {
    mastered = null
    fileBlob = null
    encodeId++
    delete buffers.master
    const url = get().fileUrl
    if (url) URL.revokeObjectURL(url)
    set({ report: null, fileUrl: null, fileSize: 0, fileFormat: null, encoding: false, lossyPeakDb: null, masterWave: null, side: 'orig' })
  }

  return {
    fileName: '',
    sampleRate: 0,
    duration: 0,
    origWave: null,
    analysis: null,
    analyzing: false,
    masterWave: null,
    preset: 'streaming',
    settings: clonePreset('streaming'),
    format: savedFormat(),
    busy: false,
    progress: 0,
    report: null,
    fileUrl: null,
    fileSize: 0,
    fileFormat: null,
    encoding: false,
    lossyPeakDb: null,
    error: null,
    playing: false,
    side: 'orig',

    async load(file) {
      get().stop()
      clearResult()
      set({ busy: true, error: null, fileName: file.name, origWave: null, analysis: null, analyzing: false })
      try {
        const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer())
        const rate = decodeRate(sniffSampleRate(head))
        const dec = new OfflineAudioContext(2, 1, rate)
        const audio = await dec.decodeAudioData(await file.arrayBuffer())
        if (audio.duration > MAX_STUDIO_SECONDS) throw new Error('too-long')
        orig = Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, i) => audio.getChannelData(i).slice())
        buffers = {}
        set({ sampleRate: audio.sampleRate, duration: audio.duration, origWave: computeWaveform(mixToMono(orig), audio.sampleRate, 1200) })
        analyzeTrack(orig, audio.sampleRate)
      } catch (e) {
        orig = null
        set({ error: e instanceof Error && e.message === 'too-long' ? 'too-long' : 'decode', fileName: '' })
      } finally {
        set({ busy: false })
      }
    },

    setPreset(id) {
      set({ preset: id, settings: clonePreset(id) })
    },

    update(patch) {
      set((s) => ({ settings: { ...s.settings, ...patch } }))
    },

    setFormat(format) {
      if (format === get().format) return
      try {
        localStorage.setItem('kolab.studio.format', format)
      } catch {
        // private mode: the choice just isn't remembered
      }
      set({ format })
      // A finished master is re-encoded in the new format; no need to master again.
      if (mastered && !get().busy) void encodeAs(format)
    },

    render() {
      if (!orig) return Promise.resolve()
      get().stop()
      clearResult()
      const id = ++jobId
      if (!worker) worker = new StudioWorker()
      set({ busy: true, progress: 0, error: null })
      const { settings, format, sampleRate } = get()
      return new Promise<void>((resolve) => {
        worker!.onmessage = (ev) => {
          const m = ev.data
          if (m.id !== id) return
          if (typeof m.progress === 'number') return set({ progress: m.progress })
          if (m.error) {
            set({ busy: false, error: m.error })
            return resolve()
          }
          mastered = m.channels
          set({ busy: false, progress: 1, report: m.report, masterWave: m.wave, side: 'master' })
          setFile(m.file, format)
          resolve()
        }
        // Copies go to the worker; the original stays here for A/B.
        const copies = orig!.map((c) => c.slice())
        worker!.postMessage({ id, channels: copies, sampleRate, settings, format }, copies.map((c) => c.buffer))
      })
    },

    async play() {
      if (!orig) return
      if (!ctx) ctx = new AudioContext({ sampleRate: get().sampleRate || undefined })
      if (ctx.state === 'suspended') await ctx.resume()
      if (!buffers.orig) buffers.orig = toBuffer(orig, get().sampleRate)
      if (mastered && !buffers.master) buffers.master = toBuffer(mastered, get().sampleRate)
      const side = get().side === 'master' && buffers.master ? 'master' : 'orig'
      startAt(side, offset)
    },

    stop() {
      if (source) offset = position()
      stopSource()
      set({ playing: false })
    },

    setSide(side) {
      if (side === 'master' && !mastered) return
      if (get().playing) {
        if (side === 'master' && !buffers.master && mastered) buffers.master = toBuffer(mastered, get().sampleRate)
        startAt(side, position())
      } else set({ side })
    },

    masterFile() {
      const f = get().fileFormat
      if (!fileBlob || !f) return null
      const base = get().fileName.replace(/\.[^.]+$/, '') || 'track'
      const fmt = exportFormat(f)
      return new File([fileBlob], `${base} (KOLAB master).${fmt.ext}`, { type: fmt.mime })
    },

    dispose() {
      stopSource()
      offset = 0
      void ctx?.close().catch(() => {})
      ctx = null
      buffers = {}
      if (analyzer && get().analyzing) {
        analyzer.terminate()
        analyzer = null
        set({ analyzing: false })
      }
      if (worker && get().busy) {
        // An unfinished render dies with the worker.
        worker.terminate()
        worker = null
        set({ busy: false, progress: 0 })
      }
      set({ playing: false })
    },
  }
})
