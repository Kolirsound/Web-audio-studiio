// Copyright (c) 2026 KOLAB. All rights reserved.
// KOLAB radio data over Supabase: show schedule and public resident sets. No React here.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Show } from './schedule'
import type { TracklistItem } from '../cabinet/validate'

export interface PublicSet {
  id: string
  title: string
  description: string
  audio_path: string | null
  tracklist: TracklistItem[]
  recorded_at: string | null
  owner?: { display_name: string; slug: string | null } | null
}

function check<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

export class RadioApi {
  constructor(private db: SupabaseClient) {}

  async shows(fromIso: string): Promise<Show[]> {
    return check(
      await this.db
        .from('radio_shows')
        .select('id, host_id, title, description, starts_at, ends_at, stream_url, status, host:profiles(display_name, slug)')
        .gte('ends_at', fromIso)
        .order('starts_at', { ascending: true })
        .limit(200),
    ) as unknown as Show[]
  }

  async addShow(hostId: string, s: { title: string; description: string; start: Date; durationMin: number; streamUrl: string }): Promise<Show> {
    const row = {
      host_id: hostId,
      title: s.title.trim().slice(0, 120),
      description: s.description.trim().slice(0, 1000),
      starts_at: s.start.toISOString(),
      ends_at: new Date(s.start.getTime() + s.durationMin * 60_000).toISOString(),
      stream_url: s.streamUrl.trim() || null,
    }
    return check(
      await this.db.from('radio_shows').insert(row).select('id, host_id, title, description, starts_at, ends_at, stream_url, status, host:profiles(display_name, slug)').single(),
    ) as unknown as Show
  }

  async setStatus(id: string, status: Show['status']) {
    check(await this.db.from('radio_shows').update({ status }).eq('id', id))
  }

  async deleteShow(id: string) {
    check(await this.db.from('radio_shows').delete().eq('id', id))
  }

  async publicSets(): Promise<PublicSet[]> {
    return check(
      await this.db
        .from('sets')
        .select('id, title, description, audio_path, tracklist, recorded_at, owner:profiles(display_name, slug)')
        .eq('is_public', true)
        .not('audio_path', 'is', null)
        .order('created_at', { ascending: false })
        .limit(100),
    ) as unknown as PublicSet[]
  }

  async audioUrl(path: string): Promise<string> {
    const d = check(await this.db.storage.from('audio').createSignedUrl(path, 6 * 3600))
    if (!d?.signedUrl) throw new Error('no-url')
    return d.signedUrl
  }
}
