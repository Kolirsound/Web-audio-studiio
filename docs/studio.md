<!-- Copyright (c) 2026 KOLAB. All rights reserved. -->
# KOLAB Studio (mastering)

Tab **Студия / Studio**. Everything runs in the browser, in a Web Worker; the file is not uploaded.

Chain: trim silence (−60 dBFS) → 4-band EQ (low cut, 90 Hz shelf, 3 kHz bell, 11 kHz shelf) →
gain staging to −18 LUFS → stereo-linked compressor (soft knee) → stereo width (M/S) →
gain to the target → lookahead limiter (shared with the console) → fades.
Loudness and true peak are re-measured after each pass and corrected (up to 6 passes, secant steps).

Metering (`src/studio/loudness.ts`): ITU-R BS.1770-4 integrated loudness with K-weighting designed for any
sample rate, absolute and relative gating, EBU Tech 3342 loudness range, max short-term, 4x-oversampled true peak.

| Preset | Target | Ceiling |
| --- | --- | --- |
| Streaming | −14 LUFS | −1 dBTP |
| Club | −8 LUFS | −0.3 dBTP |
| Broadcast (EBU R128) | −23 LUFS | −1 dBTP |
| Podcast | −16 LUFS | −1 dBTP |

Output: WAV 16-bit (TPDF dither), 24-bit or 32-bit float at the file's native sample rate
(read from WAV/FLAC/AIFF headers; other formats decode at 44.1 kHz). Tracks up to 20 minutes.
If a very dynamic track cannot reach the target without crushing it, the report says so.
