// Copyright (c) 2026 KOLAB. All rights reserved.
import { useEffect } from 'react'
import { useDj } from './stores/djStore'
import { useT } from './modules/useT'
import { DeckView } from './modules/dj/DeckView'
import { MixerView } from './modules/dj/MixerView'
import { MasterPanel } from './modules/dj/MasterPanel'
import { LibraryPanel } from './modules/dj/LibraryPanel'

function StartOverlay() {
  const t = useT()
  const start = useDj((s) => s.start)
  const error = useDj((s) => s.error)
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/90 p-6">
      <div className="card max-w-sm p-6 text-center">
        <img src="./icon.svg" alt="" className="mx-auto mb-3 h-20 w-20 rounded-2xl" />
        <h2 className="mb-2 text-lg font-black">{t.startTitle}</h2>
        <p className="mb-4 text-sm text-muted">{t.startHint}</p>
        <button className="btn btn-on h-11 px-8 text-sm" onClick={() => void start()} data-testid="start">
          {t.startButton}
        </button>
        {error && <p className="mt-3 text-xs text-pink">{t.noWorklet}: {error}</p>}
      </div>
    </div>
  )
}

/** Горячие клавиши: Q/P — play A/B, A/L — cue A/B, S/K — sync A/B. */
function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.repeat) return
      const s = useDj.getState()
      const map: Record<string, () => void> = {
        q: () => s.togglePlay('A'),
        p: () => s.togglePlay('B'),
        a: () => s.cue('A'),
        l: () => s.cue('B'),
        s: () => s.sync('A'),
        k: () => s.sync('B'),
      }
      const fn = map[e.key.toLowerCase()]
      if (fn) {
        e.preventDefault()
        fn()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

export default function App() {
  const t = useT()
  const started = useDj((s) => s.started)
  const lang = useDj((s) => s.lang)
  const setLang = useDj((s) => s.setLang)
  useShortcuts()
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  return (
    <div className="mx-auto flex min-h-full max-w-[1600px] flex-col gap-3 p-3">
      <header className="flex items-center gap-3">
        <img src="./icon.svg" alt="" className="h-9 w-9 rounded-xl" />
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-black tracking-wide text-cyan">{t.appTitle}</h1>
          <p className="truncate text-xs text-muted">{t.tagline}</p>
        </div>
        <button className="btn" onClick={() => setLang(lang === 'ru' ? 'en' : 'ru')} aria-label="language">
          {lang === 'ru' ? 'EN' : 'RU'}
        </button>
      </header>
      <main className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <DeckView deck="A" />
        <MixerView />
        <DeckView deck="B" />
      </main>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <MasterPanel />
        <LibraryPanel />
      </div>
      {!started && <StartOverlay />}
    </div>
  )
}
