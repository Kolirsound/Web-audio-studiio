// Copyright (c) 2026 KOLAB. All rights reserved.
import { useEffect, useRef, useState } from 'react'
import { useStudio, type StudioReport } from '../../stores/studioStore'
import { studioEq, type PresetId } from '../../studio/master'
import type { WaveformData } from '../../audio/analysis/waveform'
import { formatTime } from '../../dj/mixMath'
import { EXPORT_FORMATS, LOSSY_CEILING_DB, exportFormat, exportRate } from '../../studio/exportFormat'
import { useT } from '../useT'

const PRESET_IDS: PresetId[] = ['streaming', 'club', 'radio', 'podcast']

function Slider({ label, value, min, max, step, onChange, display, testid }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; display: string; testid?: string
}) {
  return (
    <label className="block min-w-0">
      <div className="flex justify-between gap-2 text-[11px] text-[#B5C0DC]">
        <span className="truncate">{label}</span>
        <span className="shrink-0 font-bold tabular-nums text-cyan">{display}</span>
      </div>
      <input type="range" className="w-full" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.currentTarget.value))} data-testid={testid} />
    </label>
  )
}

function Wave({ data, color, label, active, onClick, testid }: { data: WaveformData | null; color: string; label: string; active: boolean; onClick?: () => void; testid: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    const W = (c.width = Math.max(1, c.clientWidth * dpr))
    const H = (c.height = Math.max(1, c.clientHeight * dpr))
    const g = c.getContext('2d')!
    g.clearRect(0, 0, W, H)
    if (!data) return
    const n = data.peak.length
    g.fillStyle = color
    for (let x = 0; x < W; x++) {
      const i = Math.floor((x / W) * n)
      const h = Math.max(1, data.peak[i] * H * 0.95)
      g.fillRect(x, (H - h) / 2, 1, h)
    }
    // 0 dBFS guide lines show how close the master gets to the top.
    g.fillStyle = 'rgba(255,255,255,0.12)'
    g.fillRect(0, H * 0.025, W, 1)
    g.fillRect(0, H * 0.975, W, 1)
  }, [data, color])
  return (
    <button className={`relative block w-full overflow-hidden rounded-xl border bg-ink text-left ${active ? 'border-cyan' : 'border-line'}`} onClick={onClick} disabled={!data} data-testid={testid}>
      <span className="absolute left-2 top-1 z-10 rounded bg-ink/80 px-1 text-[10px] font-bold uppercase text-muted">{label}</span>
      <canvas ref={ref} className="h-20 w-full" />
    </button>
  )
}

const fmt = (v: number, unit: string) => (Number.isFinite(v) ? `${v.toFixed(1)} ${unit}` : '—')

function Report({ r }: { r: StudioReport }) {
  const t = useT()
  const rows: [string, number, number, string][] = [
    [t.stLoudness, r.before.lufs, r.after.lufs, 'LUFS'],
    [t.stTruePeak, r.before.truePeakDb, r.after.truePeakDb, 'dBTP'],
    [t.stRange, r.before.lra, r.after.lra, 'LU'],
    [t.stShortTerm, r.before.maxShortTerm, r.after.maxShortTerm, 'LUFS'],
    ['RMS', r.before.rmsDb, r.after.rmsDb, 'dBFS'],
  ]
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="studio-report">
      <table className="w-full text-xs tabular-nums">
        <thead>
          <tr className="text-muted">
            <th className="py-1 text-left font-normal" />
            <th className="py-1 text-right font-normal">{t.stBefore}</th>
            <th className="py-1 text-right font-normal">{t.stAfter}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, a, b, unit]) => (
            <tr key={name} className="border-t border-line">
              <td className="py-1">{name}</td>
              <td className="py-1 text-right text-muted">{fmt(a, unit)}</td>
              <td className="py-1 text-right font-bold text-cyan" data-testid={unit === 'LUFS' && name === t.stLoudness ? 'after-lufs' : unit === 'dBTP' ? 'after-tp' : undefined}>{fmt(b, unit)}</td>
            </tr>
          ))}
          <tr className="border-t border-line">
            <td className="py-1">{t.stDuration}</td>
            <td className="py-1 text-right text-muted">{formatTime(r.before.duration)}</td>
            <td className="py-1 text-right font-bold text-cyan">{formatTime(r.after.duration)}</td>
          </tr>
        </tbody>
      </table>
      <p className="text-[11px] text-muted">
        {!r.reached && <span className="block text-pink" data-testid="not-reached">{t.stNotReached}</span>}
        {t.stGain} {r.gainDb >= 0 ? '+' : ''}{r.gainDb.toFixed(1)} dB · {t.stComp} −{r.compGrDb.toFixed(1)} dB · {t.stLimiter} −{r.limiterGrDb.toFixed(1)} dB
      </p>
    </div>
  )
}

/** Tempo and key of the loaded track, for DJs: Camelot code first, classic name next to it. */
function TrackFacts() {
  const t = useT()
  const analyzing = useStudio((st) => st.analyzing)
  const a = useStudio((st) => st.analysis)
  const chip = 'flex items-baseline gap-1.5 rounded-lg border border-line bg-panel2 px-2.5 py-1'
  if (analyzing || !a) {
    return (
      <div className="flex flex-wrap gap-2 text-xs text-muted" data-testid="studio-facts">
        <span className={chip}>{analyzing ? t.analyzing : '—'}</span>
      </div>
    )
  }
  const unsure = a.key !== null && a.key.confidence < 0.25
  return (
    <div className="flex flex-wrap gap-2 text-xs" data-testid="studio-facts">
      <span className={chip}>
        <span className="text-muted">{t.bpm}</span>
        <b className="text-sm tabular-nums text-cyan" data-testid="studio-bpm">{a.bpm > 0 ? a.bpm.toFixed(1) : '—'}</b>
      </span>
      <span className={chip} title={unsure ? t.keyUnsure : undefined}>
        <span className="text-muted">{t.musicalKey}</span>
        {a.key ? (
          <>
            <b className="text-sm tabular-nums text-cyan" data-testid="studio-key">{unsure ? '≈ ' : ''}{a.key.camelot}</b>
            <span className="font-bold" data-testid="studio-key-name">{a.key.name}</span>
          </>
        ) : (
          <span className="text-muted" data-testid="studio-key">{t.noKey}</span>
        )}
      </span>
    </div>
  )
}

/** File format of the master: WAV, FLAC (lossless, smaller) or MP3, with the advice a mastering engineer would give. */
function FormatPicker() {
  const t = useT()
  const format = useStudio((st) => st.format)
  const setFormat = useStudio((st) => st.setFormat)
  const ceiling = useStudio((st) => st.settings.ceilingDb)
  const update = useStudio((st) => st.update)
  const rate = useStudio((st) => st.sampleRate)
  const encoding = useStudio((st) => st.encoding)
  const lossyPeak = useStudio((st) => st.lossyPeakDb)
  const fileFormat = useStudio((st) => st.fileFormat)
  const fmt = exportFormat(format)
  const kinds = ['wav', 'flac', 'mp3'] as const
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="format-picker">
      <div className="label">{t.stFormat}</div>
      {kinds.map((kind) => (
        <div key={kind} className="flex flex-wrap items-center gap-1">
          <span className="w-12 text-xs font-bold text-muted">{kind.toUpperCase()}</span>
          {EXPORT_FORMATS.filter((f) => f.kind === kind).map((f) => (
            <button key={f.id} className={`btn ${format === f.id ? 'btn-on' : ''}`} disabled={encoding} onClick={() => setFormat(f.id)} data-testid={`format-${f.id}`}>
              {f.detail}
            </button>
          ))}
        </div>
      ))}
      <p className="text-[11px] text-muted">
        {fmt.kind === 'flac' ? t.stFlacNote : fmt.kind === 'mp3' ? t.stMp3Note : t.stWavNote}
        {fmt.kind === 'mp3' && rate > 48000 && ` ${t.stMp3Rate.replace('{rate}', (exportRate(format, rate) / 1000).toFixed(1))}`}
      </p>
      {fmt.lossy && ceiling > LOSSY_CEILING_DB && (
        <p className="flex flex-wrap items-center gap-2 text-[11px] text-[#FFB020]" data-testid="mp3-ceiling-hint">
          {t.stMp3Ceiling}
          <button className="btn" onClick={() => update({ ceilingDb: LOSSY_CEILING_DB })} data-testid="mp3-ceiling-fix">{t.stSetCeiling}</button>
        </p>
      )}
      {fileFormat && exportFormat(fileFormat).lossy && lossyPeak !== null && (
        <p className={`text-[11px] ${lossyPeak > -0.1 ? 'text-pink' : 'text-[#22E39A]'}`} data-testid="lossy-peak">
          {t.stLossyPeak}: {lossyPeak.toFixed(1)} dBTP{lossyPeak > -0.1 ? ` · ${t.stOverZero}` : ''}
        </p>
      )}
    </div>
  )
}

export function StudioView() {
  const t = useT()
  const s = useStudio()
  const fileRef = useRef<HTMLInputElement>(null)
  const [saved, setSaved] = useState<'' | 'ok' | 'no'>('')
  const set = s.settings
  const eq = set.eq
  const [lowCut, low, presence, air] = [eq[0].on ? eq[0].freq : 20, eq[1].gain, eq[2].gain, eq[3].gain]
  const setEq = (lc: number, lo: number, pr: number, ai: number) => s.update({ eq: studioEq(lc, lo, pr, ai) })
  useEffect(() => () => useStudio.getState().dispose(), [])

  const saveToCabinet = async () => {
    setSaved('')
    const file = s.masterFile()
    if (!file) return
    const { useCabinet } = await import('../../stores/cabinetStore')
    const c = useCabinet.getState()
    c.init()
    if (!c.session || c.profile?.role === 'listener') return setSaved('no')
    await c.uploadTracks([file])
    const up = useCabinet.getState().uploads.find((u) => u.name === file.name)
    setSaved(up && !up.error ? 'ok' : 'no')
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]" data-testid="studio">
      <section className="card flex min-w-0 flex-col gap-3 p-4">
        <header className="flex flex-wrap items-center gap-2">
          <h2 className="min-w-0 flex-1 font-black">{t.studioTitle}</h2>
          <button className="btn btn-on" disabled={s.busy} onClick={() => fileRef.current?.click()} data-testid="studio-open">
            + {t.stOpen}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="audio/*,.wav,.flac,.aiff,.aif,.mp3,.m4a,.ogg"
            hidden
            data-testid="studio-file"
            onChange={(e) => {
              const f = e.currentTarget.files?.[0]
              e.currentTarget.value = ''
              if (f) void s.load(f)
            }}
          />
        </header>
        <p className="text-xs text-muted">{t.studioIntro}</p>
        {s.fileName && (
          <div className="truncate text-sm font-bold" data-testid="studio-name">
            {s.fileName} <span className="font-normal text-muted">· {formatTime(s.duration)} · {(s.sampleRate / 1000).toFixed(1)} kHz</span>
          </div>
        )}
        {s.fileName && <TrackFacts />}
        <Wave data={s.origWave} color="#7B8BB5" label={`A · ${t.stOriginal}`} active={s.side === 'orig'} onClick={() => s.setSide('orig')} testid="wave-orig" />
        <Wave data={s.masterWave} color="#00F0FF" label={`B · ${t.stMaster}`} active={s.side === 'master'} onClick={() => s.setSide('master')} testid="wave-master" />
        <div className="flex flex-wrap items-center gap-2">
          <button className={`btn ${s.playing ? 'btn-on' : ''}`} disabled={!s.origWave} onClick={() => (s.playing ? s.stop() : void s.play())} data-testid="studio-play">
            {s.playing ? '■' : '▶'} {s.playing ? t.stStop : t.stListen}
          </button>
          <div className="flex overflow-hidden rounded-lg border border-line">
            <button className={`px-3 py-1.5 text-xs font-bold ${s.side === 'orig' ? 'bg-cyan text-ink' : ''}`} onClick={() => s.setSide('orig')} data-testid="ab-a">A</button>
            <button className={`px-3 py-1.5 text-xs font-bold ${s.side === 'master' ? 'bg-cyan text-ink' : ''}`} disabled={!s.masterWave} onClick={() => s.setSide('master')} data-testid="ab-b">B</button>
          </div>
          <span className="text-[11px] text-muted">{t.stAbHint}</span>
        </div>
        {s.error && <p className="text-xs text-pink" data-testid="studio-error">{s.error === 'decode' ? t.stDecodeError : s.error === 'too-long' ? t.stTooLong : `${t.errorPrefix}: ${s.error}`}</p>}
        {s.report && <Report r={s.report} />}
        {s.fileUrl && s.fileFormat && (
          <div className="flex flex-wrap items-center gap-2">
            {s.encoding ? (
              <span className="btn btn-on opacity-70" data-testid="studio-encoding">{t.stEncoding} {Math.round(s.progress * 100)}%</span>
            ) : (
              <a className="btn btn-on" href={s.fileUrl} download={s.masterFile()?.name} data-testid="studio-download">
                ⬇ {t.stDownload} {exportFormat(s.fileFormat).kind.toUpperCase()} {exportFormat(s.fileFormat).detail} · {(s.fileSize / 1e6).toFixed(1)} MB
              </a>
            )}
            <button className="btn" disabled={s.encoding} onClick={() => void saveToCabinet()} data-testid="studio-save">{t.stSaveCabinet}</button>
            {saved === 'ok' && <span className="text-xs text-[#22E39A]">{t.stSaved}</span>}
            {saved === 'no' && <span className="text-xs text-pink">{t.stSaveNeedsResident}</span>}
          </div>
        )}
      </section>

      <section className="card flex min-w-0 flex-col gap-3 p-4" data-testid="studio-settings">
        <div className="label">{t.stTarget}</div>
        <div className="grid grid-cols-2 gap-1 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
          {PRESET_IDS.map((id) => (
            <button key={id} className={`btn ${s.preset === id ? 'btn-on' : ''}`} onClick={() => s.setPreset(id)} data-testid={`preset-${id}`}>
              {t[`stPreset_${id}`]}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Slider label={t.stLoudness} value={set.targetLufs} min={-30} max={-5} step={0.5} display={`${set.targetLufs.toFixed(1)} LUFS`} onChange={(v) => s.update({ targetLufs: v })} testid="target-lufs" />
          <Slider label={t.stCeiling} value={set.ceilingDb} min={-3} max={0} step={0.1} display={`${set.ceilingDb.toFixed(1)} dBTP`} onChange={(v) => s.update({ ceilingDb: v })} />
        </div>

        <div className="label">EQ</div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Slider label={t.stLowCut} value={lowCut} min={20} max={150} step={1} display={lowCut <= 20 ? t.off : `${lowCut} Hz`} onChange={(v) => setEq(v, low, presence, air)} />
          <Slider label={t.stLow} value={low} min={-6} max={6} step={0.5} display={`${low > 0 ? '+' : ''}${low} dB`} onChange={(v) => setEq(lowCut, v, presence, air)} />
          <Slider label={t.stPresence} value={presence} min={-6} max={6} step={0.5} display={`${presence > 0 ? '+' : ''}${presence} dB`} onChange={(v) => setEq(lowCut, low, v, air)} />
          <Slider label={t.stAir} value={air} min={-6} max={6} step={0.5} display={`${air > 0 ? '+' : ''}${air} dB`} onChange={(v) => setEq(lowCut, low, presence, v)} />
        </div>

        <div className="flex items-center gap-2">
          <div className="label flex-1">{t.stCompressor}</div>
          <button className={`btn ${set.comp.on ? 'btn-on' : ''}`} onClick={() => s.update({ comp: { ...set.comp, on: !set.comp.on } })} data-testid="comp-on">
            {set.comp.on ? t.on : t.off}
          </button>
        </div>
        <div className={`grid grid-cols-1 gap-2 sm:grid-cols-2 ${set.comp.on ? '' : 'opacity-50'}`}>
          <Slider label={t.stThreshold} value={set.comp.thresholdDb} min={-40} max={0} step={0.5} display={`${set.comp.thresholdDb} dB`} onChange={(v) => s.update({ comp: { ...set.comp, thresholdDb: v } })} />
          <Slider label={t.stRatio} value={set.comp.ratio} min={1} max={10} step={0.1} display={`${set.comp.ratio.toFixed(1)}:1`} onChange={(v) => s.update({ comp: { ...set.comp, ratio: v } })} />
          <Slider label={t.stAttack} value={set.comp.attackMs} min={0.5} max={100} step={0.5} display={`${set.comp.attackMs} ms`} onChange={(v) => s.update({ comp: { ...set.comp, attackMs: v } })} />
          <Slider label={t.stRelease} value={set.comp.releaseMs} min={20} max={1000} step={10} display={`${set.comp.releaseMs} ms`} onChange={(v) => s.update({ comp: { ...set.comp, releaseMs: v } })} />
        </div>

        <div className="label">{t.stFinish}</div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Slider label={t.stWidth} value={set.width} min={0} max={1.5} step={0.05} display={`${Math.round(set.width * 100)}%`} onChange={(v) => s.update({ width: v })} />
          <Slider label={t.stLimRelease} value={set.limiterReleaseMs} min={10} max={500} step={5} display={`${set.limiterReleaseMs} ms`} onChange={(v) => s.update({ limiterReleaseMs: v })} />
          <Slider label={t.stFadeIn} value={set.fadeInSec} min={0} max={10} step={0.1} display={`${set.fadeInSec.toFixed(1)} s`} onChange={(v) => s.update({ fadeInSec: v })} />
          <Slider label={t.stFadeOut} value={set.fadeOutSec} min={0} max={20} step={0.1} display={`${set.fadeOutSec.toFixed(1)} s`} onChange={(v) => s.update({ fadeOutSec: v })} />
        </div>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={set.trimSilence} onChange={(e) => {
            const on = e.currentTarget.checked
            s.update({ trimSilence: on })
          }} />
          {t.stTrim}
        </label>
        <FormatPicker />
        <button className="btn btn-pink h-11 text-sm" disabled={!s.origWave || s.busy} onClick={() => void s.render()} data-testid="studio-render">
          {s.busy && s.origWave ? `${t.stRendering} ${Math.round(s.progress * 100)}%` : `⚙ ${t.stRender}`}
        </button>
        {s.busy && s.origWave && (
          <div className="h-1.5 overflow-hidden rounded-full bg-panel2">
            <div className="h-full bg-cyan transition-all" style={{ width: `${Math.round(s.progress * 100)}%` }} />
          </div>
        )}
      </section>
    </div>
  )
}
