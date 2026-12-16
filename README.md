# KOLAB Web Audio Studio — DJ console

Copyright (c) 2026 KOLAB. All rights reserved.

Professional two-deck DJ console in the browser (part of KOLAB OnePlatform).

## Phase 1 (this branch)
- Two decks: waveform overview and zoomed detail with beat grid, CDJ-style CUE, 4 hot cues, beat loops 1–16, tempo ±8/16/50, pitch bend, SYNC (tempo + phase).
- BPM and waveform analysis in a Web Worker.
- Mixer: trim, 3-band EQ with kill, filter, channel faders and meters, crossfader (smooth/sharp curve).
- Master: KOLIR PRO EQ (10 parametric bands, presets, auto-gain, A/B) and a look-ahead limiter in an AudioWorklet.
- Library (session), drag and drop, mix recording to a file. RU/EN UI.

## Commands
```bash
npm install
npm run dev          # local dev server
npm run build        # typecheck + production build
npx vitest run       # unit tests
node scripts/e2e/run.mjs out   # browser check + screenshots (after build)
```

## Layout
- `src/audio` — engine, decks, DSP, worklets, analysis (no React)
- `src/dj` — mix math (no React)
- `src/stores` — Zustand store bridging audio and UI
- `src/modules` — React views
- `src/i18n` — RU/EN strings
