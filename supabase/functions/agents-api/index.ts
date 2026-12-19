// Copyright (c) 2026 KOLAB. All rights reserved.
// Supabase Edge Function "agents-api": REST + MCP access for AI agents with KOLAB agent keys.
// Deploy with JWT verification off: agents authenticate with their own kolab_ key, checked in core.ts.
import { createClient } from 'npm:@supabase/supabase-js@2'
import type { TrainingEvent } from './training.ts'
import { createJob, refreshJob, wavespeed, type GenJob, type GenStore } from '../music-gen/core.ts'
import { handle, type AgentRow, type GenJobView, type NewEvent, type NewSet, type NewShow, type Owner, type SetRow, type ShowRow, type Store, type TrackPatch, type TrackRow, type KeyRow } from './core.ts'

const url = Deno.env.get('SUPABASE_URL')!
const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SECRET_KEY')!
const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } })

const TRACK_COLS = 'id, owner_id, title, artist, bpm, musical_key, duration_sec, is_public, created_at'
const SET_COLS = 'id, owner_id, title, description, tracklist, recorded_at, is_public, created_at'
const SHOW_COLS = 'id, host_id, title, description, starts_at, ends_at, stream_url, status'
const AGENT_COLS = 'id, owner_id, serial, name, role, key_id, instructions, created_at'
const EVENT_COLS = 'id, agent_id, skill, kind, xp, score, total, note, created_at'

function check<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

const JOB_COLS = 'id, owner_id, provider, provider_id, title, tags, lyrics, duration_sec, seed, status, error, audio_path, track_id, cost_usd, created_at, updated_at'
// Same secret as the music-gen function: the agents run the same generator on the owner's account.
const genKey = Deno.env.get('WAVESPEED_API_KEY')?.trim().replace(/^["']|["']$/g, '').replace(/^Bearer\s+/i, '').trim() || undefined

const genStore: GenStore = {
  async role(userId) {
    const p = check(await db.from('profiles').select('role').eq('id', userId).maybeSingle()) as { role: string } | null
    return p?.role ?? null
  },
  async countSince(userId, sinceIso) {
    const r = await db.from('gen_jobs').select('id', { count: 'exact', head: true }).eq('owner_id', userId).gte('created_at', sinceIso)
    if (r.error) throw new Error(r.error.message)
    return r.count ?? 0
  },
  async insertJob(row) {
    return check(await db.from('gen_jobs').insert(row).select(JOB_COLS).single()) as GenJob
  },
  async getJob(id, userId) {
    return check(await db.from('gen_jobs').select(JOB_COLS).eq('id', id).eq('owner_id', userId).maybeSingle()) as GenJob | null
  },
  async listJobs(userId, limit) {
    return check(await db.from('gen_jobs').select(JOB_COLS).eq('owner_id', userId).order('created_at', { ascending: false }).limit(limit)) as GenJob[]
  },
  async updateJob(id, patch) {
    return check(await db.from('gen_jobs').update(patch).eq('id', id).select(JOB_COLS).single()) as GenJob
  },
  async saveAudio(path, bytes, contentType) {
    check(await db.storage.from('audio').upload(path, bytes, { contentType, upsert: true }))
  },
  async insertTrack(row) {
    return check(await db.from('tracks').insert(row).select('id').single()) as { id: string }
  },
}

const view = (j: GenJob): GenJobView => ({ id: j.id, title: j.title, status: j.status, error: j.error, duration_sec: j.duration_sec, seed: j.seed, track_id: j.track_id, cost_usd: Number(j.cost_usd), created_at: j.created_at })
const deps = (userId: string) => ({ store: genStore, provider: genKey ? wavespeed(genKey) : null, userId })

const store: Store = {
  generator: {
    create: async (ownerId, body) => view(await createJob(deps(ownerId), body)),
    refresh: async (ownerId, id) => view(await refreshJob(deps(ownerId), id)),
  },
  async findKey(hash) {
    return check(await db.from('agent_keys').select('id, owner_id, name, scopes, revoked_at').eq('key_hash', hash).maybeSingle()) as KeyRow | null
  },
  async touchKey(id) {
    check(await db.from('agent_keys').update({ last_used_at: new Date().toISOString() }).eq('id', id))
  },
  async owner(id) {
    return check(await db.from('profiles').select('id, display_name, slug, role').eq('id', id).maybeSingle()) as Owner | null
  },
  async listTracks({ ownerId, publicOnly, limit }) {
    let q = db.from('tracks').select(TRACK_COLS).order('created_at', { ascending: false }).limit(limit)
    if (ownerId) q = q.eq('owner_id', ownerId)
    if (publicOnly) q = q.eq('is_public', true)
    return check(await q) as TrackRow[]
  },
  async getTrack(id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null
    return check(await db.from('tracks').select(TRACK_COLS).eq('id', id).maybeSingle()) as TrackRow | null
  },
  async updateTrack(id, patch: TrackPatch) {
    return check(await db.from('tracks').update(patch).eq('id', id).select(TRACK_COLS).single()) as TrackRow
  },
  async listSets({ ownerId, publicOnly, limit }) {
    let q = db.from('sets').select(SET_COLS).order('created_at', { ascending: false }).limit(limit)
    if (ownerId) q = q.eq('owner_id', ownerId)
    if (publicOnly) q = q.eq('is_public', true)
    return check(await q) as SetRow[]
  },
  async insertSet(row: NewSet) {
    return check(await db.from('sets').insert(row).select(SET_COLS).single()) as SetRow
  },
  async listShows(from, to) {
    return check(await db.from('radio_shows').select(SHOW_COLS).lt('starts_at', to).gt('ends_at', from).order('starts_at').limit(200)) as ShowRow[]
  },
  async insertShow(row: NewShow) {
    return check(await db.from('radio_shows').insert(row).select(SHOW_COLS).single()) as ShowRow
  },
  async findAgentByKey(keyId) {
    return check(await db.from('agents').select(AGENT_COLS).eq('key_id', keyId).maybeSingle()) as AgentRow | null
  },
  async listEvents(agentId) {
    return check(await db.from('agent_training_events').select(EVENT_COLS).eq('agent_id', agentId).order('created_at').limit(5000)) as TrainingEvent[]
  },
  async insertEvent(row: NewEvent) {
    return check(await db.from('agent_training_events').insert(row).select(EVENT_COLS).single()) as TrainingEvent
  },
}

Deno.serve((req) => handle(req, store))
