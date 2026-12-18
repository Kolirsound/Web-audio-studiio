// Copyright (c) 2026 KOLAB. All rights reserved.
// Agent keys: generated in the browser, only their SHA-256 hash goes to the database. No React here.

export const AGENT_SCOPES = ['read', 'tracks:write', 'sets:write', 'radio:write', 'gen:write'] as const
export type AgentScope = (typeof AGENT_SCOPES)[number]
export const WRITE_SCOPES: readonly AgentScope[] = ['tracks:write', 'sets:write', 'radio:write']
/** Scopes that spend the owner's money: only an admin may grant them. */
export const ADMIN_SCOPES: readonly AgentScope[] = ['gen:write']

export interface AgentKey {
  id: string
  name: string
  scopes: AgentScope[]
  created_at: string
  last_used_at: string | null
  revoked_at: string | null
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
export const AGENT_KEY_RE = /^kolab_[A-Za-z0-9]{32}$/

/** "kolab_" + 32 base62 characters (~190 bits), drawn without modulo bias. */
export function generateAgentKey(random: (buf: Uint8Array) => Uint8Array = (b) => crypto.getRandomValues(b)): string {
  let out = ''
  while (out.length < 32) {
    for (const byte of random(new Uint8Array(48))) {
      if (byte < 248 && out.length < 32) out += ALPHABET[byte % 62]
    }
  }
  return 'kolab_' + out
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
}

export function cleanKeyName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, 60)
}

/** Read is always included; write scopes only for residents and admins; generator scopes only for admins. */
export function normalizeScopes(picked: readonly string[], canWrite: boolean, isAdmin = false): AgentScope[] {
  const set = new Set<AgentScope>(['read'])
  for (const s of picked) {
    if (!(AGENT_SCOPES as readonly string[]).includes(s)) continue
    const scope = s as AgentScope
    if (ADMIN_SCOPES.includes(scope) ? isAdmin : canWrite || !WRITE_SCOPES.includes(scope)) set.add(scope)
  }
  return AGENT_SCOPES.filter((s) => set.has(s))
}

export const agentsApiUrl = (supabaseUrl: string) => supabaseUrl.replace(/\/+$/, '') + '/functions/v1/agents-api'

/** Ready-to-paste ways to connect an agent. */
export function connectSnippets(apiUrl: string, key: string) {
  return {
    mcpUrl: `${apiUrl}/mcp`,
    claudeCode: `claude mcp add --transport http kolab ${apiUrl}/mcp --header "Authorization: Bearer ${key}"`,
    curl: `curl -H "Authorization: Bearer ${key}" ${apiUrl}/me`,
  }
}
