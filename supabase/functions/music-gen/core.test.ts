// Copyright (c) 2026 KOLAB. All rights reserved.
import { describe, expect, it } from 'vitest'
import { audioExt, createJob, DAILY_LIMIT, handle, parseInput, refreshJob, wavespeed, type GenJob, type GenStore, type Provider } from './core'

const UID = '11111111-1111-1111-1111-111111111111'
const NOW = Date.parse('2026-12-18T05:00:00Z')

function memStore(role = 'admin') {
  const jobs: GenJob[] = []
  const files: Record<string, { bytes: Uint8Array; type: string }> = {}
  const tracks: { id: string; title: string; audio_path: string }[] = []
  const store: GenStore = {
    async role() { return role },
    async countSince(u, since) { return jobs.filter((j) => j.owner_id === u && j.created_at >= since).length },
    async insertJob(row) {
      const j: GenJob = { id: crypto.randomUUID(), provider_id: null, status: 'queued', error: null, audio_path: null, track_id: null, created_at: new Date(NOW).toISOString(), updated_at: new Date(NOW).toISOString(), ...row }
      jobs.push(j)
      return j
    },
    async getJob(id, u) { return jobs.find((j) => j.id === id && j.owner_id === u) ?? null },
    async listJobs(u) { return jobs.filter((j) => j.owner_id === u) },
    async updateJob(id, patch) { const j = jobs.find((x) => x.id === id)!; Object.assign(j, patch); return j },
    async saveAudio(path, bytes, type) { files[path] = { bytes, type } },
    async insertTrack(row) { const t = { id: crypto.randomUUID(), ...row }; tracks.push(t); return t },
  }
  return { store, jobs, files, tracks }
}

function fakeProvider(results: Provider['result'] extends (id: string) => Promise<infer T> ? T[] : never): Provider & { submitted: unknown[] } {
  const submitted: unknown[] = []
  return {
    name: 'fake',
    pricePerSec: 0.0003,
    submitted,
    async submit(input) { submitted.push(input); return 'p-1' },
    async result() { return results.shift() ?? { status: 'running' } },
  }
}
const audioFetch = (async () => new Response(new Uint8Array([73, 68, 51, 4]), { headers: { 'content-type': 'audio/mpeg' } })) as unknown as typeof fetch

describe('music-gen input', () => {
  it('validates and defaults', () => {
    expect(parseInput({ title: ' Kutia ', tags: 'house' })).toEqual({ title: 'Kutia', tags: 'house', lyrics: '[inst]', duration: 180, seed: -1 })
    expect(() => parseInput({ title: 'x' })).toThrow(/tags/)
    expect(() => parseInput({ title: 'x', tags: 'y', duration: 500 })).toThrow(/duration/)
    expect(() => parseInput({ title: 'x', tags: 'y', seed: 1.5 })).toThrow(/seed/)
    expect(() => parseInput([])).toThrow(/object/)
  })
  it('picks the file extension', () => {
    expect(audioExt('audio/mpeg', 'https://x/a')).toBe('mp3')
    expect(audioExt('audio/wav', 'https://x/a')).toBe('wav')
    expect(audioExt('application/octet-stream', 'https://x/a.flac?sig=1')).toBe('flac')
  })
})

describe('music-gen jobs', () => {
  it('only the admin can spend credits', async () => {
    const { store } = memStore('resident')
    await expect(createJob({ store, provider: fakeProvider([]), userId: UID, now: NOW }, { title: 'a', tags: 'b' })).rejects.toMatchObject({ status: 403 })
    await expect(createJob({ store, provider: fakeProvider([]), userId: null, now: NOW }, { title: 'a', tags: 'b' })).rejects.toMatchObject({ status: 401 })
  })
  it('says when no API key is configured', async () => {
    const { store } = memStore()
    await expect(createJob({ store, provider: null, userId: UID, now: NOW }, { title: 'a', tags: 'b' })).rejects.toMatchObject({ status: 503, code: 'not_configured' })
  })
  it('submits, polls, saves the audio as a private track', async () => {
    const m = memStore()
    const p = fakeProvider([{ status: 'running' }, { status: 'done', url: 'https://cdn.example/out.mp3' }])
    const d = { store: m.store, provider: p, userId: UID, now: NOW, fetchFn: audioFetch }
    const job = await createJob(d, { title: 'Kutia i med', tags: 'ukrainian ethno house, 120 bpm', lyrics: '[chorus] Kutia i med', duration: 210, seed: 7 })
    expect(job.status).toBe('running')
    expect(job.cost_usd).toBeCloseTo(0.063, 4)
    expect(p.submitted[0]).toEqual({ tags: 'ukrainian ethno house, 120 bpm', lyrics: '[chorus] Kutia i med', duration: 210, seed: 7 })
    expect((await refreshJob(d, job.id)).status).toBe('running')
    const done = await refreshJob(d, job.id)
    expect(done.status).toBe('done')
    expect(done.audio_path).toBe(`${UID}/generated/${job.id}.mp3`)
    expect(m.files[done.audio_path!].type).toBe('audio/mpeg')
    expect(m.tracks[0]).toMatchObject({ title: 'Kutia i med', audio_path: done.audio_path })
    expect(done.track_id).toBe(m.tracks[0].id)
  })
  it('marks failures and refunds the estimate when submit fails', async () => {
    const m = memStore()
    const p: Provider = { name: 'x', pricePerSec: 0.0003, submit: async () => { throw new Error('boom') }, result: async () => ({ status: 'running' }) }
    await expect(createJob({ store: m.store, provider: p, userId: UID, now: NOW }, { title: 'a', tags: 'b' })).rejects.toMatchObject({ status: 502 })
    expect(m.jobs[0]).toMatchObject({ status: 'failed', cost_usd: 0 })
    const q = fakeProvider([{ status: 'failed', error: 'timeout' }])
    const job = await createJob({ store: m.store, provider: q, userId: UID, now: NOW }, { title: 'a', tags: 'b' })
    expect(await refreshJob({ store: m.store, provider: q, userId: UID, now: NOW }, job.id)).toMatchObject({ status: 'failed', error: 'timeout' })
  })
  it('enforces the daily limit', async () => {
    const m = memStore()
    const p = fakeProvider([])
    for (let i = 0; i < DAILY_LIMIT; i++) await m.store.insertJob({ owner_id: UID, provider: 'x', title: 't', tags: 't', lyrics: '', duration_sec: 10, seed: -1, cost_usd: 0 })
    await expect(createJob({ store: m.store, provider: p, userId: UID, now: NOW }, { title: 'a', tags: 'b' })).rejects.toMatchObject({ status: 429 })
  })
})

describe('music-gen HTTP', () => {
  it('routes status, create and refresh', async () => {
    const m = memStore()
    const d = { store: m.store, provider: fakeProvider([]), userId: UID, now: NOW }
    const base = 'https://x.supabase.co/functions/v1/music-gen'
    const st = await (await handle(new Request(`${base}/status`), d)).json()
    expect(st).toMatchObject({ configured: true, price_per_sec: 0.0003 })
    const created = await handle(new Request(`${base}/jobs`, { method: 'POST', body: JSON.stringify({ title: 'a', tags: 'b', duration: 30 }) }), d)
    expect(created.status).toBe(201)
    const { job } = await created.json()
    expect((await (await handle(new Request(`${base}/jobs/${job.id}`), d)).json()).job.id).toBe(job.id)
    expect((await (await handle(new Request(`${base}/jobs`), d)).json()).jobs).toHaveLength(1)
    expect((await handle(new Request(`${base}/jobs`, { method: 'POST', body: '{' }), d)).status).toBe(400)
    expect((await handle(new Request(`${base}/nope`), d)).status).toBe(404)
    expect((await handle(new Request(`${base}/status`), { ...d, userId: null })).status).toBe(401)
  })
})

describe('wavespeed client', () => {
  it('submits and reads results in the documented shape', async () => {
    const calls: { url: string; init?: RequestInit }[] = []
    const replies = [
      new Response(JSON.stringify({ code: 200, data: { id: 'task-9', status: 'created', outputs: [] } })),
      new Response(JSON.stringify({ data: { status: 'processing', outputs: [] } })),
      new Response(JSON.stringify({ data: { status: 'completed', outputs: ['https://cdn/x.mp3'] } })),
      new Response('busy', { status: 429 }),
      new Response(JSON.stringify({ data: { status: 'failed', error: 'bad tags' } })),
    ]
    const f = (async (url: string, init?: RequestInit) => { calls.push({ url, init }); return replies.shift()! }) as unknown as typeof fetch
    const ws = wavespeed('k', f)
    expect(await ws.submit({ tags: 'a', lyrics: '[inst]', duration: 60, seed: -1 })).toBe('task-9')
    expect(calls[0].url).toBe('https://api.wavespeed.ai/api/v3/wavespeed-ai/ace-step-1.5')
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer k')
    expect(await ws.result('task-9')).toEqual({ status: 'running' })
    expect(calls[1].url).toBe('https://api.wavespeed.ai/api/v3/predictions/task-9/result')
    expect(await ws.result('task-9')).toEqual({ status: 'done', url: 'https://cdn/x.mp3' })
    expect(await ws.result('task-9')).toEqual({ status: 'running' })
    expect(await ws.result('task-9')).toEqual({ status: 'failed', error: 'bad tags' })
  })

  it('checks the key on the balance endpoint without spending', async () => {
    const replies = [
      new Response(JSON.stringify({ code: 200, data: { balance: 5 } })),
      new Response(JSON.stringify({ code: 401, message: 'Unauthorized' }), { status: 401 }),
      new Response(JSON.stringify({ code: 200, data: { balance: 0 } })),
    ]
    const urls: string[] = []
    const f = (async (url: string) => { urls.push(url); return replies.shift()! }) as unknown as typeof fetch
    const ws = wavespeed('k', f)
    expect(await ws.check!()).toEqual({ keyOk: true, funded: true, status: 200 })
    expect(urls[0]).toBe('https://api.wavespeed.ai/api/v3/balance')
    expect(await ws.check!()).toEqual({ keyOk: false, funded: false, status: 401 })
    expect(await ws.check!()).toEqual({ keyOk: true, funded: false, status: 200 })
    const base = 'https://x.supabase.co/functions/v1/music-gen'
    const m = memStore('listener')
    const h = await (await handle(new Request(`${base}/health`), { store: m.store, provider: wavespeed('k', (async () => new Response(JSON.stringify({ data: { balance: 3.2 } }))) as unknown as typeof fetch), userId: null })).json()
    expect(h).toEqual({ configured: true, key_ok: true, funded: true, provider_status: 200 })
    expect(await (await handle(new Request(`${base}/health`), { store: m.store, provider: null, userId: null })).json()).toEqual({ configured: false, key_ok: false, funded: false })
  })
})
