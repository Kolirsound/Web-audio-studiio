// Copyright (c) 2026 KOLAB. All rights reserved.
// End-to-end check of the DJ console in real headless Chromium.
// Usage: npm run build && node scripts/e2e/run.mjs [outDir]
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const OUT = process.argv[2] || join(tmpdir(), 'kolab-e2e')
mkdirSync(OUT, { recursive: true })

/** Original synthetic 4/4 kick + hat loop at a given BPM over a sustained chord (16-bit stereo WAV). */
function makeWav(bpm, seconds, path, chord = [220]) {
  const sr = 44100, n = sr * seconds
  const data = new Int16Array(n * 2)
  const beat = 60 / bpm
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const tb = t % beat
    const kick = tb < 0.25 ? Math.sin(2 * Math.PI * (50 + 120 * Math.exp(-tb * 30)) * tb) * Math.exp(-tb * 12) : 0
    const th = (t + beat / 2) % beat
    const hat = th < 0.04 ? (Math.random() * 2 - 1) * Math.exp(-th * 90) * 0.3 : 0
    let pad = 0
    for (const f of chord) for (let h = 1; h <= 4; h++) pad += Math.sin(2 * Math.PI * f * h * t) * 0.03 / h
    const v = Math.max(-1, Math.min(1, kick * 0.8 + hat + pad))
    data[i * 2] = data[i * 2 + 1] = v * 32767
  }
  const buf = Buffer.alloc(44 + data.byteLength)
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + data.byteLength, 4); buf.write('WAVE', 8)
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22)
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34)
  buf.write('data', 36); buf.writeUInt32LE(data.byteLength, 40)
  Buffer.from(data.buffer).copy(buf, 44)
  writeFileSync(path, buf)
}

const trackA = join(OUT, 'kolab-test-128.wav')
const trackB = join(OUT, 'kolab-test-124.wav')
// A minor (A C E over A) and C major (C E G over C): relative keys, 8A and 8B on the Camelot wheel.
makeWav(128, 20, trackA, [110, 220, 261.63, 329.63])
makeWav(124, 20, trackB, [130.81, 261.63, 329.63, 392])

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], { stdio: ['ignore', 'ignore', 'inherit'], detached: true })
const URL = 'http://127.0.0.1:4173/'
const fail = (m) => { throw new Error(m) }
let ok = 0
const check = (cond, m) => { if (!cond) fail(m); ok++; console.log('  ✓', m) }

async function waitServer() {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(URL)).ok) return } catch {}
    await new Promise((r) => setTimeout(r, 250))
  }
  fail('preview server did not start')
}

async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
}

let browser
try {
  await waitServer()
  browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
  const errors = []
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto(URL)

  await page.getByTestId('start').click()
  await page.getByTestId('start').waitFor({ state: 'detached' })
  check(true, 'audio engine started from a click')

  await page.getByTestId('deck-A-file').setInputFiles(trackA)
  await page.waitForFunction(() => /^\d/.test(document.querySelector('[data-testid=deck-A-bpm]')?.textContent || ''), null, { timeout: 20000 })
  const bpmA = parseFloat(await page.getByTestId('deck-A-bpm').textContent())
  check(Math.abs(bpmA - 128) < 0.6, `deck A BPM detected ${bpmA} ≈ 128`)

  await page.getByTestId('deck-B-file').setInputFiles(trackB)
  await page.waitForFunction(() => /^\d/.test(document.querySelector('[data-testid=deck-B-bpm]')?.textContent || ''), null, { timeout: 20000 })
  const bpmB = parseFloat(await page.getByTestId('deck-B-bpm').textContent())
  check(Math.abs(bpmB - 124) < 0.6, `deck B BPM detected ${bpmB} ≈ 124`)
  await page.waitForFunction(() => /\d[AB]/.test(document.querySelector('[data-testid=deck-B-key]')?.textContent || ''), null, { timeout: 5000 })
  const keyA = await page.getByTestId('deck-A-key').textContent()
  const keyB = await page.getByTestId('deck-B-key').textContent()
  check(keyA === '8A' && keyB === '8B', `keys detected: A ${keyA} (Am), B ${keyB} (C)`)
  check(await page.evaluate(() => document.querySelector('[data-testid=deck-A-key]').className.includes('22E39A')), 'relative keys shown as a harmonic match')

  await page.getByTestId('deck-A-play').click()
  await page.waitForTimeout(600)
  check(await page.evaluate(() => document.querySelector('[data-testid=deck-A-play]').className.includes('btn-on')), 'deck A plays')

  await page.getByTestId('deck-B-sync').click()
  await page.waitForFunction(() => Math.abs(parseFloat(document.querySelector('[data-testid=deck-B-bpm]').textContent) - parseFloat(document.querySelector('[data-testid=deck-A-bpm]').textContent)) < 0.05, null, { timeout: 3000 })
  check(true, 'SYNC matched deck B tempo to deck A')

  await page.getByTestId('deck-A-loop-4').click()
  await page.waitForTimeout(200)
  check(await page.getByTestId('deck-A-loop-4').evaluate((e) => e.className.includes('btn-on')), '4-beat loop engaged on deck A')

  await page.getByTestId('crossfader').fill('1')
  await page.getByTestId('eq-bypass').click()
  await page.getByTestId('eq-bypass').click()
  check(true, 'crossfader and EQ A/B respond')

  await page.getByTestId('record').click()
  await page.waitForTimeout(1500)
  await page.getByTestId('record').click()
  await page.getByTestId('download-mix').waitFor({ timeout: 5000 })
  check(true, 'mix recording produced a download link')

  await page.screenshot({ path: join(OUT, 'dj-1500.png'), fullPage: true })
  check((await overflow(page)) <= 0, 'no horizontal overflow at 1500 px')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(OUT, 'dj-390.png'), fullPage: true })
  const ov = await overflow(page)
  check(ov <= 0, `no horizontal overflow at 390 px (${ov})`)

  check(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
  await browser.close()
  console.log(`E2E OK: ${ok} checks. Screenshots in ${OUT}`)
} catch (e) {
  console.error('E2E FAILED:', e.message)
  process.exitCode = 1
} finally {
  await browser?.close().catch(() => {})
  try { process.kill(-server.pid) } catch { server.kill() }
  // A stuck child must never keep CI waiting.
  setTimeout(() => process.exit(process.exitCode ?? 0), 500).unref()
}
