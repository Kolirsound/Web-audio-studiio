// Copyright (c) 2026 KOLAB. All rights reserved.
import { beforeEach, describe, expect, it } from 'vitest'
import { handle, parseTracklistInput, sha256Hex, subPath, type AgentRow, type KeyRow, type Owner, type SetRow, type ShowRow, type Store, type TrackRow } from './core.ts'
import type { TrainingEvent } from './training.ts'

const NOW = Date.parse('2026-12-16T12:00:00Z')
const KEY = 'kolab_' + 'A'.repeat(32)
const LISTENER_KEY = 'kolab_' + 'B'.repeat(32)
const REVOKED_KEY = 'kolab_' + 'C'.repeat(32)
const READ_KEY = 'kolab_' + 'D'.repeat(32)

let db: {
  keys: (KeyRow & { hash: string })[]
  owners: Owner[]
  tracks: TrackRow[]
  sets: SetRow[]
  shows: ShowRow[]
  touched: string[]
  agents: AgentRow[]
  events: (TrainingEvent & { owner_id: string })[]
}

const store: Store = {
  findKey: async (hash) => db.keys.find((k) => k.hash === hash) ?? null,
  touchKey: async (id) => void db.touched.push(id),
  owner: async (id) => db.owners.find((o) => o.id === id) ?? null,
  listTracks: async ({ ownerId, publicOnly, limit }) => db.tracks.filter((t) => (!ownerId || t.owner_id === ownerId) && (!publicOnly || t.is_public)).slice(0, limit),
  getTrack: async (id) => db.tracks.find((t) => t.id === id) ?? null,
  updateTrack: async (id, patch) => {
    const t = db.tracks.find((x) => x.id === id)!
    Object.assign(t, patch)
    return t
  },
  listSets: async ({ ownerId, publicOnly, limit }) => db.sets.filter((s) => (!ownerId || s.owner_id === ownerId) && (!publicOnly || s.is_public)).slice(0, limit),
  insertSet: async (row) => {
    const s = { ...row, id: `set-${db.sets.length + 1}`, created_at: new Date(NOW).toISOString() }
    db.sets.push(s)
    return s
  },
  listShows: async (from, to) => db.shows.filter((s) => s.starts_at < to && s.ends_at > from),
  insertShow: async (row) => {
    const s = { ...row, id: `show-${db.shows.length + 1}`, status: 'scheduled' }
    db.shows.push(s)
    return s
  },
  findAgentByKey: async (keyId) => db.agents.find((a) => a.key_id === keyId) ?? null,
  listEvents: async (agentId) => db.events.filter((e) => e.agent_id === agentId),
  insertEvent: async (row) => {
    const e = { ...row, id: `ev-${db.events.length + 1}`, created_at: new Date(NOW).toISOString() }
    db.events.push(e)
    return e
  },
}

const ALL = ['read', 'tracks:write', 'sets:write', 'radio:write']

beforeEach(async () => {
  db = {
    keys: [
      { id: 'k1', owner_id: 'res', name: 'Claude', scopes: ALL, revoked_at: null, hash: await sha256Hex(KEY) },
      { id: 'k2', owner_id: 'lis', name: 'Bot', scopes: ALL, revoked_at: null, hash: await sha256Hex(LISTENER_KEY) },
      { id: 'k3', owner_id: 'res', name: 'Old', scopes: ALL, revoked_at: '2026-12-01T00:00:00Z', hash: await sha256Hex(REVOKED_KEY) },
      { id: 'k4', owner_id: 'res', name: 'Reader', scopes: ['read'], revoked_at: null, hash: await sha256Hex(READ_KEY) },
    ],
    owners: [
      { id: 'res', display_name: 'Kolir', slug: 'kolir', role: 'resident' },
      { id: 'lis', display_name: 'Fan', slug: null, role: 'listener' },
      { id: 'other', display_name: 'Other', slug: 'other', role: 'resident' },
    ],
    tracks: [
      { id: '11111111-1111-1111-1111-111111111111', owner_id: 'res', title: 'Mine', artist: 'Kolir', bpm: 124, musical_key: null, duration_sec: 300, is_public: false, created_at: '' },
      { id: '22222222-2222-2222-2222-222222222222', owner_id: 'other', title: 'Theirs', artist: 'X', bpm: 128, musical_key: '8A', duration_sec: 280, is_public: true, created_at: '' },
    ],
    sets: [],
    shows: [{ id: 'sh1', host_id: 'other', title: 'Morning', description: '', starts_at: '2026-12-16T14:00:00Z', ends_at: '2026-12-16T16:00:00Z', stream_url: null, status: 'scheduled' }],
    touched: [],
    agents: [],
    events: [],
  }
})

const BASE = 'https://x.supabase.co/functions/v1/agents-api'
const call = (method: string, path: string, opts: { key?: string; body?: unknown } = {}) =>
  handle(
    new Request(BASE + path, {
      method,
      headers: { ...(opts.key ? { Authorization: `Bearer ${opts.key}` } : {}), 'Content-Type': 'application/json' },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    }),
    store,
    NOW,
  )
const rpc = (method: string, params?: unknown, key = KEY, id: number | null = 1) => call('POST', '/mcp', { key, body: { jsonrpc: '2.0', ...(id === null ? {} : { id }), method, ...(params ? { params } : {}) } })

describe('routing helpers', () => {
  it('finds the sub path', () => {
    expect(subPath('/functions/v1/agents-api/tracks/')).toBe('/tracks')
    expect(subPath('/agents-api')).toBe('/')
    expect(subPath('/agents-api/radio/schedule')).toBe('/radio/schedule')
  })
  it('validates tracklists', () => {
    expect(parseTracklistInput([{ artist: ' A ', title: 'B', at: 61.4 }])).toEqual([{ artist: 'A', title: 'B', at: 61 }])
    expect(() => parseTracklistInput([{ artist: 'A' }])).toThrow(/title/)
    expect(() => parseTracklistInput('x')).toThrow()
  })
})

describe('auth', () => {
  it('rejects missing, malformed, unknown and revoked keys', async () => {
    expect((await call('GET', '/me')).status).toBe(401)
    expect((await call('GET', '/me', { key: 'nope' })).status).toBe(401)
    expect((await call('GET', '/me', { key: 'kolab_' + 'Z'.repeat(32) })).status).toBe(401)
    expect((await call('GET', '/me', { key: REVOKED_KEY })).status).toBe(401)
  })
  it('accepts the key as X-API-Key or a bare Authorization header', async () => {
    const viaX = await handle(new Request(BASE + '/me', { headers: { 'X-API-Key': KEY } }), store, NOW)
    expect(viaX.status).toBe(200)
    const bare = await handle(new Request(BASE + '/me', { headers: { Authorization: KEY } }), store, NOW)
    expect(bare.status).toBe(200)
  })
  it('returns the owner and marks the key used', async () => {
    const r = await call('GET', '/me', { key: KEY })
    expect(r.status).toBe(200)
    const body = await r.json()
    expect(body.profile.display_name).toBe('Kolir')
    expect(body.key.scopes).toEqual(ALL)
    expect(db.touched).toEqual(['k1'])
  })
  it('serves an index without a key and answers CORS preflight', async () => {
    expect((await (await call('GET', '/')).json()).name).toBe('KOLAB Agents API')
    const pre = await call('OPTIONS', '/tracks')
    expect(pre.status).toBe(204)
    expect(pre.headers.get('access-control-allow-headers')).toContain('authorization')
  })
})

describe('REST', () => {
  it('lists only own tracks by default and public ones on request', async () => {
    const mine = await (await call('GET', '/tracks', { key: KEY })).json()
    expect(mine.tracks.map((t: TrackRow) => t.title)).toEqual(['Mine'])
    const pub = await (await call('GET', '/tracks?scope=public', { key: KEY })).json()
    expect(pub.tracks.map((t: TrackRow) => t.title)).toEqual(['Theirs'])
    expect((await call('GET', '/tracks?scope=all', { key: KEY })).status).toBe(400)
  })
  it('edits own track metadata only', async () => {
    const ok = await call('PATCH', '/tracks/11111111-1111-1111-1111-111111111111', { key: KEY, body: { bpm: 125.555, musical_key: '8A', is_public: true } })
    expect(ok.status).toBe(200)
    expect(db.tracks[0]).toMatchObject({ bpm: 125.56, musical_key: '8A', is_public: true })
    expect((await call('PATCH', '/tracks/22222222-2222-2222-2222-222222222222', { key: KEY, body: { title: 'stolen' } })).status).toBe(404)
    expect((await call('PATCH', '/tracks/11111111-1111-1111-1111-111111111111', { key: KEY, body: { musical_key: 'H#' } })).status).toBe(400)
    expect((await call('PATCH', '/tracks/11111111-1111-1111-1111-111111111111', { key: KEY, body: {} })).status).toBe(400)
  })
  it('enforces scopes and resident role', async () => {
    expect((await call('PATCH', '/tracks/11111111-1111-1111-1111-111111111111', { key: READ_KEY, body: { title: 'x' } })).status).toBe(403)
    expect((await call('POST', '/sets', { key: LISTENER_KEY, body: { title: 'x' } })).status).toBe(403)
    expect((await call('GET', '/tracks', { key: LISTENER_KEY })).status).toBe(200)
  })
  it('creates a set with a tracklist', async () => {
    const r = await call('POST', '/sets', { key: KEY, body: { title: 'Friday mix', tracklist: [{ artist: 'A', title: 'B', at: 0 }] } })
    expect(r.status).toBe(201)
    expect(db.sets[0]).toMatchObject({ owner_id: 'res', title: 'Friday mix', is_public: false, tracklist: [{ artist: 'A', title: 'B', at: 0 }] })
    expect((await call('POST', '/sets', { key: KEY, body: { description: 'no title' } })).status).toBe(400)
  })
  it('schedules shows, refusing overlaps, past and too-long shows', async () => {
    const ok = await call('POST', '/radio/shows', { key: KEY, body: { title: 'Night', starts_at: '2026-12-16T20:00:00Z', ends_at: '2026-12-16T22:00:00Z', stream_url: 'https://s.example/live' } })
    expect(ok.status).toBe(201)
    expect(db.shows.at(-1)).toMatchObject({ host_id: 'res', title: 'Night' })
    expect((await call('POST', '/radio/shows', { key: KEY, body: { title: 'Clash', starts_at: '2026-12-16T15:00:00Z', ends_at: '2026-12-16T17:00:00Z' } })).status).toBe(409)
    expect((await call('POST', '/radio/shows', { key: KEY, body: { title: 'Past', starts_at: '2026-12-15T10:00:00Z', ends_at: '2026-12-15T11:00:00Z' } })).status).toBe(400)
    expect((await call('POST', '/radio/shows', { key: KEY, body: { title: 'Long', starts_at: '2026-12-17T00:00:00Z', ends_at: '2026-12-17T13:00:00Z' } })).status).toBe(400)
    expect((await call('POST', '/radio/shows', { key: KEY, body: { title: 'Http', starts_at: '2026-12-17T00:00:00Z', ends_at: '2026-12-17T01:00:00Z', stream_url: 'http://x' } })).status).toBe(400)
    const sched = await (await call('GET', '/radio/schedule?days=2', { key: READ_KEY })).json()
    expect(sched.shows.map((s: ShowRow) => s.title)).toEqual(['Morning', 'Night'])
  })
  it('answers unknown routes and wrong methods', async () => {
    expect((await call('GET', '/nope', { key: KEY })).status).toBe(404)
    expect((await call('DELETE', '/tracks', { key: KEY })).status).toBe(405)
    const bad = await handle(new Request(BASE + '/sets', { method: 'POST', headers: { Authorization: `Bearer ${KEY}` }, body: '{oops' }), store, NOW)
    expect(bad.status).toBe(400)
  })
})

describe('MCP', () => {
  it('initializes with a supported protocol version', async () => {
    const r = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })
    const body = await r.json()
    expect(body.result.protocolVersion).toBe('2025-06-18')
    expect(body.result.capabilities.tools).toBeDefined()
    const unknown = await (await rpc('initialize', { protocolVersion: '1999-01-01' })).json()
    expect(unknown.result.protocolVersion).toBe('2025-11-25')
  })
  it('accepts notifications with 202 and refuses calls without a key', async () => {
    expect((await rpc('notifications/initialized', undefined, KEY, null)).status).toBe(202)
    const r = await call('POST', '/mcp', { body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } })
    expect(r.status).toBe(401)
    expect(r.headers.get('www-authenticate')).toContain('Bearer')
  })
  it('lists only the tools the key may use', async () => {
    const all = (await (await rpc('tools/list')).json()).result.tools.map((t: { name: string }) => t.name)
    expect(all).toEqual(['whoami', 'list_tracks', 'update_track', 'list_sets', 'create_set', 'radio_schedule', 'create_show', 'my_passport', 'get_lesson', 'get_playbook', 'start_exam', 'submit_exam'])
    const read = (await (await rpc('tools/list', undefined, READ_KEY)).json()).result.tools.map((t: { name: string }) => t.name)
    expect(read).toEqual(['whoami', 'list_tracks', 'list_sets', 'radio_schedule', 'my_passport', 'get_lesson', 'get_playbook', 'start_exam', 'submit_exam'])
    const listener = (await (await rpc('tools/list', undefined, LISTENER_KEY)).json()).result.tools.map((t: { name: string }) => t.name)
    expect(listener).not.toContain('create_show')
  })
  it('calls tools and reports tool errors in the result', async () => {
    const ok = (await (await rpc('tools/call', { name: 'create_set', arguments: { title: 'From Claude' } })).json()).result
    expect(ok.isError).toBe(false)
    expect(ok.structuredContent.set.title).toBe('From Claude')
    expect(JSON.parse(ok.content[0].text).set.owner_id).toBe('res')
    const denied = (await (await rpc('tools/call', { name: 'create_set', arguments: { title: 'x' } }, READ_KEY)).json()).result
    expect(denied.isError).toBe(true)
    expect(denied.content[0].text).toMatch(/sets:write/)
    const unknown = await (await rpc('tools/call', { name: 'rm_rf' })).json()
    expect(unknown.error.code).toBe(-32602)
  })
  it('returns method-not-found with 404 for unknown methods (modern clients fall back)', async () => {
    const r = await rpc('server/discover')
    expect(r.status).toBe(404)
    expect((await r.json()).error.code).toBe(-32601)
    expect((await (await rpc('ping')).json()).result).toEqual({})
  })
})

describe('studio generator', () => {
  const ADMIN_KEY = 'kolab_' + 'E'.repeat(32)
  const RES_GEN_KEY = 'kolab_' + 'F'.repeat(32)
  const calls: { ownerId: string; body?: unknown; id?: string }[] = []
  const genStore: Store = {
    ...store,
    generator: {
      create: async (ownerId, body) => {
        calls.push({ ownerId, body })
        if (body.title === 'limit') throw Object.assign(new Error('Daily limit of 120 generations reached'), { status: 429, code: 'limit' })
        return { id: '33333333-3333-3333-3333-333333333333', title: body.title, status: 'running', error: null, duration_sec: body.duration, seed: body.seed, track_id: null, cost_usd: body.duration * 0.0003, created_at: '' }
      },
      refresh: async (ownerId, id) => {
        calls.push({ ownerId, id })
        return { id, title: 'Take', status: 'done', error: null, duration_sec: 180, seed: 7, track_id: 'tr-1', cost_usd: 0.054, created_at: '' }
      },
    },
  }
  const gcall = (method: string, path: string, key: string, body?: unknown) =>
    handle(new Request(BASE + path, { method, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }), genStore, NOW)

  beforeEach(async () => {
    calls.length = 0
    db.owners.push({ id: 'boss', display_name: 'Owner', slug: 'owner', role: 'admin' })
    db.keys.push(
      { id: 'k5', owner_id: 'boss', name: 'Producer', scopes: ['read', 'gen:write'], revoked_at: null, hash: await sha256Hex(ADMIN_KEY) },
      { id: 'k6', owner_id: 'res', name: 'Sneaky', scopes: ['read', 'gen:write'], revoked_at: null, hash: await sha256Hex(RES_GEN_KEY) },
    )
    db.agents.push({ id: 'ag-p', owner_id: 'boss', serial: 9, name: 'Muza', role: 'producer', key_id: 'k5', instructions: '', created_at: '2026-12-18T00:00:00Z' })
  })

  it('starts a take on the owner\'s account with defaults and trains gen_prompting', async () => {
    const r = await gcall('POST', '/generate', ADMIN_KEY, { title: 'Перша зірка', tags: 'organic house, 118 bpm, A minor' })
    expect(r.status).toBe(201)
    const body = await r.json()
    expect(body.job.status).toBe('running')
    expect(body.next_step).toMatch(/generation_status/)
    expect(calls[0]).toEqual({ ownerId: 'boss', body: { title: 'Перша зірка', tags: 'organic house, 118 bpm, A minor', lyrics: '[inst]', duration: 180, seed: -1 } })
    expect(db.events.filter((e) => e.agent_id === 'ag-p' && e.kind === 'task').map((e) => e.skill)).toEqual(['gen_prompting'])
  })
  it('refreshes a take and validates input', async () => {
    const done = await (await gcall('GET', '/generate/33333333-3333-3333-3333-333333333333', ADMIN_KEY)).json()
    expect(done.job.track_id).toBe('tr-1')
    expect((await gcall('GET', '/generate/nope', ADMIN_KEY)).status).toBe(404)
    expect((await gcall('POST', '/generate', ADMIN_KEY, { title: 'x', tags: 'y', duration: 999 })).status).toBe(400)
    expect((await gcall('POST', '/generate', ADMIN_KEY, { title: 'x', tags: 'y', seed: 1.5 })).status).toBe(400)
    expect((await gcall('POST', '/generate', ADMIN_KEY, { title: 'x' })).status).toBe(400)
  })
  it('passes the generator\'s limit through', async () => {
    const r = await gcall('POST', '/generate', ADMIN_KEY, { title: 'limit', tags: 'y' })
    expect(r.status).toBe(429)
    expect((await r.json()).error.code).toBe('limit')
  })
  it('is for the admin\'s keys with gen:write only', async () => {
    expect((await gcall('POST', '/generate', RES_GEN_KEY, { title: 'x', tags: 'y' })).status).toBe(403)
    expect((await gcall('POST', '/generate', KEY, { title: 'x', tags: 'y' })).status).toBe(403)
    expect(calls).toHaveLength(0)
    const tools = async (key: string) =>
      (await (await handle(new Request(BASE + '/mcp', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) }), genStore, NOW)).json()).result.tools.map((t: { name: string }) => t.name)
    expect(await tools(ADMIN_KEY)).toEqual(expect.arrayContaining(['generate_track', 'generation_status']))
    expect(await tools(RES_GEN_KEY)).not.toContain('generate_track')
  })
  it('says so when the deployment has no generator', async () => {
    const r = await call('POST', '/generate', { key: ADMIN_KEY, body: { title: 'x', tags: 'y' } })
    expect(r.status).toBe(503)
  })
})
