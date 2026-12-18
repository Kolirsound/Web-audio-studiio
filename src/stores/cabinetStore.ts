// Copyright (c) 2026 KOLAB. All rights reserved.
import { create } from 'zustand'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../backend/supabase'
import { CabinetApi, type CloudSet, type CloudTrack, type Profile } from '../cabinet/api'
import type { AgentKey, AgentScope } from '../cabinet/agentKeys'
import { isAudioFile, MAX_AUDIO_BYTES, titleFromFileName, type TracklistItem } from '../cabinet/validate'
import { analyzeFile, useDj, type DeckId } from './djStore'

export const api = supabase ? new CabinetApi(supabase) : null

interface Upload {
  name: string
  done: boolean
  error?: string
}

interface CabinetState {
  ready: boolean
  session: Session | null
  profile: Profile | null
  tracks: CloudTrack[]
  sets: CloudSet[]
  uploads: Upload[]
  agentKeys: AgentKey[]
  /** Plain key of the key just created: shown once, cleared on dismiss. */
  newAgentKey: string | null
  busy: boolean
  /** Supabase error code (e.g. invalid_credentials) or a plain message. */
  error: string | null
  /** The user opened a password-reset link and must choose a new password. */
  recovery: boolean
  avatarBust: string
  init(): void
  refresh(): Promise<void>
  signIn(email: string, password: string): Promise<void>
  signUp(email: string, password: string, name: string): Promise<boolean>
  magicLink(email: string): Promise<void>
  signOut(): Promise<void>
  resetPassword(email: string): Promise<void>
  setPassword(password: string): Promise<boolean>
  clearError(): void
  saveProfile(p: Pick<Profile, 'display_name' | 'slug' | 'bio' | 'socials'>): Promise<boolean>
  uploadAvatar(file: File): Promise<void>
  uploadTracks(files: FileList | File[]): Promise<void>
  setTrackPublic(id: string, isPublic: boolean): Promise<void>
  deleteTrack(t: CloudTrack): Promise<void>
  uploadSet(file: Blob, fileName: string, meta: { title: string; description: string; tracklist: TracklistItem[] }): Promise<boolean>
  updateSet(id: string, patch: Partial<Pick<CloudSet, 'title' | 'description' | 'tracklist' | 'is_public'>>): Promise<void>
  deleteSet(s: CloudSet): Promise<void>
  loadToDeck(deck: DeckId, path: string, title: string): Promise<void>
  createAgentKey(name: string, scopes: AgentScope[]): Promise<void>
  revokeAgentKey(id: string): Promise<void>
  dismissAgentKey(): void
}

// Passwords are trimmed everywhere: a space copied along with a password from a chat must not break sign-in.
let inited = false
const msg = (e: unknown) => {
  const code = (e as { code?: unknown })?.code
  if (typeof code === 'string' && code) return code
  return e instanceof Error ? e.message : String(e)
}
const redirect = () => window.location.origin + window.location.pathname

/** Downloads one of the owner's cloud tracks as a File (for the decks and the studio's batch). */
export async function fetchCloudTrack(path: string, title: string): Promise<File> {
  if (!api) throw new Error('no-backend')
  const res = await fetch(await api.audioUrl(path))
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const blob = await res.blob()
  const ext = path.split('.').pop() ?? 'mp3'
  return new File([blob], `${title}.${ext}`, { type: blob.type })
}

export const useCabinet = create<CabinetState>((set, get) => {
  const run = async (fn: () => Promise<void>) => {
    set({ busy: true, error: null })
    try {
      await fn()
    } catch (e) {
      set({ error: msg(e) })
      throw e
    } finally {
      set({ busy: false })
    }
  }
  const uid = () => get().session?.user.id ?? ''

  return {
    ready: !supabase,
    session: null,
    profile: null,
    tracks: [],
    sets: [],
    uploads: [],
    agentKeys: [],
    newAgentKey: null,
    busy: false,
    error: null,
    recovery: false,
    avatarBust: '',

    init() {
      if (!supabase || inited) return
      inited = true
      supabase.auth.onAuthStateChange((event, session) => {
        const prev = get().session?.user.id
        set({ session, ready: true })
        if (event === 'PASSWORD_RECOVERY') set({ recovery: true })
        if (!session) set({ profile: null, tracks: [], sets: [], agentKeys: [], newAgentKey: null })
        else if (session.user.id !== prev) void get().refresh().catch(() => {})
      })
    },

    async refresh() {
      if (!api || !uid()) return
      const id = uid()
      const [profile, tracks, sets, agentKeys] = await Promise.all([api.profile(id), api.tracks(id), api.sets(id), api.agentKeys(id).catch(() => [])])
      set({ profile, tracks, sets, agentKeys })
    },

    signIn: (email, password) =>
      run(async () => {
        const { error } = await supabase!.auth.signInWithPassword({ email: email.trim(), password: password.trim() })
        if (error) throw error
      }),

    async signUp(email, password, name) {
      let confirmed = false
      await run(async () => {
        const { data, error } = await supabase!.auth.signUp({ email: email.trim(), password: password.trim(), options: { data: { name }, emailRedirectTo: redirect() } })
        if (error) throw error
        confirmed = !!data.session
      })
      return confirmed
    },

    magicLink: (email) =>
      run(async () => {
        // Sign-in only: accounts are created by "Create account", always with a password.
        const { error } = await supabase!.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: redirect(), shouldCreateUser: false } })
        if (error) throw error
      }),

    resetPassword: (email) =>
      run(async () => {
        const { error } = await supabase!.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirect() })
        if (error) throw error
      }),

    async setPassword(password) {
      try {
        await run(async () => {
          const { error } = await supabase!.auth.updateUser({ password: password.trim() })
          if (error) throw error
          set({ recovery: false })
        })
        return true
      } catch {
        return false
      }
    },

    clearError: () => set({ error: null }),

    signOut: () =>
      run(async () => {
        await supabase!.auth.signOut()
      }),

    async saveProfile(p) {
      try {
        await run(async () => set({ profile: await api!.saveProfile(uid(), p) }))
        return true
      } catch {
        return false
      }
    },

    uploadAvatar: (file) =>
      run(async () => set({ profile: await api!.uploadAvatar(uid(), file), avatarBust: String(Date.now()) })),

    async uploadTracks(files) {
      const list = Array.from(files).filter((f) => isAudioFile(f.name, f.type))
      set((s) => ({ uploads: [...s.uploads.filter((u) => !u.done), ...list.map((f) => ({ name: f.name, done: false }))] }))
      const mark = (name: string, patch: Partial<Upload>) => set((s) => ({ uploads: s.uploads.map((u) => (u.name === name && !u.done ? { ...u, ...patch } : u)) }))
      for (const f of list) {
        try {
          if (f.size > MAX_AUDIO_BYTES) throw new Error('> 300 MB')
          let bpm: number | null = null
          let musicalKey: string | null = null
          let duration: number | null = null
          try {
            const a = await analyzeFile(f)
            bpm = a.bpm
            musicalKey = a.key
            duration = Math.round(a.duration * 100) / 100
          } catch {
            // undecodable in this browser: upload anyway without BPM
          }
          const t = await api!.uploadTrack(uid(), f, { ...titleFromFileName(f.name), bpm, musicalKey, duration })
          set((s) => ({ tracks: [t, ...s.tracks] }))
          mark(f.name, { done: true })
        } catch (e) {
          mark(f.name, { done: true, error: msg(e) })
        }
      }
    },

    setTrackPublic: (id, isPublic) =>
      run(async () => {
        await api!.setTrackPublic(id, isPublic)
        set((s) => ({ tracks: s.tracks.map((t) => (t.id === id ? { ...t, is_public: isPublic } : t)) }))
      }),

    deleteTrack: (t) =>
      run(async () => {
        await api!.deleteTrack(t)
        set((s) => ({ tracks: s.tracks.filter((x) => x.id !== t.id) }))
      }),

    async uploadSet(file, fileName, meta) {
      try {
        await run(async () => {
          const s = await api!.uploadSet(uid(), file, fileName, { ...meta, recordedAt: new Date().toISOString() })
          set((st) => ({ sets: [s, ...st.sets] }))
        })
        return true
      } catch {
        return false
      }
    },

    updateSet: (id, patch) =>
      run(async () => {
        await api!.updateSet(id, patch)
        set((s) => ({ sets: s.sets.map((x) => (x.id === id ? { ...x, ...patch } : x)) }))
      }),

    deleteSet: (x) =>
      run(async () => {
        await api!.deleteSet(x)
        set((s) => ({ sets: s.sets.filter((y) => y.id !== x.id) }))
      }),

    loadToDeck: (deck, path, title) =>
      run(async () => {
        await useDj.getState().loadFile(deck, await fetchCloudTrack(path, title))
      }),

    createAgentKey: (name, scopes) =>
      run(async () => {
        const { row, key } = await api!.createAgentKey(uid(), name, scopes)
        set((s) => ({ agentKeys: [row, ...s.agentKeys], newAgentKey: key }))
      }),

    revokeAgentKey: (id) =>
      run(async () => {
        const at = await api!.revokeAgentKey(id)
        set((s) => ({ agentKeys: s.agentKeys.map((k) => (k.id === id ? { ...k, revoked_at: at } : k)) }))
      }),

    dismissAgentKey: () => set({ newAgentKey: null }),
  }
})
