// Copyright (c) 2026 KOLAB. All rights reserved.
// Studio controls: sliders, the 6-band parametric EQ with its response curve, and the multiband compressor.
import { useEffect, useRef, useState } from 'react'
import { design, magnitudeDb } from '../../audio/biquad'
import { isActive, type EqBand } from '../../audio/proEq'
import { defaultMultiband, type MultibandBand, type MultibandSettings } from '../../studio/master'
import { AI_FREQS, AI_LIMIT_DB, AI_Q, parsePlayerCode, PLAYER_PRESETS, playerPreset } from '../../studio/playerSound'
import { useStudio } from '../../stores/studioStore'
import { useT } from '../useT'

export function Slider({ label, value, min, max, step, onChange, display, testid }: {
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

export const fmtHz = (f: number) => (f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 1 : 2)} kHz` : `${Math.round(f)} Hz`)
const signed = (v: number, unit = 'dB') => `${v > 0 ? '+' : ''}${v.toFixed(1)} ${unit}`

/** Frequency slider on a log scale (what the ear hears as even steps). */
export function FreqSlider({ label, value, min, max, onChange, testid }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; testid?: string }) {
  const pos = Math.round((1000 * Math.log(value / min)) / Math.log(max / min))
  return (
    <Slider
      label={label}
      value={pos}
      min={0}
      max={1000}
      step={1}
      display={fmtHz(value)}
      testid={testid}
      onChange={(p) => {
        const f = min * Math.pow(max / min, p / 1000)
        onChange(f >= 1000 ? Math.round(f / 10) * 10 : Math.round(f))
      }}
    />
  )
}

const BAND_COLORS = ['#7B8BB5', '#FF2A85', '#FFB020', '#22E39A', '#00F0FF', '#B47CFF']
const F_MIN = 20
const F_MAX = 20000
const DB_RANGE = 15

/** Response curve of the whole EQ, with a dot per band (click a dot to edit that band). */
function EqCurve({ bands, selected, onSelect, fs, testid = 'studio-eq-curve' }: { bands: EqBand[]; selected: number; onSelect: (i: number) => void; fs: number; testid?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const xOf = (f: number, W: number) => (Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN)) * W
  const yOf = (d: number, H: number) => H / 2 - (d / DB_RANGE) * (H / 2 - 6)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    const W = (c.width = Math.max(1, c.clientWidth * dpr))
    const H = (c.height = Math.max(1, c.clientHeight * dpr))
    const g = c.getContext('2d')!
    g.clearRect(0, 0, W, H)
    g.fillStyle = 'rgba(255,255,255,0.06)'
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) g.fillRect(Math.round(xOf(f, W)), 0, 1, H)
    for (const d of [-12, -6, 6, 12]) g.fillRect(0, Math.round(yOf(d, H)), W, 1)
    g.fillStyle = 'rgba(255,255,255,0.18)'
    g.fillRect(0, Math.round(yOf(0, H)), W, 1)
    const coefs = bands.filter(isActive).map((b) => design(b.type, b.freq, b.gain, b.q, fs))
    g.beginPath()
    for (let x = 0; x <= W; x += 2) {
      const f = F_MIN * Math.pow(F_MAX / F_MIN, x / W)
      const d = coefs.reduce((a, k) => a + magnitudeDb(k, f, fs), 0)
      const y = yOf(Math.max(-DB_RANGE, Math.min(DB_RANGE, d)), H)
      if (x === 0) g.moveTo(x, y)
      else g.lineTo(x, y)
    }
    g.strokeStyle = '#00F0FF'
    g.lineWidth = 2 * dpr
    g.stroke()
    bands.forEach((b, i) => {
      const x = xOf(b.freq, W)
      const y = yOf(b.type === 'highpass' ? 0 : b.gain, H)
      g.beginPath()
      g.arc(x, y, (i === selected ? 6 : 4) * dpr, 0, Math.PI * 2)
      g.fillStyle = b.on ? BAND_COLORS[i % BAND_COLORS.length] : '#3A4460'
      g.fill()
      if (i === selected) {
        g.strokeStyle = '#fff'
        g.lineWidth = 1.5 * dpr
        g.stroke()
      }
    })
  }, [bands, selected, fs])
  return (
    <canvas
      ref={ref}
      className="h-28 w-full cursor-pointer rounded-xl border border-line bg-ink"
      data-testid={testid}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        const f = F_MIN * Math.pow(F_MAX / F_MIN, (e.clientX - r.left) / r.width)
        let best = 0
        bands.forEach((b, i) => {
          if (Math.abs(Math.log(b.freq / f)) < Math.abs(Math.log(bands[best].freq / f))) best = i
        })
        onSelect(best)
      }}
    />
  )
}

/** Six-band parametric EQ: pick a band, set frequency, gain and width. */
export function EqPanel() {
  const t = useT()
  const eq = useStudio((s) => s.settings.eq)
  const update = useStudio((s) => s.update)
  const fs = useStudio((s) => s.sampleRate) || 48000
  const [sel, setSel] = useState(4)
  const b = eq[Math.min(sel, eq.length - 1)]
  const names = [t.stLowCut, t.stEqLowShelf, t.stEqLowMid, t.stEqMid, t.stEqPresence, t.stEqAir]
  const patch = (p: Partial<EqBand>) => update({ eq: eq.map((x, i) => (i === sel ? { ...x, ...p } : x)) })
  const ranges: [number, number][] = [[20, 300], [30, 500], [80, 2000], [200, 8000], [1000, 16000], [3000, 20000]]
  const [fMin, fMax] = ranges[sel] ?? [20, 20000]
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="eq-panel">
      <div className="flex items-center gap-2">
        <div className="label flex-1">{t.stEq}</div>
        <button className="btn" onClick={() => update({ eq: eq.map((x, i) => ({ ...x, gain: 0, on: i === 0 ? x.on : true })) })} data-testid="eq-flat">{t.stEqFlat}</button>
      </div>
      <EqCurve bands={eq} selected={sel} onSelect={setSel} fs={fs} />
      <div className="grid grid-cols-3 gap-1">
        {eq.map((x, i) => (
          <button
            key={i}
            className={`truncate rounded-lg border px-1 py-1.5 text-[11px] font-bold ${i === sel ? 'border-cyan bg-cyan text-ink' : 'border-line bg-panel2'} ${x.on ? '' : 'opacity-50'}`}
            style={i === sel ? undefined : { color: BAND_COLORS[i] }}
            onClick={() => setSel(i)}
            data-testid={`eq-band-${i}`}
          >
            {names[i]}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <FreqSlider label={t.stFreq} value={b.freq} min={fMin} max={fMax} onChange={(f) => patch({ freq: f, on: sel === 0 ? f > 20 : b.on })} testid="eq-freq" />
        {b.type === 'highpass' ? (
          <label className="flex items-center gap-2 self-end text-xs">
            <input type="checkbox" checked={b.on} onChange={(e) => {
              const on = e.currentTarget.checked
              patch({ on })
            }} data-testid="eq-band-on" />
            {t.on}
          </label>
        ) : (
          <Slider label={t.stGain} value={b.gain} min={-12} max={12} step={0.5} display={signed(b.gain)} onChange={(v) => patch({ gain: v })} testid="eq-gain" />
        )}
        {b.type === 'peaking' && (
          <Slider label={t.stQ} value={b.q} min={0.3} max={6} step={0.05} display={`Q ${b.q.toFixed(2)}`} onChange={(v) => patch({ q: v })} testid="eq-q" />
        )}
        {b.type !== 'highpass' && (
          <label className="flex items-center gap-2 self-end text-xs">
            <input type="checkbox" checked={b.on} onChange={(e) => {
              const on = e.currentTarget.checked
              patch({ on })
            }} data-testid="eq-band-on" />
            {t.on}
          </label>
        )}
      </div>
    </div>
  )
}

/** Three-band compressor: crossovers plus threshold, ratio, timing and gain per band. */
export function MultibandPanel() {
  const t = useT()
  const m = useStudio((s) => s.settings.multiband) ?? defaultMultiband()
  const update = useStudio((s) => s.update)
  const gr = useStudio((s) => s.report?.mbGrDb)
  const set = (p: Partial<MultibandSettings>) => update({ multiband: { ...m, ...p } })
  const setBand = (i: number, p: Partial<MultibandBand>) => set({ bands: m.bands.map((b, k) => (k === i ? { ...b, ...p } : b)) as MultibandSettings['bands'] })
  const names = [t.stMbLow, t.stMbMid, t.stMbHigh]
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="mb-panel">
      <div className="flex items-center gap-2">
        <div className="label flex-1">{t.stMultiband}</div>
        <button className={`btn ${m.on ? 'btn-on' : ''}`} onClick={() => set({ on: !m.on })} data-testid="mb-on">
          {m.on ? t.on : t.off}
        </button>
      </div>
      <div className={`flex min-w-0 flex-col gap-2 ${m.on ? '' : 'opacity-50'}`}>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <FreqSlider label={t.stMbSplitLow} value={m.lowHz} min={40} max={1000} onChange={(f) => set({ lowHz: Math.min(f, m.highHz / 2) })} testid="mb-low-hz" />
          <FreqSlider label={t.stMbSplitHigh} value={m.highHz} min={800} max={12000} onChange={(f) => set({ highHz: Math.max(f, m.lowHz * 2) })} testid="mb-high-hz" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {m.bands.map((b, i) => (
            <div key={i} className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-line p-2" data-testid={`mb-band-${i}`}>
              <div className="flex items-baseline justify-between gap-2 text-xs font-bold">
                <span>{names[i]}</span>
                {gr && m.on && <span className="tabular-nums text-pink" data-testid={`mb-gr-${i}`}>−{gr[i].toFixed(1)} dB</span>}
              </div>
              <Slider label={t.stThreshold} value={b.thresholdDb} min={-40} max={0} step={0.5} display={`${b.thresholdDb} dB`} onChange={(v) => setBand(i, { thresholdDb: v })} testid={`mb-thr-${i}`} />
              <Slider label={t.stRatio} value={b.ratio} min={1} max={10} step={0.1} display={`${b.ratio.toFixed(1)}:1`} onChange={(v) => setBand(i, { ratio: v })} />
              <Slider label={t.stAttack} value={b.attackMs} min={0.5} max={200} step={0.5} display={`${b.attackMs} ms`} onChange={(v) => setBand(i, { attackMs: v })} />
              <Slider label={t.stRelease} value={b.releaseMs} min={20} max={1000} step={10} display={`${b.releaseMs} ms`} onChange={(v) => setBand(i, { releaseMs: v })} />
              <Slider label={t.stGain} value={b.gainDb} min={-12} max={12} step={0.5} display={signed(b.gainDb)} onChange={(v) => setBand(i, { gainDb: v })} testid={`mb-gain-${i}`} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/** KOLIR player sound: the Android player's PRO EQ (preset or pasted code), applied before everything else. */
export function PlayerPanel() {
  const t = useT()
  const p = useStudio((s) => s.settings.player)
  const update = useStudio((s) => s.update)
  const fs = useStudio((s) => s.sampleRate) || 48000
  const [code, setCode] = useState('')
  const [bad, setBad] = useState(false)
  const set = (patch: Partial<typeof p>) => update({ player: { ...p, ...patch } })
  // The curve shows the AI layer too, as extra bells.
  const shown: EqBand[] = [...p.eq.bands, ...p.ai.map((g, i) => ({ type: 'peaking' as const, freq: AI_FREQS[i], gain: g, q: AI_Q, on: Math.abs(g) > 0.01 }))]
  const known = PLAYER_PRESETS.some(([n]) => n === p.preset)
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="player-panel">
      <div className="flex items-center gap-2">
        <div className="label flex-1">{t.stPlayer}</div>
        <button className={`btn ${p.on ? 'btn-on' : ''}`} onClick={() => set({ on: !p.on })} data-testid="player-on">
          {p.on ? t.on : t.off}
        </button>
      </div>
      <p className="text-[11px] text-[#7B8BB5]">{t.stPlayerHint}</p>
      <div className={`flex min-w-0 flex-col gap-2 ${p.on ? '' : 'opacity-50'}`}>
        <label className="block min-w-0 text-[11px] text-[#B5C0DC]">
          {t.stPlayerPreset}
          <select className="field mt-1 w-full" value={known ? p.preset : ''} onChange={(e) => {
            const name = e.currentTarget.value
            if (name) update({ player: { ...playerPreset(name), on: true } })
          }} data-testid="player-preset">
            {!known && <option value="">{t.stPlayerCustom}: {p.preset}</option>}
            {PLAYER_PRESETS.map(([n]) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <EqCurve bands={shown} selected={-1} onSelect={() => {}} fs={fs} testid="player-curve" />
        <div className="label">{t.stPlayerAi}</div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
          {p.ai.map((g, i) => (
            <Slider key={i} label={fmtHz(AI_FREQS[i])} value={g} min={-AI_LIMIT_DB} max={AI_LIMIT_DB} step={0.1} display={signed(g)} testid={`player-ai-${i}`}
              onChange={(v) => set({ ai: p.ai.map((x, k) => (k === i ? v : x)) })} />
          ))}
        </div>
        <label className="block min-w-0 text-[11px] text-[#B5C0DC]">
          {t.stPlayerCode}
          <textarea className="field mt-1 h-16 w-full font-mono text-[11px]" value={code} placeholder={t.stPlayerCodeHint}
            onChange={(e) => { setCode(e.currentTarget.value); setBad(false) }} data-testid="player-code" />
        </label>
        <div className="flex items-center gap-2">
          <button className="btn" disabled={!code.trim()} data-testid="player-apply" onClick={() => {
            try {
              update({ player: parsePlayerCode(code) })
              setCode('')
            } catch {
              setBad(true)
            }
          }}>{t.stPlayerApply}</button>
          {bad && <span className="text-xs text-pink" data-testid="player-bad">{t.stPlayerBadCode}</span>}
        </div>
      </div>
    </div>
  )
}
