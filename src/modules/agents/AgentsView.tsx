// Copyright (c) 2026 KOLAB. All rights reserved.
// Agents tab: the team's ID passports, training progress, the owner's ratings and notes.
import { useEffect, useMemo, useState } from 'react'
import { useT } from '../useT'
import type { Strings } from '../../i18n/en'
import { useCabinet } from '../../stores/cabinetStore'
import { useAgents } from '../../stores/agentsStore'
import type { Agent } from '../../agents/api'
import {
  agentProgress,
  mrzLines,
  passportNo,
  isSuperSkill,
  ROLES,
  type AgentProgress,
  type AgentRole,
  type SkillProgress,
  type TrainingEvent,
} from '../../../supabase/functions/agents-api/training.ts'

const ROLE_COLOR: Record<AgentRole, string> = {
  sound_engineer: '#00f0ff',
  dj: '#ff2a85',
  digger: '#ffb020',
  producer: '#9b5cff',
  broadcast: '#2bd67b',
  marketer: '#ff6b3d',
  smm: '#ff3d6e',
  radio_dj: '#3da5ff',
  video_director: '#e5e04a',
  cover_designer: '#ff8ad8',
}

const tr = (t: Strings, key: string) => (t as Record<string, string>)[key] ?? key
const roleName = (t: Strings, r: AgentRole) => tr(t, `role_${r}`)
const skillName = (t: Strings, s: string) => tr(t, `skill_${s}`)

function Glyph({ role }: { role: AgentRole }) {
  switch (role) {
    case 'sound_engineer':
      return <path d="M2 12h3l2-6 3 12 3-9 2 6 2-3h5" />
    case 'dj':
      return (
        <>
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="2.5" />
          <path d="M18 4l3 3-5 5" />
        </>
      )
    case 'digger':
      return (
        <>
          <circle cx="10" cy="10" r="6" />
          <path d="M14.5 14.5L21 21M7.5 10h5M10 7.5v5" />
        </>
      )
    case 'producer':
      return (
        <>
          <rect x="3" y="5" width="18" height="14" rx="1.5" />
          <path d="M7.5 5v14M12 5v14M16.5 5v14" />
          <path d="M5.8 5v7M10.3 5v7M14.8 5v7M19.2 5v7" strokeWidth="2.6" />
        </>
      )
    case 'broadcast':
      return (
        <>
          <circle cx="12" cy="9" r="2" />
          <path d="M8 5a6 6 0 0 0 0 8M16 5a6 6 0 0 1 0 8M5 2.5a10 10 0 0 0 0 13M19 2.5a10 10 0 0 1 0 13M12 11v10M9 21h6" />
        </>
      )
    case 'marketer':
      return <path d="M3 20h18M5 17l5-5 3 3 6-7M15 8h4v4" />
    case 'smm':
      return (
        <>
          <path d="M4 5h16v11H10l-4 4v-4H4z" />
          <path d="M9 10.5l2 1.5 4-3" />
        </>
      )
    case 'radio_dj':
      return (
        <>
          <rect x="9" y="2.5" width="6" height="11" rx="3" />
          <path d="M5.5 10a6.5 6.5 0 0 0 13 0M12 16.5V21M8.5 21h7" />
        </>
      )
    case 'video_director':
      return (
        <>
          <rect x="2.5" y="7" width="13" height="10" rx="1.5" />
          <path d="M15.5 10.5l6-3.5v10l-6-3.5" />
          <path d="M7.5 10v4l3-2z" />
        </>
      )
    case 'cover_designer':
      return (
        <>
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <path d="M12 6l2 4 4 .5-3 3 .8 4.5-3.8-2-3.8 2 .8-4.5-3-3 4-.5z" />
        </>
      )
  }
}

export function Emblem({ role, size = 56 }: { role: AgentRole; size?: number }) {
  const c = ROLE_COLOR[role]
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="shrink-0">
      <defs>
        <radialGradient id={`em-${role}`} cx="35%" cy="30%" r="80%">
          <stop offset="0" stopColor={c} stopOpacity="0.45" />
          <stop offset="1" stopColor="#0a0b10" stopOpacity="1" />
        </radialGradient>
      </defs>
      <rect x="1" y="1" width="46" height="46" rx="12" fill={`url(#em-${role})`} stroke={c} strokeOpacity="0.7" />
      <g transform="translate(12 12)" fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <Glyph role={role} />
      </g>
    </svg>
  )
}

function Bar({ value, color }: { value: number; color: string }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1b2033]">
      <div className="h-full rounded-full" style={{ width: `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`, background: color }} />
    </div>
  )
}

function Stamp({ label, color }: { label: string; color: string }) {
  return (
    <div className="flex h-20 w-20 rotate-[-12deg] items-center justify-center rounded-full border-2 border-dashed p-1.5 text-center text-[8px] break-words hyphens-auto font-black uppercase leading-tight" style={{ borderColor: color, color }}>
      {label}
    </div>
  )
}

const Field = ({ label, children, testid }: { label: string; children: React.ReactNode; testid?: string }) => (
  <div className="min-w-0">
    <div className="text-[9px] uppercase tracking-widest text-muted">{label}</div>
    <div className="truncate text-sm font-bold" data-testid={testid}>
      {children}
    </div>
  </div>
)

function PassportDoc({ agent, progress }: { agent: Agent; progress: AgentProgress }) {
  const t = useT()
  const owner = useCabinet((s) => s.profile?.display_name ?? '')
  const keys = useCabinet((s) => s.agentKeys)
  const key = keys.find((k) => k.id === agent.key_id)
  const color = ROLE_COLOR[agent.role]
  const [l1, l2] = mrzLines({ name: agent.name, role: agent.role, serial: agent.serial, issued: agent.created_at })
  return (
    <div className="relative overflow-hidden rounded-2xl border p-4" style={{ borderColor: color + '66', background: `linear-gradient(135deg, ${color}14, #0e111c 45%, #141724)` }} data-testid="passport-doc">
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-line pb-2">
        <div className="text-[10px] font-black tracking-[0.25em] text-muted">KOLAB · ONEPLATFORM</div>
        <div className="text-[10px] font-black tracking-[0.2em]" style={{ color }}>
          {t.agPassport}
        </div>
      </div>
      <div className="flex min-w-0 gap-4">
        <div className="flex shrink-0 flex-col items-center gap-2">
          <Emblem role={agent.role} size={96} />
          <div className="rounded-md px-2 py-0.5 text-[10px] font-black uppercase" style={{ background: color, color: '#0a0b10' }} data-testid="passport-rank">
            {tr(t, `rank_${progress.rank}`)}
          </div>
          {progress.superAgent && (
            <div className="rounded-md bg-gradient-to-r from-[#ffd24a] to-[#ff8a00] px-2 py-0.5 text-[10px] font-black text-ink" data-testid="super-badge">
              ★ {t.agSuper}
            </div>
          )}
        </div>
        <div className="grid min-w-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-2">
          <Field label={t.agName} testid="passport-name">{agent.name}</Field>
          <Field label={t.agRole}>{roleName(t, agent.role)}</Field>
          <Field label={t.agNo} testid="passport-no">
            <span className="font-mono">{passportNo(agent.role, agent.serial)}</span>
          </Field>
          <Field label={t.agIssued}>{new Date(agent.created_at).toLocaleDateString()}</Field>
          <Field label={t.agOwner}>{owner}</Field>
          <Field label={t.agKey}>{key ? key.name : <span className="text-muted">{t.agNoKey}</span>}</Field>
        </div>
      </div>
      <div className="mt-3 flex min-h-16 flex-wrap items-center gap-2" data-testid="passport-stamps">
        {progress.skills.filter((s) => s.certified).map((s) => (
          <Stamp key={s.skill} label={`${skillName(t, s.skill)} ✓`} color={color} />
        ))}
        <span className="text-xs text-muted">
          {progress.certified}/{progress.skills.length} {t.agCertifiedOf} · {progress.xp} {t.agXp}
        </span>
      </div>
      <div className="mt-3 overflow-x-auto rounded-lg bg-black/30 p-2 font-mono text-[10px] leading-snug tracking-wider text-[#c8d2ec] sm:text-[11px]" data-testid="passport-mrz">
        <div className="whitespace-pre">{l1}</div>
        <div className="whitespace-pre">{l2}</div>
      </div>
    </div>
  )
}

function SkillRow({ agent, s }: { agent: Agent; s: SkillProgress }) {
  const t = useT()
  const rate = useAgents((st) => st.rate)
  const busy = useAgents((st) => st.busy)
  const color = ROLE_COLOR[agent.role]
  return (
    <li className="flex min-w-0 flex-col gap-1 rounded-lg bg-panel2 px-3 py-2" data-testid={`skill-${s.skill}`}>
      <div className="flex min-w-0 items-center gap-2">
        <div className="min-w-0 flex-1 truncate text-sm font-bold">
          {isSuperSkill(s.skill) && (
            <span className="mr-1 text-[#ffd24a]" title={t.agSuperSkill}>
              ★
            </span>
          )}
          {skillName(t, s.skill)}
        </div>
        <span className="font-mono text-xs" style={{ color }}>
          {t.agLevel} {s.level}
        </span>
        <span className="font-mono text-xs text-muted">
          {s.xp}
          {s.nextLevelXp !== null ? `/${s.nextLevelXp}` : ''} {t.agXp}
        </span>
      </div>
      <Bar value={s.toNext} color={color} />
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-[11px] text-muted">
        <span className={s.certified ? 'font-bold' : ''} style={s.certified ? { color } : undefined}>
          {s.certified ? `✓ ${t.agCertified}` : t.agNotCertified}
        </span>
        {s.bestExam !== null && (
          <span>
            · {t.agBest} {s.bestExam}/5
          </span>
        )}
        <span className="ml-auto flex gap-1">
          <button className="btn rate-btn" disabled={busy} title={t.agRateUp} aria-label={t.agRateUp} onClick={() => void rate(agent.id, s.skill, true)} data-testid={`rate-up-${s.skill}`}>
            👍
          </button>
          <button className="btn rate-btn" disabled={busy} title={t.agRateDown} aria-label={t.agRateDown} onClick={() => void rate(agent.id, s.skill, false)} data-testid={`rate-down-${s.skill}`}>
            👎
          </button>
        </span>
      </div>
    </li>
  )
}

function TrainingLog({ events }: { events: TrainingEvent[] }) {
  const t = useT()
  if (!events.length) return <p className="text-xs text-muted">{t.agLogEmpty}</p>
  return (
    <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto" data-testid="training-log">
      {events.slice(0, 50).map((e, i) => (
        <li key={e.id ?? i} className="flex min-w-0 items-center gap-2 text-xs">
          <span className="w-24 shrink-0 font-mono text-[10px] text-muted">{new Date(e.created_at).toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
          <span className="shrink-0 font-bold">{tr(t, `kind_${e.kind}`)}</span>
          <span className="min-w-0 flex-1 truncate text-muted">
            {skillName(t, e.skill)}
            {e.kind === 'exam' && e.score !== null ? ` · ${e.score}/${e.total}` : ''}
          </span>
          <span className={`shrink-0 font-mono ${e.xp < 0 ? 'text-pink' : e.xp > 0 ? 'text-cyan' : 'text-muted'}`}>
            {e.xp > 0 ? '+' : ''}
            {e.xp}
          </span>
        </li>
      ))}
    </ul>
  )
}

function Settings({ agent }: { agent: Agent }) {
  const t = useT()
  const a = useAgents()
  const keys = useCabinet((s) => s.agentKeys)
  const [name, setName] = useState(agent.name)
  const [notes, setNotes] = useState(agent.instructions)
  const [saved, setSaved] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const taken = new Set(a.agents.filter((x) => x.id !== agent.id && x.key_id).map((x) => x.key_id))
  const live = keys.filter((k) => !k.revoked_at)
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-black uppercase tracking-widest text-muted">{t.agSettings}</h3>
      <label className="flex flex-col gap-1 text-xs">
        {t.agName}
        <input className="field" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} data-testid="agent-name" />
      </label>
      <label className="flex flex-col gap-1 text-xs">
        {t.agKey}
        <select
          className="field"
          value={agent.key_id ?? ''}
          onChange={(e) => {
            const v = e.currentTarget.value
            void a.update(agent.id, { key_id: v || null })
          }}
          data-testid="agent-key"
        >
          <option value="">— {t.agNoKey} —</option>
          {live.map((k) => (
            <option key={k.id} value={k.id} disabled={taken.has(k.id)}>
              {k.name}
            </option>
          ))}
        </select>
      </label>
      {live.length === 0 && <p className="text-[11px] text-muted">{t.agNoKeysHint}</p>}
      <label className="flex flex-col gap-1 text-xs">
        {t.agNotes}
        <textarea className="field min-h-24" value={notes} maxLength={4000} placeholder={t.agNotesPlaceholder} onChange={(e) => setNotes(e.target.value)} data-testid="agent-notes" />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button
          className="btn btn-on"
          disabled={a.busy}
          onClick={() => {
            setSaved(false)
            void a.update(agent.id, { name, instructions: notes }).then((ok) => setSaved(ok))
          }}
          data-testid="agent-save"
        >
          {t.agSave}
        </button>
        {saved && <span className="text-xs text-cyan">{t.agSaved}</span>}
        <button
          className={`btn ml-auto ${confirm ? 'btn-pink' : ''}`}
          onClick={() => (confirm ? void a.remove(agent.id) : setConfirm(true))}
          onBlur={() => setConfirm(false)}
          data-testid="agent-delete"
        >
          {confirm ? t.agConfirmDelete : t.agDelete}
        </button>
      </div>
    </div>
  )
}

function HowToTrain({ agent }: { agent: Agent }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const prompt = t.agPrompt.replace('{name}', agent.name).replace('{role}', roleName(t, agent.role))
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-black uppercase tracking-widest text-muted">{t.agHowTitle}</h3>
      <p className="text-xs text-muted">{t.agHowText}</p>
      <p className="rounded-lg bg-panel2 p-2 text-xs" data-testid="train-prompt">
        {prompt}
      </p>
      <button
        className="btn self-start"
        onClick={() =>
          void navigator.clipboard?.writeText(prompt).then(
            () => setCopied(true),
            () => {},
          )
        }
      >
        {copied ? t.agCopied : t.agCopy}
      </button>
    </div>
  )
}

function AgentDetail({ agent, events, onClose }: { agent: Agent; events: TrainingEvent[]; onClose(): void }) {
  const t = useT()
  const progress = useMemo(() => agentProgress(agent.role, events), [agent.role, events])
  return (
    <section className="card flex min-w-0 flex-col gap-4 p-4" data-testid="agent-detail">
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate text-lg font-black">{agent.name}</h2>
        <button className="btn" onClick={onClose} data-testid="agent-close">
          {t.agClose}
        </button>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <PassportDoc agent={agent} progress={progress} />
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-black uppercase tracking-widest text-muted">{t.agSkills}</h3>
            {!progress.superAgent && <p className="text-[11px] text-muted">{t.agSuperHint}</p>}
            <ul className="flex flex-col gap-2">
              {progress.skills.map((s) => (
                <SkillRow key={s.skill} agent={agent} s={s} />
              ))}
            </ul>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-black uppercase tracking-widest text-muted">{t.agLog}</h3>
            <TrainingLog events={events} />
          </div>
          <HowToTrain agent={agent} />
          <Settings key={agent.id} agent={agent} />
        </div>
      </div>
    </section>
  )
}

function AgentCard({ agent, events, onOpen }: { agent: Agent; events: TrainingEvent[]; onOpen(): void }) {
  const t = useT()
  const p = useMemo(() => agentProgress(agent.role, events), [agent.role, events])
  const color = ROLE_COLOR[agent.role]
  return (
    <button className="card flex min-w-0 flex-col gap-3 p-3 text-left transition hover:border-[#3a4670]" onClick={onOpen} data-testid={`agent-card-${agent.role}`}>
      <div className="flex min-w-0 items-center gap-3">
        <Emblem role={agent.role} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-black">{agent.name}</div>
          <div className="truncate text-xs text-muted">{roleName(t, agent.role)}</div>
          <div className="truncate font-mono text-[10px] text-muted">{passportNo(agent.role, agent.serial)}</div>
        </div>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className="rounded-md px-2 py-0.5 text-[10px] font-black uppercase" style={{ background: color, color: '#0a0b10' }}>
            {tr(t, `rank_${p.rank}`)}
          </span>
          {p.superAgent && <span className="rounded-md bg-gradient-to-r from-[#ffd24a] to-[#ff8a00] px-2 py-0.5 text-[10px] font-black text-ink">★ {t.agSuper}</span>}
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex justify-between text-[11px] text-muted">
          <span>{t.agOverall}</span>
          <span className="font-mono">{Math.round(p.overall * 100)}%</span>
        </div>
        <Bar value={p.overall} color={color} />
      </div>
      <div className="flex flex-wrap gap-1">
        {p.skills.map((s) => (
          <span key={s.skill} className="rounded px-1.5 py-0.5 text-[10px]" style={s.certified ? { background: color + '33', color } : { background: '#1b2033', color: '#8a94b0' }}>
            {s.certified ? '✓ ' : ''}
            {isSuperSkill(s.skill) ? '★ ' : ''}
            {skillName(t, s.skill)} · {t.agLevel} {s.level}
          </span>
        ))}
      </div>
    </button>
  )
}

function NewAgentForm() {
  const t = useT()
  const a = useAgents()
  const [role, setRole] = useState<AgentRole>('sound_engineer')
  const [name, setName] = useState('')
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        void a.create([{ role, name: name.trim() || roleName(t, role) }]).then(() => setName(''))
      }}
    >
      <label className="flex min-w-0 flex-col gap-1 text-xs">
        {t.agRole}
        <select className="field" value={role} onChange={(e) => setRole(e.currentTarget.value as AgentRole)} data-testid="new-agent-role">
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {roleName(t, r)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs">
        {t.agName}
        <input className="field" value={name} maxLength={40} placeholder={roleName(t, role)} onChange={(e) => setName(e.target.value)} data-testid="new-agent-name" />
      </label>
      <button className="btn btn-on" disabled={a.busy} data-testid="new-agent-create">
        + {t.agCreate}
      </button>
    </form>
  )
}

export function AgentsView({ onSignIn }: { onSignIn(): void }) {
  const t = useT()
  const c = useCabinet()
  const a = useAgents()
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => useCabinet.getState().init(), [])
  useEffect(() => {
    if (c.session) void useAgents.getState().load()
  }, [c.session])
  const byAgent = useMemo(() => {
    const m = new Map<string, TrainingEvent[]>()
    for (const e of a.events) m.set(e.agent_id, [...(m.get(e.agent_id) ?? []), e])
    return m
  }, [a.events])

  if (!c.ready) return <p className="p-6 text-sm text-muted">{t.loadingCloud}</p>
  if (!c.session)
    return (
      <section className="card flex max-w-lg flex-col gap-3 p-6" data-testid="agents-signin">
        <h2 className="text-lg font-black">{t.agTitle}</h2>
        <p className="text-sm text-muted">{t.agIntro}</p>
        <p className="text-sm">{t.agSignIn}</p>
        <button className="btn btn-on self-start" onClick={onSignIn}>
          {t.agGoCabinet}
        </button>
      </section>
    )
  const current = a.agents.find((x) => x.id === open)
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="agents-view">
      <section className="card flex min-w-0 flex-col gap-3 p-4">
        <h2 className="text-lg font-black">{t.agTitle}</h2>
        <p className="text-sm text-muted">{t.agIntro}</p>
        {a.loadedFor && a.agents.length === 0 && (
          <div className="flex flex-col gap-2 rounded-lg bg-panel2 p-3">
            <p className="text-sm">{t.agIssueHint}</p>
            <button
              className="btn btn-on self-start"
              disabled={a.busy}
              onClick={() => void a.create(ROLES.map((r) => ({ role: r, name: roleName(t, r) })))}
              data-testid="issue-team"
            >
              {t.agIssueTeam}
            </button>
          </div>
        )}
        {a.agents.length > 0 && <NewAgentForm />}
        {a.error && (
          <p className="text-xs text-pink" data-testid="agents-error">
            {a.error}
          </p>
        )}
      </section>
      {current && <AgentDetail key={current.id} agent={current} events={byAgent.get(current.id) ?? []} onClose={() => setOpen(null)} />}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="agent-grid">
        {a.agents.map((ag) => (
          <AgentCard
            key={ag.id}
            agent={ag}
            events={byAgent.get(ag.id) ?? []}
            onOpen={() => {
              setOpen(ag.id)
              requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
            }}
          />
        ))}
      </div>
    </div>
  )
}
