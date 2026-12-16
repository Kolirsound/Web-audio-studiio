// Copyright (c) 2026 KOLAB. All rights reserved.
import { useEffect, useMemo, useState } from 'react'
import { useRadio } from '../../stores/radioStore'
import { useCabinet } from '../../stores/cabinetStore'
import { useDj } from '../../stores/djStore'
import { GENRES } from '../../radio/catalog'
import { byDay, formatSlot, onAir, upcoming, validateShow, type Show, type ShowError } from '../../radio/schedule'
import { useT } from '../useT'

function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}

function NowPlayingBar() {
  const t = useT()
  const r = useRadio()
  if (!r.nowPlaying) return null
  const { state, mode } = r.status
  return (
    <section className="card flex min-w-0 flex-wrap items-center gap-3 border-cyan p-3" data-testid="now-playing">
      <span className={`h-3 w-3 shrink-0 rounded-full ${state === 'playing' ? 'animate-pulse bg-pink' : state === 'error' ? 'bg-[#ff5050]' : 'bg-muted'}`} />
      <div className="min-w-0 flex-1">
        <div className="truncate font-bold">{r.nowPlaying.title}</div>
        <div className="truncate text-xs text-muted" data-testid="radio-mode">
          {state === 'error' ? t.streamError : state === 'loading' ? t.loadingStream : `${r.nowPlaying.subtitle ? r.nowPlaying.subtitle + ' · ' : ''}${mode === 'master' ? t.viaMaster : t.viaDirect}`}
        </div>
      </div>
      <label className="flex items-center gap-2 text-xs text-muted">
        {t.volume}
        <input type="range" min={0} max={1} step={0.01} value={r.volume} onChange={(e) => r.setVolume(Number(e.target.value))} className="w-24" />
      </label>
      <button className="btn btn-pink" onClick={() => r.stop()} data-testid="radio-stop">
        ■ {t.stop}
      </button>
    </section>
  )
}

function ShowRow({ s, live, canManage }: { s: Show; live: boolean; canManage: boolean }) {
  const t = useT()
  const r = useRadio()
  const lang = useDj((st) => st.lang)
  return (
    <li className={`flex min-w-0 flex-wrap items-center gap-2 rounded-lg px-3 py-2 ${live ? 'bg-pink/15 ring-1 ring-pink' : 'bg-panel2'}`}>
      <span className="w-24 shrink-0 text-xs tabular-nums text-muted">{formatSlot(s, lang)}</span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-bold">{s.title}</div>
        <div className="truncate text-xs text-muted">{s.host?.display_name ?? ''}</div>
      </div>
      {s.stream_url && (
        <button className="btn btn-on" onClick={() => void r.playShow(s)}>
          ▶ {t.listen}
        </button>
      )}
      {canManage && !live && <button className="btn" onClick={() => void r.setShowStatus(s.id, 'live')}>{t.goLive}</button>}
      {canManage && live && <button className="btn" onClick={() => void r.setShowStatus(s.id, 'ended')}>{t.endShow}</button>}
      {canManage && (
        <button className="btn" aria-label="delete" onClick={() => void r.deleteShow(s.id)}>
          ✕
        </button>
      )}
    </li>
  )
}

const SHOW_ERR: Record<ShowError, 'showErrTitle' | 'showErrTime' | 'showErrPast' | 'showErrLong' | 'showErrUrl'> = {
  title: 'showErrTitle',
  time: 'showErrTime',
  past: 'showErrPast',
  'too-long': 'showErrLong',
  url: 'showErrUrl',
}

function localInputValue(d: Date) {
  const off = d.getTimezoneOffset() * 60_000
  return new Date(d.getTime() - off).toISOString().slice(0, 16)
}

function AddShowForm() {
  const t = useT()
  const r = useRadio()
  const [title, setTitle] = useState('')
  const [start, setStart] = useState(() => {
    const d = new Date(Date.now() + 3600_000)
    d.setMinutes(0, 0, 0)
    return localInputValue(d)
  })
  const [minutes, setMinutes] = useState(60)
  const [streamUrl, setStreamUrl] = useState('')
  const [err, setErr] = useState<ShowError | null>(null)
  return (
    <form
      className="flex flex-col gap-2 rounded-xl border border-line p-3"
      data-testid="add-show"
      onSubmit={async (e) => {
        e.preventDefault()
        const input = { title, description: '', start: new Date(start), durationMin: minutes, streamUrl }
        const v = validateShow(input, Date.now())
        setErr(v)
        if (v) return
        if (await r.addShow(input)) {
          setTitle('')
          setStreamUrl('')
        }
      }}
    >
      <div className="label">{t.addShow}</div>
      <input className="field" placeholder={t.showTitle} value={title} onChange={(e) => setTitle(e.target.value)} data-testid="show-title" />
      <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
        <input className="field" type="datetime-local" aria-label={t.showStart} value={start} onChange={(e) => setStart(e.target.value)} data-testid="show-start" />
        <input className="field" type="number" min={5} max={720} step={5} aria-label={t.showDuration} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
      </div>
      <input className="field" placeholder={t.streamUrl} value={streamUrl} onChange={(e) => setStreamUrl(e.target.value)} />
      {err && <p className="text-xs text-pink">{t[SHOW_ERR[err]]}</p>}
      <button className="btn btn-on self-start px-6" data-testid="show-submit">
        {t.addShow}
      </button>
    </form>
  )
}

function KolabCard() {
  const t = useT()
  const r = useRadio()
  const lang = useDj((st) => st.lang)
  const profile = useCabinet((s) => s.profile)
  const uid = useCabinet((s) => s.session?.user.id)
  const now = useNow()
  const live = useMemo(() => onAir(r.shows, now), [r.shows, now])
  const next = useMemo(() => byDay(upcoming(r.shows, now)), [r.shows, now])
  const isResident = profile && profile.role !== 'listener'
  const canManage = (s: Show) => !!uid && (s.host_id === uid || profile?.role === 'admin')

  return (
    <section className="card flex min-w-0 flex-col gap-3 p-4" data-testid="kolab-radio">
      <h3 className="font-black text-pink">{t.kolabRadio}</h3>
      <div className="label">{t.onAirNow}</div>
      {live.length === 0 ? <p className="text-xs text-muted">{t.nothingOnAir}</p> : <ul className="flex flex-col gap-1">{live.map((s) => <ShowRow key={s.id} s={s} live canManage={canManage(s)} />)}</ul>}
      <div className="label">{t.schedule}</div>
      {next.length === 0 && <p className="text-xs text-muted">{t.noShows}</p>}
      {next.map(([day, list]) => (
        <div key={day} className="flex flex-col gap-1">
          <div className="text-xs font-bold text-cyan">{new Date(list[0].starts_at).toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <ul className="flex flex-col gap-1">{list.map((s) => <ShowRow key={s.id} s={s} live={false} canManage={canManage(s)} />)}</ul>
        </div>
      ))}
      {isResident ? <AddShowForm /> : <p className="text-xs text-muted">{t.signInToSchedule}</p>}
      {r.kolabError && <p className="text-xs text-pink">{t.errorPrefix}: {r.kolabError}</p>}
    </section>
  )
}

function SetsCard() {
  const t = useT()
  const r = useRadio()
  return (
    <section className="card flex min-w-0 flex-col gap-2 p-4" data-testid="public-sets">
      <h3 className="font-black">{t.residentSets}</h3>
      {r.sets.length === 0 && <p className="text-xs text-muted">{t.noPublicSets}</p>}
      <ul className="flex flex-col gap-1">
        {r.sets.map((s) => (
          <li key={s.id} className="flex min-w-0 items-center gap-2 rounded-lg bg-panel2 px-3 py-2">
            <button className="btn btn-on shrink-0" onClick={() => void r.playSet(s)} aria-label={t.listen}>▶</button>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold">{s.title}</div>
              <div className="truncate text-xs text-muted">{s.owner?.display_name ?? ''}{s.tracklist?.length ? ` · ${s.tracklist.length} ${t.tracksCount}` : ''}</div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function WorldCard() {
  const t = useT()
  const r = useRadio()
  const [q, setQ] = useState(r.query)
  return (
    <section className="card flex min-w-0 flex-col gap-3 p-4" data-testid="world-radio">
      <h3 className="font-black text-cyan">{t.worldRadio}</h3>
      <form
        className="flex min-w-0 gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void r.search({ query: q })
        }}
      >
        <input className="field" placeholder={t.searchStations} value={q} onChange={(e) => setQ(e.target.value)} data-testid="station-search" />
        <button className="btn shrink-0 px-4">⌕</button>
      </form>
      <div className="flex flex-wrap gap-1">
        {GENRES.map((g) => (
          <button
            key={g}
            className={`btn ${!r.query && r.genre === g ? 'btn-on' : ''}`}
            onClick={() => {
              setQ('')
              void r.search({ genre: g, query: '' })
            }}
          >
            {g}
          </button>
        ))}
      </div>
      {r.searching && <p className="text-xs text-muted">{t.searching}</p>}
      {r.searchError && <p className="text-xs text-pink">{t.radioUnavailable}</p>}
      {!r.searching && !r.searchError && r.stations.length === 0 && <p className="text-xs text-muted">{t.noStations}</p>}
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-1 md:grid-cols-2" data-testid="stations">
        {r.stations.map((s) => {
          const active = r.nowPlaying?.kind === 'station' && r.nowPlaying.id === s.id
          return (
            <li key={s.id}>
              <button className={`flex w-full min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-left ${active ? 'bg-cyan/15 ring-1 ring-cyan' : 'bg-panel2'}`} onClick={() => void r.playStation(s)}>
                {s.favicon ? <img src={s.favicon} alt="" loading="lazy" className="h-8 w-8 shrink-0 rounded-md bg-ink object-cover" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} /> : <span className="h-8 w-8 shrink-0 rounded-md bg-ink" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold">{s.name}</span>
                  <span className="block truncate text-xs text-muted">{[s.country, s.codec, s.bitrate ? `${s.bitrate}k` : '', s.tags.slice(0, 2).join(', ')].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function RadioView() {
  useEffect(() => {
    const r = useRadio.getState()
    useCabinet.getState().init()
    void r.loadKolab()
    if (r.stations.length === 0) void r.search({})
  }, [])
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <NowPlayingBar />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="flex min-w-0 flex-col gap-3">
          <KolabCard />
          <SetsCard />
        </div>
        <WorldCard />
      </div>
    </div>
  )
}
