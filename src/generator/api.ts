// Copyright (c) 2026 KOLAB. All rights reserved.
// Browser client for the music-gen edge function.
import type { GenJob } from '../../supabase/functions/music-gen/core.ts'

export type { GenJob }
export interface GenStatus {
  configured: boolean
  provider: string | null
  price_per_sec: number | null
  daily_limit: number
  /** The provider accepted the key (null: not checked). */
  key_ok?: boolean | null
  /** There is money on the provider account (null: not checked). */
  funded?: boolean | null
  provider_status?: number | null
}
export class GenApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}

export const genUrl = (supabaseUrl: string) => supabaseUrl.replace(/\/+$/, '') + '/functions/v1/music-gen'

export class GenApi {
  constructor(
    private base: string,
    private apiKey: string,
    private token: () => Promise<string | null>,
  ) {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await this.token()
    if (!token) throw new GenApiError(401, 'unauthorized', 'Sign in first')
    const r = await fetch(this.base + path, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, apikey: this.apiKey, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    })
    const j = (await r.json().catch(() => null)) as (T & { error?: { code: string; message: string } }) | null
    if (!r.ok) throw new GenApiError(r.status, j?.error?.code ?? 'http', j?.error?.message ?? `HTTP ${r.status}`)
    return j as T
  }

  status() {
    return this.call<GenStatus>('/status')
  }
  async jobs() {
    return (await this.call<{ jobs: GenJob[] }>('/jobs')).jobs
  }
  async create(input: { title: string; tags: string; lyrics: string; duration: number; seed?: number }) {
    return (await this.call<{ job: GenJob }>('/jobs', { method: 'POST', body: JSON.stringify(input) })).job
  }
  async refresh(id: string) {
    return (await this.call<{ job: GenJob }>(`/jobs/${id}`)).job
  }
}
