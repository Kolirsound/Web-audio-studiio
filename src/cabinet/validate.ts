// Copyright (c) 2026 KOLAB. All rights reserved.
// Pure helpers for resident cabinets: page address, socials, tracklists, storage paths.

const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', ґ: 'g', д: 'd', е: 'e', ё: 'e', є: 'ye', ж: 'zh', з: 'z', и: 'i', і: 'i', ї: 'yi',
  й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
}

/** Same rule as the database check: a-z, 0-9 and hyphens, 2–39 chars, not starting with a hyphen. */
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}$/

/** Turns a display name (Cyrillic too) into a page address: "Колир Саунд" → "kolir-saund". */
export function slugify(name: string): string {
  const latin = Array.from(name.toLowerCase())
    .map((ch) => TRANSLIT[ch] ?? ch)
    .join('')
  return latin
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 39)
    .replace(/-+$/g, '')
}

export const isValidSlug = (s: string) => SLUG_RE.test(s)

export const SOCIALS = ['instagram', 'soundcloud', 'youtube', 'telegram', 'mixcloud', 'website'] as const
export type Social = (typeof SOCIALS)[number]

const SOCIAL_BASE: Record<Exclude<Social, 'website'>, string> = {
  instagram: 'https://instagram.com/',
  soundcloud: 'https://soundcloud.com/',
  youtube: 'https://youtube.com/@',
  telegram: 'https://t.me/',
  mixcloud: 'https://mixcloud.com/',
}

/** Accepts "@name", "name" or a full link and returns a https link, or '' when empty or unsafe. */
export function socialUrl(kind: Social, input: string): string {
  const v = input.trim()
  if (!v) return ''
  if (/^https?:\/\//i.test(v)) {
    try {
      const u = new URL(v)
      return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : ''
    } catch {
      return ''
    }
  }
  if (kind === 'website') return /^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(v) ? `https://${v}` : ''
  const handle = v.replace(/^@/, '').replace(/[^\w.-]/g, '')
  return handle ? SOCIAL_BASE[kind] + handle : ''
}

export function cleanSocials(input: Partial<Record<Social, string>>): Partial<Record<Social, string>> {
  const out: Partial<Record<Social, string>> = {}
  for (const k of SOCIALS) {
    const url = socialUrl(k, input[k] ?? '')
    if (url) out[k] = url
  }
  return out
}

export interface TracklistItem {
  /** Seconds from the start of the set, if given. */
  at?: number
  artist: string
  title: string
}

/** Parses lines like "12:30 Artist - Title", "1:02:03 Artist – Title" or "Artist - Title". */
export function parseTracklist(text: string): TracklistItem[] {
  const items: TracklistItem[] = []
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim().replace(/^\d+[.)]\s+/, '')
    if (!line) continue
    let at: number | undefined
    const m = line.match(/^\[?(\d{1,2}(?::\d{2}){1,2})\]?\s+(.*)$/)
    if (m) {
      at = m[1].split(':').reduce((acc, p) => acc * 60 + Number(p), 0)
      line = m[2]
    }
    const parts = line.split(/\s+[-–—]\s+/)
    const artist = parts.length > 1 ? parts[0].trim() : ''
    const title = (parts.length > 1 ? parts.slice(1).join(' - ') : line).trim()
    if (title) items.push(at === undefined ? { artist, title } : { at, artist, title })
  }
  return items
}

export function formatAt(sec: number): string {
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  const mm = h ? String(m).padStart(2, '0') : String(m)
  return `${h ? h + ':' : ''}${mm}:${String(s).padStart(2, '0')}`
}

export function formatTracklist(items: TracklistItem[]): string {
  return items
    .map((i) => `${i.at !== undefined ? formatAt(i.at) + ' ' : ''}${i.artist ? i.artist + ' - ' : ''}${i.title}`)
    .join('\n')
}

const AUDIO_EXT = /\.(mp3|wav|flac|ogg|oga|opus|m4a|aac|aiff?|webm)$/i
export const MAX_AUDIO_BYTES = 300 * 1024 * 1024

export function isAudioFile(name: string, type: string): boolean {
  return type.startsWith('audio/') || AUDIO_EXT.test(name)
}

/** "<user>/<kind>/<random>.<ext>" — the first folder must be the user id (storage policies check it). */
export function storagePath(userId: string, kind: 'tracks' | 'sets' | 'covers' | 'avatar', fileName: string, rand: string): string {
  const ext = (fileName.match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? 'bin').toLowerCase()
  return `${userId}/${kind}/${rand}.${ext}`
}

/** "Artist - Title.mp3" → { artist, title }; underscores become spaces. */
export function titleFromFileName(fileName: string): { artist: string; title: string } {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim()
  const parts = base.split(/\s+[-–—]\s+/)
  return parts.length > 1 ? { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() } : { artist: '', title: base }
}
