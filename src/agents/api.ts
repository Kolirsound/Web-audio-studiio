// Copyright (c) 2026 KOLAB. All rights reserved.
// Agent passports and training log over Supabase. No React here.
import type { SupabaseClient } from '@supabase/supabase-js'
import { ROLES, type AgentRole, type TrainingEvent } from '../../supabase/functions/agents-api/training.ts'

export interface Agent {
  id: string
  owner_id: string
  serial: number
  name: string
  role: AgentRole
  key_id: string | null
  instructions: string
  created_at: string
}
export type AgentPatch = Partial<Pick<Agent, 'name' | 'key_id' | 'instructions'>>

const AGENT_COLS = 'id, owner_id, serial, name, role, key_id, instructions, created_at'
const EVENT_COLS = 'id, agent_id, skill, kind, xp, score, total, note, created_at'

function check<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

export const cleanAgentName = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 40)

export class AgentsApi {
  constructor(private db: SupabaseClient) {}

  async list(ownerId: string): Promise<Agent[]> {
    return check(await this.db.from('agents').select(AGENT_COLS).eq('owner_id', ownerId).order('serial')) as Agent[]
  }

  async events(ownerId: string): Promise<TrainingEvent[]> {
    return check(await this.db.from('agent_training_events').select(EVENT_COLS).eq('owner_id', ownerId).order('created_at', { ascending: false }).limit(2000)) as TrainingEvent[]
  }

  async create(ownerId: string, rows: { name: string; role: AgentRole }[]): Promise<Agent[]> {
    const clean = rows.filter((r) => ROLES.includes(r.role)).map((r) => ({ owner_id: ownerId, role: r.role, name: cleanAgentName(r.name) || r.role }))
    return check(await this.db.from('agents').insert(clean).select(AGENT_COLS)) as Agent[]
  }

  async update(id: string, patch: AgentPatch): Promise<void> {
    const p: AgentPatch = { ...patch }
    if (p.name !== undefined) p.name = cleanAgentName(p.name)
    if (p.instructions !== undefined) p.instructions = p.instructions.slice(0, 4000)
    check(await this.db.from('agents').update(p).eq('id', id))
  }

  async remove(id: string): Promise<void> {
    check(await this.db.from('agents').delete().eq('id', id))
  }

  /** The owner's rating of the agent's work in one skill: +10 or −10 XP. */
  async rate(ownerId: string, agentId: string, skill: string, up: boolean): Promise<TrainingEvent> {
    return check(
      await this.db
        .from('agent_training_events')
        .insert({ owner_id: ownerId, agent_id: agentId, skill, kind: 'rating', xp: up ? 10 : -10, score: up ? 1 : -1, total: null, note: '' })
        .select(EVENT_COLS)
        .single(),
    ) as TrainingEvent
  }
}
