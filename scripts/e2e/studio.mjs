// Copyright (c) 2026 KOLAB. All rights reserved.
// KOLAB Studio (mastering) in real headless Chromium with an original synthesized test track.
// Usage: npm run build && node scripts/e2e/studio.mjs [outDir]
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const OUT = process.argv[2] || join(tmpdir(), 'kolab-e2e')
mkdirSync(OUT, { recursive: true })

const PORT = 4177
const URL = `http://127.0.0.1:${PORT}/`
let ok = 0
const fail = (m) => { throw new Error(m) }
const check = (cond, m) => { if (!cond) fail(m); ok++; console.log('  ✓', m) }

// 20 s stereo 44.1 kHz: a quiet four-on-the-floor groove (kick, hats, bass, pad). Original, synthesized.
function track(path) {
  const sr = 44100, n = sr * 20, ch = 2
  const buf = Buffer.alloc(44 + n * ch * 2)
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * ch * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(ch, 22); buf.writeUInt32LE(sr, 24)
  buf.writeUInt32LE(sr * ch * 2, 28); buf.writeUInt16LE(ch * 2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * ch * 2, 40)
  let seed = 7
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1
  const beat = sr * 60 / 124
  for (let i = 0; i < n; i++) {
    const tb = (i % beat) / sr
    const kick = Math.sin(2 * Math.PI * (50 + 80 * Math.exp(-tb * 30)) * tb) * Math.exp(-tb * 7) * 0.12
    const th = ((i + beat / 2) % beat) / sr
    const hat = rnd() * Math.exp(-th * 40) * 0.03
    const tt = i / sr
    const bass = Math.sin(2 * Math.PI * 55 * tt) * 0.04 * (0.6 + 0.4 * Math.sin(2 * Math.PI * 2.07 * tt))
    const pad = (Math.sin(2 * Math.PI * 220 * tt) + Math.sin(2 * Math.PI * 277.2 * tt) + Math.sin(2 * Math.PI * 329.6 * tt)) * 0.012
    const l = kick + hat + bass + pad, r = kick + hat * 0.6 + bass + pad * 0.8
    buf.writeInt16LE(Math.round(l * 32767), 44 + i * 4)
    buf.writeInt16LE(Math.round(r * 32767), 46 + i * 4)
  }
  writeFileSync(path, buf)
}
const wav = join(OUT, 'KOLIR - Studio Test.wav')
track(wav)

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: ['ignore', 'ignore', 'inherit'], detached: true })
let browser
try {
  let up = false
  for (let i = 0; i < 120 && !up; i++) {
    try { up = (await fetch(URL)).ok } catch {}
    if (!up) await new Promise((r) => setTimeout(r, 250))
  }
  if (!up) fail('preview server did not start')
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') console.log('  [console]', m.text()) })
  // No real backend in tests: Supabase answers with an empty session.
  await page.route('**/*.supabase.co/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }))
  await page.goto(URL)
  await page.getByTestId('tab-studio').click()
  await page.getByTestId('studio').waitFor()
  check(true, 'studio tab opens')

  await page.getByTestId('studio-file').setInputFiles(wav)
  await page.waitForFunction(() => document.querySelector('[data-testid=studio-name]')?.textContent.includes('44.1 kHz'), null, { timeout: 15000 })
  check(true, 'track decoded at its native 44.1 kHz')

  await page.getByTestId('studio-bpm').waitFor({ timeout: 20000 })
  const bpm = parseFloat(await page.getByTestId('studio-bpm').textContent())
  check(Math.abs(bpm - 124) < 0.5, `tempo detected (${bpm} BPM)`)
  const key = (await page.getByTestId('studio-key').textContent()).replace('≈', '').trim()
  const keyName = await page.getByTestId('studio-key-name').textContent()
  check(key === '11B', `key detected: ${key} ${keyName} (A major pad over an A bass)`)

  await page.getByTestId('preset-club').click()
  check((await page.getByTestId('target-lufs').inputValue()) === '-8', 'club preset sets -8 LUFS')
  await page.getByTestId('studio-render').click()
  await page.getByTestId('studio-report').waitFor({ timeout: 60000 })
  const lufs = parseFloat(await page.getByTestId('after-lufs').textContent())
  const tp = parseFloat(await page.getByTestId('after-tp').textContent())
  check(lufs > -9 && lufs < -7, `master loudness on target (${lufs} LUFS)`)
  check(tp <= -0.25, `true peak under the ceiling (${tp} dBTP)`)

  const size = await page.evaluate(async () => {
    const a = document.querySelector('[data-testid=studio-download]')
    const b = await (await fetch(a.href)).blob()
    const head = new Uint8Array(await b.slice(0, 36).arrayBuffer())
    return { size: b.size, riff: String.fromCharCode(...head.slice(0, 4)), bits: head[34] | (head[35] << 8), name: a.getAttribute('download') }
  })
  check(size.riff === 'RIFF' && size.bits === 24 && size.size > 44100 * 6 * 6, `24-bit WAV ready to download (${(size.size / 1e6).toFixed(1)} MB)`)
  check(size.name === 'KOLIR - Studio Test (KOLAB master).wav', 'download keeps the track name')

  await page.getByTestId('studio-play').click()
  await page.waitForTimeout(300)
  await page.getByTestId('ab-a').click()
  await page.waitForTimeout(200)
  await page.getByTestId('ab-b').click()
  check((await page.getByTestId('studio-play').textContent()).includes('■'), 'A/B preview plays and switches')
  await page.getByTestId('studio-play').click()

  await page.getByTestId('studio-save').click()
  await page.waitForFunction(() => /резидент|resident/.test(document.querySelector('[data-testid=studio]')?.textContent ?? ''))
  check(true, 'saving without signing in explains what to do')

  await page.screenshot({ path: join(OUT, 'studio-1500.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  await page.screenshot({ path: join(OUT, 'studio-390.png'), fullPage: true })
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check(ov <= 0, `no overflow at 390 px (${ov})`)
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
  console.log(`STUDIO E2E OK: ${ok} checks. Screenshots in ${OUT}`)
} catch (e) {
  console.error('STUDIO E2E FAILED:', e.message)
  if (browser) for (const ctx of browser.contexts()) for (const pg of ctx.pages()) await pg.screenshot({ path: join(OUT, 'studio-failure.png'), fullPage: true }).catch(() => {})
  process.exitCode = 1
} finally {
  await browser?.close().catch(() => {})
  try { process.kill(-server.pid) } catch { server.kill() }
  setTimeout(() => process.exit(process.exitCode ?? 0), 500).unref()
}
