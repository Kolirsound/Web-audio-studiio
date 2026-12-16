// Copyright (c) 2026 KOLAB. All rights reserved.
// KOLAB Agents API core: key auth, scopes, operations, REST routing and an MCP (JSON-RPC) endpoint.
// Pure TypeScript with an injected Store, so it runs under Deno (edge function) and in vitest alike.

export const SCOPES = ['read', 'tracks:write', 'sets:write', 'radio:write'] as const
export type Scope = (typeof SCOPES)[number]
export type Role = 'listener' | 'resident' | 'admin'

export interface KeyRow {
  id: string
  owner_id: string
  name: string
  scopes: string[]
  revoked_at: string | null
}
export interface Owner {
  id: string
  display_name: string
  slug: string | null
  role: Role
}
export interface TrackRow {
  id: string
  owner_id: string
  title: string
  artist: string
  bpm: number | null
  musical_key: string | null
  duration_sec: number | null
  is_public: boolean
  created_at: string
}
export interface TracklistItem {
  at?: number
  artist: string
  title: string
}
export interface SetRow {
  id: string
  owner_id: string
  title: string
  description: string
  tracklist: TracklistItem[]
  recorded_at: string | null
  is_public: boolean
  created_at: string
}
export interface ShowRow {
  id: string
  host_id: string
  title: string
  description: string
  starts_at: string
  ends_at: string
  stream_url: string | null
  status: string
}
export type TrackPatch = Partial<Pick<TrackRow, 'title' | 'artist' | 'bpm' | 'musical_key' | 'is_public'>>
export type NewSet = Omit<SetRow, 'id' | 'created_at'>
export type NewShow = Omit<ShowRow, 'id' | 'status'>

/** Database access. The edge function implements it with the service role; tests use memory. */
export interface Store {
  findKey(hash: string): Promise<KeyRow | null>
  touchKey(id: string): Promise<void>
  owner(id: string): Promise<Owner | null>
  listTracks(q: { ownerId?: string; publicOnly?: boolean; limit: number }): Promise<TrackRow[]>
  getTrack(id: string): Promise<TrackRow | null>
  updateTrack(id: string, patch: TrackPatch): Promise<TrackRow>
  listSets(q: { ownerId?: string; publicOnly?: boolean; limit: number }): Promise<SetRow[]>
  insertSet(row: NewSet): Promise<SetRow>
  listShows(fromIso: string, toIso: string): Promise<ShowRow[]>
  insertShow(row: NewShow): Promise<ShowRow>
}

export interface Ctx {
  key: KeyRow
  owner: Owner
  store: Store
  now: number
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}

export const KEY_PREFIX = 'kolab_'
export const KEY_RE = /^kolab_[A-Za-z0-9]{32}$/

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** The key from "Authorization: Bearer kolab_…", a bare "Authorization: kolab_…", or "X-API-Key: kolab_…". */
export function keyFromHeaders(h: Headers): string | null {
  const auth = h.get('authorization')?.trim() ?? ''
  const bearer = auth.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (bearer) return `Bearer ${bearer}`
  if (KEY_RE.test(auth)) return `Bearer ${auth}`
  const x = (h.get('x-api-key') ?? h.get('x-auth-token'))?.trim()
  return x ? `Bearer ${x}` : null
}

export async function authenticate(header: string | null, store: Store): Promise<{ key: KeyRow; owner: Owner }> {
  const token = header?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? ''
  if (!KEY_RE.test(token)) throw new ApiError(401, 'unauthorized', 'Missing or malformed agent key (Authorization: Bearer kolab_...)')
  const key = await store.findKey(await sha256Hex(token))
  if (!key || key.revoked_at) throw new ApiError(401, 'unauthorized', 'Unknown or revoked agent key')
  const owner = await store.owner(key.owner_id)
  if (!owner) throw new ApiError(401, 'unauthorized', 'Key owner no longer exists')
  return { key, owner }
}

// ---------- input helpers ----------

type Input = Record<string, unknown>

function str(input: Input, name: string, opts: { required?: boolean; max: number }): string | undefined {
  const v = input[name]
  if (v === undefined || v === null || v === '') {
    if (opts.required) throw new ApiError(400, 'invalid_input', `"${name}" is required`)
    return undefined
  }
  if (typeof v !== 'string') throw new ApiError(400, 'invalid_input', `"${name}" must be a string`)
  const s = v.trim()
  if (opts.required && !s) throw new ApiError(400, 'invalid_input', `"${name}" is required`)
  if (s.length > opts.max) throw new ApiError(400, 'invalid_input', `"${name}" is longer than ${opts.max} characters`)
  return s
}

function num(input: Input, name: string, min: number, max: number): number | null | undefined {
  const v = input[name]
  if (v === undefined) return undefined
  if (v === null) return null
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) throw new ApiError(400, 'invalid_input', `"${name}" must be a number from ${min} to ${max}`)
  return n
}

function bool(input: Input, name: string): boolean | undefined {
  const v = input[name]
  if (v === undefined) return undefined
  if (v === true || v === 'true') return true
  if (v === false || v === 'false') return false
  throw new ApiError(400, 'invalid_input', `"${name}" must be true or false`)
}

function date(input: Input, name: string, required: boolean): string | undefined {
  const s = str(input, name, { required, max: 40 })
  if (s === undefined) return undefined
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) throw new ApiError(400, 'invalid_input', `"${name}" must be an ISO 8601 date-time`)
  return d.toISOString()
}

const limitOf = (input: Input) => num(input, 'limit', 1, 100) ?? 50

function whose(input: Input): 'mine' | 'public' {
  const v = input.scope ?? 'mine'
  if (v !== 'mine' && v !== 'public') throw new ApiError(400, 'invalid_input', '"scope" must be "mine" or "public"')
  return v
}

export function parseTracklistInput(v: unknown): TracklistItem[] {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v)) throw new ApiError(400, 'invalid_input', '"tracklist" must be an array of {artist, title, at?}')
  if (v.length > 300) throw new ApiError(400, 'invalid_input', '"tracklist" has more than 300 items')
  return v.map((item, i) => {
    if (typeof item !== 'object' || item === null) throw new ApiError(400, 'invalid_input', `tracklist[${i}] must be an object`)
    const o = item as Input
    const artist = typeof o.artist === 'string' ? o.artist.trim().slice(0, 200) : ''
    const title = typeof o.title === 'string' ? o.title.trim().slice(0, 200) : ''
    if (!title) throw new ApiError(400, 'invalid_input', `tracklist[${i}].title is required`)
    const out: TracklistItem = { artist, title }
    if (o.at !== undefined && o.at !== null) {
      if (typeof o.at !== 'number' || !Number.isFinite(o.at) || o.at < 0 || o.at > 86_400) throw new ApiError(400, 'invalid_input', `tracklist[${i}].at must be seconds from the start`)
      out.at = Math.round(o.at)
    }
    return out
  })
}

const overlaps = (a: { starts_at: string; ends_at: string }, b: { starts_at: string; ends_at: string }) =>
  Date.parse(a.starts_at) < Date.parse(b.ends_at) && Date.parse(b.starts_at) < Date.parse(a.ends_at)

// ---------- operations ----------

export interface Operation {
  name: string
  title: string
  description: string
  scope: Scope
  /** Write operations also need the key owner to be a resident or admin at call time. */
  resident: boolean
  inputSchema: Record<string, unknown>
  run(ctx: Ctx, input: Input): Promise<unknown>
}

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false })
const S = (description: string, extra: Record<string, unknown> = {}) => ({ type: 'string', description, ...extra })
const scopeProp = { type: 'string', enum: ['mine', 'public'], description: 'mine = the key owner\'s items (default), public = everything published on KOLAB' }
const limitProp = { type: 'integer', minimum: 1, maximum: 100, description: 'Max items, default 50' }

export const OPERATIONS: Operation[] = [
  {
    name: 'whoami',
    title: 'Who am I',
    description: 'Returns the KOLAB profile that owns this agent key, its role and the key\'s scopes.',
    scope: 'read',
    resident: false,
    inputSchema: obj({}),
    async run(ctx) {
      const { id, display_name, slug, role } = ctx.owner
      return { profile: { id, display_name, slug, role }, key: { name: ctx.key.name, scopes: ctx.key.scopes } }
    },
  },
  {
    name: 'list_tracks',
    title: 'List tracks',
    description: 'Lists tracks with title, artist, BPM, musical key and duration. Audio files are not returned.',
    scope: 'read',
    resident: false,
    inputSchema: obj({ scope: scopeProp, limit: limitProp }),
    async run(ctx, input) {
      const limit = limitOf(input)
      const tracks = whose(input) === 'mine' ? await ctx.store.listTracks({ ownerId: ctx.owner.id, limit }) : await ctx.store.listTracks({ publicOnly: true, limit })
      return { tracks }
    },
  },
  {
    name: 'update_track',
    title: 'Update track metadata',
    description: 'Edits metadata of one of the key owner\'s tracks: title, artist, BPM, musical key (e.g. "8A" or "Am"), and whether it is public.',
    scope: 'tracks:write',
    resident: true,
    inputSchema: obj(
      {
        id: S('Track id'),
        title: S('Title', { maxLength: 200 }),
        artist: S('Artist', { maxLength: 200 }),
        bpm: { type: ['number', 'null'], minimum: 40, maximum: 250 },
        musical_key: { type: ['string', 'null'], maxLength: 8, description: 'Camelot (8A) or classic (Am) notation' },
        is_public: { type: 'boolean' },
      },
      ['id'],
    ),
    async run(ctx, input) {
      const id = str(input, 'id', { required: true, max: 64 })!
      const track = await ctx.store.getTrack(id)
      if (!track || (track.owner_id !== ctx.owner.id && ctx.owner.role !== 'admin')) throw new ApiError(404, 'not_found', 'No such track among yours')
      const patch: TrackPatch = {}
      const title = str(input, 'title', { max: 200 })
      if (title !== undefined) patch.title = title
      const artist = str(input, 'artist', { max: 200 })
      if (artist !== undefined) patch.artist = artist
      const bpm = num(input, 'bpm', 40, 250)
      if (bpm !== undefined) patch.bpm = bpm === null ? null : Math.round(bpm * 100) / 100
      if (input.musical_key === null) patch.musical_key = null
      else {
        const key = str(input, 'musical_key', { max: 8 })
        if (key !== undefined) {
          if (!/^(?:(?:[1-9]|1[0-2])[AB]|[A-G][#b]?m?)$/.test(key)) throw new ApiError(400, 'invalid_input', '"musical_key" must look like 8A or Am')
          patch.musical_key = key
        }
      }
      const pub = bool(input, 'is_public')
      if (pub !== undefined) patch.is_public = pub
      if (!Object.keys(patch).length) throw new ApiError(400, 'invalid_input', 'Nothing to update')
      return { track: await ctx.store.updateTrack(id, patch) }
    },
  },
  {
    name: 'list_sets',
    title: 'List DJ sets',
    description: 'Lists DJ sets with description and tracklist.',
    scope: 'read',
    resident: false,
    inputSchema: obj({ scope: scopeProp, limit: limitProp }),
    async run(ctx, input) {
      const limit = limitOf(input)
      const sets = whose(input) === 'mine' ? await ctx.store.listSets({ ownerId: ctx.owner.id, limit }) : await ctx.store.listSets({ publicOnly: true, limit })
      return { sets }
    },
  },
  {
    name: 'create_set',
    title: 'Create a DJ set entry',
    description: 'Creates a DJ set entry (without audio) for the key owner: title, description and tracklist. Audio can be attached later in the cabinet.',
    scope: 'sets:write',
    resident: true,
    inputSchema: obj(
      {
        title: S('Set title', { maxLength: 200 }),
        description: S('Description', { maxLength: 4000 }),
        tracklist: {
          type: 'array',
          maxItems: 300,
          items: obj({ artist: S('Artist'), title: S('Track title'), at: { type: 'number', description: 'Seconds from the start of the set' } }, ['title']),
        },
        recorded_at: S('When the set was recorded, ISO 8601', { format: 'date-time' }),
        is_public: { type: 'boolean', description: 'Publish right away (default false)' },
      },
      ['title'],
    ),
    async run(ctx, input) {
      const row: NewSet = {
        owner_id: ctx.owner.id,
        title: str(input, 'title', { required: true, max: 200 })!,
        description: str(input, 'description', { max: 4000 }) ?? '',
        tracklist: parseTracklistInput(input.tracklist),
        recorded_at: date(input, 'recorded_at', false) ?? null,
        is_public: bool(input, 'is_public') ?? false,
      }
      return { set: await ctx.store.insertSet(row) }
    },
  },
  {
    name: 'radio_schedule',
    title: 'Radio schedule',
    description: 'Lists KOLAB radio shows from now for the next N days (default 7, max 31), with host and stream link.',
    scope: 'read',
    resident: false,
    inputSchema: obj({ days: { type: 'integer', minimum: 1, maximum: 31 } }),
    async run(ctx, input) {
      const days = num(input, 'days', 1, 31) ?? 7
      const from = new Date(ctx.now - 12 * 3_600_000).toISOString()
      const to = new Date(ctx.now + days * 86_400_000).toISOString()
      const shows = (await ctx.store.listShows(from, to)).filter((s) => Date.parse(s.ends_at) > ctx.now)
      return { shows }
    },
  },
  {
    name: 'create_show',
    title: 'Schedule a radio show',
    description: 'Puts a show hosted by the key owner on the KOLAB radio schedule. Times are ISO 8601; up to 12 hours; must not overlap another show.',
    scope: 'radio:write',
    resident: true,
    inputSchema: obj(
      {
        title: S('Show title', { maxLength: 200 }),
        description: S('Description', { maxLength: 2000 }),
        starts_at: S('Start, ISO 8601 with time zone', { format: 'date-time' }),
        ends_at: S('End, ISO 8601 with time zone', { format: 'date-time' }),
        stream_url: S('https:// link to the live stream (optional)', { format: 'uri' }),
      },
      ['title', 'starts_at', 'ends_at'],
    ),
    async run(ctx, input) {
      const title = str(input, 'title', { required: true, max: 200 })!
      const starts = date(input, 'starts_at', true)!
      const ends = date(input, 'ends_at', true)!
      const len = Date.parse(ends) - Date.parse(starts)
      if (len <= 0) throw new ApiError(400, 'invalid_input', '"ends_at" must be after "starts_at"')
      if (len > 12 * 3_600_000) throw new ApiError(400, 'invalid_input', 'A show can last at most 12 hours')
      if (Date.parse(ends) <= ctx.now) throw new ApiError(400, 'invalid_input', 'The show is already over')
      const stream = str(input, 'stream_url', { max: 500 })
      if (stream && !/^https:\/\/\S+$/i.test(stream)) throw new ApiError(400, 'invalid_input', '"stream_url" must be an https:// link')
      const clash = (await ctx.store.listShows(new Date(Date.parse(starts) - 86_400_000).toISOString(), ends)).find((s) => s.status !== 'ended' && overlaps(s, { starts_at: starts, ends_at: ends }))
      if (clash) throw new ApiError(409, 'conflict', `Overlaps "${clash.title}" (${clash.starts_at} – ${clash.ends_at})`)
      const show = await ctx.store.insertShow({ host_id: ctx.owner.id, title, description: str(input, 'description', { max: 2000 }) ?? '', starts_at: starts, ends_at: ends, stream_url: stream ?? null })
      return { show }
    },
  },
]

const byName = new Map(OPERATIONS.map((o) => [o.name, o]))

export async function runOperation(ctx: Ctx, name: string, input: Input): Promise<unknown> {
  const op = byName.get(name)
  if (!op) throw new ApiError(404, 'not_found', `Unknown operation "${name}"`)
  if (!ctx.key.scopes.includes(op.scope)) throw new ApiError(403, 'forbidden', `This key lacks the "${op.scope}" scope`)
  if (op.resident && ctx.owner.role === 'listener') throw new ApiError(403, 'forbidden', 'Only residents and admins can change content')
  return op.run(ctx, input)
}

/** Operations the key may call: what MCP tools/list shows. */
export const allowedOperations = (ctx: Pick<Ctx, 'key' | 'owner'>) => OPERATIONS.filter((o) => ctx.key.scopes.includes(o.scope) && !(o.resident && ctx.owner.role === 'listener'))

// ---------- REST ----------

interface Route {
  method: string
  path: RegExp
  op: string
}
const ROUTES: Route[] = [
  { method: 'GET', path: /^\/me$/, op: 'whoami' },
  { method: 'GET', path: /^\/tracks$/, op: 'list_tracks' },
  { method: 'PATCH', path: /^\/tracks\/(?<id>[^/]+)$/, op: 'update_track' },
  { method: 'GET', path: /^\/sets$/, op: 'list_sets' },
  { method: 'POST', path: /^\/sets$/, op: 'create_set' },
  { method: 'GET', path: /^\/radio\/schedule$/, op: 'radio_schedule' },
  { method: 'POST', path: /^\/radio\/shows$/, op: 'create_show' },
]

/** Path after the function name: "/functions/v1/agents-api/tracks" and "/agents-api/tracks" both give "/tracks". */
export function subPath(pathname: string): string {
  const i = pathname.indexOf('/agents-api')
  const rest = i >= 0 ? pathname.slice(i + '/agents-api'.length) : pathname
  return '/' + rest.replace(/^\/+|\/+$/g, '')
}

export const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-api-key, x-auth-token, content-type, accept, mcp-protocol-version, mcp-session-id, mcp-method, mcp-name, x-client-info, apikey',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
  'Access-Control-Expose-Headers': 'mcp-protocol-version',
}

const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', ...extra } })

const apiErr = (e: unknown) => {
  if (e instanceof ApiError) return json(e.status, { error: { code: e.code, message: e.message } })
  console.error(e)
  return json(500, { error: { code: 'internal', message: 'Internal error' } })
}

async function readJson(req: Request): Promise<unknown> {
  const text = await req.text()
  if (text.length > 256_000) throw new ApiError(413, 'too_large', 'Body larger than 256 KB')
  if (!text.trim()) return {}
  try {
    return JSON.parse(text)
  } catch {
    throw new ApiError(400, 'invalid_json', 'Body is not valid JSON')
  }
}

export const INDEX = {
  name: 'KOLAB Agents API',
  version: '1.0.0',
  auth: 'Authorization: Bearer kolab_... or X-API-Key: kolab_... (create a key in the KOLAB cabinet, block "AI agents")',
  mcp: 'POST /mcp (Model Context Protocol, Streamable HTTP, JSON responses)',
  rest: ROUTES.map((r) => `${r.method} ${r.path.source.replace(/^\^\\?|\$$/g, '').replace(/\\\//g, '/').replace('(?<id>[^/]+)', ':id')} → ${r.op}`),
  scopes: SCOPES,
}

export async function handle(req: Request, store: Store, now = Date.now()): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  const url = new URL(req.url)
  const path = subPath(url.pathname)
  if (path === '/' && req.method === 'GET') return json(200, INDEX)
  if (path === '/mcp') {
    if (req.method !== 'POST') return json(405, { error: { code: 'method_not_allowed', message: 'MCP endpoint accepts POST only (no SSE stream)' } }, { Allow: 'POST, OPTIONS' })
    return handleMcp(req, store, now)
  }
  const route = ROUTES.find((r) => r.method === req.method && r.path.test(path))
  if (!route) {
    const known = ROUTES.some((r) => r.path.test(path))
    return known ? json(405, { error: { code: 'method_not_allowed', message: `${req.method} not allowed here` } }) : json(404, { error: { code: 'not_found', message: `No route ${path}` } })
  }
  try {
    const auth = await authenticate(keyFromHeaders(req.headers), store)
    const ctx: Ctx = { ...auth, store, now }
    const input: Input = Object.fromEntries(url.searchParams)
    if (req.method !== 'GET') {
      const body = await readJson(req)
      if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new ApiError(400, 'invalid_input', 'Body must be a JSON object')
      Object.assign(input, body)
    }
    const id = path.match(route.path)?.groups?.id
    if (id) input.id = decodeURIComponent(id)
    const result = await runOperation(ctx, route.op, input)
    await store.touchKey(auth.key.id).catch(() => {})
    return json(route.method === 'POST' ? 201 : 200, result)
  } catch (e) {
    return apiErr(e)
  }
}

// ---------- MCP ----------

export const MCP_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26']
const SERVER_INFO = { name: 'kolab-agents', title: 'KOLAB OnePlatform', version: '1.0.0' }
const INSTRUCTIONS =
  'Tools for the KOLAB music platform: read the owner\'s tracks and DJ sets, the radio schedule, and (with write scopes) edit track metadata, add DJ set entries and schedule radio shows. Times are ISO 8601.'

type Id = string | number | null
const rpcOk = (id: Id, result: unknown) => ({ jsonrpc: '2.0', id, result })
const rpcErr = (id: Id, code: number, message: string, data?: unknown) => ({ jsonrpc: '2.0', id, error: data === undefined ? { code, message } : { code, message, data } })

async function handleMcp(req: Request, store: Store, now: number): Promise<Response> {
  let msg: unknown
  try {
    msg = await readJson(req)
  } catch {
    return json(400, rpcErr(null, -32700, 'Parse error'))
  }
  if (Array.isArray(msg)) return json(400, rpcErr(null, -32600, 'Batching is not supported'))
  const m = msg as { jsonrpc?: unknown; id?: Id; method?: unknown; params?: Input }
  if (m?.jsonrpc !== '2.0' || typeof m.method !== 'string') {
    // A JSON-RPC response from the client (e.g. to a ping) needs no answer.
    if (m && m.jsonrpc === '2.0' && ('result' in m || 'error' in m)) return new Response(null, { status: 202, headers: CORS })
    return json(400, rpcErr(null, -32600, 'Invalid Request'))
  }
  const isNotification = !('id' in m) || m.id === undefined

  // Every MCP call needs a valid key, so an unauthenticated client gets a plain 401.
  let auth: { key: KeyRow; owner: Owner }
  try {
    auth = await authenticate(keyFromHeaders(req.headers), store)
  } catch (e) {
    const err = e as ApiError
    return json(401, rpcErr(m.id ?? null, -32001, err.message), { 'WWW-Authenticate': 'Bearer realm="kolab-agents"' })
  }
  if (isNotification) return new Response(null, { status: 202, headers: CORS })

  const id = m.id ?? null
  const params = (m.params ?? {}) as Input
  const ctx: Ctx = { ...auth, store, now }
  switch (m.method) {
    case 'initialize': {
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
      const version = MCP_VERSIONS.includes(asked) ? asked : MCP_VERSIONS[0]
      await store.touchKey(auth.key.id).catch(() => {})
      return json(200, rpcOk(id, { protocolVersion: version, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS }), { 'MCP-Protocol-Version': version })
    }
    case 'ping':
      return json(200, rpcOk(id, {}))
    case 'tools/list':
      return json(
        200,
        rpcOk(id, {
          tools: allowedOperations(ctx).map((o) => ({
            name: o.name,
            title: o.title,
            description: o.description,
            inputSchema: o.inputSchema,
            annotations: { readOnlyHint: o.scope === 'read', destructiveHint: false, idempotentHint: o.name === 'update_track', openWorldHint: false },
          })),
        }),
      )
    case 'tools/call': {
      const name = typeof params.name === 'string' ? params.name : ''
      if (!byName.has(name)) return json(200, rpcErr(id, -32602, `Unknown tool: ${name}`))
      const args = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments) ? (params.arguments as Input) : {}
      try {
        const result = await runOperation(ctx, name, args)
        await store.touchKey(auth.key.id).catch(() => {})
        return json(200, rpcOk(id, { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], structuredContent: result, isError: false }))
      } catch (e) {
        const message = e instanceof ApiError ? e.message : 'Internal error'
        if (!(e instanceof ApiError)) console.error(e)
        return json(200, rpcOk(id, { content: [{ type: 'text', text: message }], isError: true }))
      }
    }
    case 'resources/list':
      return json(200, rpcOk(id, { resources: [] }))
    case 'prompts/list':
      return json(200, rpcOk(id, { prompts: [] }))
    default:
      return json(404, rpcErr(id, -32601, `Method not found: ${m.method}`))
  }
}
