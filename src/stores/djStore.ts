// Copyright (c) 2026 KOLAB. All rights reserved.
// Мост между UI и аудиодвижком. Позиции и уровни сюда НЕ попадают: UI читает их в rAF напрямую из дек.
import { create } from 'zustand'
import { AudioEngine } from '../audio/engine'
import { Deck } from '../audio/deck'
import type { WaveformData } from '../audio/analysis/waveform'
import type { BeatInfo } from '../audio/analysis/bpm'
import type { KeyInfo } from '../audio/analysis/key'
import AnalyzeWorker from '../audio/analysis/analyze.worker.ts?worker'
import { beatLoop, crossfaderGains, phaseAlignedPosition, syncRate, tempoToRate, type CrossfaderCurve } from '../dj/mixMath'
import { flat, PRESETS, sanitize, type ProEqSettings } from '../audio/proEq'
import type { Lang } from '../i18n'

export type DeckId = 'A' | 'B'

export interface LibraryTrack {
  id: number
  name: string
  file: File
  duration?: number
  bpm?: number
  /** Camelot code, e.g. 8A. */
  key?: string
}

export interface DeckState {
  trackId: number | null
  title: string
  duration: number
  bpm: number
  /** Camelot code (8A) and classic name (Am); empty until analysed or when the track has no clear key. */
  key: string
  keyName: string
  firstBeat: number
  tempo: number // %
  tempoRange: 8 | 16 | 50
  playing: boolean
  analyzing: boolean
  loopBeats: number | null
  hotCues: (number | null)[]
  cuePoint: number
  overview: WaveformData | null
  detail: WaveformData | null
  // микшер
  trim: number
  eq: { high: number; mid: number; low: number }
  filter: number
  fader: number
}

const emptyDeck = (): DeckState => ({
  trackId: null,
  title: '',
  duration: 0,
  bpm: 0,
  key: '',
  keyName: '',
  firstBeat: 0,
  tempo: 0,
  tempoRange: 8,
  playing: false,
  analyzing: false,
  loopBeats: null,
  hotCues: [null, null, null, null],
  cuePoint: 0,
  overview: null,
  detail: null,
  trim: 0,
  eq: { high: 0, mid: 0, low: 0 },
  filter: 0,
  fader: 0.8,
})

interface DjState {
  started: boolean
  error: string | null
  lang: Lang
  decks: Record<DeckId, DeckState>
  crossfader: number
  curve: CrossfaderCurve
  masterVolume: number
  eq: ProEqSettings
  eqPreset: string
  library: LibraryTrack[]
  recording: boolean
  recordStartedAt: number
  lastRecording: { url: string; name: string } | null

  start(): Promise<void>
  setLang(l: Lang): void
  addFiles(files: FileList | File[]): void
  loadTrack(deck: DeckId, trackId: number): Promise<void>
  loadFile(deck: DeckId, file: File): Promise<void>
  togglePlay(deck: DeckId): void
  cue(deck: DeckId): void
  hotCue(deck: DeckId, i: number): void
  clearHotCue(deck: DeckId, i: number): void
  setTempo(deck: DeckId, percent: number): void
  setTempoRange(deck: DeckId, r: 8 | 16 | 50): void
  bend(deck: DeckId, factor: number): void
  sync(deck: DeckId): void
  setLoop(deck: DeckId, beats: number | null): void
  seek(deck: DeckId, pos: number): void
  setTrim(deck: DeckId, db: number): void
  setChannelEq(deck: DeckId, band: 'high' | 'mid' | 'low', v: number): void
  setFilter(deck: DeckId, v: number): void
  setFader(deck: DeckId, v: number): void
  setCrossfader(v: number): void
  setCurve(c: CrossfaderCurve): void
  setMasterVolume(v: number): void
  setEq(s: ProEqSettings, preset?: string): void
  applyPreset(name: string): void
  toggleRecording(): Promise<void>
}

// Аудиообъекты живут вне React-состояния
let engine: AudioEngine | null = null
const decks: Partial<Record<DeckId, Deck>> = {}
let worker: Worker | null = null
let jobId = 0
const pending = new Map<number, (r: { beats: BeatInfo; key: KeyInfo | null; overview: WaveformData; detail: WaveformData }) => void>()
let nextTrackId = 1

export const getEngine = () => engine
export const getDeck = (id: DeckId) => decks[id] ?? null

function analyze(buffer: AudioBuffer) {
  if (!worker) {
    worker = new AnalyzeWorker()
    worker.onmessage = (ev) => {
      const { id, ...rest } = ev.data
      pending.get(id)?.(rest)
      pending.delete(id)
    }
  }
  const id = ++jobId
  // Копии каналов передаются воркеру без копирования (transfer)
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c).slice())
  return new Promise<{ beats: BeatInfo; key: KeyInfo | null; overview: WaveformData; detail: WaveformData }>((resolve) => {
    pending.set(id, resolve)
    worker!.postMessage({ id, channels, sampleRate: buffer.sampleRate }, channels.map((c) => c.buffer))
  })
}

/** BPM, key (Camelot) and length of a file without touching the decks (used for cloud uploads). */
export async function analyzeFile(file: Blob): Promise<{ bpm: number | null; key: string | null; duration: number }> {
  const ctx = new OfflineAudioContext(1, 1, 44100)
  const buffer = await ctx.decodeAudioData(await file.arrayBuffer())
  const r = await analyze(buffer)
  return { bpm: r.beats.bpm > 0 ? Math.round(r.beats.bpm * 100) / 100 : null, key: r.key?.camelot ?? null, duration: buffer.duration }
}

const loadSavedEq = (): ProEqSettings => {
  try {
    const raw = localStorage.getItem('kolab.proEq')
    if (raw) return sanitize({ ...flat(), ...JSON.parse(raw), bypass: false })
  } catch {
    // повреждённые настройки — начинаем с CLUB 128
  }
  return PRESETS[1][1]
}

export const useDj = create<DjState>((set, get) => {
  const patchDeck = (id: DeckId, patch: Partial<DeckState>) =>
    set((s) => ({ decks: { ...s.decks, [id]: { ...s.decks[id], ...patch } } }))

  const applyCrossfader = () => {
    const { crossfader, curve } = get()
    const [a, b] = crossfaderGains(crossfader, curve)
    decks.A?.setCrossfaderGain(a)
    decks.B?.setCrossfaderGain(b)
  }

  const other = (id: DeckId): DeckId => (id === 'A' ? 'B' : 'A')

  return {
    started: false,
    error: null,
    lang: (localStorage.getItem('kolab.lang') as Lang) || 'ru',
    decks: { A: emptyDeck(), B: emptyDeck() },
    crossfader: 0,
    curve: 'smooth',
    masterVolume: 0.9,
    eq: loadSavedEq(),
    eqPreset: localStorage.getItem('kolab.proEqPreset') || 'CLUB 128',
    library: [],
    recording: false,
    recordStartedAt: 0,
    lastRecording: null,

    async start() {
      if (engine) {
        await engine.resume()
        return
      }
      try {
        engine = await AudioEngine.create()
        for (const id of ['A', 'B'] as DeckId[]) {
          const d = new Deck(engine)
          d.onEnded = () => patchDeck(id, { playing: false })
          decks[id] = d
        }
        engine.setEq(get().eq)
        engine.setMasterVolume(get().masterVolume)
        applyCrossfader()
        for (const id of ['A', 'B'] as DeckId[]) decks[id]!.setFader(get().decks[id].fader)
        set({ started: true, error: null })
      } catch (e) {
        set({ error: String(e) })
      }
    },

    setLang(l) {
      localStorage.setItem('kolab.lang', l)
      set({ lang: l })
    },

    addFiles(files) {
      const list = Array.from(files).filter((f) => f.type.startsWith('audio/') || /\.(mp3|wav|flac|ogg|m4a|aac|aiff?|opus|webm)$/i.test(f.name))
      const tracks = list.map((file) => ({ id: nextTrackId++, name: file.name.replace(/\.[^.]+$/, ''), file }))
      set((s) => ({ library: [...s.library, ...tracks] }))
    },

    async loadFile(deck, file) {
      get().addFiles([file])
      const t = get().library[get().library.length - 1]
      if (t) await get().loadTrack(deck, t.id)
    },

    async loadTrack(id, trackId) {
      await get().start()
      const d = decks[id]
      const track = get().library.find((t) => t.id === trackId)
      if (!d || !engine || !track) return
      patchDeck(id, { ...emptyDeck(), trim: get().decks[id].trim, eq: get().decks[id].eq, filter: get().decks[id].filter, fader: get().decks[id].fader, title: track.name, trackId, analyzing: true })
      try {
        const buffer = await engine.decode(track.file)
        d.load(buffer)
        d.setRate(1)
        patchDeck(id, { duration: buffer.duration })
        const r = await analyze(buffer)
        patchDeck(id, { bpm: r.beats.bpm, key: r.key?.camelot ?? '', keyName: r.key?.name ?? '', firstBeat: r.beats.firstBeat, overview: r.overview, detail: r.detail, analyzing: false })
        set((s) => ({ library: s.library.map((t) => (t.id === trackId ? { ...t, duration: buffer.duration, bpm: r.beats.bpm, key: r.key?.camelot } : t)) }))
      } catch (e) {
        patchDeck(id, { analyzing: false, title: `${track.name} — ошибка: ${String(e)}` })
      }
    },

    togglePlay(id) {
      const d = decks[id]
      if (!d) return
      void engine?.resume()
      d.toggle()
      patchDeck(id, { playing: d.playing })
    },

    cue(id) {
      const d = decks[id]
      if (!d) return
      d.cue()
      patchDeck(id, { playing: d.playing, cuePoint: d.cuePoint })
    },

    hotCue(id, i) {
      const d = decks[id]
      if (!d?.buffer) return
      d.hotCue(i)
      patchDeck(id, { hotCues: [...d.hotCues] })
    },

    clearHotCue(id, i) {
      const d = decks[id]
      if (!d) return
      d.clearHotCue(i)
      patchDeck(id, { hotCues: [...d.hotCues] })
    },

    setTempo(id, percent) {
      const range = get().decks[id].tempoRange
      const p = Math.max(-range, Math.min(range, percent))
      decks[id]?.setRate(tempoToRate(p))
      patchDeck(id, { tempo: p })
    },

    setTempoRange(id, r) {
      patchDeck(id, { tempoRange: r })
      get().setTempo(id, get().decks[id].tempo)
    },

    bend(id, factor) {
      decks[id]?.bend(factor)
    },

    sync(id) {
      const me = decks[id]
      const master = decks[other(id)]
      const ms = get().decks[other(id)]
      const ss = get().decks[id]
      if (!me || !master || !(ms.bpm > 0) || !(ss.bpm > 0)) return
      const rate = syncRate(ms.bpm, master.rate, ss.bpm)
      const percent = (rate - 1) * 100
      const range = Math.abs(percent) > 16 ? 50 : Math.abs(percent) > 8 ? 16 : ss.tempoRange
      patchDeck(id, { tempoRange: range as 8 | 16 | 50, tempo: percent })
      me.setRate(rate)
      // Фазу выравниваем, только если обе деки играют
      if (me.playing && master.playing) {
        me.seek(
          phaseAlignedPosition(
            { pos: master.position, bpm: ms.bpm, firstBeat: ms.firstBeat },
            { pos: me.position, bpm: ss.bpm, firstBeat: ss.firstBeat },
          ),
        )
      }
    },

    setLoop(id, beats) {
      const d = decks[id]
      const s = get().decks[id]
      if (!d?.buffer) return
      if (beats === null || s.loopBeats === beats) {
        d.setLoop(null)
        patchDeck(id, { loopBeats: null })
        return
      }
      const l = beatLoop(d.position, s.bpm, s.firstBeat, beats)
      d.setLoop({ start: l.start, end: Math.min(l.end, d.duration) })
      patchDeck(id, { loopBeats: beats })
    },

    seek(id, pos) {
      decks[id]?.seek(pos)
    },

    setTrim(id, db) {
      decks[id]?.setTrim(db)
      patchDeck(id, { trim: db })
    },

    setChannelEq(id, band, v) {
      decks[id]?.setEq(band, v)
      patchDeck(id, { eq: { ...get().decks[id].eq, [band]: v } })
    },

    setFilter(id, v) {
      decks[id]?.setFilter(v)
      patchDeck(id, { filter: v })
    },

    setFader(id, v) {
      decks[id]?.setFader(v)
      patchDeck(id, { fader: v })
    },

    setCrossfader(v) {
      set({ crossfader: v })
      applyCrossfader()
    },

    setCurve(c) {
      set({ curve: c })
      applyCrossfader()
    },

    setMasterVolume(v) {
      engine?.setMasterVolume(v)
      set({ masterVolume: v })
    },

    setEq(s, preset = 'CUSTOM') {
      const clean = sanitize(s)
      engine?.setEq(clean)
      set({ eq: clean, eqPreset: preset })
      const { bypass: _bypass, ...persist } = clean
      void _bypass
      localStorage.setItem('kolab.proEq', JSON.stringify(persist))
      localStorage.setItem('kolab.proEqPreset', preset)
    },

    applyPreset(name) {
      const p = PRESETS.find(([n]) => n === name)
      if (!p) return
      const cur = get().eq
      get().setEq({ ...structuredClone(p[1]), limiter: cur.limiter, ceilingDb: cur.ceilingDb, releaseMs: cur.releaseMs, bypass: cur.bypass }, name)
    },

    async toggleRecording() {
      if (!engine) return
      if (engine.isRecording) {
        const blob = await engine.stopRecording()
        set({ recording: false })
        if (blob) {
          const prev = get().lastRecording
          if (prev) URL.revokeObjectURL(prev.url)
          const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm'
          const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
          set({ lastRecording: { url: URL.createObjectURL(blob), name: `KOLAB-mix-${stamp}.${ext}` } })
        }
      } else {
        engine.startRecording()
        set({ recording: true, recordStartedAt: Date.now() })
      }
    },
  }
})
