// Copyright (c) 2026 KOLAB. All rights reserved.
import { describe, expect, it } from 'vitest'
import { cleanSocials, formatTracklist, isAudioFile, isValidSlug, parseTracklist, slugify, socialUrl, storagePath, titleFromFileName } from './validate'

describe('slug', () => {
  it('transliterates Cyrillic and keeps the database rule', () => {
    expect(slugify('Колир Саунд')).toBe('kolir-saund')
    expect(slugify('  DJ Їжак!! ')).toBe('dj-yizhak')
    expect(slugify('Café Del Mar')).toBe('cafe-del-mar')
    expect(isValidSlug(slugify('Колир Саунд'))).toBe(true)
    expect(isValidSlug('-bad')).toBe(false)
    expect(isValidSlug('a')).toBe(false)
    expect(slugify('x'.repeat(60)).length).toBeLessThanOrEqual(39)
  })
})

describe('socials', () => {
  it('turns handles into links and drops unsafe ones', () => {
    expect(socialUrl('instagram', '@kolir.sound')).toBe('https://instagram.com/kolir.sound')
    expect(socialUrl('telegram', 'kolab')).toBe('https://t.me/kolab')
    expect(socialUrl('website', 'kolab.fm')).toBe('https://kolab.fm')
    expect(socialUrl('website', 'javascript:alert(1)')).toBe('')
    expect(socialUrl('soundcloud', 'https://soundcloud.com/kolir')).toBe('https://soundcloud.com/kolir')
    expect(cleanSocials({ instagram: ' ', youtube: 'kolab' })).toEqual({ youtube: 'https://youtube.com/@kolab' })
  })
})

describe('tracklist', () => {
  it('parses times, artists and titles and round-trips', () => {
    const text = '0:00 Kolir - Intro\n1. 12:30 Artist – Title (Remix)\n1:02:03 Only Title\n\nNo Time - Song'
    const items = parseTracklist(text)
    expect(items).toEqual([
      { at: 0, artist: 'Kolir', title: 'Intro' },
      { at: 750, artist: 'Artist', title: 'Title (Remix)' },
      { at: 3723, artist: '', title: 'Only Title' },
      { artist: 'No Time', title: 'Song' },
    ])
    expect(parseTracklist(formatTracklist(items))).toEqual(items)
  })
})

describe('files', () => {
  it('builds owner-scoped storage paths and guesses titles', () => {
    expect(storagePath('u1', 'tracks', 'My Song.MP3', 'abc')).toBe('u1/tracks/abc.mp3')
    expect(storagePath('u1', 'sets', 'noext', 'abc')).toBe('u1/sets/abc.bin')
    expect(isAudioFile('a.flac', '')).toBe(true)
    expect(isAudioFile('a.txt', 'text/plain')).toBe(false)
    expect(titleFromFileName('Kolir_Sound - Night Drive.wav')).toEqual({ artist: 'Kolir Sound', title: 'Night Drive' })
  })
})
