// Copyright (c) 2026 KOLAB. All rights reserved.
// Supabase Edge Function "music-gen": the KOLAB studio's music generator (ACE-Step 1.5 via WaveSpeed).
// Deployed with JWT verification on; only the owner (admin) may spend generator credits.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handle, wavespeed, type GenJob, type GenStore } from './core.ts'

const url = Deno.env.get('SUPABASE_URL')!
const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SECRET_KEY')!
const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } })
// Trimmed, quotes and a pasted "Bearer " dropped: a key copied on a phone often carries them.
// The name is matched loosely too (e.g. "wavespeed_api_key" typed in lowercase in the dashboard).
const rawKey = Deno.env.get('WAVESPEED_API_KEY') ??
  Object.entries(Deno.env.toObject()).find(([k]) => /^\W*wave\W*speed\W*api\W*key\W*$/i.test(k.replace(/_/g, ' ')))?.[1]
const key = rawKey?.trim().replace(/^["']|["']$/g, '').replace(/^Bearer\s+/i, '').trim() || undefined

const JOB_COLS = 'id, owner_id, provider, provider_id, title, tags, lyrics, duration_sec, seed, status, error, audio_path, track_id, cost_usd, created_at, updated_at'

function check<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

const store: GenStore = {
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

Deno.serve(async (req) => {
  let userId: string | null = null
  const token = req.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (token && req.method !== 'OPTIONS') {
    const { data } = await db.auth.getUser(token)
    userId = data.user?.id ?? null
  }
  return handle(req, { store, provider: key ? wavespeed(key) : null, userId })
})
