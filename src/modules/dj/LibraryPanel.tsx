// Copyright (c) 2026 KOLAB. All rights reserved.
import { useRef } from 'react'
import { useDj } from '../../stores/djStore'
import { formatTime } from '../../dj/mixMath'
import { useT } from '../useT'

export function LibraryPanel() {
  const t = useT()
  const library = useDj((s) => s.library)
  const addFiles = useDj((s) => s.addFiles)
  const loadTrack = useDj((s) => s.loadTrack)
  const ref = useRef<HTMLInputElement>(null)
  return (
    <section
      className="card flex min-w-0 flex-col gap-2 p-3"
      aria-label={t.library}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files)
      }}
    >
      <header className="flex items-center gap-2">
        <span className="flex-1 text-sm font-black">{t.library} ({library.length})</span>
        <button className="btn" onClick={() => ref.current?.click()}>+ {t.addFiles}</button>
        <input
          ref={ref}
          type="file"
          accept="audio/*"
          multiple
          hidden
          data-testid="library-files"
          onChange={(e) => {
            if (e.currentTarget.files) addFiles(e.currentTarget.files)
            e.currentTarget.value = ''
          }}
        />
      </header>
      {library.length === 0 ? (
        <p className="text-xs text-muted">{t.emptyLibrary}</p>
      ) : (
        <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
          {library.map((tr) => (
            <li
              key={tr.id}
              draggable
              onDragStart={(e) => e.dataTransfer.setData('text/kolab-track', String(tr.id))}
              className="flex min-w-0 items-center gap-2 rounded-lg border border-[#20273D] bg-panel2 px-2 py-1.5"
            >
              <span className="min-w-0 flex-1 truncate text-sm">{tr.name}</span>
              <span className="text-xs tabular-nums text-muted">{tr.bpm ? `${tr.bpm.toFixed(1)}` : ''}</span>
              <span className="w-7 text-right text-xs font-bold tabular-nums text-cyan">{tr.key ?? ''}</span>
              <span className="w-10 text-right text-xs tabular-nums text-muted">{tr.duration ? formatTime(tr.duration) : ''}</span>
              <button className="btn px-2 py-1 text-cyan" onClick={() => void loadTrack('A', tr.id)} aria-label={`${tr.name} ${t.toDeck} A`}>A</button>
              <button className="btn px-2 py-1 text-pink" onClick={() => void loadTrack('B', tr.id)} aria-label={`${tr.name} ${t.toDeck} B`}>B</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
