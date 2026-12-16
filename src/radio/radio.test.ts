// Copyright (c) 2026 KOLAB. All rights reserved.
import { describe, expect, it } from 'vitest'
import { MIRRORS, parseStations, searchStations, searchUrl } from './catalog'
import { byDay, isOnAir, onAir, upcoming, validateShow, type Show } from './schedule'

describe('catalog', () => {
  it('keeps working https streams only and removes duplicates', () => {
    const list = parseStations([
      { stationuuid: 'a', name: ' Deep  FM ', url_resolved: 'https://s.example/deep', tags: 'House,Deep House', countrycode: 'ua', codec: 'mp3', bitrate: 128, favicon: 'http://x/icon.png' },
      { stationuuid: 'b', name: 'Plain', url_resolved: 'http://s.example/plain' },
      { stationuuid: 'c', name: 'Dup', url_resolved: 'HTTPS://s.example/deep' },
      { stationuuid: 'd', name: 'Broken', url_resolved: 'https://s.example/b', lastcheckok: 0 },
      { stationuuid: 'e', name: '', url_resolved: 'https://s.example/e' },
      { stationuuid: 'f', name: 'HLS', url_resolved: 'https://s.example/live.m3u8', hls: 1 },
      { stationuuid: 'g', name: 'Playlist', url_resolved: 'https://s.example/listen.pls' },
    ])
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ id: 'a', name: 'Deep FM', tags: ['house', 'deep house'], country: 'UA', codec: 'MP3', bitrate: 128, favicon: '' })
    expect(parseStations({})).toEqual([])
  })

  it('builds search URLs and falls back across mirrors', async () => {
    expect(searchUrl(MIRRORS[0], { tag: 'techno' })).toContain('tag=techno')
    expect(searchUrl(MIRRORS[0], { tag: 'techno' })).toContain('is_https=true')
    let calls = 0
    const fetcher = (async () => {
      calls++
      if (calls < 3) throw new Error('down')
      return new Response(JSON.stringify([{ stationuuid: 'x', name: 'X', url_resolved: 'https://x' }]))
    }) as typeof fetch
    const res = await searchStations({ tag: 'house' }, fetcher)
    expect(res[0].id).toBe('x')
    expect(calls).toBe(3)
    await expect(searchStations({}, (async () => { throw new Error('all down') }) as typeof fetch)).rejects.toThrow('all down')
  })
})

describe('schedule', () => {
  const now = Date.parse('2026-12-16T20:00:00Z')
  const show = (id: string, start: string, end: string, status: Show['status'] = 'scheduled'): Show => ({
    id, host_id: 'h', title: id, description: '', starts_at: start, ends_at: end, stream_url: null, status,
  })
  const shows = [
    show('now', '2026-12-16T19:00:00Z', '2026-12-16T21:00:00Z'),
    show('later', '2026-12-16T22:00:00Z', '2026-12-16T23:00:00Z'),
    show('tomorrow', '2026-12-17T20:00:00Z', '2026-12-17T21:00:00Z'),
    show('past', '2026-12-16T10:00:00Z', '2026-12-16T11:00:00Z'),
    show('forced', '2026-12-18T10:00:00Z', '2026-12-18T11:00:00Z', 'live'),
    show('ended', '2026-12-16T19:30:00Z', '2026-12-16T21:30:00Z', 'ended'),
  ]
  it('finds what is on air and what is next', () => {
    expect(onAir(shows, now).map((s) => s.id)).toEqual(['now', 'forced'])
    expect(upcoming(shows, now).map((s) => s.id)).toEqual(['later', 'tomorrow'])
    expect(isOnAir(shows[5], now)).toBe(false)
    expect(byDay(upcoming(shows, now)).length).toBeGreaterThanOrEqual(1)
  })
  it('validates a new show', () => {
    const ok = { title: 'Night Drive', start: new Date('2026-12-17T20:00:00Z'), durationMin: 120, streamUrl: '' }
    expect(validateShow(ok, now)).toBeNull()
    expect(validateShow({ ...ok, title: ' ' }, now)).toBe('title')
    expect(validateShow({ ...ok, start: new Date('2026-12-15T20:00:00Z') }, now)).toBe('past')
    expect(validateShow({ ...ok, durationMin: 900 }, now)).toBe('too-long')
    expect(validateShow({ ...ok, streamUrl: 'http://insecure' }, now)).toBe('url')
    expect(validateShow({ ...ok, durationMin: 0 }, now)).toBe('time')
  })
})
