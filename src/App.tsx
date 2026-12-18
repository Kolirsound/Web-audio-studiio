// Copyright (c) 2026 KOLAB. All rights reserved.
import { lazy, Suspense, useEffect, useState } from 'react'
import { useDj } from './stores/djStore'
import { useT } from './modules/useT'
import { DeckView } from './modules/dj/DeckView'
import { MixerView } from './modules/dj/MixerView'
import { MasterPanel } from './modules/dj/MasterPanel'
import { LibraryPanel } from './modules/dj/LibraryPanel'
const RadioView = lazy(() => import('./modules/radio/RadioView').then((m) => ({ default: m.RadioView })))
const StudioView = lazy(() => import('./modules/studio/StudioView').then((m) => ({ default: m.StudioView })))
const AgentsView = lazy(() => import('./modules/agents/AgentsView').then((m) => ({ default: m.AgentsView })))
const CabinetView = lazy(() => import('./modules/cabinet/CabinetView').then((m) => ({ default: m.CabinetView })))

function StartOverlay() {
  const t = useT()
  const start = useDj((s) => s.start)
  const error = useDj((s) => s.error)
  return (
    <div className="absolute inset-0 z-40 flex items-start justify-center rounded-2xl bg-ink/90 p-6 pt-24">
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
  const [tab, setTab] = useState<'console' | 'radio' | 'studio' | 'agents' | 'cabinet'>(() => (location.hash === '#cabinet' ? 'cabinet' : location.hash === '#agents' ? 'agents' : location.hash === '#radio' ? 'radio' : location.hash === '#studio' ? 'studio' : 'console'))
  useShortcuts()
  // A sign-in link opens the app with the session in the URL: pick it up and show the cabinet.
  useEffect(() => {
    if (/access_token|code=|error_description/.test(location.href)) {
      setTab('cabinet')
      void import('./stores/cabinetStore').then((m) => m.useCabinet.getState().init())
    }
  }, [])
  useEffect(() => {
    if (!/access_token|code=/.test(location.href)) history.replaceState(null, '', tab === 'console' ? location.pathname + location.search : `#${tab}`)
  }, [tab])
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  return (
    <div className="mx-auto flex min-h-full max-w-[1600px] flex-col gap-3 p-3">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <img src="./icon.svg" alt="" className="h-9 w-9 rounded-xl" />
        <div className="hidden min-w-0 flex-1 sm:block">
          <h1 className="whitespace-nowrap text-lg font-black tracking-wide text-cyan">{t.appTitle}</h1>
          <p className="hidden truncate text-xs text-muted sm:block">{t.tagline}</p>
        </div>
        <nav className="ml-auto flex gap-1">
          <button className={`btn nav-btn ${tab === 'console' ? 'btn-on' : ''}`} onClick={() => setTab('console')} data-testid="tab-console">
            {t.tabConsole}
          </button>
          <button className={`btn nav-btn ${tab === 'radio' ? 'btn-on' : ''}`} onClick={() => setTab('radio')} data-testid="tab-radio">
            {t.tabRadio}
          </button>
          <button className={`btn nav-btn ${tab === 'studio' ? 'btn-on' : ''}`} onClick={() => setTab('studio')} data-testid="tab-studio">
            {t.tabStudio}
          </button>
          <button className={`btn nav-btn ${tab === 'agents' ? 'btn-on' : ''}`} onClick={() => setTab('agents')} data-testid="tab-agents">
            {t.tabAgents}
          </button>
          <button className={`btn nav-btn ${tab === 'cabinet' ? 'btn-on' : ''}`} onClick={() => setTab('cabinet')} data-testid="tab-cabinet">
            {t.tabCabinet}
          </button>
        </nav>
        <button className="btn nav-btn" onClick={() => setLang(lang === 'ru' ? 'en' : 'ru')} aria-label="language">
          {lang === 'ru' ? 'EN' : 'RU'}
        </button>
      </header>
      {tab === 'radio' && (
        <Suspense fallback={null}>
          <RadioView />
        </Suspense>
      )}
      {tab === 'studio' && (
        <Suspense fallback={null}>
          <StudioView />
        </Suspense>
      )}
      {tab === 'agents' && (
        <Suspense fallback={null}>
          <AgentsView onSignIn={() => setTab('cabinet')} />
        </Suspense>
      )}
      {tab === 'cabinet' && (
        <Suspense fallback={null}>
          <CabinetView />
        </Suspense>
      )}
      <div className={tab === 'console' ? 'relative flex min-w-0 flex-col gap-3' : 'hidden'}>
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
    </div>
  )
}
