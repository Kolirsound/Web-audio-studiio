// Copyright (c) 2026 KOLAB. All rights reserved.
// KOLAB music generator core: validation, limits, the provider client and job handling.
// Pure TypeScript with injected store, provider and fetch, so it runs under Deno and in vitest alike.

export type JobStatus = 'queued' | 'running' | 'done' | 'failed'
export interface GenJob {
  id: string
  owner_id: string
  provider: string
  provider_id: string | null
  title: string
  tags: string
  lyrics: string
  duration_sec: number
  seed: number | null
  status: JobStatus
  error: string | null
  audio_path: string | null
  track_id: string | null
  cost_usd: number
  created_at: string
  updated_at: string
}
export type NewJob = Pick<GenJob, 'owner_id' | 'provider' | 'title' | 'tags' | 'lyrics' | 'duration_sec' | 'seed' | 'cost_usd'>

export interface GenStore {
  /** The caller's KOLAB role: listener, resident or admin. */
  role(userId: string): Promise<string | null>
  countSince(userId: string, sinceIso: string): Promise<number>
  insertJob(row: NewJob): Promise<GenJob>
  getJob(id: string, userId: string): Promise<GenJob | null>
  listJobs(userId: string, limit: number): Promise<GenJob[]>
  updateJob(id: string, patch: Partial<GenJob>): Promise<GenJob>
  saveAudio(path: string, bytes: Uint8Array, contentType: string): Promise<void>
  insertTrack(row: { owner_id: string; title: string; artist: string; duration_sec: number; audio_path: string }): Promise<{ id: string }>
}

export interface ProviderResult {
  status: 'running' | 'done' | 'failed'
  url?: string
  error?: string
}
export interface Provider {
  name: string
  /** USD per second of generated audio. */
  pricePerSec: number
  submit(input: { tags: string; lyrics: string; duration: number; seed: number }): Promise<string>
  result(id: string): Promise<ProviderResult>
  /** Checks the key without spending anything: is it accepted, is there money on the account. */
  check?(): Promise<{ keyOk: boolean; funded: boolean; status: number }>
}

export class GenError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}

/** Generations per owner per rolling 24 h: protects the paid account from runaway loops. */
export const DAILY_LIMIT = 120
export const MIN_SEC = 10
export const MAX_SEC = 240
export const MAX_AUDIO_BYTES = 60 * 1024 * 1024

export interface GenInput {
  title: string
  tags: string
  lyrics: string
  duration: number
  seed: number
}

export function parseInput(body: unknown): GenInput {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new GenError(400, 'invalid_input', 'Body must be a JSON object')
  const b = body as Record<string, unknown>
  const text = (k: string, max: number, required: boolean) => {
    const v = b[k]
    if (v === undefined || v === null || v === '') {
      if (required) throw new GenError(400, 'invalid_input', `"${k}" is required`)
      return ''
    }
    if (typeof v !== 'string') throw new GenError(400, 'invalid_input', `"${k}" must be a string`)
    const s = v.trim()
    if (required && !s) throw new GenError(400, 'invalid_input', `"${k}" is required`)
    if (s.length > max) throw new GenError(400, 'invalid_input', `"${k}" is longer than ${max} characters`)
    return s
  }
  const title = text('title', 200, true)
  const tags = text('tags', 600, true)
  const lyrics = text('lyrics', 4000, false) || '[inst]'
  const d = b.duration === undefined ? 180 : Number(b.duration)
  if (!Number.isFinite(d) || d < MIN_SEC || d > MAX_SEC) throw new GenError(400, 'invalid_input', `"duration" must be ${MIN_SEC}–${MAX_SEC} seconds`)
  let seed = -1
  if (b.seed !== undefined && b.seed !== null && b.seed !== '') {
    seed = Number(b.seed)
    if (!Number.isInteger(seed) || seed < -1 || seed > 2_147_483_647) throw new GenError(400, 'invalid_input', '"seed" must be an integer (-1 = random)')
  }
  return { title, tags, lyrics, duration: Math.round(d), seed }
}

/** File extension for the audio the provider returns. */
export function audioExt(contentType: string, url: string): string {
  const ct = contentType.toLowerCase()
  if (ct.includes('wav')) return 'wav'
  if (ct.includes('flac')) return 'flac'
  if (ct.includes('mpeg') || ct.includes('mp3')) return 'mp3'
  const m = url.split('?')[0].match(/\.(mp3|wav|flac|ogg|m4a)$/i)
  return m ? m[1].toLowerCase() : 'mp3'
}

/** WaveSpeed hosted ACE-Step 1.5 (MIT licence model). Docs: wavespeed.ai/docs/docs-api/ace-step-1.5 */
export function wavespeed(key: string, fetchFn: typeof fetch = fetch): Provider {
  const base = 'https://api.wavespeed.ai/api/v3'
  const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }
  return {
    name: 'wavespeed/ace-step-1.5',
    pricePerSec: 0.0003,
    async submit({ tags, lyrics, duration, seed }) {
      // Never retried: a second submit would be a second paid task.
      const r = await fetchFn(`${base}/wavespeed-ai/ace-step-1.5`, { method: 'POST', headers, body: JSON.stringify({ tags, lyrics, duration, seed }) })
      const j = (await r.json().catch(() => null)) as { data?: { id?: string }; message?: string } | null
      if (!r.ok || !j?.data?.id) throw new GenError(502, 'provider_error', `Generator refused the task (${r.status}${j?.message ? `: ${j.message}` : ''})`)
      return j.data.id
    },
    async result(id) {
      const r = await fetchFn(`${base}/predictions/${encodeURIComponent(id)}/result`, { headers })
      if (r.status === 429 || r.status >= 500) return { status: 'running' }
      const j = (await r.json().catch(() => null)) as { data?: { status?: string; outputs?: unknown[]; error?: string } } | null
      const st = j?.data?.status ?? ''
      if (st === 'completed') {
        const out = (j?.data?.outputs ?? []).find((o) => typeof o === 'string') as string | undefined
        return out ? { status: 'done', url: out } : { status: 'failed', error: 'Generator returned no audio' }
      }
      if (['failed', 'cancelled', 'timeout', 'deleted'].includes(st)) return { status: 'failed', error: j?.data?.error || st }
      if (!r.ok) return { status: 'failed', error: `Generator answered ${r.status}` }
      return { status: 'running' }
    },
    async check() {
      const r = await fetchFn(`${base}/balance`, { headers })
      const j = (await r.json().catch(() => null)) as { data?: { balance?: number } } | null
      const balance = Number(j?.data?.balance)
      return { keyOk: r.ok && Number.isFinite(balance), funded: Number.isFinite(balance) && balance > 0, status: r.status }
    },
  }
}

export interface Deps {
  store: GenStore
  provider: Provider | null
  userId: string | null
  fetchFn?: typeof fetch
  now?: number
}

async function caller(d: Deps): Promise<string> {
  if (!d.userId) throw new GenError(401, 'unauthorized', 'Sign in first')
  const role = await d.store.role(d.userId)
  if (role !== 'admin') throw new GenError(403, 'forbidden', 'Only the KOLAB owner (admin) can spend generator credits')
  return d.userId
}

export async function createJob(d: Deps, body: unknown): Promise<GenJob> {
  const uid = await caller(d)
  if (!d.provider) throw new GenError(503, 'not_configured', 'The generator is not connected yet: add the WAVESPEED_API_KEY secret')
  const input = parseInput(body)
  const now = d.now ?? Date.now()
  if ((await d.store.countSince(uid, new Date(now - 86_400_000).toISOString())) >= DAILY_LIMIT) throw new GenError(429, 'limit', `Daily limit of ${DAILY_LIMIT} generations reached`)
  const job = await d.store.insertJob({
    owner_id: uid,
    provider: d.provider.name,
    title: input.title,
    tags: input.tags,
    lyrics: input.lyrics,
    duration_sec: input.duration,
    seed: input.seed,
    cost_usd: Math.round(input.duration * d.provider.pricePerSec * 10000) / 10000,
  })
  try {
    const pid = await d.provider.submit({ tags: input.tags, lyrics: input.lyrics, duration: input.duration, seed: input.seed })
    return await d.store.updateJob(job.id, { provider_id: pid, status: 'running', updated_at: new Date(now).toISOString() })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Generator error'
    await d.store.updateJob(job.id, { status: 'failed', error: msg, cost_usd: 0, updated_at: new Date(now).toISOString() })
    throw e instanceof GenError ? e : new GenError(502, 'provider_error', msg)
  }
}

/** A job's state; a running job is refreshed from the provider and, once done, saved as a private KOLAB track. */
export async function refreshJob(d: Deps, id: string): Promise<GenJob> {
  const uid = await caller(d)
  const job = await d.store.getJob(id, uid)
  if (!job) throw new GenError(404, 'not_found', 'No such generation')
  if (job.status !== 'running' || !job.provider_id || !d.provider) return job
  const now = new Date(d.now ?? Date.now()).toISOString()
  const res = await d.provider.result(job.provider_id)
  if (res.status === 'running') return job
  if (res.status === 'failed' || !res.url) return d.store.updateJob(job.id, { status: 'failed', error: res.error ?? 'Generation failed', updated_at: now })
  const fetchFn = d.fetchFn ?? fetch
  const audio = await fetchFn(res.url)
  if (!audio.ok) return d.store.updateJob(job.id, { status: 'failed', error: `Could not download the audio (${audio.status})`, updated_at: now })
  const bytes = new Uint8Array(await audio.arrayBuffer())
  if (bytes.byteLength > MAX_AUDIO_BYTES) return d.store.updateJob(job.id, { status: 'failed', error: 'Audio file too large', updated_at: now })
  const ct = audio.headers.get('content-type') ?? ''
  const ext = audioExt(ct, res.url)
  const path = `${uid}/generated/${job.id}.${ext}`
  await d.store.saveAudio(path, bytes, ext === 'mp3' ? 'audio/mpeg' : `audio/${ext}`)
  const track = await d.store.insertTrack({ owner_id: uid, title: job.title, artist: 'KOLAB', duration_sec: job.duration_sec, audio_path: path })
  return d.store.updateJob(job.id, { status: 'done', audio_path: path, track_id: track.id, updated_at: now })
}

export const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } })

/** Routes: GET /health (public), GET /status, GET /jobs, POST /jobs, GET /jobs/:id (refreshes a running job). */
export async function handle(req: Request, d: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  const url = new URL(req.url)
  const i = url.pathname.indexOf('/music-gen')
  const path = '/' + (i >= 0 ? url.pathname.slice(i + '/music-gen'.length) : url.pathname).replace(/^\/+|\/+$/g, '')
  try {
    // Public, spends nothing and reveals no amounts: lets the owner (and setup checks) see that the key works.
    if (path === '/health' && req.method === 'GET') {
      if (!d.provider) return json(200, { configured: false, key_ok: false, funded: false })
      const c = d.provider.check ? await d.provider.check() : null
      return json(200, { configured: true, key_ok: c?.keyOk ?? null, funded: c?.funded ?? null, provider_status: c?.status ?? null })
    }
    if (path === '/status' && req.method === 'GET') {
      await caller(d)
      const c = d.provider?.check ? await d.provider.check().catch(() => null) : null
      return json(200, {
        configured: !!d.provider,
        provider: d.provider?.name ?? null,
        price_per_sec: d.provider?.pricePerSec ?? null,
        daily_limit: DAILY_LIMIT,
        key_ok: c?.keyOk ?? null,
        funded: c?.funded ?? null,
        provider_status: c?.status ?? null,
      })
    }
    if (path === '/jobs' && req.method === 'GET') {
      const uid = await caller(d)
      return json(200, { jobs: await d.store.listJobs(uid, 50) })
    }
    if (path === '/jobs' && req.method === 'POST') {
      const text = await req.text()
      if (text.length > 20_000) throw new GenError(413, 'too_large', 'Body too large')
      let body: unknown
      try {
        body = JSON.parse(text || '{}')
      } catch {
        throw new GenError(400, 'invalid_json', 'Body is not valid JSON')
      }
      return json(201, { job: await createJob(d, body) })
    }
    const m = path.match(/^\/jobs\/([0-9a-f-]{36})$/i)
    if (m && req.method === 'GET') return json(200, { job: await refreshJob(d, m[1]) })
    return json(404, { error: { code: 'not_found', message: `No route ${req.method} ${path}` } })
  } catch (e) {
    if (e instanceof GenError) return json(e.status, { error: { code: e.code, message: e.message } })
    console.error(e)
    return json(500, { error: { code: 'internal', message: 'Internal error' } })
  }
}
