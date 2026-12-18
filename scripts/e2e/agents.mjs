// Copyright (c) 2026 KOLAB. All rights reserved.
// Agents tab (ID passports and training progress) in real headless Chromium, Supabase mocked.
// Usage: npm run build && node scripts/e2e/agents.mjs [outDir]
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const OUT = process.argv[2] || join(tmpdir(), 'kolab-e2e')
mkdirSync(OUT, { recursive: true })

const PORT = 4178
const URL = `http://127.0.0.1:${PORT}/`
const UID = '11111111-1111-1111-1111-111111111111'
let ok = 0
const fail = (m) => { throw new Error(m) }
const check = (cond, m) => { if (!cond) fail(m); ok++; console.log('  ✓', m) }

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: UID, role: 'authenticated', aud: 'authenticated', exp: now + 3600, iat: now })}.sig`
const user = { id: UID, aud: 'authenticated', role: 'authenticated', email: 'resident@test.local', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date().toISOString() }
const session = { access_token: jwt, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: 'r', user }

let serial = 40
const db = {
  profile: { id: UID, slug: 'kolir', display_name: 'Kolir Sound', role: 'admin', bio: '', avatar_path: null, socials: {} },
  agent_keys: [
    { id: 'key-1', name: 'Claude Digger', scopes: ['read', 'tracks:write'], created_at: '2026-12-16T20:00:00Z', last_used_at: null, revoked_at: null },
    { id: 'key-2', name: 'Old key', scopes: ['read'], created_at: '2026-12-16T20:00:00Z', last_used_at: null, revoked_at: '2026-12-17T00:00:00Z' },
  ],
  agents: [],
  agent_training_events: [],
}
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })

async function mockSupabase(page) {
  await page.route('**/*.supabase.co/**', async (route) => {
    const req = route.request()
    const u = new globalThis.URL(req.url())
    const m = req.method()
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } })
    if (u.pathname === '/auth/v1/token') return json(route, session)
    if (u.pathname === '/auth/v1/user') return json(route, user)
    const table = u.pathname.replace('/rest/v1/', '')
    const single = (req.headers()['accept'] || '').includes('vnd.pgrst.object')
    const id = u.searchParams.get('id')?.replace('eq.', '')
    if (table === 'profiles') return json(route, single ? db.profile : [db.profile])
    if (table === 'tracks' || table === 'sets') return json(route, [])
    if (table === 'agent_keys') return json(route, db.agent_keys)
    if (table === 'agents') {
      if (m === 'POST') {
        const body = req.postDataJSON()
        const rows = (Array.isArray(body) ? body : [body]).map((r) => ({ id: crypto.randomUUID(), serial: ++serial, key_id: null, instructions: '', created_at: '2026-12-18T04:00:00Z', ...r }))
        db.agents.push(...rows)
        return json(route, single ? rows[0] : rows, 201)
      }
      if (m === 'PATCH') {
        Object.assign(db.agents.find((r) => r.id === id) ?? {}, req.postDataJSON())
        return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } })
      }
      if (m === 'DELETE') {
        db.agents = db.agents.filter((r) => r.id !== id)
        db.agent_training_events = db.agent_training_events.filter((e) => e.agent_id !== id)
        return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } })
      }
      return json(route, db.agents)
    }
    if (table === 'agent_training_events') {
      if (m === 'POST') {
        const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...req.postDataJSON() }
        db.agent_training_events.unshift(row)
        return json(route, single ? row : [row], 201)
      }
      return json(route, db.agent_training_events)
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
  await mockSupabase(page)
  await page.goto(URL)

  await page.getByTestId('tab-agents').click()
  await page.getByTestId('agents-signin').waitFor()
  check(true, 'agents tab asks to sign in first')
  await page.getByText(/Открыть кабинет|Open the cabinet/).click()
  await page.getByTestId('auth-email').fill('resident@test.local')
  await page.getByTestId('auth-password').fill('password123')
  await page.getByTestId('auth-submit').click()
  await page.getByTestId('profile').waitFor({ timeout: 10000 })
  await page.getByTestId('tab-agents').click()
  await page.getByTestId('issue-team').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^=agent-card-]').length === 10)
  check(db.agents.length === 10 && new Set(db.agents.map((a) => a.role)).size === 10, 'one click issues ten passports, one per role')
  check((await page.getByTestId('agent-card-cover_designer').textContent()).includes('KLB-CD-0000'), 'new roles (cover designer) get passports too')
  check((await page.getByTestId('agent-card-digger').textContent()).includes('KLB-DG-0000'), 'each card shows its passport number')

  // The digger has trained: lessons, a passed and a failed exam, real tagging work.
  const dg = db.agents.find((a) => a.role === 'digger')
  const at = (h) => `2026-12-18T0${h}:00:00Z`
  const ev = (skill, kind, xp, score = null, h = 5) => ({ id: crypto.randomUUID(), agent_id: dg.id, owner_id: UID, skill, kind, xp, score, total: score === null ? null : 5, note: '', created_at: at(h) })
  db.agent_training_events.push(
    ev('key_notation', 'lesson', 20, null, 4), ev('key_notation', 'exam', 70, 5, 5), ev('key_notation', 'task', 15, null, 6), ev('key_notation', 'task', 15, null, 7),
    ev('tempo', 'lesson', 20, null, 4), ev('tempo', 'exam', 30, 3, 5),
  )
  const se = db.agents.find((a) => a.role === 'sound_engineer')
  for (const skill of ['loudness', 'eq', 'dynamics', 'stereo_imaging']) db.agent_training_events.push({ ...ev(skill, 'exam', 70, 5), agent_id: se.id })
  await page.reload()
  await page.getByTestId('agent-card-digger').waitFor({ timeout: 10000 })
  await page.waitForFunction(() => /✓/.test(document.querySelector('[data-testid=agent-card-digger]')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {})
  const card = await page.getByTestId('agent-card-digger').textContent()
  check(/✓/.test(card) && /(Ур\.|Lv) 1/.test(card), 'card shows the certified skill and its level')
  check(/★ (СУПЕР-АГЕНТ|SUPER AGENT)/.test(await page.getByTestId('agent-card-sound_engineer').textContent()) && !/СУПЕР-АГЕНТ|SUPER AGENT/.test(card), 'fully certified agent wears the super agent badge, others do not')
  await page.getByTestId('agent-card-digger').click()
  await page.getByTestId('agent-detail').waitFor()
  const mrz = (await page.getByTestId('passport-mrz').innerText()).split('\n').map((s) => s.trim())
  check(mrz.length === 2 && mrz.every((l) => l.length === 44) && mrz[0].startsWith('P<KLB'), 'passport has a two-line machine-readable zone')
  check((await page.getByTestId('skill-ukrainian_scene').textContent()).includes('★'), 'super skill marked with a star')
  check((await page.locator('[data-testid=passport-stamps] > div').count()) === 1, 'one certification stamp (key tagging)')
  const kn = await page.getByTestId('skill-key_notation').textContent()
  check(/120\/150/.test(kn) && /(Ур\.|Lv) 1/.test(kn), `key tagging: 120 XP, level 1 (${kn.replace(/\s+/g, ' ').slice(0, 80)})`)
  check(/3\/5/.test(await page.getByTestId('skill-tempo').textContent()), 'failed exam shows as best 3/5, not certified')
  check((await page.locator('[data-testid=training-log] li').count()) === 6, 'training log lists every event')
  check((await page.getByTestId('train-prompt').textContent()).includes('my_passport'), 'ready-to-send training prompt for Claude')

  await page.getByTestId('rate-up-tempo').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=training-log] li').length === 7)
  const rating = db.agent_training_events[0]
  check(rating.kind === 'rating' && rating.xp === 10 && rating.skill === 'tempo' && rating.agent_id === dg.id, 'owner rating saved as +10 XP')

  const opts = await page.locator('[data-testid=agent-key] option').allTextContents()
  check(opts.some((o) => o.includes('Claude Digger')) && !opts.some((o) => o.includes('Old key')), 'only live keys can be linked')
  await page.getByTestId('agent-key').selectOption('key-1')
  await page.waitForFunction(() => document.querySelector('[data-testid=passport-doc]')?.textContent.includes('Claude Digger'))
  check(dg.key_id === 'key-1', 'key linked to the passport')
  await page.getByTestId('agent-notes').fill('Tag keys in Camelot, BPM with two decimals.')
  await page.getByTestId('agent-save').click()
  await page.waitForFunction(() => /Сохранено|Saved/.test(document.querySelector('[data-testid=agent-detail]')?.textContent ?? ''))
  check(dg.instructions.startsWith('Tag keys in Camelot'), 'owner notes saved for the agent')

  await page.screenshot({ path: join(OUT, 'agents-1500.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  await page.screenshot({ path: join(OUT, 'agents-390.png'), fullPage: true })
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check(ov <= 0, `no overflow on the agents tab at 390 px (${ov})`)
  await page.setViewportSize({ width: 1500, height: 1000 })

  const br = db.agents.find((a) => a.role === 'broadcast')
  await page.getByTestId('agent-card-broadcast').click()
  await page.waitForFunction(() => document.querySelector('[data-testid=agent-detail]')?.textContent.includes('Выпускающий') || document.querySelector('[data-testid=agent-detail]')?.textContent.includes('Broadcast'))
  await page.getByTestId('agent-delete').click()
  await page.getByTestId('agent-delete').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^=agent-card-]').length === 9)
  check(!db.agents.some((a) => a.id === br.id), 'passport deleted after a second confirming press')

  await page.getByTestId('new-agent-role').selectOption('producer')
  await page.getByTestId('new-agent-name').fill('Beat Smith')
  await page.getByTestId('new-agent-create').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^=agent-card-]').length === 10)
  check(db.agents.some((a) => a.role === 'producer' && a.name === 'Beat Smith'), 'a new agent can be added by role and name')
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
  console.log(`AGENTS E2E OK: ${ok} checks. Screenshots in ${OUT}`)
} catch (e) {
  console.error('AGENTS E2E FAILED:', e.message)
  if (browser) for (const ctx of browser.contexts()) for (const pg of ctx.pages()) await pg.screenshot({ path: join(OUT, 'agents-failure.png'), fullPage: true }).catch(() => {})
  process.exitCode = 1
} finally {
  await browser?.close().catch(() => {})
  try { process.kill(-server.pid) } catch { server.kill() }
  setTimeout(() => process.exit(process.exitCode ?? 0), 500).unref()
}
