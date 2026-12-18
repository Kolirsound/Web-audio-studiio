// Copyright (c) 2026 KOLAB. All rights reserved.
// Batch mastering: queue files or cabinet tracks, master them all with the current settings, download a ZIP.
import { useEffect, useRef, useState } from 'react'
import { useBatch, zipBatch, type BatchItem } from '../../stores/batchStore'
import { useStudio } from '../../stores/studioStore'
import { exportFormat } from '../../studio/exportFormat'
import { useT } from '../useT'

function StatusCell({ x }: { x: BatchItem }) {
  const t = useT()
  if (x.status === 'done' && x.result) {
    const r = x.result
    return (
      <span className="flex flex-wrap items-center justify-end gap-2 text-xs tabular-nums">
        <span className={r.reached ? 'text-[#22E39A]' : 'text-[#FFB020]'}>{r.lufs.toFixed(1)} LUFS</span>
        <span className="text-muted">{r.truePeakDb.toFixed(1)} dBTP</span>
        <a className="btn" href={r.url} download={r.fileName} data-testid="batch-item-download">⬇ {(r.size / 1e6).toFixed(1)} MB</a>
      </span>
    )
  }
  if (x.status === 'error') return <span className="text-xs text-pink">{x.error === 'decode' ? t.stDecodeError : x.error === 'too-long' ? t.stTooLong : x.error}</span>
  if (x.status === 'queued') return <span className="text-xs text-muted">{t.stBatchQueued}</span>
  return (
    <span className="flex items-center gap-2 text-xs text-cyan">
      {x.status === 'decoding' ? t.analyzing : `${t.stRendering} ${Math.round(x.progress * 100)}%`}
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-panel2">
        <span className="block h-full bg-cyan" style={{ width: `${Math.round(x.progress * 100)}%` }} />
      </span>
    </span>
  )
}

export function BatchPanel() {
  const t = useT()
  const b = useBatch()
  const preset = useStudio((s) => s.preset)
  const format = useStudio((s) => s.format)
  const fileRef = useRef<HTMLInputElement>(null)
  const [zipUrl, setZipUrl] = useState<string | null>(null)
  const [saved, setSaved] = useState<'' | 'ok' | 'no' | 'busy'>('')
  const [cloud, setCloud] = useState<{ path: string; title: string }[] | null>(null)
  const done = b.items.filter((x) => x.status === 'done').length
  const queued = b.items.filter((x) => x.status === 'queued').length
  const fmt = exportFormat(format)

  useEffect(() => () => useBatch.getState().dispose(), [])
  // A new result makes the old ZIP stale.
  useEffect(() => {
    setZipUrl((u) => {
      if (u) URL.revokeObjectURL(u)
      return null
    })
  }, [done])
  // Cabinet tracks are offered only to a signed-in owner (imported lazily, like the studio's save button).
  useEffect(() => {
    let off = () => {}
    void import('../../stores/cabinetStore').then(({ useCabinet }) => {
      const pick = (s: ReturnType<typeof useCabinet.getState>) => setCloud(s.session && s.tracks.length ? s.tracks.map((x) => ({ path: x.audio_path, title: x.title })) : null)
      pick(useCabinet.getState())
      off = useCabinet.subscribe(pick)
    })
    return () => off()
  }, [])

  const makeZip = async () => {
    const blob = await zipBatch()
    if (blob) setZipUrl(URL.createObjectURL(blob))
  }
  const saveAll = async () => {
    setSaved('busy')
    const { useCabinet } = await import('../../stores/cabinetStore')
    const c = useCabinet.getState()
    c.init()
    if (!c.session || c.profile?.role === 'listener') return setSaved('no')
    await c.uploadTracks(b.doneFiles())
    setSaved('ok')
  }

  return (
    <section className="card flex min-w-0 flex-col gap-3 p-4" data-testid="batch">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="min-w-0 flex-1 font-black">{t.stBatchTitle}</h2>
        <button className="btn" disabled={b.running} onClick={() => fileRef.current?.click()} data-testid="batch-add">+ {t.stBatchAddFiles}</button>
        {cloud && (
          <button className="btn" disabled={b.running} onClick={() => b.addCloud(cloud)} data-testid="batch-add-cloud">+ {t.stBatchAddCloud} ({cloud.length})</button>
        )}
        <input
          ref={fileRef}
          type="file"
          multiple
          accept="audio/*,.wav,.flac,.aiff,.aif,.mp3,.m4a,.ogg"
          hidden
          data-testid="batch-files"
          onChange={(e) => {
            const fl = e.currentTarget.files
            if (fl) b.addFiles(fl)
            e.currentTarget.value = ''
          }}
        />
      </header>
      <p className="text-xs text-muted">
        {t.stBatchIntro} <b className="text-[#B5C0DC]" data-testid="batch-uses">{t[`stPreset_${preset}`]} · {fmt.kind.toUpperCase()} {fmt.detail}</b>
      </p>
      {b.items.length > 0 && (
        <ul className="flex flex-col gap-1" data-testid="batch-list">
          {b.items.map((x) => (
            <li key={x.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg bg-panel2 px-3 py-2" data-testid="batch-item" data-status={x.status}>
              <span className="min-w-0 flex-1 basis-40 truncate text-sm font-bold">{x.name}</span>
              <StatusCell x={x} />
              {x.status !== 'decoding' && x.status !== 'mastering' && (
                <button className="btn" onClick={() => b.remove(x.id)} aria-label={t.delete}>✕</button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {b.running ? (
          <button className="btn btn-pink" onClick={() => b.stop()} data-testid="batch-stop">■ {t.stStop}</button>
        ) : (
          <button className="btn btn-pink" disabled={!queued} onClick={() => void b.start(useStudio.getState().settings, useStudio.getState().format)} data-testid="batch-start">
            ⚙ {t.stBatchStart} {queued > 0 ? `(${queued})` : ''}
          </button>
        )}
        {done > 0 && !b.running && (
          zipUrl ? (
            <a className="btn btn-on" href={zipUrl} download="KOLAB masters.zip" data-testid="batch-zip-download">⬇ ZIP · {done}</a>
          ) : (
            <button className="btn btn-on" onClick={() => void makeZip()} data-testid="batch-zip">{t.stBatchZip} ({done})</button>
          )
        )}
        {done > 0 && !b.running && (
          <button className="btn" disabled={saved === 'busy'} onClick={() => void saveAll()} data-testid="batch-save">{t.stBatchSave}</button>
        )}
        {b.items.length > 0 && !b.running && <button className="btn" onClick={() => b.clear()} data-testid="batch-clear">{t.stBatchClear}</button>}
        {saved === 'ok' && <span className="text-xs text-[#22E39A]">{t.stSaved}</span>}
        {saved === 'no' && <span className="text-xs text-pink">{t.stSaveNeedsResident}</span>}
      </div>
    </section>
  )
}
