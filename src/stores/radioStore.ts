// Copyright (c) 2026 KOLAB. All rights reserved.
import { create } from 'zustand'
import { supabase } from '../backend/supabase'
import { RadioApi, type PublicSet } from '../radio/api'
import { searchStations, type Station } from '../radio/catalog'
import { RadioPlayer, type RadioStatus } from '../radio/player'
import type { Show } from '../radio/schedule'
import { getEngine, useDj } from './djStore'
import { useCabinet } from './cabinetStore'

const api = supabase ? new RadioApi(supabase) : null
const player = new RadioPlayer()

export interface NowPlaying {
  kind: 'station' | 'set' | 'show'
  id: string
  title: string
  subtitle: string
}

interface RadioState {
  stations: Station[]
  genre: string
  query: string
  searching: boolean
  searchError: string | null
  shows: Show[]
  sets: PublicSet[]
  kolabError: string | null
  status: RadioStatus
  nowPlaying: NowPlaying | null
  volume: number
  search(p: { genre?: string; query?: string }): Promise<void>
  loadKolab(): Promise<void>
  playStation(s: Station): Promise<void>
  playSet(s: PublicSet): Promise<void>
  playShow(s: Show): Promise<void>
  stop(): void
  setVolume(v: number): void
  addShow(s: { title: string; description: string; start: Date; durationMin: number; streamUrl: string }): Promise<boolean>
  setShowStatus(id: string, status: Show['status']): Promise<void>
  deleteShow(id: string): Promise<void>
}

let searchAbort: AbortController | null = null
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e))

export const useRadio = create<RadioState>((set, get) => {
  player.onChange = (status) => set({ status })

  /** Starts the console engine from the click so streams with CORS go through the master chain. */
  const sink = async () => {
    await useDj.getState().start()
    const e = getEngine()
    return e ? { ctx: e.ctx, masterIn: e.masterIn } : null
  }

  return {
    stations: [],
    genre: 'house',
    query: '',
    searching: false,
    searchError: null,
    shows: [],
    sets: [],
    kolabError: null,
    status: player.status,
    nowPlaying: null,
    volume: 0.9,

    async search({ genre, query }) {
      searchAbort?.abort()
      const ctrl = (searchAbort = new AbortController())
      const g = genre ?? get().genre
      const q = query ?? get().query
      set({ genre: g, query: q, searching: true, searchError: null })
      try {
        const stations = await searchStations(q.trim() ? { name: q } : { tag: g }, fetch, ctrl.signal)
        if (ctrl.signal.aborted) return
        set({ stations, searching: false })
      } catch (e) {
        if (ctrl.signal.aborted) return
        set({ searching: false, searchError: msg(e) })
      }
    },

    async loadKolab() {
      if (!api) return
      try {
        const from = new Date(Date.now() - 12 * 3600_000).toISOString()
        const [shows, sets] = await Promise.all([api.shows(from), api.publicSets()])
        set({ shows, sets, kolabError: null })
      } catch (e) {
        set({ kolabError: msg(e) })
      }
    },

    async playStation(s) {
      set({ nowPlaying: { kind: 'station', id: s.id, title: s.name, subtitle: [s.country, s.codec, s.bitrate ? `${s.bitrate} kbps` : ''].filter(Boolean).join(' · ') } })
      await player.play(s.url, await sink())
    },

    async playSet(s) {
      if (!api || !s.audio_path) return
      set({ nowPlaying: { kind: 'set', id: s.id, title: s.title, subtitle: s.owner?.display_name ?? '' } })
      try {
        await player.play(await api.audioUrl(s.audio_path), await sink())
      } catch (e) {
        set({ status: { ...get().status, state: 'error', error: msg(e) } })
      }
    },

    async playShow(s) {
      if (!s.stream_url) return
      set({ nowPlaying: { kind: 'show', id: s.id, title: s.title, subtitle: s.host?.display_name ?? '' } })
      await player.play(s.stream_url, await sink())
    },

    stop() {
      player.stop()
      set({ nowPlaying: null })
    },

    setVolume(v) {
      player.setVolume(v)
      set({ volume: v })
    },

    async addShow(s) {
      const uid = useCabinet.getState().session?.user.id
      if (!api || !uid) return false
      try {
        const show = await api.addShow(uid, s)
        set((st) => ({ shows: [...st.shows, show].sort((a, b) => a.starts_at.localeCompare(b.starts_at)), kolabError: null }))
        return true
      } catch (e) {
        set({ kolabError: msg(e) })
        return false
      }
    },

    async setShowStatus(id, status) {
      if (!api) return
      try {
        await api.setStatus(id, status)
        set((st) => ({ shows: st.shows.map((x) => (x.id === id ? { ...x, status } : x)) }))
      } catch (e) {
        set({ kolabError: msg(e) })
      }
    },

    async deleteShow(id) {
      if (!api) return
      try {
        await api.deleteShow(id)
        set((st) => ({ shows: st.shows.filter((x) => x.id !== id) }))
      } catch (e) {
        set({ kolabError: msg(e) })
      }
    },
  }
})
