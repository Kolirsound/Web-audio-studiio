// Copyright (c) 2026 KOLAB. All rights reserved.
import { describe, expect, it } from 'vitest'
import { AGENT_KEY_RE, agentsApiUrl, cleanKeyName, connectSnippets, generateAgentKey, normalizeScopes, sha256Hex } from './agentKeys'

describe('agent keys', () => {
  it('generates well-formed, distinct keys', () => {
    const a = generateAgentKey()
    const b = generateAgentKey()
    expect(a).toMatch(AGENT_KEY_RE)
    expect(a).not.toBe(b)
  })
  it('skips biased bytes', () => {
    let calls = 0
    const key = generateAgentKey((buf) => {
      calls++
      return buf.fill(calls === 1 ? 250 : 0)
    })
    expect(calls).toBe(2)
    expect(key).toBe('kolab_' + 'A'.repeat(32))
  })
  it('hashes like the server', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
  it('normalizes scopes and names', () => {
    expect(normalizeScopes(['radio:write', 'bogus'], true)).toEqual(['read', 'radio:write'])
    expect(normalizeScopes(['radio:write', 'tracks:write'], false)).toEqual(['read'])
    expect(normalizeScopes(['gen:write', 'sets:write'], true)).toEqual(['read', 'sets:write'])
    expect(normalizeScopes(['gen:write', 'sets:write'], true, true)).toEqual(['read', 'sets:write', 'gen:write'])
    expect(cleanKeyName('  My   Claude  ')).toBe('My Claude')
  })
  it('builds connection snippets', () => {
    const api = agentsApiUrl('https://x.supabase.co/')
    expect(api).toBe('https://x.supabase.co/functions/v1/agents-api')
    const s = connectSnippets(api, 'kolab_K')
    expect(s.mcpUrl).toBe(api + '/mcp')
    expect(s.claudeCode).toContain('--transport http kolab')
    expect(s.claudeCode).toContain('Bearer kolab_K')
  })
})
