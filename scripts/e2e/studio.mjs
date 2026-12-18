// Copyright (c) 2026 KOLAB. All rights reserved.
// KOLAB Studio (mastering) in real headless Chromium with an original synthesized test track.
// Usage: npm run build && node scripts/e2e/studio.mjs [outDir]
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
  check((await page.getByTestId('mb-on').textContent()).match(/вкл|on/i) !== null, 'club preset switches the multiband compressor on')

  // Parametric EQ: pick the low-mid bell, cut it, and the response curve redraws.
  const curve0 = await page.getByTestId('studio-eq-curve').evaluate((c) => c.toDataURL())
  await page.getByTestId('eq-band-2').click()
  await page.getByTestId('eq-gain').fill('-3')
  await page.getByTestId('eq-q').fill('2')
  const curve1 = await page.getByTestId('studio-eq-curve').evaluate((c) => c.toDataURL())
  check(curve0 !== curve1 && (await page.getByTestId('eq-gain').inputValue()) === '-3', 'EQ band edited: −3 dB at the low mids, curve redrawn')
  await page.getByTestId('eq-freq').fill('500')
  check(/\d+ Hz/.test(await page.getByTestId('eq-panel').textContent()), 'EQ frequency on a log scale')
  await page.getByTestId('studio-render').click()
  await page.getByTestId('studio-report').waitFor({ timeout: 60000 })
  const lufs = parseFloat(await page.getByTestId('after-lufs').textContent())
  const tp = parseFloat(await page.getByTestId('after-tp').textContent())
  check(lufs > -9 && lufs < -7, `master loudness on target (${lufs} LUFS)`)
  check(tp <= -0.25, `true peak under the ceiling (${tp} dBTP)`)
  const mbGr = await Promise.all([0, 1, 2].map(async (i) => parseFloat((await page.getByTestId(`mb-gr-${i}`).textContent()).replace('−', ''))))
  check(mbGr.every((g) => Number.isFinite(g)) && mbGr[0] > 0, `multiband gain reduction per band: ${mbGr.join(' / ')} dB`)

  const size = await page.evaluate(async () => {
    const a = document.querySelector('[data-testid=studio-download]')
    const b = await (await fetch(a.href)).blob()
    const head = new Uint8Array(await b.slice(0, 36).arrayBuffer())
    return { size: b.size, riff: String.fromCharCode(...head.slice(0, 4)), bits: head[34] | (head[35] << 8), name: a.getAttribute('download') }
  })
  check(size.riff === 'RIFF' && size.bits === 24 && size.size > 44100 * 6 * 6, `24-bit WAV ready to download (${(size.size / 1e6).toFixed(1)} MB)`)
  check(size.name === 'KOLIR - Studio Test (KOLAB master).wav', 'download keeps the track name')

  // The same master as FLAC: re-encoded without mastering again, decoded by Chromium, identical samples.
  const wavSamples = await page.evaluate(async () => {
    const a = document.querySelector('[data-testid=studio-download]')
    const buf = await (await fetch(a.href)).arrayBuffer()
    const audio = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(buf)
    window.__wavL = audio.getChannelData(0).slice()
    return audio.length
  })
  await page.getByTestId('format-flac24').click()
  await page.waitForFunction(() => document.querySelector('[data-testid=studio-download]')?.textContent.includes('FLAC'), null, { timeout: 30000 })
  const flac = await page.evaluate(async () => {
    const a = document.querySelector('[data-testid=studio-download]')
    const blob = await (await fetch(a.href)).blob()
    const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer())
    const audio = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await blob.arrayBuffer())
    const l = audio.getChannelData(0)
    let maxDiff = 0
    for (let i = 0; i < l.length; i++) maxDiff = Math.max(maxDiff, Math.abs(l[i] - window.__wavL[i]))
    return { magic: String.fromCharCode(...head), size: blob.size, length: audio.length, maxDiff, name: a.getAttribute('download') }
  })
  check(flac.magic === 'fLaC' && flac.name.endsWith('(KOLAB master).flac'), `FLAC file ready (${(flac.size / 1e6).toFixed(1)} MB vs WAV ${(size.size / 1e6).toFixed(1)} MB)`)
  check(flac.size < size.size * 0.8, 'FLAC is smaller than WAV')
  check(flac.length === wavSamples && flac.maxDiff === 0, `Chromium decodes the FLAC to exactly the WAV samples (max diff ${flac.maxDiff})`)

  // MP3: the studio asks for headroom, the master is redone at −1 dBTP, the MP3's own peak is measured.
  await page.getByTestId('format-mp3_320').click()
  await page.getByTestId('mp3-ceiling-hint').waitFor({ timeout: 5000 })
  check(true, 'MP3 at a −0.3 dBTP ceiling: the studio suggests −1 dBTP')
  await page.getByTestId('mp3-ceiling-fix').click()
  check((await page.getByTestId('mp3-ceiling-hint').count()) === 0, 'one click sets the ceiling to −1 dBTP')
  await page.getByTestId('studio-render').click()
  await page.waitForFunction(() => document.querySelector('[data-testid=studio-download]')?.textContent.includes('MP3'), null, { timeout: 90000 })
  const mp3 = await page.evaluate(async () => {
    const a = document.querySelector('[data-testid=studio-download]')
    const blob = await (await fetch(a.href)).blob()
    const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer())
    const audio = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await blob.arrayBuffer())
    return { sync: head[0] === 0xff && (head[1] & 0xe0) === 0xe0, size: blob.size, duration: audio.duration, name: a.getAttribute('download'), label: a.textContent }
  })
  check(mp3.sync && mp3.name.endsWith('(KOLAB master).mp3') && mp3.label.includes('320'), `MP3 320 kbps ready (${(mp3.size / 1e6).toFixed(2)} MB)`)
  check(Math.abs(mp3.duration - 20) < 0.2, `MP3 decodes in Chromium, ${mp3.duration.toFixed(2)} s`)
  await page.getByTestId('lossy-peak').waitFor({ timeout: 20000 })
  const lossyPeak = parseFloat((await page.getByTestId('lossy-peak').textContent()).split(':')[1])
  check(lossyPeak < -0.1, `MP3 true peak after decoding is measured: ${lossyPeak} dBTP`)
  await page.screenshot({ path: join(OUT, 'studio-mp3-1500.png'), fullPage: true })
  await page.getByTestId('format-wav24').click()
  await page.waitForFunction(() => document.querySelector('[data-testid=studio-download]')?.textContent.includes('WAV'), null, { timeout: 30000 })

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

  // Batch: three tracks (one broken) mastered in a row with the current preset and format, then a ZIP.
  await page.getByTestId('format-flac16').click()
  await page.waitForFunction(() => document.querySelector('[data-testid=studio-download]')?.textContent.includes('FLAC'), null, { timeout: 30000 })
  const wav2 = join(OUT, 'KOLIR - Second.wav')
  writeFileSync(wav2, readFileSync(wav))
  const broken = join(OUT, 'broken.wav')
  writeFileSync(broken, Buffer.from('RIFF....WAVEnot audio at all'))
  await page.getByTestId('batch-files').setInputFiles([wav, wav2, broken])
  check((await page.getByTestId('batch-item').count()) === 3, 'three tracks queued')
  check(/FLAC 16 bit/.test(await page.getByTestId('batch-uses').textContent()), 'batch uses the studio preset and format')
  await page.getByTestId('batch-start').click()
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=batch-item]')].every((e) => ['done', 'error'].includes(e.dataset.status)), null, { timeout: 120000 })
  const statuses = await page.$$eval('[data-testid=batch-item]', (els) => els.map((e) => e.dataset.status))
  check(statuses.join() === 'done,done,error', `two mastered, the broken file reported (${statuses.join(', ')})`)
  await page.getByTestId('batch-zip').click()
  await page.getByTestId('batch-zip-download').waitFor()
  const zipInfo = await page.evaluate(async () => {
    const a = document.querySelector('[data-testid=batch-zip-download]')
    const buf = new Uint8Array(await (await fetch(a.href)).arrayBuffer())
    const v = new DataView(buf.buffer)
    const names = []
    let o = 0
    while (v.getUint32(o, true) === 0x04034b50) {
      const size = v.getUint32(o + 18, true)
      const nameLen = v.getUint16(o + 26, true)
      const name = new TextDecoder().decode(buf.subarray(o + 30, o + 30 + nameLen))
      const magic = String.fromCharCode(...buf.subarray(o + 30 + nameLen, o + 34 + nameLen))
      names.push(`${name}:${magic}`)
      o += 30 + nameLen + size
    }
    return { names, file: a.getAttribute('download') }
  })
  check(zipInfo.names.join('|') === 'KOLIR - Studio Test (KOLAB master).flac:fLaC|KOLIR - Second (KOLAB master).flac:fLaC', `ZIP holds both FLAC masters (${zipInfo.names.length})`)
  // KOLIR player sound: the player's PRO EQ before the studio chain.
  await page.getByTestId('preset-player').click()
  check((await page.getByTestId('target-lufs').inputValue()) === '-11' && /вкл|on/i.test(await page.getByTestId('player-on').textContent()), 'KOLIR player preset: −11 LUFS with the player EQ on')
  check(/ETHNO VOCAL \+ AI/.test(await page.getByTestId('player-preset').evaluate((el) => el.options[el.selectedIndex].textContent)) && (await page.getByTestId('player-ai-4').inputValue()) === '3.8', "starts from the owner's player sound (ETHNO VOCAL + AI)")
  await page.getByTestId('player-code').fill('not a code')
  await page.getByTestId('player-apply').click()
  check(await page.getByTestId('player-bad').isVisible(), 'a wrong code is refused with a message')
  const bands = [['LOW_CUT', 25, 0, 0.71, false], ['LOW_SHELF', 60, 3, 0.71, true], ['PEAK', 120, 1, 1, true], ['PEAK', 250, 0, 1, true], ['PEAK', 500, -1, 1, true], ['PEAK', 1000, 0, 1, true], ['PEAK', 2500, 2, 1, true], ['PEAK', 5000, 3, 1, true], ['HIGH_SHELF', 10000, 2, 0.71, true], ['HIGH_CUT', 20000, 0, 0.71, false]]
  const code = JSON.stringify({ bands: bands.map(([type, f, g, q, on]) => ({ type, f, g, q, on })), preamp: 0, autoGain: true, limiter: true, ceiling: -1, release: 80, ai: [1.5, 0, -0.5, 0.8, 2], preset: 'KOLIR LIVE' })
  await page.getByTestId('player-code').fill(`KOLIR PRO EQ: код звука для студии KOLAB\n${code}`)
  await page.getByTestId('player-apply').click()
  const custom = await page.getByTestId('player-preset').evaluate((el) => el.options[el.selectedIndex].textContent)
  check(/KOLIR LIVE/.test(custom) && (await page.getByTestId('player-ai-4').inputValue()) === '2', `the player's code applied: ${custom}, AI +2 dB at 14 kHz`)
  await page.getByTestId('studio-render').click()
  await page.waitForFunction(() => {
    const v = parseFloat(document.querySelector('[data-testid=after-lufs]')?.textContent ?? '')
    return v < -10 && v > -12.5 && !document.querySelector('[data-testid=studio-render]')?.disabled
  }, null, { timeout: 60000 })
  const pl = parseFloat(await page.getByTestId('after-lufs').textContent())
  check(pl > -12 && pl < -10, `mastered with the player sound to ${pl} LUFS`)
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
