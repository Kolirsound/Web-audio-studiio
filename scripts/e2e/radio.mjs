// Copyright (c) 2026 KOLAB. All rights reserved.
// Radio tab in real headless Chromium. The radio directory, the streams and Supabase are mocked.
// Usage: npm run build && node scripts/e2e/radio.mjs [outDir]
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const OUT = process.argv[2] || join(tmpdir(), 'kolab-e2e')
mkdirSync(OUT, { recursive: true })
const PORT = 4175
const URL = `http://127.0.0.1:${PORT}/`
let ok = 0
const fail = (m) => { throw new Error(m) }
const check = (cond, m) => { if (!cond) fail(m); ok++; console.log('  ✓', m) }

// 3 s of an original 220 Hz tone as a WAV "stream".
function toneWav() {
  const sr = 22050, n = sr * 3
  const buf = Buffer.alloc(44 + n * 2)
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sr, 24)
  buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / sr) * 6000), 44 + i * 2)
  return buf
}
const WAV = toneWav()
// A real stream server that sends no CORS headers, so the browser's own CORS check applies.
const NOCORS_PORT = 4176
const nocors = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': WAV.length })
  res.end(WAV)
}).listen(NOCORS_PORT, '127.0.0.1')
const now = Date.now()
const iso = (ms) => new Date(now + ms).toISOString()
const stations = [
  { stationuuid: 's1', name: 'KOLAB Test House', url_resolved: 'https://cors.stream.test/house', tags: 'house,deep house', countrycode: 'UA', codec: 'MP3', bitrate: 192, lastcheckok: 1 },
  { stationuuid: 's2', name: 'No CORS Techno', url_resolved: 'https://nocors.stream.test/techno', tags: 'techno', countrycode: 'DE', codec: 'AAC', bitrate: 128, lastcheckok: 1 },
  { stationuuid: 's3', name: 'Plain HTTP', url_resolved: 'http://insecure.stream.test/x', tags: 'house', lastcheckok: 1 },
]
const shows = [
  { id: 'sh1', host_id: 'h1', title: 'Night Drive Live', description: '', starts_at: iso(-1800_000), ends_at: iso(1800_000), stream_url: 'https://cors.stream.test/live', status: 'scheduled', host: { display_name: 'Kolir Sound', slug: 'kolir-sound' } },
  { id: 'sh2', host_id: 'h1', title: 'Ethno Sunrise', description: '', starts_at: iso(86400_000), ends_at: iso(90000_000), stream_url: null, status: 'scheduled', host: { display_name: 'Kolir Sound', slug: 'kolir-sound' } },
]

async function mock(page) {
  await page.route('**/*.api.radio-browser.info/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(stations) }))
  await page.route('https://cors.stream.test/**', (route) => route.fulfill({ status: 200, contentType: 'audio/wav', headers: { 'access-control-allow-origin': '*' }, body: WAV }))
  await page.route('https://nocors.stream.test/**', (route) => route.fulfill({ status: 302, headers: { location: `http://127.0.0.1:${NOCORS_PORT}/techno.wav`, 'access-control-allow-origin': '*' } }))
  await page.route('**/*.supabase.co/**', (route) => {
    const u = new globalThis.URL(route.request().url())
    const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h })
    if (u.pathname === '/rest/v1/radio_shows') return route.fulfill({ status: 200, contentType: 'application/json', headers: h, body: JSON.stringify(shows) })
    if (u.pathname === '/rest/v1/sets') return route.fulfill({ status: 200, contentType: 'application/json', headers: h, body: JSON.stringify([{ id: 'set1', title: 'Club 128 Mix', description: '', audio_path: 'h1/sets/a.wav', tracklist: [{ artist: 'A', title: 'B' }], recorded_at: null, owner: { display_name: 'Kolir Sound', slug: 'kolir-sound' } }]) })
    return route.fulfill({ status: 200, contentType: 'application/json', headers: h, body: '{}' })
  })
}

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: ['ignore', 'ignore', 'inherit'], detached: true })
let browser
try {
  let up = false
  for (let i = 0; i < 120 && !up; i++) {
    try { up = (await fetch(URL)).ok } catch {}
    if (!up) await new Promise((r) => setTimeout(r, 250))
  }
  if (!up) fail('preview server did not start')
  browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await mock(page)
  await page.goto(URL + '#radio')
  await page.getByTestId('stations').locator('li').first().waitFor({ timeout: 10000 })
  const names = await page.getByTestId('stations').locator('li').allTextContents()
  check(names.length === 2 && names[0].includes('KOLAB Test House'), 'directory shows https stations only')
  check((await page.getByTestId('kolab-radio').textContent()).includes('Night Drive Live'), 'KOLAB show on air now is listed')
  check((await page.getByTestId('public-sets').textContent()).includes('Club 128 Mix'), 'public resident sets are listed')

  await page.getByText('KOLAB Test House').click()
  await page.waitForFunction(() => /KOLIR PRO EQ/.test(document.querySelector('[data-testid=radio-mode]')?.textContent || ''), null, { timeout: 10000 })
  check(true, 'a CORS stream plays through the master chain')

  await page.getByText('No CORS Techno').click()
  await page.waitForFunction(() => /Напрямую|Direct/.test(document.querySelector('[data-testid=radio-mode]')?.textContent || ''), null, { timeout: 10000 })
  check(true, 'a stream without CORS falls back to direct playback')

  await page.getByTestId('radio-stop').click()
  await page.getByTestId('now-playing').waitFor({ state: 'detached' })
  check(true, 'stop closes the player')

  await page.screenshot({ path: join(OUT, 'radio-1500.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  await page.screenshot({ path: join(OUT, 'radio-390.png'), fullPage: true })
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check(ov <= 0, `no overflow on the radio tab at 390 px (${ov})`)
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
  console.log(`RADIO E2E OK: ${ok} checks. Screenshots in ${OUT}`)
} catch (e) {
  console.error('RADIO E2E FAILED:', e.message)
  process.exitCode = 1
} finally {
  await browser?.close().catch(() => {})
  try { process.kill(-server.pid) } catch { server.kill() }
  nocors.close()
  setTimeout(() => process.exit(process.exitCode ?? 0), 500).unref()
}
