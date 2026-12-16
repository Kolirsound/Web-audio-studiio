// Copyright (c) 2026 KOLAB. All rights reserved.
import { useEffect, useRef } from 'react'
import type { WaveformData } from '../../audio/analysis/waveform'
import { getDeck, useDj, type DeckId } from '../../stores/djStore'

const COLORS: Record<DeckId, { low: string; high: string }> = {
  A: { low: '#00F0FF', high: '#7B2CFF' },
  B: { low: '#FF2A85', high: '#FFB020' },
}

function bar(g: CanvasRenderingContext2D, w: WaveformData, i: number, x: number, bw: number, h: number, c: { low: string; high: string }) {
  const p = w.peak[i]
  const bh = p * h * 0.95
  g.fillStyle = w.low[i] > 0.5 ? c.low : c.high
  g.fillRect(x, (h - bh) / 2, bw, Math.max(1, bh))
}

/** Обзорная волна всего трека: клик — перемотка. */
export function OverviewWave({ deck }: { deck: DeckId }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const state = useDj((s) => s.decks[deck])
  const seek = useDj((s) => s.seek)
  useEffect(() => {
    let raf = 0
    const draw = () => {
      const c = ref.current
      const d = getDeck(deck)
      if (c) {
        const dpr = window.devicePixelRatio || 1
        const W = c.clientWidth * dpr
        const H = c.clientHeight * dpr
        if (c.width !== W) c.width = W
        if (c.height !== H) c.height = H
        const g = c.getContext('2d')!
        g.clearRect(0, 0, W, H)
        const w = state.overview
        if (w) {
          const n = w.peak.length
          for (let x = 0; x < W; x++) bar(g, w, Math.floor((x / W) * n), x, 1, H, COLORS[deck])
        }
        const dur = state.duration
        if (d && dur > 0) {
          const pos = d.position
          g.fillStyle = 'rgba(10,11,16,0.55)'
          g.fillRect(0, 0, (pos / dur) * W, H)
          if (d.loop) {
            g.fillStyle = 'rgba(34,227,154,0.25)'
            g.fillRect((d.loop.start / dur) * W, 0, ((d.loop.end - d.loop.start) / dur) * W, H)
          }
          d.hotCues.forEach((cuePos, i) => {
            if (cuePos === null) return
            g.fillStyle = ['#22E39A', '#FFC940', '#FF2A85', '#7B2CFF'][i]
            g.fillRect((cuePos / dur) * W - dpr, 0, 2 * dpr, H)
          })
          g.fillStyle = '#FF4D4D'
          g.fillRect((d.cuePoint / dur) * W - dpr, 0, 2 * dpr, H * 0.3)
          g.fillStyle = '#fff'
          g.fillRect((pos / dur) * W - dpr, 0, 2 * dpr, H)
        }
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [deck, state.overview, state.duration])

  return (
    <canvas
      ref={ref}
      className="h-10 w-full cursor-pointer rounded-md bg-panel2"
      aria-label="overview"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        if (state.duration > 0) seek(deck, ((e.clientX - r.left) / r.width) * state.duration)
      }}
    />
  )
}

/** Увеличенная волна вокруг позиции со шкалой долей; центр — точка воспроизведения. */
export function DetailWave({ deck }: { deck: DeckId }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const state = useDj((s) => s.decks[deck])
  useEffect(() => {
    let raf = 0
    const SPAN = 8 // секунд трека на ширину
    const draw = () => {
      const c = ref.current
      const d = getDeck(deck)
      if (c) {
        const dpr = window.devicePixelRatio || 1
        const W = c.clientWidth * dpr
        const H = c.clientHeight * dpr
        if (c.width !== W) c.width = W
        if (c.height !== H) c.height = H
        const g = c.getContext('2d')!
        g.clearRect(0, 0, W, H)
        const w = state.detail
        const dur = state.duration
        if (w && d && dur > 0) {
          const pos = d.position
          const t0 = pos - SPAN / 2
          const perSec = w.peak.length / dur
          const bw = Math.max(1, Math.round(dpr * 2))
          for (let x = 0; x < W; x += bw) {
            const t = t0 + (x / W) * SPAN
            if (t < 0 || t >= dur) continue
            bar(g, w, Math.floor(t * perSec), x, bw - (bw > 1 ? 1 : 0), H, COLORS[deck])
          }
          // Сетка долей: каждая четвёртая (такт) ярче
          if (state.bpm > 0) {
            const beat = 60 / state.bpm
            let k = Math.ceil((t0 - state.firstBeat) / beat)
            for (let t = state.firstBeat + k * beat; t < t0 + SPAN; t += beat, k++) {
              const x = ((t - t0) / SPAN) * W
              g.fillStyle = k % 4 === 0 ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.18)'
              g.fillRect(x, 0, dpr, H)
            }
          }
          g.fillStyle = '#fff'
          g.fillRect(W / 2 - dpr, 0, 2 * dpr, H)
        }
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [deck, state.detail, state.duration, state.bpm, state.firstBeat])
  return <canvas ref={ref} className="h-24 w-full rounded-md bg-panel2" aria-hidden />
}
