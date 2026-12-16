// Copyright (c) 2026 KOLAB. All rights reserved.
// World radio directory over the public radio-browser.info API. No React here.

export interface Station {
  id: string
  name: string
  url: string
  favicon: string
  tags: string[]
  country: string
  codec: string
  bitrate: number
}

export const MIRRORS = ['de1', 'de2', 'fi1', 'nl1', 'at1'].map((m) => `https://${m}.api.radio-browser.info`)

export const GENRES = ['house', 'deep house', 'techno', 'trance', 'drum and bass', 'ethnic', 'lounge', 'chillout', 'disco', 'jazz'] as const

interface RawStation {
  stationuuid?: unknown
  name?: unknown
  url_resolved?: unknown
  url?: unknown
  favicon?: unknown
  tags?: unknown
  countrycode?: unknown
  codec?: unknown
  bitrate?: unknown
  lastcheckok?: unknown
  hls?: unknown
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/** Keeps only working https streams (an https page cannot play http audio) and removes duplicates. */
export function parseStations(raw: unknown): Station[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: Station[] = []
  for (const r of raw as RawStation[]) {
    const url = str(r.url_resolved) || str(r.url)
    const name = str(r.name).replace(/\s+/g, ' ')
    // HLS and playlist links (.m3u8, .pls, .m3u) do not play in a plain <audio> element in most browsers.
    if (!name || !/^https:\/\//i.test(url) || r.lastcheckok === 0 || r.hls === 1 || /\.(m3u8?|pls|asx|xspf)(\?|$)/i.test(url)) continue
    const key = url.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const favicon = str(r.favicon)
    out.push({
      id: str(r.stationuuid) || key,
      name: name.slice(0, 80),
      url,
      favicon: /^https:\/\//i.test(favicon) ? favicon : '',
      tags: str(r.tags)
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 5),
      country: str(r.countrycode).toUpperCase().slice(0, 2),
      codec: str(r.codec).toUpperCase(),
      bitrate: typeof r.bitrate === 'number' && r.bitrate > 0 ? Math.round(r.bitrate) : 0,
    })
  }
  return out
}

export function searchUrl(base: string, q: { name?: string; tag?: string; limit?: number }): string {
  const p = new URLSearchParams({ hidebroken: 'true', is_https: 'true', order: 'clickcount', reverse: 'true', limit: String(q.limit ?? 60) })
  if (q.name?.trim()) p.set('name', q.name.trim())
  if (q.tag?.trim()) p.set('tag', q.tag.trim())
  return `${base}/json/stations/search?${p}`
}

/** Tries mirrors in a random order until one answers. */
export async function searchStations(q: { name?: string; tag?: string; limit?: number }, fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<Station[]> {
  const order = [...MIRRORS].sort(() => Math.random() - 0.5)
  let last: unknown
  for (const base of order) {
    try {
      const res = await fetcher(searchUrl(base, q), { signal })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return parseStations(await res.json())
    } catch (e) {
      if (signal?.aborted) throw e
      last = e
    }
  }
  throw last instanceof Error ? last : new Error('radio directory unavailable')
}
