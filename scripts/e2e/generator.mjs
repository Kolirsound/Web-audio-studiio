// Copyright (c) 2026 KOLAB. All rights reserved.
// Studio music generator in real headless Chromium; Supabase auth, the music-gen function and storage mocked.
// Usage: npm run build && node scripts/e2e/generator.mjs [outDir]
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const OUT = process.argv[2] || join(tmpdir(), 'kolab-e2e')
mkdirSync(OUT, { recursive: true })

const PORT = 4179
const URL = `http://127.0.0.1:${PORT}/`
const UID = '11111111-1111-1111-1111-111111111111'
let ok = 0
const fail = (m) => { throw new Error(m) }
const check = (cond, m) => { if (!cond) fail(m); ok++; console.log('  ✓', m) }

const env = readFileSync(new globalThis.URL('../../.env', import.meta.url), 'utf8')
const ref = env.match(/VITE_SUPABASE_URL=https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1] ?? fail('no Supabase URL in .env')

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: UID, role: 'authenticated', aud: 'authenticated', exp: now + 3600, iat: now })}.sig`
const user = { id: UID, aud: 'authenticated', role: 'authenticated', email: 'owner@test.local', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date().toISOString() }
const session = { access_token: jwt, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: 'r', user }

/** 20 s of a 440 Hz sine with a 2 Hz pulse, 44.1 kHz mono 16-bit WAV: the "generated" audio. */
function wav() {
  const sr = 44100, n = sr * 20
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / sr) * (0.3 + 0.3 * (Math.floor((i / sr) * 4) % 2)) * 32767), 44 + i * 2)
  return b
}
const AUDIO = wav()

const state = { configured: false, keyOk: true, jobs: [], polls: {}, created: [] }
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) })

async function mockSupabase(page) {
  await page.route('**/*.supabase.co/**', async (route) => {
    const req = route.request()
    const u = new globalThis.URL(req.url())
    const m = req.method()
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (u.pathname === '/auth/v1/token') return json(route, session)
    if (u.pathname === '/auth/v1/user') return json(route, user)
    if (u.pathname.startsWith('/functions/v1/music-gen')) {
      const auth = req.headers()['authorization'] ?? ''
      if (!auth.includes(jwt)) return json(route, { error: { code: 'unauthorized', message: 'Sign in first' } }, 401)
      const path = u.pathname.replace('/functions/v1/music-gen', '')
      if (path === '/status') return json(route, { configured: state.configured, provider: 'wavespeed/ace-step-1.5', price_per_sec: 0.0003, daily_limit: 120, key_ok: state.configured ? state.keyOk : null, funded: state.configured ? state.keyOk : null, provider_status: state.keyOk ? 200 : 401 })
      if (path === '/jobs' && m === 'GET') return json(route, { jobs: state.jobs })
      if (path === '/jobs' && m === 'POST') {
        const b = req.postDataJSON()
        state.created.push(b)
        const job = { id: crypto.randomUUID(), owner_id: UID, provider: 'wavespeed/ace-step-1.5', provider_id: 'p', title: b.title, tags: b.tags, lyrics: b.lyrics, duration_sec: b.duration, seed: -1, status: 'running', error: null, audio_path: null, track_id: null, cost_usd: b.duration * 0.0003, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
        state.jobs.unshift(job)
        return json(route, { job }, 201)
      }
      const id = path.match(/^\/jobs\/(.+)$/)?.[1]
      const job = state.jobs.find((j) => j.id === id)
      if (job) {
        state.polls[id] = (state.polls[id] ?? 0) + 1
        if (state.polls[id] >= 1 && job.status === 'running') Object.assign(job, { status: 'done', audio_path: `${UID}/generated/${job.id}.wav`, track_id: crypto.randomUUID() })
        return json(route, { job })
      }
      return json(route, { error: { code: 'not_found', message: 'no' } }, 404)
    }
    if (m === 'POST' && u.pathname.startsWith('/storage/v1/object/sign/audio/')) return json(route, { signedURL: u.pathname.replace('/storage/v1', '') + '?token=t' })
    if (u.pathname.startsWith('/storage/v1/object/')) return route.fulfill({ status: 200, contentType: 'audio/wav', headers: cors, body: AUDIO })
    const table = u.pathname.replace('/rest/v1/', '')
    if (table === 'profiles') return json(route, { id: UID, slug: 'kolir', display_name: 'Kolir Sound', role: 'admin', bio: '', avatar_path: null, socials: {} })
    return json(route, [])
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
  browser = await chromium.launch()

  // Signed out: the panel asks to sign in.
  const anon = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
  await mockSupabase(anon)
  await anon.goto(URL + '#studio')
  await anon.getByTestId('tab-studio').click()
  await anon.getByTestId('gen-blocked').waitFor({ timeout: 10000 })
  check(/Войдите|Sign in/.test(await anon.getByTestId('gen-blocked').textContent()), 'signed out: the generator asks to sign in')
  await anon.close()

  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (msg) => { if (msg.type() === 'error') console.log('  [console]', msg.text()) })
  await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${ref}-auth-token`, JSON.stringify(session)])
  await mockSupabase(page)
  await page.goto(URL)
  await page.getByTestId('tab-studio').click()
  await page.getByTestId('gen-blocked').waitFor({ timeout: 10000 })
  check(/WAVESPEED_API_KEY/.test(await page.getByTestId('gen-blocked').textContent()), 'no API key yet: the panel says how to connect it')
  check(await page.getByTestId('gen-generate').isDisabled(), 'generate is disabled until the key is set')

  state.configured = true
  state.keyOk = false
  await page.reload()
  await page.getByTestId('tab-studio').click()
  await page.getByTestId('gen-blocked').waitFor({ timeout: 10000 })
  check(/(401)/.test(await page.getByTestId('gen-blocked').textContent()) && (await page.getByTestId('gen-generate').isDisabled()), 'a key WaveSpeed refuses is reported and blocks generation')

  state.keyOk = true
  await page.reload()
  await page.getByTestId('tab-studio').click()
  await page.getByTestId('gen-panel').waitFor()
  await page.waitForFunction(() => !document.querySelector('[data-testid=gen-blocked]'))
  check(true, 'configured: no warning')

  await page.getByTestId('gen-preset').selectOption('k03')
  check((await page.getByTestId('gen-title').inputValue()) === 'Кутя і мед', 'album preset fills the title')
  check((await page.getByTestId('gen-tags').inputValue()).includes('120 bpm'), 'preset fills the style tags')
  check((await page.getByTestId('gen-lyrics').inputValue()).includes('[chorus]'), 'preset fills structured lyrics')
  await page.getByTestId('gen-takes').fill('2')
  check((await page.getByTestId('gen-cost').textContent()).includes('0.126'), 'cost estimate: 2 takes × 210 s × $0.0003 = $0.126')
  await page.getByTestId('gen-generate').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=gen-job]').length === 2)
  check(state.created.length === 2 && state.created[0].title === 'Кутя і мед · take 1' && state.created[1].duration === 210, 'two takes submitted with the preset')
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=gen-job-status]')].every((e) => /✓/.test(e.textContent)), null, { timeout: 15000 })
  check(true, 'jobs poll until ready')
  await page.getByTestId('gen-listen').first().click()
  await page.getByTestId('gen-audio').first().waitFor()
  check((await page.getByTestId('gen-audio').first().getAttribute('src')).includes('token=t'), 'listen uses a signed storage URL')
  await page.getByTestId('gen-open-studio').first().click()
  await page.waitForFunction(() => /Кутя і мед/.test(document.querySelector('[data-testid=studio-name]')?.textContent ?? ''), null, { timeout: 30000 })
  check(true, 'a take opens in the studio for mastering')
  await page.getByTestId('gen-panel').screenshot({ path: join(OUT, 'generator-1500.png') })
  await page.setViewportSize({ width: 390, height: 900 })
  await page.waitForTimeout(200)
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check(ov <= 0, `no overflow at 390 px (${ov})`)
  await page.getByTestId('gen-panel').screenshot({ path: join(OUT, 'generator-390.png') })
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
  console.log(`GENERATOR E2E OK: ${ok} checks. Screenshots in ${OUT}`)
} finally {
  await browser?.close()
  try { process.kill(-server.pid) } catch {}
}
