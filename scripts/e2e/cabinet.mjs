// Copyright (c) 2026 KOLAB. All rights reserved.
// Resident cabinet in real headless Chromium, with the Supabase API mocked (no network, no real accounts).
// Usage: npm run build && node scripts/e2e/cabinet.mjs [outDir]
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const OUT = process.argv[2] || join(tmpdir(), 'kolab-e2e')
mkdirSync(OUT, { recursive: true })

const PORT = 4174
const URL = `http://127.0.0.1:${PORT}/`
const UID = '11111111-1111-1111-1111-111111111111'
let ok = 0
const fail = (m) => { throw new Error(m) }
const step = (m) => console.log('  …', m)
const check = (cond, m) => { if (!cond) fail(m); ok++; console.log('  ✓', m) }

// A tiny original test tone (1 s, 440 Hz) for the upload.
function tone(path) {
  const sr = 22050, n = sr
  const buf = Buffer.alloc(44 + n * 2)
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sr, 24)
  buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / sr) * 8000), 44 + i * 2)
  writeFileSync(path, buf)
}
const wav = join(OUT, 'Kolir - Test Tone.wav')
tone(wav)

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: UID, role: 'authenticated', aud: 'authenticated', exp: now + 3600, iat: now })}.sig`
const user = { id: UID, aud: 'authenticated', role: 'authenticated', email: 'resident@test.local', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date().toISOString() }
const session = { access_token: jwt, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: 'r', user }

const db = {
  profile: { id: UID, slug: null, display_name: 'resident', role: 'resident', bio: '', avatar_path: null, socials: {} },
  tracks: [],
  sets: [],
  agent_keys: [],
}
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })

async function mockSupabase(page) {
  await page.route('**/*.supabase.co/**', async (route) => {
    const req = route.request()
    const u = new globalThis.URL(req.url())
    const m = req.method()
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } })
    if (u.pathname === '/auth/v1/token') {
      if (req.postDataJSON()?.password !== 'password123') return json(route, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400)
      return json(route, session)
    }
    if (u.pathname === '/auth/v1/user') {
      if (m === 'PUT') db.newPassword = req.postDataJSON()?.password
      return json(route, user)
    }
    if (u.pathname === '/auth/v1/logout') return route.fulfill({ status: 204 })
    if (u.pathname.startsWith('/storage/v1/object/')) return json(route, { Key: u.pathname, Id: 'x' })
    const table = u.pathname.replace('/rest/v1/', '')
    const single = (req.headers()['accept'] || '').includes('vnd.pgrst.object')
    if (table === 'profiles') {
      if (m === 'PATCH') Object.assign(db.profile, req.postDataJSON())
      return json(route, single ? db.profile : [db.profile])
    }
    if (table === 'tracks' || table === 'sets' || table === 'agent_keys') {
      if (m === 'POST') {
        const extra = table === 'agent_keys' ? { last_used_at: null, revoked_at: null } : { is_public: false, tracklist: [] }
        const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...extra, ...req.postDataJSON() }
        db[table].unshift(row)
        return json(route, single ? row : [row], 201)
      }
      if (m === 'PATCH') {
        const id = u.searchParams.get('id')?.replace('eq.', '')
        const row = db[table].find((r) => r.id === id)
        Object.assign(row ?? {}, req.postDataJSON())
        return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } })
      }
      return json(route, db[table])
    }
    return json(route, {}, 404)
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
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') console.log('  [console]', m.text()) })
  page.on('requestfailed', (r) => console.log('  [requestfailed]', r.url(), r.failure()?.errorText))
  await mockSupabase(page)
  step('goto'); await page.goto(URL)
  step('loaded')

  await page.getByTestId('tab-cabinet').click()
  await page.getByTestId('auth-form').waitFor()
  check(true, 'cabinet shows the sign-in form')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: join(OUT, 'cabinet-login-390.png'), fullPage: true })
  check((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, 'no overflow on the sign-in form at 390 px')
  await page.setViewportSize({ width: 1500, height: 1000 })

  await page.getByTestId('auth-email').fill('resident@test.local')
  await page.getByTestId('auth-password').fill('wrong-password')
  await page.getByTestId('auth-submit').click()
  await page.getByTestId('cab-error').waitFor()
  const errText = await page.getByTestId('cab-error').textContent()
  check(/Неверный e-mail или пароль|Wrong e-mail or password/.test(errText), 'wrong password shows a clear message')
  // A trailing space, as when the password is copied from a chat, must still work.
  await page.getByTestId('auth-password').fill('password123 ')
  await page.getByTestId('auth-submit').click()
  await page.getByTestId('profile').waitFor({ timeout: 10000 })
  check((await page.getByTestId('role').textContent()).length > 0, 'signed in, profile and role shown')

  await page.locator('#pf-name').fill('Колир Саунд')
  check((await page.locator('#pf-slug').inputValue()) === 'kolir-saund', 'page address is made from the name')
  await page.locator('input[placeholder=instagram]').fill('@kolir.sound')
  await page.getByTestId('profile-save').click()
  await page.waitForFunction(() => document.body.textContent.includes('Сохранено') || document.body.textContent.includes('Saved'))
  check(db.profile.slug === 'kolir-saund' && db.profile.socials.instagram === 'https://instagram.com/kolir.sound', 'profile saved with a clean link')

  await page.getByTestId('new-password').fill('new-secret-123')
  await page.getByTestId('set-password').click()
  await page.waitForFunction(() => /Пароль сохранён|Password saved/.test(document.body.textContent))
  check(db.newPassword === 'new-secret-123', 'password can be set from the profile')

  await page.getByTestId('upload-tracks-input').setInputFiles(wav)
  await page.waitForFunction(() => document.querySelector('[data-testid=tracks]')?.textContent.includes('Test Tone'), null, { timeout: 15000 })
  check(db.tracks[0]?.artist === 'Kolir' && db.tracks[0]?.title === 'Test Tone' && db.tracks[0]?.duration_sec > 0.9, 'track uploaded with artist, title and length')
  check(db.tracks[0].audio_path.startsWith(`${UID}/tracks/`), 'file stored in the owner folder')
  check('musical_key' in db.tracks[0], `key analysed on upload (${db.tracks[0].musical_key ?? 'none: a bare test tone'})`)

  step('agent keys')
  page.on('dialog', (d) => d.accept())
  await page.getByTestId('key-name').fill('My Claude')
  await page.getByTestId('scope-radio:write').check()
  check((await page.getByTestId('scope-gen:write').count()) === 0, 'generator scope hidden from a resident')
  await page.getByTestId('create-key').click()
  await page.getByTestId('new-key').waitFor()
  const plain = (await page.getByTestId('new-key-value').textContent()).trim()
  const row = db.agent_keys[0]
  check(/^kolab_[A-Za-z0-9]{32}$/.test(plain), 'agent key shown once in the kolab_ format')
  check(row?.key_hash === createHash('sha256').update(plain).digest('hex') && !JSON.stringify(row).includes(plain), 'only the SHA-256 hash of the key is stored')
  check(JSON.stringify(row.scopes) === JSON.stringify(['read', 'radio:write']) && row.name === 'My Claude', 'key saved with its name and chosen scopes')
  check((await page.getByTestId('mcp-url').textContent()).endsWith('/functions/v1/agents-api/mcp'), 'MCP address shown for connecting Claude')
  await page.screenshot({ path: join(OUT, 'agents-key-1500.png'), fullPage: true })
  await page.getByTestId('key-done').click()
  await page.getByTestId('revoke-key').click()
  await page.waitForFunction(() => /отозван|revoked/.test(document.querySelector('[data-testid=key-list]')?.textContent ?? ''))
  check(!!db.agent_keys[0].revoked_at, 'key can be revoked')

  await page.screenshot({ path: join(OUT, 'cabinet-1500.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  await page.screenshot({ path: join(OUT, 'cabinet-390.png'), fullPage: true })
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check(ov <= 0, `no overflow in the cabinet at 390 px (${ov})`)
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
  await browser.close()
  console.log(`CABINET E2E OK: ${ok} checks. Screenshots in ${OUT}`)
} catch (e) {
  console.error('CABINET E2E FAILED:', e.message)
  if (browser) for (const ctx of browser.contexts()) for (const pg of ctx.pages()) await pg.screenshot({ path: join(OUT, 'cabinet-failure.png'), fullPage: true }).catch(() => {})
  process.exitCode = 1
} finally {
  await browser?.close().catch(() => {})
  try { process.kill(-server.pid) } catch { server.kill() }
  // A stuck child must never keep CI waiting.
  setTimeout(() => process.exit(process.exitCode ?? 0), 500).unref()
}
