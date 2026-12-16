// Copyright (c) 2026 KOLAB. All rights reserved.
import { useEffect, useRef, useState } from 'react'
import { getDeck, useDj, type DeckId } from '../../stores/djStore'
import { formatTime } from '../../dj/mixMath'
import { useT } from '../useT'
import { DetailWave, OverviewWave } from './Waveform'

const CUE_COLORS = ['#22E39A', '#FFC940', '#FF2A85', '#7B2CFF']

function Clock({ deck }: { deck: DeckId }) {
  const ref = useRef<HTMLSpanElement>(null)
  const t = useT()
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const d = getDeck(deck)
      if (ref.current && d) {
        const left = d.duration - d.position
        ref.current.textContent = `${formatTime(d.position)} / −${formatTime(left)} ${t.remaining}`
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [deck, t.remaining])
  return <span ref={ref} className="tabular-nums text-xs text-muted" />
}

export function DeckView({ deck }: { deck: DeckId }) {
  const t = useT()
  const s = useDj((st) => st.decks[deck])
  const a = useDj()
  const fileRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  const accent = deck === 'A' ? 'text-cyan' : 'text-pink'
  const effBpm = s.bpm > 0 ? s.bpm * (1 + s.tempo / 100) : 0
  const longPress = useRef<number | null>(null)

  return (
    <section
      className={`card flex min-w-0 flex-col gap-2 p-3 ${dragOver ? 'ring-2 ring-cyan' : ''}`}
      aria-label={`${t.deck} ${deck}`}
      onDragOver={(e) => {
        e.preventDefault()
        setDragOver(true)
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragOver(false)
        const f = e.dataTransfer.files?.[0]
        const id = e.dataTransfer.getData('text/kolab-track')
        if (f) void a.loadFile(deck, f)
        else if (id) void a.loadTrack(deck, Number(id))
      }}
    >
      <header className="flex items-center gap-2">
        <span className={`text-2xl font-black ${accent}`}>{deck}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-bold" data-testid={`deck-${deck}-title`}>
            {s.title || t.dropHere}
          </div>
          <Clock deck={deck} />
        </div>
        <div className="text-right">
          <div className={`text-xl font-black tabular-nums ${accent}`} data-testid={`deck-${deck}-bpm`}>
            {s.analyzing ? '…' : effBpm > 0 ? effBpm.toFixed(2) : '—'}
          </div>
          <div className="label">{t.bpm}</div>
        </div>
        <button className="btn" onClick={() => fileRef.current?.click()}>
          {t.loadTrack}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="audio/*"
          hidden
          data-testid={`deck-${deck}-file`}
          onChange={(e) => {
            const f = e.currentTarget.files?.[0]
            if (f) void a.loadFile(deck, f)
            e.currentTarget.value = ''
          }}
        />
      </header>

      <OverviewWave deck={deck} />
      <DetailWave deck={deck} />
      {s.analyzing && <div className="text-xs text-muted">{t.analyzing}</div>}

      <div className="flex flex-wrap items-center gap-2">
        <button
          className={`btn h-12 w-20 text-sm ${s.playing ? 'btn-on' : ''}`}
          onClick={() => a.togglePlay(deck)}
          disabled={!s.duration}
          data-testid={`deck-${deck}-play`}
        >
          {s.playing ? t.pause : t.play}
        </button>
        <button className="btn h-12 w-16 text-sm" onClick={() => a.cue(deck)} disabled={!s.duration}>
          {t.cue}
        </button>
        <button className="btn h-12 w-16 text-sm" onClick={() => a.sync(deck)} disabled={!s.bpm} data-testid={`deck-${deck}-sync`}>
          {t.sync}
        </button>
        <div className="flex gap-1">
          {[-1, 1].map((dir) => (
            <button
              key={dir}
              className="btn h-12 w-10"
              aria-label={dir < 0 ? 'nudge −' : 'nudge +'}
              onPointerDown={() => a.bend(deck, 1 + dir * 0.04)}
              onPointerUp={() => a.bend(deck, 1)}
              onPointerLeave={() => a.bend(deck, 1)}
            >
              {dir < 0 ? '◀' : '▶'}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className="label mb-1">{t.tempo}: <span className="text-cyan tabular-nums">{s.tempo >= 0 ? '+' : ''}{s.tempo.toFixed(2)}%</span></div>
          <input
            type="range"
            className="w-full"
            aria-label={`${t.tempo} ${deck}`}
            min={-s.tempoRange}
            max={s.tempoRange}
            step={0.01}
            value={s.tempo}
            onChange={(e) => a.setTempo(deck, Number(e.currentTarget.value))}
            onDoubleClick={() => a.setTempo(deck, 0)}
            data-testid={`deck-${deck}-tempo`}
          />
          <div className="mt-1 flex gap-1">
            {([8, 16, 50] as const).map((r) => (
              <button key={r} className={`btn px-2 py-1 ${s.tempoRange === r ? 'btn-on' : ''}`} onClick={() => a.setTempoRange(deck, r)}>
                ±{r}
              </button>
            ))}
          </div>
        </div>
        <div className="min-w-0">
          <div className="label mb-1" title={t.hotCueHint}>{t.hotCues}</div>
          <div className="grid grid-cols-4 gap-1">
            {s.hotCues.map((c, i) => (
              <button
                key={i}
                className="btn h-9 px-0"
                style={c !== null ? { background: CUE_COLORS[i], color: '#0A0B10', borderColor: CUE_COLORS[i] } : undefined}
                disabled={!s.duration}
                onClick={() => a.hotCue(deck, i)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  a.clearHotCue(deck, i)
                }}
                onPointerDown={() => {
                  longPress.current = window.setTimeout(() => a.clearHotCue(deck, i), 700)
                }}
                onPointerUp={() => longPress.current && clearTimeout(longPress.current)}
                title={t.hotCueHint}
              >
                {i + 1}
              </button>
            ))}
          </div>
          <div className="label mb-1 mt-2">{t.loop}</div>
          <div className="flex flex-wrap gap-1">
            {[1, 2, 4, 8, 16].map((b) => (
              <button
                key={b}
                className={`btn px-2 py-1 ${s.loopBeats === b ? 'btn-on' : ''}`}
                disabled={!s.duration}
                onClick={() => a.setLoop(deck, b)}
                data-testid={`deck-${deck}-loop-${b}`}
              >
                {b}
              </button>
            ))}
            <button className="btn px-2 py-1" disabled={s.loopBeats === null} onClick={() => a.setLoop(deck, null)}>
              {t.exit}
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
