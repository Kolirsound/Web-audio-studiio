// Copyright (c) 2026 KOLAB. All rights reserved.
// WAV encoder: 16-bit with TPDF dither, 24-bit, or 32-bit float. No React here.

export type WavFormat = 16 | 24 | 32

export function encodeWav(chs: Float32Array[], fs: number, bits: WavFormat, rand: () => number = Math.random): ArrayBuffer {
  const nch = chs.length
  const n = chs[0]?.length ?? 0
  const bytes = bits / 8
  const dataLen = n * nch * bytes
  const buf = new ArrayBuffer(44 + dataLen)
  const v = new DataView(buf)
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i))
  }
  str(0, 'RIFF')
  v.setUint32(4, 36 + dataLen, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, bits === 32 ? 3 : 1, true)
  v.setUint16(22, nch, true)
  v.setUint32(24, fs, true)
  v.setUint32(28, fs * nch * bytes, true)
  v.setUint16(32, nch * bytes, true)
  v.setUint16(34, bits, true)
  str(36, 'data')
  v.setUint32(40, dataLen, true)
  let o = 44
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nch; c++) {
      const x = chs[c][i]
      if (bits === 32) {
        v.setFloat32(o, x, true)
      } else if (bits === 16) {
        // TPDF dither of ±1 LSB before rounding.
        const d = rand() - rand()
        const q = Math.max(-32768, Math.min(32767, Math.round(x * 32767 + d)))
        v.setInt16(o, q, true)
      } else {
        const q = Math.max(-8388608, Math.min(8388607, Math.round(x * 8388607)))
        v.setUint8(o, q & 0xff)
        v.setUint8(o + 1, (q >> 8) & 0xff)
        v.setUint8(o + 2, (q >> 16) & 0xff)
      }
      o += bytes
    }
  }
  return buf
}
