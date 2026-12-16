// Copyright (c) 2026 KOLAB. All rights reserved.
import { useCallback } from 'react'
import { getDeck, useDj, type DeckId } from '../../stores/djStore'
import { useT } from '../useT'
import { Knob, LevelMeter, VFader } from './controls'

const db = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`

function Channel({ deck }: { deck: DeckId }) {
  const t = useT()
  const s = useDj((st) => st.decks[deck])
  const setTrim = useDj((st) => st.setTrim)
  const setEq = useDj((st) => st.setChannelEq)
  const setFilter = useDj((st) => st.setFilter)
  const setFader = useDj((st) => st.setFader)
  const read = useCallback(() => getDeck(deck)?.peak() ?? 0, [deck])
  const color = deck === 'A' ? '#00F0FF' : '#FF2A85'
  return (
    <div className="flex flex-col items-center gap-2" aria-label={`${t.mixer} ${deck}`}>
      <span className="text-sm font-black" style={{ color }}>{deck}</span>
      <Knob label={t.trim} value={s.trim} min={-12} max={12} onChange={(v) => setTrim(deck, v)} format={(v) => `${db(v)} dB`} color={color} size={40} />
      <Knob label={t.high} value={s.eq.high} onChange={(v) => setEq(deck, 'high', v)} color={color} size={40} />
      <Knob label={t.mid} value={s.eq.mid} onChange={(v) => setEq(deck, 'mid', v)} color={color} size={40} />
      <Knob label={t.low} value={s.eq.low} onChange={(v) => setEq(deck, 'low', v)} color={color} size={40} />
      <Knob label={t.filter} value={s.filter} onChange={(v) => setFilter(deck, v)} color="#FFC940" size={40} />
      <div className="flex items-end gap-1">
        <LevelMeter read={read} height={130} width={8} />
        <VFader label={deck} value={s.fader} onChange={(v) => setFader(deck, v)} height={130} />
      </div>
    </div>
  )
}

export function MixerView() {
  const t = useT()
  const crossfader = useDj((s) => s.crossfader)
  const curve = useDj((s) => s.curve)
  const setCrossfader = useDj((s) => s.setCrossfader)
  const setCurve = useDj((s) => s.setCurve)
  const vol = useDj((s) => s.masterVolume)
  const setVol = useDj((s) => s.setMasterVolume)
  return (
    <section className="card flex min-w-0 flex-col items-center gap-3 p-3" aria-label={t.mixer}>
      <div className="label">{t.mixer}</div>
      <div className="flex items-start gap-4">
        <Channel deck="A" />
        <div className="flex flex-col items-center gap-1 pt-6">
          <Knob label={t.masterVolume} value={vol} min={0} max={1.2} center={0.9} onChange={setVol} format={(v) => `${Math.round(v * 100)}%`} size={44} color="#22E39A" />
        </div>
        <Channel deck="B" />
      </div>
      <div className="w-full">
        <div className="label mb-1 text-center">{t.crossfader}</div>
        <input
          type="range"
          className="w-full"
          aria-label={t.crossfader}
          min={-1}
          max={1}
          step={0.001}
          value={crossfader}
          onChange={(e) => setCrossfader(Number(e.currentTarget.value))}
          onDoubleClick={() => setCrossfader(0)}
          data-testid="crossfader"
        />
        <div className="mt-1 flex justify-center gap-1">
          <button className={`btn ${curve === 'smooth' ? 'btn-on' : ''}`} onClick={() => setCurve('smooth')}>{t.curveSmooth}</button>
          <button className={`btn ${curve === 'sharp' ? 'btn-on' : ''}`} onClick={() => setCurve('sharp')}>{t.curveSharp}</button>
        </div>
      </div>
    </section>
  )
}
