// Copyright (c) 2026 KOLAB. All rights reserved.
import { useEffect, useRef, type PointerEvent as RPointerEvent } from 'react'

interface KnobProps {
  label: string
  value: number // -1…1 (bipolar) или 0…1
  min?: number
  max?: number
  center?: number
  onChange: (v: number) => void
  format?: (v: number) => string
  size?: number
  color?: string
}

/** Ручка: тянуть вверх/вниз, двойной клик — сброс в центр, стрелки клавиатуры — точно. */
export function Knob({ label, value, min = -1, max = 1, center = 0, onChange, format, size = 46, color = '#00F0FF' }: KnobProps) {
  const drag = useRef<{ y: number; v: number } | null>(null)
  const t = (value - min) / (max - min)
  const angle = -135 + t * 270
  const r = size / 2 - 4
  const arc = (a0: number, a1: number) => {
    const p = (a: number) => {
      const rad = ((a - 90) * Math.PI) / 180
      return [size / 2 + r * Math.cos(rad), size / 2 + r * Math.sin(rad)]
    }
    const [x0, y0] = p(a0)
    const [x1, y1] = p(a1)
    const large = Math.abs(a1 - a0) > 180 ? 1 : 0
    const sweep = a1 > a0 ? 1 : 0
    return `M${x0},${y0} A${r},${r} 0 ${large} ${sweep} ${x1},${y1}`
  }
  const centerAngle = -135 + ((center - min) / (max - min)) * 270
  const down = (e: RPointerEvent) => {
    ;(e.target as Element).setPointerCapture(e.pointerId)
    drag.current = { y: e.clientY, v: value }
  }
  const move = (e: RPointerEvent) => {
    if (!drag.current) return
    const dy = drag.current.y - e.clientY
    const fine = e.shiftKey ? 0.25 : 1
    const v = drag.current.v + (dy / 150) * (max - min) * fine
    onChange(Math.min(max, Math.max(min, v)))
  }
  const up = () => {
    drag.current = null
  }
  return (
    <div className="flex flex-col items-center gap-0.5 select-none">
      <svg
        width={size}
        height={size}
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(3))}
        tabIndex={0}
        className="touch-none outline-none focus-visible:ring-2 focus-visible:ring-cyan rounded-full"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onDoubleClick={() => onChange(center)}
        onKeyDown={(e) => {
          const step = (max - min) / 50
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(Math.min(max, value + step))
          if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(Math.max(min, value - step))
        }}
      >
        <circle cx={size / 2} cy={size / 2} r={r} fill="#0E111C" stroke="#273152" strokeWidth={3} />
        {Math.abs(angle - centerAngle) > 0.5 && (
          <path d={arc(Math.min(centerAngle, angle), Math.max(centerAngle, angle))} stroke={color} strokeWidth={3} fill="none" strokeLinecap="round" />
        )}
        <line
          x1={size / 2}
          y1={size / 2}
          x2={size / 2 + (r - 5) * Math.cos(((angle - 90) * Math.PI) / 180)}
          y2={size / 2 + (r - 5) * Math.sin(((angle - 90) * Math.PI) / 180)}
          stroke="#fff"
          strokeWidth={2.5}
          strokeLinecap="round"
        />
      </svg>
      <span className="label">{label}</span>
      {format && <span className="text-[10px] text-cyan tabular-nums">{format(value)}</span>}
    </div>
  )
}

/** Вертикальный фейдер на основе нативного range — доступен с клавиатуры и экранного диктора. */
export function VFader({ label, value, onChange, height = 140 }: { label: string; value: number; onChange: (v: number) => void; height?: number }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <input
        type="range"
        aria-label={label}
        min={0}
        max={1}
        step={0.001}
        value={value}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
        style={{ writingMode: 'vertical-lr', direction: 'rtl', height, width: 28 }}
      />
      <span className="label">{label}</span>
    </div>
  )
}

/** Индикатор уровня: читает уровень в requestAnimationFrame, мимо React. */
export function LevelMeter({ read, height = 140, width = 10 }: { read: () => number; height?: number; width?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let raf = 0
    let level = 0
    let hold = 0
    let holdT = 0
    const draw = () => {
      const c = ref.current
      if (c) {
        const g = c.getContext('2d')!
        const peak = read()
        const db = peak > 1e-5 ? 20 * Math.log10(peak) : -60
        const v = Math.max(0, Math.min(1, (db + 48) / 48))
        level = v > level ? v : Math.max(v, level - 0.02)
        const now = performance.now()
        if (level >= hold || now - holdT > 1200) {
          hold = level
          holdT = now
        }
        g.clearRect(0, 0, c.width, c.height)
        g.fillStyle = '#0E111C'
        g.fillRect(0, 0, c.width, c.height)
        const h = c.height
        const top = h * (1 - level)
        const grad = g.createLinearGradient(0, h, 0, 0)
        grad.addColorStop(0, '#22E39A')
        grad.addColorStop(0.75, '#22E39A')
        grad.addColorStop(0.75, '#FFC940')
        grad.addColorStop(0.94, '#FFC940')
        grad.addColorStop(0.94, '#FF2A55')
        g.fillStyle = grad
        g.fillRect(0, top, c.width, h - top)
        g.fillStyle = '#fff'
        g.fillRect(0, h * (1 - hold), c.width, 2)
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [read])
  return <canvas ref={ref} width={width} height={height} className="rounded" aria-hidden />
}
