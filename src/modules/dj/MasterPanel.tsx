// Copyright (c) 2026 KOLAB. All rights reserved.
import { useEffect, useRef, useState } from 'react'
import { getEngine, useDj } from '../../stores/djStore'
import { FILTER_LABEL, hasGain, type FilterType } from '../../audio/biquad'
import { autoGainDb, defaultBands, EQ_LIMITS, logGrid, PRESETS, responseCurve, type EqBand } from '../../audio/proEq'
import { useT } from '../useT'

const GRID = logGrid(240)
const DISPLAY_DB = 18
const lnMin = Math.log(20)
const lnMax = Math.log(20000)
const fToX = (f: number, w: number) => (w * (Math.log(f) - lnMin)) / (lnMax - lnMin)
const xToF = (x: number, w: number) => Math.exp(lnMin + (lnMax - lnMin) * Math.min(1, Math.max(0, x / w)))
const dbToY = (d: number, h: number) => h * (0.5 - Math.max(-DISPLAY_DB, Math.min(DISPLAY_DB, d)) / (2 * DISPLAY_DB))
const yToDb = (y: number, h: number) => Math.max(-DISPLAY_DB, Math.min(DISPLAY_DB, (0.5 - y / h) * 2 * DISPLAY_DB))
const fmtF = (f: number) => (f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 0 : 1)}k` : `${Math.round(f)}`)

/** Кривая PRO EQ поверх живого спектра мастера; узлы полос тянутся мышью или пальцем. */
function EqCurve({ selected, onSelect }: { selected: number; onSelect: (i: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const eq = useDj((s) => s.eq)
  const setEq = useDj((s) => s.setEq)
  const drag = useRef<number | null>(null)
  const eqRef = useRef(eq)
  eqRef.current = eq

  useEffect(() => {
    let raf = 0
    let spectrum: Float32Array<ArrayBuffer> | null = null
    const draw = () => {
      const c = ref.current
      if (c) {
        const dpr = window.devicePixelRatio || 1
        const W = c.clientWidth * dpr
        const H = c.clientHeight * dpr
        if (c.width !== W) c.width = W
        if (c.height !== H) c.height = H
        const g = c.getContext('2d')!
        g.clearRect(0, 0, W, H)
        g.font = `${10 * dpr}px sans-serif`
        // Сетка
        g.fillStyle = '#5D6886'
        for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
          const x = fToX(f, W)
          g.fillStyle = '#1C2338'
          g.fillRect(x, 0, dpr, H)
          g.fillStyle = '#5D6886'
          g.fillText(fmtF(f), x + 2 * dpr, H - 3 * dpr)
        }
        for (let d = -18; d <= 18; d += 6) {
          const y = dbToY(d, H)
          g.fillStyle = d === 0 ? '#34405F' : '#1C2338'
          g.fillRect(0, y, W, dpr)
        }
        // Спектр мастера
        const engine = getEngine()
        if (engine) {
          const an = engine.analyser
          if (!spectrum || spectrum.length !== an.frequencyBinCount) spectrum = new Float32Array(an.frequencyBinCount)
          an.getFloatFrequencyData(spectrum)
          const binHz = engine.ctx.sampleRate / 2 / spectrum.length
          g.beginPath()
          g.moveTo(0, H)
          for (let x = 0; x < W; x += 2 * dpr) {
            const f = xToF(x, W)
            const v = spectrum[Math.min(spectrum.length - 1, Math.round(f / binHz))]
            const t = Math.max(0, Math.min(1, (v + 100) / 80))
            g.lineTo(x, H - t * H)
          }
          g.lineTo(W, H)
          g.closePath()
          g.fillStyle = 'rgba(36,214,255,0.16)'
          g.fill()
        }
        // Кривая АЧХ
        const s = eqRef.current
        const curve = responseCurve(s, GRID)
        g.beginPath()
        GRID.forEach((f, i) => {
          const x = fToX(f, W)
          const y = dbToY(curve[i], H)
          if (i === 0) g.moveTo(x, y)
          else g.lineTo(x, y)
        })
        g.strokeStyle = s.bypass ? 'rgba(0,240,255,0.3)' : '#00F0FF'
        g.lineWidth = 2.4 * dpr
        g.stroke()
        // Узлы
        s.bands.forEach((b, i) => {
          const x = fToX(b.freq, W)
          const y = dbToY(hasGain(b.type) ? b.gain : 0, H)
          g.beginPath()
          g.arc(x, y, (i === selected ? 11 : 9) * dpr, 0, Math.PI * 2)
          g.fillStyle = i === selected ? '#FF2A85' : b.on ? '#00F0FF' : '#3A4462'
          g.fill()
          g.fillStyle = '#0A0B10'
          g.font = `bold ${10 * dpr}px sans-serif`
          g.textAlign = 'center'
          g.fillText(String(i + 1), x, y + 3.5 * dpr)
          g.textAlign = 'start'
          g.font = `${10 * dpr}px sans-serif`
        })
        if (s.bypass) {
          g.fillStyle = '#FF2A85'
          g.font = `bold ${13 * dpr}px sans-serif`
          g.fillText('BYPASS', W - 70 * dpr, 16 * dpr)
        }
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [selected])

  const pick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    let best = -1
    let bestD = 24
    eqRef.current.bands.forEach((b, i) => {
      const d = Math.hypot(fToX(b.freq, r.width) - x, dbToY(hasGain(b.type) ? b.gain : 0, r.height) - y)
      if (d < bestD) {
        bestD = d
        best = i
      }
    })
    return best
  }

  return (
    <canvas
      ref={ref}
      className="h-56 w-full touch-none rounded-xl bg-[#0B0D16]"
      aria-label="PRO EQ curve"
      data-testid="eq-curve"
      onPointerDown={(e) => {
        const i = pick(e)
        if (i < 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = i
        onSelect(i)
      }}
      onPointerMove={(e) => {
        const i = drag.current
        if (i === null) return
        const r = e.currentTarget.getBoundingClientRect()
        const s = eqRef.current
        const b = s.bands[i]
        const nb: EqBand = {
          ...b,
          on: true,
          freq: xToF(e.clientX - r.left, r.width),
          gain: hasGain(b.type) ? Math.round(yToDb(e.clientY - r.top, r.height) * 10) / 10 : b.gain,
        }
        setEq({ ...s, bands: s.bands.map((x, k) => (k === i ? nb : x)) })
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    />
  )
}

function MasterMeters() {
  const ref = useRef<HTMLCanvasElement>(null)
  const t = useT()
  useEffect(() => {
    let raf = 0
    const lv = { i: -60, o: -60, gr: 0 }
    const draw = () => {
      const c = ref.current
      const m = getEngine()?.meters
      if (c && m) {
        const dpr = window.devicePixelRatio || 1
        const W = c.clientWidth * dpr
        const H = c.clientHeight * dpr
        if (c.width !== W) c.width = W
        if (c.height !== H) c.height = H
        const g = c.getContext('2d')!
        const toDb = (v: number) => (v > 1e-5 ? 20 * Math.log10(v) : -60)
        const fall = (prev: number, v: number) => (v > prev ? v : Math.max(v, prev - 0.8))
        lv.i = fall(lv.i, toDb(m.inPeak))
        lv.o = fall(lv.o, toDb(m.outPeak))
        const gr = toDb(m.minGain)
        lv.gr = gr < lv.gr ? gr : Math.min(gr, lv.gr + 0.3)
        g.clearRect(0, 0, W, H)
        const rowH = (H - 8 * dpr) / 3
        const lab = 34 * dpr
        g.font = `${10 * dpr}px sans-serif`
        const row = (k: number, name: string, d: number, gr = false) => {
          const y = k * (rowH + 4 * dpr)
          g.fillStyle = '#8A94B0'
          g.fillText(name, 0, y + rowH * 0.8)
          g.fillStyle = '#0E111C'
          g.fillRect(lab, y, W - lab, rowH)
          if (gr) {
            const f = Math.min(1, -d / 12)
            g.fillStyle = '#FF2A85'
            g.fillRect(W - (W - lab) * f, y, (W - lab) * f, rowH)
          } else {
            const f = Math.max(0, Math.min(1, (d + 48) / 48))
            g.fillStyle = d > -3 ? '#FF2A55' : d > -12 ? '#FFC940' : '#22E39A'
            g.fillRect(lab, y, (W - lab) * f, rowH)
          }
          g.fillStyle = '#fff'
          g.fillText(d.toFixed(1), lab + 4 * dpr, y + rowH * 0.8)
        }
        row(0, t.meterIn, lv.i)
        row(1, t.meterOut, lv.o)
        row(2, t.meterGr, lv.gr, true)
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [t])
  return <canvas ref={ref} className="h-14 w-full" data-testid="master-meters" />
}

function Slider({ label, value, min, max, step, onChange, display, disabled }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; display: string; disabled?: boolean
}) {
  return (
    <label className="block min-w-0">
      <div className="flex justify-between text-[11px] text-[#B5C0DC]">
        <span>{label}</span>
        <span className="font-bold tabular-nums text-cyan">{display}</span>
      </div>
      <input type="range" className="w-full" aria-label={label} min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.currentTarget.value))} />
    </label>
  )
}

function RecordButton() {
  const t = useT()
  const recording = useDj((s) => s.recording)
  const started = useDj((s) => s.recordStartedAt)
  const last = useDj((s) => s.lastRecording)
  const toggle = useDj((s) => s.toggleRecording)
  const [, force] = useState(0)
  useEffect(() => {
    if (!recording) return
    const id = setInterval(() => force((x) => x + 1), 500)
    return () => clearInterval(id)
  }, [recording])
  const sec = recording ? Math.floor((Date.now() - started) / 1000) : 0
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className={`btn h-10 px-4 ${recording ? 'btn-pink animate-pulse' : ''}`} onClick={() => void toggle()} data-testid="record">
        ● {recording ? `${t.stop} ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : t.record}
      </button>
      {last && !recording && (
        <a className="btn h-10 leading-7" href={last.url} download={last.name} data-testid="download-mix">
          ⬇ {t.download}
        </a>
      )}
    </div>
  )
}

export function MasterPanel() {
  const t = useT()
  const eq = useDj((s) => s.eq)
  const preset = useDj((s) => s.eqPreset)
  const setEq = useDj((s) => s.setEq)
  const applyPreset = useDj((s) => s.applyPreset)
  const [sel, setSel] = useState(2)
  const b = eq.bands[sel]
  const L = EQ_LIMITS
  const editBand = (patch: Partial<EqBand>) => setEq({ ...eq, bands: eq.bands.map((x, i) => (i === sel ? { ...x, ...patch } : x)) })
  const types: FilterType[] = ['peaking', 'lowshelf', 'highshelf', 'highpass', 'lowpass']
  const auto = autoGainDb(eq)
  const lnQ = (q: number) => Math.log(q)

  return (
    <section className="card flex min-w-0 flex-col gap-3 p-3" aria-label={t.master}>
      <header className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-black text-pink">{t.proEq}</span>
        <span className="flex-1" />
        <button className={`btn ${eq.bypass ? 'btn-pink' : ''}`} onClick={() => setEq({ ...eq, bypass: !eq.bypass }, preset)} data-testid="eq-bypass">
          {eq.bypass ? 'B: BYPASS' : 'A: EQ'}
        </button>
        <button className="btn" onClick={() => applyPreset('FLAT')}>{t.reset}</button>
        <RecordButton />
      </header>

      <EqCurve selected={sel} onSelect={setSel} />
      <MasterMeters />

      <div className="grid grid-cols-5 gap-1 sm:grid-cols-10 lg:flex">
        {eq.bands.map((x, i) => (
          <button key={i} className={`btn min-w-0 px-2 leading-tight ${i === sel ? 'btn-on' : ''} ${!x.on && i !== sel ? 'opacity-50' : ''}`} onClick={() => setSel(i)}>
            {i + 1}
            <br />
            <span className="text-[10px] font-normal">{fmtF(x.freq)}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 rounded-xl border border-[#273152] bg-panel2 p-3">
          <div className="mb-2 flex items-center gap-2">
            <span className="flex-1 text-sm font-bold">{t.band} {sel + 1}</span>
            <select
              className="btn"
              aria-label="type"
              value={b.type}
              onChange={(e) => {
                const type = e.currentTarget.value as FilterType
                editBand({ type, q: type === 'peaking' ? 1 : 0.71, on: true })
              }}
            >
              {types.map((ty) => (
                <option key={ty} value={ty}>{FILTER_LABEL[ty]}</option>
              ))}
            </select>
            <button className={`btn ${b.on ? 'btn-on' : ''}`} onClick={() => editBand({ on: !b.on })}>{b.on ? t.on : t.off}</button>
          </div>
          <Slider label={t.frequency} min={Math.log(L.minFreq)} max={Math.log(L.maxFreq)} step={0.001} value={Math.log(b.freq)} onChange={(v) => editBand({ freq: Math.exp(v), on: true })} display={`${fmtF(b.freq)}Hz`} />
          <Slider label={t.gain} min={L.minGain} max={L.maxGain} step={0.1} value={b.gain} onChange={(v) => editBand({ gain: v, on: true })} display={hasGain(b.type) ? `${b.gain > 0 ? '+' : ''}${b.gain.toFixed(1)} dB` : '—'} disabled={!hasGain(b.type)} />
          <Slider label={t.q} min={lnQ(L.minQ)} max={lnQ(L.maxQ)} step={0.001} value={lnQ(b.q)} onChange={(v) => editBand({ q: Math.exp(v) })} display={b.q.toFixed(2)} />
          <button className="btn mt-2" onClick={() => editBand(defaultBands()[sel])}>{t.reset} {sel + 1}</button>
        </div>
        <div className="min-w-0 rounded-xl border border-[#273152] bg-panel2 p-3">
          <Slider label={t.preamp} min={L.minPreamp} max={L.maxPreamp} step={0.1} value={eq.preampDb} onChange={(v) => setEq({ ...eq, preampDb: v })} display={`${eq.preampDb.toFixed(1)} dB${eq.autoGain && auto < -0.05 ? ` (auto ${auto.toFixed(1)})` : ''}`} />
          <label className="mt-1 flex items-center gap-2 text-xs">
            <input type="checkbox" checked={eq.autoGain} onChange={(e) => setEq({ ...eq, autoGain: e.currentTarget.checked })} /> {t.autoGain}
          </label>
          <label className="mt-1 flex items-center gap-2 text-xs">
            <input type="checkbox" checked={eq.limiter} onChange={(e) => setEq({ ...eq, limiter: e.currentTarget.checked })} /> {t.limiter}
          </label>
          <Slider label={t.ceiling} min={L.minCeiling} max={L.maxCeiling} step={0.1} value={eq.ceilingDb} onChange={(v) => setEq({ ...eq, ceilingDb: v })} display={`${eq.ceilingDb.toFixed(1)} dBFS`} disabled={!eq.limiter} />
          <Slider label={t.release} min={10} max={500} step={1} value={eq.releaseMs} onChange={(v) => setEq({ ...eq, releaseMs: v })} display={`${Math.round(eq.releaseMs)} ms`} disabled={!eq.limiter} />
        </div>
      </div>

      <div>
        <div className="label mb-1">{t.presets}</div>
        <div className="flex flex-wrap gap-1">
          {PRESETS.map(([name]) => (
            <button key={name} className={`btn ${preset === name ? 'btn-on' : ''}`} onClick={() => applyPreset(name)}>{name}</button>
          ))}
        </div>
      </div>
    </section>
  )
}
