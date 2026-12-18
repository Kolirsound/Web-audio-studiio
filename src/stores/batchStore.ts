// Copyright (c) 2026 KOLAB. All rights reserved.
// Batch mastering in the browser: a queue of local files and cabinet tracks mastered one after another
// with the studio's current settings and format, in a worker of its own. Results download as one ZIP.
import { create } from 'zustand'
import StudioWorker from '../studio/studio.worker.ts?worker'
import { decodeAudioFile, masterName } from '../studio/decode'
import { exportFormat, type ExportId } from '../studio/exportFormat'
import type { MasterSettings } from '../studio/master'
import { zip } from '../studio/zip'
import type { StudioReport } from './studioStore'

export type BatchStatus = 'queued' | 'decoding' | 'mastering' | 'done' | 'error'

export interface BatchItem {
  id: number
  name: string
  status: BatchStatus
  progress: number
  error?: string
  /** Set when done. */
  result?: { fileName: string; url: string; size: number; lufs: number; truePeakDb: number; reached: boolean }
}

/** Where an item's audio comes from: a file picked here, or a cloud track fetched when its turn comes. */
type Source = { file: File } | { cloud: { path: string; title: string } }

interface BatchState {
  items: BatchItem[]
  running: boolean
  /** Index of the item in work, -1 when idle. */
  current: number
  /** Settings and format the running batch uses (frozen at start). */
  formatInUse: ExportId | null
  addFiles(files: FileList | File[]): void
  addCloud(tracks: { path: string; title: string }[]): void
  remove(id: number): void
  clear(): void
  start(settings: MasterSettings, format: ExportId): Promise<void>
  stop(): void
  /** Finished masters as Files (for saving to the cabinet). */
  doneFiles(): File[]
  dispose(): void
}

let nextId = 1
const sources = new Map<number, Source>()
const blobs = new Map<number, Blob>()
let worker: Worker | null = null
let stopRequested = false
let jobId = 0

const isAudio = (f: File) => f.type.startsWith('audio/') || /\.(mp3|wav|flac|ogg|m4a|aac|aiff?|opus|webm)$/i.test(f.name)

function masterInWorker(channels: Float32Array[], sampleRate: number, settings: MasterSettings, format: ExportId, onProgress: (p: number) => void) {
  if (!worker) worker = new StudioWorker()
  const id = ++jobId
  return new Promise<{ file: ArrayBuffer; report: StudioReport }>((resolve, reject) => {
    worker!.onmessage = (ev) => {
      const m = ev.data
      if (m.id !== id) return
      if (typeof m.progress === 'number') return onProgress(m.progress)
      if (m.error) return reject(new Error(m.error))
      resolve({ file: m.file, report: m.report })
    }
    worker!.postMessage({ id, channels, sampleRate, settings, format }, channels.map((c) => c.buffer))
  })
}

export const useBatch = create<BatchState>((set, get) => {
  const patch = (id: number, p: Partial<BatchItem>) => set((s) => ({ items: s.items.map((x) => (x.id === id ? { ...x, ...p } : x)) }))
  const add = (name: string, src: Source) => {
    const id = nextId++
    sources.set(id, src)
    return { id, name, status: 'queued' as const, progress: 0 }
  }
  const drop = (id: number) => {
    sources.delete(id)
    blobs.delete(id)
    const url = get().items.find((x) => x.id === id)?.result?.url
    if (url) URL.revokeObjectURL(url)
  }

  return {
    items: [],
    running: false,
    current: -1,
    formatInUse: null,

    addFiles(files) {
      const list = Array.from(files).filter(isAudio)
      set((s) => ({ items: [...s.items, ...list.map((f) => add(f.name, { file: f }))] }))
    },

    addCloud(tracks) {
      set((s) => ({ items: [...s.items, ...tracks.map((t) => add(`${t.title}.${t.path.split('.').pop() ?? 'mp3'}`, { cloud: t }))] }))
    },

    remove(id) {
      if (get().running && get().items[get().current]?.id === id) return
      drop(id)
      set((s) => ({ items: s.items.filter((x) => x.id !== id) }))
    },

    clear() {
      if (get().running) return
      for (const x of get().items) drop(x.id)
      set({ items: [] })
    },

    async start(settings, format) {
      if (get().running) return
      stopRequested = false
      set({ running: true, formatInUse: format })
      const fmt = exportFormat(format)
      for (;;) {
        const idx = get().items.findIndex((x) => x.status === 'queued')
        if (idx < 0 || stopRequested) break
        const item = get().items[idx]
        const src = sources.get(item.id)
        set({ current: idx })
        patch(item.id, { status: 'decoding', progress: 0, error: undefined })
        try {
          let file: File
          if (src && 'file' in src) file = src.file
          else if (src) {
            const { fetchCloudTrack } = await import('./cabinetStore')
            file = await fetchCloudTrack(src.cloud.path, src.cloud.title)
          } else throw new Error('missing')
          const audio = await decodeAudioFile(file)
          if (stopRequested) throw new Error('stopped')
          patch(item.id, { status: 'mastering' })
          const res = await masterInWorker(audio.channels, audio.sampleRate, settings, format, (p) => patch(item.id, { progress: p }))
          const blob = new Blob([res.file], { type: fmt.mime })
          blobs.set(item.id, blob)
          patch(item.id, {
            status: 'done',
            progress: 1,
            result: { fileName: masterName(item.name, fmt.ext), url: URL.createObjectURL(blob), size: blob.size, lufs: res.report.after.lufs, truePeakDb: res.report.after.truePeakDb, reached: res.report.reached },
          })
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e)
          if (stopRequested && msg === 'stopped') {
            patch(item.id, { status: 'queued', progress: 0 })
            break
          }
          patch(item.id, { status: 'error', error: msg === 'too-long' || msg === 'stopped' ? msg : msg.includes('decode') || e instanceof DOMException ? 'decode' : msg })
        }
      }
      set({ running: false, current: -1 })
    },

    stop() {
      if (!get().running) return
      stopRequested = true
      // The track in work is abandoned with its worker; it goes back to the queue.
      if (worker) {
        const w = worker
        worker = null
        const handler = w.onmessage
        w.terminate()
        handler?.call(w, new MessageEvent('message', { data: { id: jobId, error: 'stopped' } }))
      }
    },

    doneFiles() {
      const fmt = get().formatInUse ? exportFormat(get().formatInUse!) : null
      return get()
        .items.filter((x) => x.status === 'done' && blobs.has(x.id) && x.result)
        .map((x) => new File([blobs.get(x.id)!], x.result!.fileName, { type: fmt?.mime ?? blobs.get(x.id)!.type }))
    },

    dispose() {
      get().stop()
    },
  }
})

/** Reads every finished master and packs them into one ZIP (async: blobs are read first). */
export async function zipBatch(): Promise<Blob | null> {
  const files = useBatch.getState().doneFiles()
  if (!files.length) return null
  const entries = await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })))
  return new Blob([zip(entries)], { type: 'application/zip' })
}
