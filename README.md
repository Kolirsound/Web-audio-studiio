# KOLAB Web Audio Studio — DJ console

Copyright (c) 2026 KOLAB. All rights reserved.

Professional two-deck DJ console in the browser (part of KOLAB OnePlatform).

## Phase 1 (this branch)
- Two decks: waveform overview and zoomed detail with beat grid, CDJ-style CUE, 4 hot cues, beat loops 1–16, tempo ±8/16/50, pitch bend, SYNC (tempo + phase).
- BPM, musical key (classic + Camelot, harmonic-match hint between decks) and waveform analysis in a Web Worker.
- Mixer: trim, 3-band EQ with kill, filter, channel faders and meters, crossfader (smooth/sharp curve).
- Master: KOLIR PRO EQ (10 parametric bands, presets, auto-gain, A/B) and a look-ahead limiter in an AudioWorklet.
- Library (session), drag and drop, mix recording to a file. RU/EN UI.

## KOLAB Studio (mastering tab)
- Loudness metering (LUFS, LRA, true peak), mastering chain (EQ, compressor, width, limiter, fades), presets, A/B.
- Export: WAV 16/24/32f, FLAC 16/24 (own lossless encoder, `src/studio/flac.ts`, verified bit-exact against ffmpeg and Chromium), MP3 320/256/192 CBR (LAME through `@breezystack/lamejs`, LGPL-3.0, loaded only in the studio worker; hi-res masters are resampled to 48/44.1 kHz). Switching format re-encodes the finished master without mastering again; for MP3 the studio suggests a −1 dBTP ceiling and measures the MP3's true peak after decoding.
- Tempo and key of the loaded track (`src/audio/analysis/key.ts`: chromagram + Krumhansl–Kessler profiles; drums-only audio gets no key). Uploads to the cabinet store the Camelot key in `tracks.musical_key`.
- Six-band parametric EQ (low cut, low shelf, three bells with Q, air shelf) with a response curve.
- Three-band compressor (`multibandCompress` in `src/studio/master.ts`): Linkwitz–Riley 4th-order crossovers, the low band phase-aligned with an allpass so the bands sum flat; threshold, ratio, attack, release and gain per band; on in the Club preset. Runs after the EQ and before the glue compressor.
- Batch mastering in the browser (`src/stores/batchStore.ts`): a queue of local files and cabinet tracks mastered one after another with the current settings and format in a worker of its own; results download one by one or as a ZIP (`src/studio/zip.ts`), or go to the cabinet.
- Next: stem separation (needs a paid GPU; ask first), optional server queue.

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
