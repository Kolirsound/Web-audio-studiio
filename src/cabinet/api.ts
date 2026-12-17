// Copyright (c) 2026 KOLAB. All rights reserved.
// Resident cabinet data access over Supabase. No React here.
import type { SupabaseClient } from '@supabase/supabase-js'
import { cleanSocials, isValidSlug, storagePath, type Social, type TracklistItem } from './validate'
import { cleanKeyName, generateAgentKey, sha256Hex, type AgentKey, type AgentScope } from './agentKeys'

export type Role = 'listener' | 'resident' | 'admin'

export interface Profile {
  id: string
  slug: string | null
  display_name: string
  role: Role
  bio: string
  avatar_path: string | null
  socials: Partial<Record<Social, string>>
}

export interface CloudTrack {
  id: string
  owner_id: string
  title: string
  artist: string
  bpm: number | null
  /** Camelot (8A) or classic (Am); null when unknown. */
  musical_key?: string | null
  duration_sec: number | null
  audio_path: string
  is_public: boolean
  created_at: string
}

export interface CloudSet {
  id: string
  owner_id: string
  title: string
  description: string
  audio_path: string | null
  tracklist: TracklistItem[]
  recorded_at: string | null
  is_public: boolean
  created_at: string
}

const rand = () => crypto.randomUUID()

function check<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

export class CabinetApi {
  constructor(private db: SupabaseClient) {}

  async profile(userId: string): Promise<Profile> {
    return check(await this.db.from('profiles').select('id, slug, display_name, role, bio, avatar_path, socials').eq('id', userId).single()) as Profile
  }

  async saveProfile(userId: string, p: Pick<Profile, 'display_name' | 'slug' | 'bio' | 'socials'>): Promise<Profile> {
    const slug = p.slug?.trim() || null
    if (slug && !isValidSlug(slug)) throw new Error('slug')
    const row = { display_name: p.display_name.trim().slice(0, 80), slug, bio: p.bio.slice(0, 2000), socials: cleanSocials(p.socials) }
    const r = await this.db.from('profiles').update(row).eq('id', userId).select('id, slug, display_name, role, bio, avatar_path, socials').single()
    if (r.error?.code === '23505') throw new Error('slug-taken')
    return check(r) as Profile
  }

  async uploadAvatar(userId: string, file: File): Promise<Profile> {
    const path = storagePath(userId, 'avatar', file.name, 'avatar')
    check(await this.db.storage.from('covers').upload(path, file, { upsert: true, contentType: file.type || undefined, cacheControl: '60' }))
    return check(await this.db.from('profiles').update({ avatar_path: path }).eq('id', userId).select('id, slug, display_name, role, bio, avatar_path, socials').single()) as Profile
  }

  coverUrl(path: string | null, bust = ''): string {
    if (!path) return ''
    return this.db.storage.from('covers').getPublicUrl(path).data.publicUrl + (bust ? `?v=${bust}` : '')
  }

  async tracks(userId: string): Promise<CloudTrack[]> {
    return check(await this.db.from('tracks').select('*').eq('owner_id', userId).order('created_at', { ascending: false })) as CloudTrack[]
  }

  async uploadTrack(userId: string, file: File, meta: { title: string; artist: string; bpm: number | null; musicalKey?: string | null; duration: number | null }): Promise<CloudTrack> {
    const path = storagePath(userId, 'tracks', file.name, rand())
    check(await this.db.storage.from('audio').upload(path, file, { contentType: file.type || undefined }))
    const r = await this.db
      .from('tracks')
      .insert({ owner_id: userId, title: meta.title || file.name, artist: meta.artist, bpm: meta.bpm, musical_key: meta.musicalKey ?? null, duration_sec: meta.duration, audio_path: path })
      .select('*')
      .single()
    if (r.error) await this.db.storage.from('audio').remove([path])
    return check(r) as CloudTrack
  }

  async setTrackPublic(id: string, isPublic: boolean) {
    check(await this.db.from('tracks').update({ is_public: isPublic }).eq('id', id))
  }

  async deleteTrack(t: CloudTrack) {
    check(await this.db.from('tracks').delete().eq('id', t.id))
    await this.db.storage.from('audio').remove([t.audio_path])
  }

  async sets(userId: string): Promise<CloudSet[]> {
    return check(await this.db.from('sets').select('*').eq('owner_id', userId).order('created_at', { ascending: false })) as CloudSet[]
  }

  async uploadSet(userId: string, file: File | Blob, fileName: string, meta: { title: string; description: string; tracklist: TracklistItem[]; recordedAt?: string }): Promise<CloudSet> {
    const path = storagePath(userId, 'sets', fileName, rand())
    check(await this.db.storage.from('audio').upload(path, file, { contentType: file.type || undefined }))
    const r = await this.db
      .from('sets')
      .insert({ owner_id: userId, title: meta.title || fileName, description: meta.description, tracklist: meta.tracklist, audio_path: path, recorded_at: meta.recordedAt ?? null })
      .select('*')
      .single()
    if (r.error) await this.db.storage.from('audio').remove([path])
    return check(r) as CloudSet
  }

  async updateSet(id: string, patch: Partial<Pick<CloudSet, 'title' | 'description' | 'tracklist' | 'is_public'>>) {
    check(await this.db.from('sets').update(patch).eq('id', id))
  }

  async deleteSet(s: CloudSet) {
    check(await this.db.from('sets').delete().eq('id', s.id))
    if (s.audio_path) await this.db.storage.from('audio').remove([s.audio_path])
  }

  /** Short-lived link for playing or loading private audio. */
  async audioUrl(path: string): Promise<string> {
    const d = check(await this.db.storage.from('audio').createSignedUrl(path, 3600))
    if (!d?.signedUrl) throw new Error('no-url')
    return d.signedUrl
  }

  async agentKeys(userId: string): Promise<AgentKey[]> {
    return check(await this.db.from('agent_keys').select('id, name, scopes, created_at, last_used_at, revoked_at').eq('owner_id', userId).order('created_at', { ascending: false })) as AgentKey[]
  }

  /** Creates a key; the plain key is returned once and never stored. */
  async createAgentKey(userId: string, name: string, scopes: AgentScope[]): Promise<{ row: AgentKey; key: string }> {
    const key = generateAgentKey()
    const row = check(
      await this.db
        .from('agent_keys')
        .insert({ owner_id: userId, name: cleanKeyName(name) || 'Agent', scopes, key_hash: await sha256Hex(key) })
        .select('id, name, scopes, created_at, last_used_at, revoked_at')
        .single(),
    ) as AgentKey
    return { row, key }
  }

  async revokeAgentKey(id: string): Promise<string> {
    const at = new Date().toISOString()
    check(await this.db.from('agent_keys').update({ revoked_at: at }).eq('id', id))
    return at
  }
}
