// Copyright (c) 2026 KOLAB. All rights reserved.
// KOLAB radio schedule logic. No React here.

export interface Show {
  id: string
  host_id: string
  title: string
  description: string
  starts_at: string
  ends_at: string
  stream_url: string | null
  status: 'scheduled' | 'live' | 'ended'
  host?: { display_name: string; slug: string | null } | null
}

const t = (iso: string) => new Date(iso).getTime()

/** A show is on air when marked live, or when now is inside its slot and it is not ended. */
export function isOnAir(s: Show, now: number): boolean {
  if (s.status === 'ended') return false
  if (s.status === 'live') return true
  return t(s.starts_at) <= now && now < t(s.ends_at)
}

export function onAir(shows: Show[], now: number): Show[] {
  return shows.filter((s) => isOnAir(s, now)).sort((a, b) => t(a.starts_at) - t(b.starts_at))
}

export function upcoming(shows: Show[], now: number, limit = 20): Show[] {
  return shows
    .filter((s) => s.status !== 'ended' && !isOnAir(s, now) && t(s.starts_at) > now)
    .sort((a, b) => t(a.starts_at) - t(b.starts_at))
    .slice(0, limit)
}

/** Groups shows by local calendar day ("2026-12-16"). */
export function byDay(shows: Show[]): [string, Show[]][] {
  const map = new Map<string, Show[]>()
  for (const s of shows) {
    const d = new Date(s.starts_at)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    map.set(key, [...(map.get(key) ?? []), s])
  }
  return [...map.entries()]
}

export type ShowError = 'title' | 'time' | 'past' | 'too-long' | 'url'

/** Checks a new show before it is sent to the database (which repeats the time check). */
export function validateShow(input: { title: string; start: Date; durationMin: number; streamUrl: string }, now: number): ShowError | null {
  if (!input.title.trim()) return 'title'
  if (Number.isNaN(input.start.getTime()) || !(input.durationMin > 0)) return 'time'
  if (input.start.getTime() + input.durationMin * 60_000 <= now) return 'past'
  if (input.durationMin > 12 * 60) return 'too-long'
  if (input.streamUrl.trim() && !/^https:\/\/\S+$/i.test(input.streamUrl.trim())) return 'url'
  return null
}

export function formatSlot(s: Pick<Show, 'starts_at' | 'ends_at'>, locale: string): string {
  const a = new Date(s.starts_at)
  const b = new Date(s.ends_at)
  const time = (d: Date) => d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  return `${time(a)}–${time(b)}`
}
