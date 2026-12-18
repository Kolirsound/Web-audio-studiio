// Copyright (c) 2026 KOLAB. All rights reserved.
// Music generator in the studio: pick an album preset or write a prompt, generate takes, listen, open in the studio.
import { useEffect, useState } from 'react'
import { PRESET_GROUPS } from '../../generator/presets'
import type { GenJob } from '../../generator/api'
import { useGen } from '../../stores/genStore'
import { useStudio } from '../../stores/studioStore'
import { useT } from '../useT'

function JobRow({ job }: { job: GenJob }) {
  const t = useT()
  const audioUrl = useGen((s) => s.audioUrl)
  const [src, setSrc] = useState<string | null>(null)
  const [opening, setOpening] = useState(false)
  const listen = async () => setSrc(await audioUrl(job))
  const toStudio = async () => {
    setOpening(true)
    try {
      const url = src ?? (await audioUrl(job))
      if (!url) return
      const blob = await (await fetch(url)).blob()
      const ext = job.audio_path?.split('.').pop() ?? 'mp3'
      await useStudio.getState().load(new File([blob], `${job.title}.${ext}`, { type: blob.type || 'audio/mpeg' }))
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } finally {
      setOpening(false)
    }
  }
  return (
    <li className="flex min-w-0 flex-col gap-1 rounded-lg bg-panel2 p-2" data-testid="gen-job">
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
        <b className="min-w-0 flex-1 truncate">{job.title}</b>
        <span className="text-xs tabular-nums text-muted">{job.duration_sec} s · ${Number(job.cost_usd).toFixed(3)}</span>
        {job.status === 'done' ? (
          <span className="text-xs text-[#22E39A]" data-testid="gen-job-status">✓ {t.genDone}</span>
        ) : job.status === 'failed' ? (
          <span className="text-xs text-pink" data-testid="gen-job-status">✕ {job.error ?? t.genFailed}</span>
        ) : (
          <span className="animate-pulse text-xs text-cyan" data-testid="gen-job-status">● {t.genRunning}</span>
        )}
      </div>
      {job.status === 'done' && (
        <div className="flex flex-wrap items-center gap-2">
          {src ? (
            <audio controls src={src} className="h-8 min-w-0 flex-1" data-testid="gen-audio" />
          ) : (
            <button className="btn" onClick={() => void listen()} data-testid="gen-listen">▶ {t.genListen}</button>
          )}
          <button className="btn btn-on" disabled={opening} onClick={() => void toStudio()} data-testid="gen-open-studio">
            {opening ? '…' : `⤴ ${t.genToStudio}`}
          </button>
        </div>
      )}
    </li>
  )
}

export function GeneratorPanel() {
  const t = useT()
  const g = useGen()
  const [presetId, setPresetId] = useState('')
  const [title, setTitle] = useState('')
  const [tags, setTags] = useState('')
  const [lyrics, setLyrics] = useState('')
  const [duration, setDuration] = useState(180)
  const [takes, setTakes] = useState(3)

  useEffect(() => {
    void useGen.getState().load()
    return () => useGen.getState().stop()
  }, [])

  const pick = (id: string) => {
    setPresetId(id)
    const p = PRESET_GROUPS.flatMap((gr) => gr.presets).find((x) => x.id === id)
    if (!p) return
    setTitle(p.title)
    setTags(p.tags)
    setLyrics(p.lyrics)
    setDuration(p.duration)
  }
  const price = g.status?.price_per_sec ?? 0.0003
  const cost = takes * duration * price
  const ready = !g.blocked && g.status?.configured && g.status.key_ok !== false && g.status.funded !== false
  const go = async () => {
    for (let i = 0; i < takes; i++) await g.generate({ title: takes > 1 ? `${title} · take ${i + 1}` : title, tags, lyrics, duration })
  }

  return (
    <section className="card flex min-w-0 flex-col gap-3 p-4" data-testid="gen-panel">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="min-w-0 flex-1 font-black">🎼 {t.genTitle}</h2>
        <span className="text-xs text-muted">ACE-Step 1.5 · MIT</span>
      </header>
      <p className="text-xs text-muted">{t.genIntro}</p>

      {g.blocked ? (
        <p className="text-xs text-pink" data-testid="gen-blocked">
          {g.blocked === 'signin' ? t.genSignin : g.blocked === 'forbidden' ? t.genForbidden : g.blocked === 'offline' ? t.genOffline : g.blocked}
        </p>
      ) : g.status && !g.status.configured ? (
        <p className="text-xs text-[#FFB020]" data-testid="gen-blocked">{t.genNotConfigured}</p>
      ) : g.status && g.status.key_ok === false ? (
        <p className="text-xs text-pink" data-testid="gen-blocked">{t.genBadKey} ({g.status.provider_status})</p>
      ) : g.status && g.status.funded === false ? (
        <p className="text-xs text-[#FFB020]" data-testid="gen-blocked">{t.genNoFunds}</p>
      ) : null}

      <label className="flex flex-col gap-1 text-xs">
        <span className="label">{t.genPreset}</span>
        <select className="field" value={presetId} onChange={(e) => pick(e.currentTarget.value)} data-testid="gen-preset">
          <option value="">{t.genPresetNone}</option>
          {PRESET_GROUPS.map((gr) => (
            <optgroup key={gr.id} label={gr.title}>
              {gr.presets.map((p, i) => (
                <option key={p.id} value={p.id}>
                  {i + 1}. {p.title}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs">
        <span className="label">{t.genTrackTitle}</span>
        <input className="field" value={title} maxLength={180} onChange={(e) => setTitle(e.currentTarget.value)} data-testid="gen-title" />
      </label>
      <label className="flex flex-col gap-1 text-xs">
        <span className="label">{t.genTags}</span>
        <textarea className="field min-h-16" value={tags} maxLength={600} onChange={(e) => setTags(e.currentTarget.value)} placeholder="ukrainian ethno house, 122 bpm, A minor, sopilka, female vocal" data-testid="gen-tags" />
      </label>
      <label className="flex flex-col gap-1 text-xs">
        <span className="label">{t.genLyrics}</span>
        <textarea className="field min-h-32 font-mono" value={lyrics} maxLength={4000} onChange={(e) => setLyrics(e.currentTarget.value)} placeholder={'[verse]\n…\n[chorus]\n…   ([inst] = без вокала)'} data-testid="gen-lyrics" />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs">
          <span className="label">{t.genDuration}: {Math.floor(duration / 60)}:{String(duration % 60).padStart(2, '0')}</span>
          <input type="range" min={10} max={240} step={5} value={duration} onChange={(e) => setDuration(Number(e.currentTarget.value))} data-testid="gen-duration" />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="label">{t.genTakes}</span>
          <input className="field" type="number" min={1} max={5} value={takes} onChange={(e) => setTakes(Math.min(5, Math.max(1, Number(e.currentTarget.value) || 1)))} data-testid="gen-takes" />
        </label>
      </div>
      <button className="btn btn-pink h-11 text-sm" disabled={!ready || g.busy || !title.trim() || !tags.trim()} onClick={() => void go()} data-testid="gen-generate">
        {g.busy ? '…' : `✦ ${t.genGenerate}`} <span className="opacity-80" data-testid="gen-cost">≈ ${cost.toFixed(3)}</span>
      </button>
      {g.error && <p className="text-xs text-pink" data-testid="gen-error">{g.error}</p>}

      {g.jobs.length > 0 && (
        <>
          <div className="label">{t.genJobs}</div>
          <ul className="flex flex-col gap-2" data-testid="gen-jobs">
            {g.jobs.map((j) => (
              <JobRow key={j.id} job={j} />
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
