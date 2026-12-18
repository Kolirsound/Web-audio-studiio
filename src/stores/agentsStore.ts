// Copyright (c) 2026 KOLAB. All rights reserved.
import { create } from 'zustand'
import { supabase } from '../backend/supabase'
import { AgentsApi, type Agent, type AgentPatch } from '../agents/api'
import type { AgentRole, TrainingEvent } from '../../supabase/functions/agents-api/training.ts'
import { useCabinet } from './cabinetStore'

const api = supabase ? new AgentsApi(supabase) : null

interface AgentsState {
  loadedFor: string | null
  agents: Agent[]
  /** Newest first. */
  events: TrainingEvent[]
  busy: boolean
  error: string | null
  load(force?: boolean): Promise<void>
  create(rows: { name: string; role: AgentRole }[]): Promise<void>
  update(id: string, patch: AgentPatch): Promise<boolean>
  remove(id: string): Promise<void>
  rate(agentId: string, skill: string, up: boolean): Promise<void>
}

const uid = () => useCabinet.getState().session?.user.id ?? ''

export const useAgents = create<AgentsState>((set, get) => {
  const run = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    set({ busy: true, error: null })
    try {
      return await fn()
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) })
      return undefined
    } finally {
      set({ busy: false })
    }
  }
  return {
    loadedFor: null,
    agents: [],
    events: [],
    busy: false,
    error: null,

    async load(force = false) {
      const id = uid()
      if (!api || !id || (!force && get().loadedFor === id)) return
      await run(async () => {
        const [agents, events] = await Promise.all([api.list(id), api.events(id)])
        set({ agents, events, loadedFor: id })
      })
    },

    async create(rows) {
      const id = uid()
      if (!api || !id) return
      await run(async () => {
        const made = await api.create(id, rows)
        set({ agents: [...get().agents, ...made].sort((a, b) => a.serial - b.serial) })
      })
    },

    async update(agentId, patch) {
      if (!api) return false
      const ok = await run(async () => {
        await api.update(agentId, patch)
        set({ agents: get().agents.map((a) => (a.id === agentId ? { ...a, ...patch } : a)) })
        return true
      })
      return ok === true
    },

    async remove(agentId) {
      if (!api) return
      await run(async () => {
        await api.remove(agentId)
        set({ agents: get().agents.filter((a) => a.id !== agentId), events: get().events.filter((e) => e.agent_id !== agentId) })
      })
    },

    async rate(agentId, skill, up) {
      const id = uid()
      if (!api || !id) return
      await run(async () => {
        const ev = await api.rate(id, agentId, skill, up)
        set({ events: [ev, ...get().events] })
      })
    },
  }
})
