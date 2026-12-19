// Copyright (c) 2026 KOLAB. All rights reserved.
import { useEffect, useRef, useState } from 'react'
import { useCabinet, api } from '../../stores/cabinetStore'
import { useDj } from '../../stores/djStore'
import { formatTime } from '../../dj/mixMath'
import { formatTracklist, isValidSlug, parseTracklist, slugify, SOCIALS, type Social } from '../../cabinet/validate'
import type { CloudSet } from '../../cabinet/api'
import { ADMIN_SCOPES, AGENT_SCOPES, agentsApiUrl, connectSnippets, normalizeScopes, WRITE_SCOPES, type AgentScope } from '../../cabinet/agentKeys'
import { useT } from '../useT'

const ERROR_KEYS = {
  invalid_credentials: 'errInvalidCredentials',
  over_email_send_rate_limit: 'errRateLimit',
  over_request_rate_limit: 'errRateLimit',
  email_not_confirmed: 'errNotConfirmed',
  weak_password: 'errWeakPassword',
  otp_disabled: 'errNoAccount',
  user_not_found: 'errNoAccount',
  same_password: 'errSamePassword',
  user_already_exists: 'errUserExists',
  email_exists: 'errUserExists',
} as const

function ErrorLine() {
  const t = useT()
  const error = useCabinet((s) => s.error)
  if (!error || error === 'slug-taken') return null
  const key = ERROR_KEYS[error as keyof typeof ERROR_KEYS]
  return <p className="text-xs text-pink" data-testid="cab-error">{key ? t[key] : `${t.errorPrefix}: ${error}`}</p>
}

function PasswordForm({ highlight }: { highlight?: boolean }) {
  const t = useT()
  const c = useCabinet()
  const [pw, setPw] = useState('')
  const [done, setDone] = useState(false)
  return (
    <form
      className={`flex min-w-0 flex-col gap-2 ${highlight ? 'card border-cyan p-4' : ''}`}
      data-testid="password-form"
      onSubmit={async (e) => {
        e.preventDefault()
        setDone(false)
        if (await c.setPassword(pw)) {
          setDone(true)
          setPw('')
        }
      }}
    >
      <div className="label">{t.passwordTitle}</div>
      {highlight && <p className="text-sm">{t.recoveryHint}</p>}
      <div className="flex min-w-0 gap-2">
        <input className="field" type="password" autoComplete="new-password" minLength={8} required placeholder={`${t.newPassword} · ${t.passwordHint}`} value={pw} onChange={(e) => setPw(e.target.value)} data-testid="new-password" />
        <button className="btn btn-on shrink-0 px-4" disabled={c.busy || pw.length < 8} data-testid="set-password">
          {t.setPassword}
        </button>
      </div>
      {done && <p className="text-xs text-[#22E39A]">{t.passwordSaved}</p>}
    </form>
  )
}

function AuthForm() {
  const t = useT()
  const c = useCabinet()
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [note, setNote] = useState('')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setNote('')
    try {
      if (mode === 'in') await c.signIn(email, password)
      else if (!(await c.signUp(email, password, name))) setNote(t.signUpSent)
    } catch {
      // shown by ErrorLine
    }
  }

  return (
    <form className="card mx-auto flex w-full max-w-sm flex-col gap-3 p-5" onSubmit={submit} data-testid="auth-form">
      <h2 className="text-lg font-black">{mode === 'in' ? t.signIn : t.signUp}</h2>
      {mode === 'up' && <input className="field" placeholder={t.displayName} value={name} onChange={(e) => setName(e.target.value)} required />}
      <input className="field" type="email" autoComplete="email" placeholder={t.email} value={email} onChange={(e) => setEmail(e.target.value)} required data-testid="auth-email" />
      <input className="field" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} placeholder={`${t.password} · ${t.passwordHint}`} minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required data-testid="auth-password" />
      <button className="btn btn-on h-10 text-sm" disabled={c.busy} data-testid="auth-submit">
        {mode === 'in' ? t.signIn : t.signUp}
      </button>
      <button
        type="button"
        className="btn h-9"
        disabled={c.busy || !email}
        onClick={async () => {
          try {
            await c.magicLink(email)
            setNote(t.magicSent)
          } catch {
            // shown by ErrorLine
          }
        }}
      >
        {t.magicLink}
      </button>
      {mode === 'in' && (
        <button
          type="button"
          className="text-xs text-muted underline"
          disabled={c.busy || !email}
          data-testid="forgot-password"
          onClick={async () => {
            try {
              await c.resetPassword(email)
              setNote(t.resetSent)
            } catch {
              // shown by ErrorLine
            }
          }}
        >
          {t.forgotPassword}
        </button>
      )}
      <button
        type="button"
        className="text-xs text-cyan underline"
        onClick={() => {
          c.clearError()
          setNote('')
          setMode(mode === 'in' ? 'up' : 'in')
        }}
      >
        {mode === 'in' ? `${t.noAccount} ${t.signUp}` : t.haveAccount}
      </button>
      {note && <p className="text-xs text-[#22E39A]">{note}</p>}
      <ErrorLine />
    </form>
  )
}

function ProfileCard() {
  const t = useT()
  const c = useCabinet()
  const p = c.profile!
  const [name, setName] = useState(p.display_name)
  const [slug, setSlug] = useState(p.slug ?? '')
  const [bio, setBio] = useState(p.bio)
  const [socials, setSocials] = useState<Partial<Record<Social, string>>>(p.socials ?? {})
  const [saved, setSaved] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const slugOk = !slug || isValidSlug(slug)
  const roleName = p.role === 'admin' ? t.roleAdmin : p.role === 'resident' ? t.roleResident : t.roleListener
  const avatar = api?.coverUrl(p.avatar_path, c.avatarBust)

  return (
    <section className="card flex min-w-0 flex-col gap-3 p-4" data-testid="profile">
      <div className="flex items-center gap-3">
        <button className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-line bg-panel2" onClick={() => fileRef.current?.click()} aria-label={t.changePhoto}>
          {avatar ? <img src={avatar} alt="" className="h-full w-full object-cover" /> : <span className="text-2xl font-black text-cyan">{(name || '?').slice(0, 1).toUpperCase()}</span>}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (f) void c.uploadAvatar(f).catch(() => {})
          }}
        />
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-black">{name || c.session?.user.email}</div>
          <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${p.role === 'listener' ? 'bg-[#1b2033] text-muted' : 'bg-cyan text-ink'}`} data-testid="role">
            {roleName}
          </span>
        </div>
        <button className="btn" onClick={() => void c.signOut()}>
          {t.signOut}
        </button>
      </div>

      <label className="label" htmlFor="pf-name">{t.displayName}</label>
      <input
        id="pf-name"
        className="field"
        value={name}
        maxLength={80}
        onChange={(e) => {
          const v = e.target.value
          if (!slug || slug === slugify(name)) setSlug(slugify(v))
          setName(v)
        }}
      />
      <label className="label" htmlFor="pf-slug">{t.pageAddress}</label>
      <div className="flex min-w-0 items-center gap-1">
        <span className="shrink-0 text-xs text-muted">kolab/</span>
        <input id="pf-slug" className={`field ${slugOk ? '' : 'border-pink'}`} value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} />
      </div>
      {!slugOk && <p className="text-xs text-pink">{t.slugInvalid}</p>}
      <label className="label" htmlFor="pf-bio">{t.bio}</label>
      <textarea id="pf-bio" className="field min-h-20" value={bio} maxLength={2000} onChange={(e) => setBio(e.target.value)} />
      <div className="label">{t.socials}</div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
        {SOCIALS.map((k) => (
          <input key={k} className="field" placeholder={k} value={socials[k] ?? ''} onChange={(e) => setSocials({ ...socials, [k]: e.target.value })} />
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button
          className="btn btn-on h-9 px-6"
          disabled={c.busy || !slugOk}
          data-testid="profile-save"
          onClick={async () => {
            setSaved(false)
            const ok = await c.saveProfile({ display_name: name, slug: slug || null, bio, socials })
            if (ok) {
              setSaved(true)
              setSocials(useCabinet.getState().profile?.socials ?? {})
            }
          }}
        >
          {t.save}
        </button>
        {saved && <span className="text-xs text-[#22E39A]">{t.saved}</span>}
        {c.error === 'slug-taken' && <span className="text-xs text-pink">{t.slugTaken}</span>}
      </div>
      <div className="mt-2 border-t border-line pt-3">
        <PasswordForm />
      </div>
    </section>
  )
}

function TracksCard({ canUpload }: { canUpload: boolean }) {
  const t = useT()
  const c = useCabinet()
  const fileRef = useRef<HTMLInputElement>(null)
  const pending = c.uploads.filter((u) => !u.done).length
  return (
    <section className="card flex min-w-0 flex-col gap-2 p-4" data-testid="tracks">
      <header className="flex items-center gap-2">
        <h3 className="flex-1 font-black">{t.myTracks} ({c.tracks.length})</h3>
        <button className="btn" disabled={!canUpload} onClick={() => fileRef.current?.click()} data-testid="upload-tracks">
          {pending ? `${t.uploading} ${pending}` : `+ ${t.uploadTracks}`}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="audio/*"
          multiple
          hidden
          data-testid="upload-tracks-input"
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? [])
            e.currentTarget.value = ''
            void c.uploadTracks(files)
          }}
        />
      </header>
      {c.uploads.filter((u) => u.error).map((u) => (
        <p key={u.name} className="text-xs text-pink">{u.name}: {u.error}</p>
      ))}
      {c.tracks.length === 0 && <p className="text-xs text-muted">{t.noTracks}</p>}
      <ul className="flex flex-col gap-1">
        {c.tracks.map((tr) => (
          <li key={tr.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg bg-panel2 px-3 py-2">
            <div className="min-w-0 flex-1 basis-full sm:basis-0">
              <div className="truncate text-sm font-bold">{tr.title}</div>
              <div className="truncate text-xs text-muted">{tr.artist || '—'}</div>
            </div>
            <span className="ml-auto text-xs tabular-nums text-muted sm:ml-0">{tr.bpm ? Number(tr.bpm).toFixed(1) : '—'}</span>
            {tr.musical_key && <span className="text-xs font-bold tabular-nums text-cyan" data-testid="cloud-track-key">{tr.musical_key}</span>}
            <span className="text-xs tabular-nums text-muted">{tr.duration_sec ? formatTime(Number(tr.duration_sec)) : ''}</span>
            <button className={`btn ${tr.is_public ? 'btn-on' : ''}`} onClick={() => void c.setTrackPublic(tr.id, !tr.is_public).catch(() => {})}>
              {tr.is_public ? t.public : t.private}
            </button>
            <button className="btn" onClick={() => void c.loadToDeck('A', tr.audio_path, tr.title).catch(() => {})}>A</button>
            <button className="btn" onClick={() => void c.loadToDeck('B', tr.audio_path, tr.title).catch(() => {})}>B</button>
            <button className="btn" onClick={() => window.confirm(t.confirmDelete) && void c.deleteTrack(tr).catch(() => {})} aria-label={t.delete}>✕</button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function SetItem({ s }: { s: CloudSet }) {
  const t = useT()
  const c = useCabinet()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(formatTracklist(s.tracklist ?? []))
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-lg bg-panel2 px-3 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(!open)}>
          <div className="truncate text-sm font-bold">{s.title}</div>
          <div className="text-xs text-muted">{(s.tracklist ?? []).length} {t.tracksCount}{s.recorded_at ? ` · ${new Date(s.recorded_at).toLocaleDateString()}` : ''}</div>
        </button>
        <button className={`btn ${s.is_public ? 'btn-on' : ''}`} onClick={() => void c.updateSet(s.id, { is_public: !s.is_public }).catch(() => {})}>
          {s.is_public ? t.public : t.private}
        </button>
        {s.audio_path && <button className="btn" onClick={() => void c.loadToDeck('A', s.audio_path!, s.title).catch(() => {})}>A</button>}
        <button className="btn" onClick={() => window.confirm(t.confirmDelete) && void c.deleteSet(s).catch(() => {})} aria-label={t.delete}>✕</button>
      </div>
      {open && (
        <div className="flex flex-col gap-2">
          <textarea className="field min-h-28 font-mono text-xs" value={text} placeholder={t.tracklistHint} onChange={(e) => setText(e.target.value)} />
          <button className="btn self-start" onClick={() => void c.updateSet(s.id, { tracklist: parseTracklist(text) }).catch(() => {})}>{t.save}</button>
        </div>
      )}
    </li>
  )
}

function SetsCard({ canUpload }: { canUpload: boolean }) {
  const t = useT()
  const c = useCabinet()
  const last = useDj((s) => s.lastRecording)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [tracklist, setTracklist] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const upload = async (blob: Blob, name: string) => {
    const ok = await c.uploadSet(blob, name, { title: title || name.replace(/\.[^.]+$/, ''), description, tracklist: parseTracklist(tracklist) })
    if (ok) {
      setTitle('')
      setDescription('')
      setTracklist('')
    }
  }

  return (
    <section className="card flex min-w-0 flex-col gap-2 p-4" data-testid="sets">
      <h3 className="font-black">{t.mySets} ({c.sets.length})</h3>
      {canUpload && (
        <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
          <input className="field" placeholder={t.setTitle} value={title} onChange={(e) => setTitle(e.target.value)} />
          <input className="field" placeholder={t.description} value={description} onChange={(e) => setDescription(e.target.value)} />
          <textarea className="field min-h-20 font-mono text-xs" placeholder={`${t.tracklist}: ${t.tracklistHint}`} value={tracklist} onChange={(e) => setTracklist(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <button className="btn" disabled={c.busy} onClick={() => fileRef.current?.click()}>+ {t.uploadSet}</button>
            <input
              ref={fileRef}
              type="file"
              accept="audio/*"
              hidden
              onChange={(e) => {
                const f = e.currentTarget.files?.[0]
                e.currentTarget.value = ''
                if (f) void upload(f, f.name)
              }}
            />
            <button
              className="btn btn-pink"
              disabled={c.busy || !last}
              onClick={async () => {
                if (!last) return
                const blob = await (await fetch(last.url)).blob()
                await upload(blob, last.name)
              }}
            >
              ● {t.saveRecording}
            </button>
            {c.busy && <span className="self-center text-xs text-muted">{t.uploading}</span>}
          </div>
        </div>
      )}
      {c.sets.length === 0 && <p className="text-xs text-muted">{t.noSets}</p>}
      <ul className="flex flex-col gap-1">
        {c.sets.map((s) => (
          <SetItem key={s.id} s={s} />
        ))}
      </ul>
    </section>
  )
}

const SCOPE_LABEL = { read: 'scopeRead', 'tracks:write': 'scopeTracksWrite', 'sets:write': 'scopeSetsWrite', 'radio:write': 'scopeRadioWrite', 'gen:write': 'scopeGenWrite' } as const
const API_URL = agentsApiUrl((import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '')

function CopyRow({ label, value, testid }: { label: string; value: string; testid?: string }) {
  const t = useT()
  const [ok, setOk] = useState(false)
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="text-[11px] text-muted">{label}</div>
      <div className="flex min-w-0 gap-2">
        <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg bg-ink px-2 py-1.5 font-mono text-xs" data-testid={testid}>{value}</code>
        <button
          className="btn shrink-0"
          onClick={() => {
            void navigator.clipboard?.writeText(value).then(() => {
              setOk(true)
              setTimeout(() => setOk(false), 1500)
            })
          }}
        >
          {ok ? t.copied : t.copy}
        </button>
      </div>
    </div>
  )
}

function AgentsCard({ canWrite, isAdmin }: { canWrite: boolean; isAdmin: boolean }) {
  const t = useT()
  const c = useCabinet()
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<AgentScope[]>(['read'])
  const snippets = c.newAgentKey ? connectSnippets(API_URL, c.newAgentKey) : null
  const toggle = (s: AgentScope, on: boolean) => setScopes((prev) => (on ? [...prev, s] : prev.filter((x) => x !== s)))

  return (
    <section className="card flex min-w-0 flex-col gap-3 p-4" data-testid="agents">
      <h3 className="font-black">{t.agentsTitle}</h3>
      <p className="text-xs text-muted">{t.agentsIntro}</p>
      {snippets ? (
        <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-cyan p-3" data-testid="new-key">
          <p className="text-sm font-bold">{t.newKeyTitle}</p>
          <CopyRow label="Bearer" value={c.newAgentKey!} testid="new-key-value" />
          <CopyRow label={t.connectMcp} value={snippets.mcpUrl} testid="mcp-url" />
          <CopyRow label={t.connectClaudeCode} value={snippets.claudeCode} />
          <CopyRow label={t.connectRest} value={snippets.curl} />
          <button className="btn btn-on self-start" onClick={() => c.dismissAgentKey()} data-testid="key-done">{t.done}</button>
        </div>
      ) : (
        <form
          className="flex min-w-0 flex-col gap-2 rounded-xl border border-line p-3"
          onSubmit={(e) => {
            e.preventDefault()
            void c
              .createAgentKey(name, normalizeScopes(scopes, canWrite, isAdmin))
              .then(() => {
                setName('')
                setScopes(['read'])
              })
              .catch(() => {})
          }}
        >
          <input className="field" placeholder={t.keyName} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} data-testid="key-name" />
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {AGENT_SCOPES.filter((s) => isAdmin || !ADMIN_SCOPES.includes(s)).map((s) => {
              const locked = s === 'read' || (!canWrite && WRITE_SCOPES.includes(s))
              return (
                <label key={s} className={`flex items-center gap-2 text-xs ${locked && s !== 'read' ? 'opacity-50' : ''}`}>
                  <input
                    type="checkbox"
                    checked={s === 'read' || scopes.includes(s)}
                    disabled={locked}
                    onChange={(e) => {
                      const on = e.currentTarget.checked
                      toggle(s, on)
                    }}
                    data-testid={`scope-${s}`}
                  />
                  {t[SCOPE_LABEL[s]]}
                </label>
              )
            })}
          </div>
          {!canWrite && <p className="text-[11px] text-muted">{t.writeNeedsResident}</p>}
          <button className="btn btn-on self-start" disabled={c.busy} data-testid="create-key">+ {t.createKey}</button>
        </form>
      )}
      {c.agentKeys.length === 0 && <p className="text-xs text-muted">{t.noKeys}</p>}
      <ul className="flex flex-col gap-1" data-testid="key-list">
        {c.agentKeys.map((k) => (
          <li key={k.id} className={`flex min-w-0 flex-wrap items-center gap-2 rounded-lg bg-panel2 px-3 py-2 ${k.revoked_at ? 'opacity-50' : ''}`}>
            <div className="min-w-0 flex-1 basis-full sm:basis-0">
              <div className="truncate text-sm font-bold">{k.name}</div>
              <div className="truncate text-[11px] text-muted">
                {k.scopes.join(' · ')} · {k.revoked_at ? t.revoked : k.last_used_at ? `${t.lastUsed} ${new Date(k.last_used_at).toLocaleString()}` : t.neverUsed}
              </div>
            </div>
            {!k.revoked_at && (
              <button className="btn ml-auto sm:ml-0" onClick={() => window.confirm(t.confirmRevoke) && void c.revokeAgentKey(k.id).catch(() => {})} data-testid="revoke-key">
                {t.revoke}
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="break-words font-mono text-[10px] text-muted">{t.apiDocs}</p>
    </section>
  )
}

export function CabinetView() {
  const t = useT()
  const c = useCabinet()
  useEffect(() => useCabinet.getState().init(), [])
  if (!api) return <p className="card p-6 text-sm text-muted">{t.noBackend}</p>
  if (!c.ready) return <p className="p-6 text-sm text-muted">{t.loadingCloud}</p>
  if (!c.session) return <AuthForm />
  if (!c.profile) return <p className="p-6 text-sm text-muted">{t.loadingCloud}</p>
  const canUpload = c.profile.role !== 'listener'
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <div className="flex min-w-0 flex-col gap-3">
        {c.recovery && <PasswordForm highlight />}
        <ProfileCard key={c.profile.id} />
        {!canUpload && <p className="card p-4 text-sm text-muted" data-testid="listener-note">{t.listenerNote}</p>}
        <AgentsCard canWrite={canUpload} isAdmin={c.profile.role === 'admin'} />
        <ErrorLine />
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <TracksCard canUpload={canUpload} />
        <SetsCard canUpload={canUpload} />
      </div>
    </div>
  )
}
