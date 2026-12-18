// Copyright (c) 2026 KOLAB. All rights reserved.
// Music generator state: service status, the owner's jobs and polling of running jobs.
import { create } from 'zustand'
import { supabase } from '../backend/supabase'
import { GenApi, GenApiError, genUrl, type GenJob, type GenStatus } from '../generator/api'

const POLL_MS = 5000

function api(): GenApi | null {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
  if (!url || !key) return null
  return new GenApi(genUrl(url), key, async () => (supabase ? (await supabase.auth.getSession()).data.session?.access_token ?? null : null))
}

interface GenState {
  status: GenStatus | null
  /** Why the generator cannot be used: signin, forbidden, offline, or a message. */
  blocked: string | null
  jobs: GenJob[]
  busy: boolean
  error: string | null
  load(): Promise<void>
  generate(input: { title: string; tags: string; lyrics: string; duration: number; seed?: number }): Promise<void>
  poll(): Promise<void>
  audioUrl(job: GenJob): Promise<string | null>
  stop(): void
}

let timer: ReturnType<typeof setInterval> | null = null

export const useGen = create<GenState>((set, get) => ({
  status: null,
  blocked: null,
  jobs: [],
  busy: false,
  error: null,
  async load() {
    const a = api()
    if (!a) return set({ blocked: 'offline' })
    if (!supabase || !(await supabase.auth.getSession()).data.session) return set({ blocked: 'signin' })
    try {
      const [status, jobs] = await Promise.all([a.status(), a.jobs()])
      set({ status, jobs, blocked: null, error: null })
      if (!timer) timer = setInterval(() => void get().poll(), POLL_MS)
    } catch (e) {
      const err = e as GenApiError
      set({ blocked: err.status === 403 ? 'forbidden' : err.status === 401 ? 'signin' : err.message })
    }
  },
  async generate(input) {
    const a = api()
    if (!a) return
    set({ busy: true, error: null })
    try {
      const job = await a.create(input)
      set({ jobs: [job, ...get().jobs] })
      if (!timer) timer = setInterval(() => void get().poll(), POLL_MS)
    } catch (e) {
      set({ error: (e as Error).message })
    } finally {
      set({ busy: false })
    }
  },
  async poll() {
    const a = api()
    const running = get().jobs.filter((j) => j.status === 'running' || j.status === 'queued')
    if (!a || !running.length) return
    for (const j of running) {
      try {
        const fresh = await a.refresh(j.id)
        set({ jobs: get().jobs.map((x) => (x.id === fresh.id ? fresh : x)) })
      } catch {
        /* keep polling next round */
      }
    }
  },
  async audioUrl(job) {
    if (!supabase || !job.audio_path) return null
    const r = await supabase.storage.from('audio').createSignedUrl(job.audio_path, 3600)
    return r.data?.signedUrl ?? null
  },
  stop() {
    if (timer) clearInterval(timer)
    timer = null
  },
}))
