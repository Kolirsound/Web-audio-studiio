// Copyright (c) 2026 KOLAB. All rights reserved.
// Reads a file's native sample rate from its header (WAV, FLAC, AIFF), so decoding does not resample. No React here.

export function sniffSampleRate(head: Uint8Array): number | null {
  const v = new DataView(head.buffer, head.byteOffset, head.byteLength)
  const tag = (o: number) => String.fromCharCode(...head.subarray(o, o + 4))
  if (head.length >= 28 && tag(0) === 'RIFF' && tag(8) === 'WAVE') {
    // Walk chunks to find "fmt ".
    let o = 12
    while (o + 8 <= head.length) {
      const size = v.getUint32(o + 4, true)
      if (tag(o) === 'fmt ' && o + 16 <= head.length) return v.getUint32(o + 12, true) || null
      o += 8 + size + (size & 1)
    }
    return null
  }
  if (head.length >= 22 && tag(0) === 'fLaC') {
    // STREAMINFO: 20-bit sample rate at byte 18 of the metadata block (after the 4-byte header).
    const b = 8 + 10
    return ((head[b] << 12) | (head[b + 1] << 4) | (head[b + 2] >> 4)) || null
  }
  if (head.length >= 12 && tag(0) === 'FORM' && (tag(8) === 'AIFF' || tag(8) === 'AIFC')) {
    let o = 12
    while (o + 8 <= head.length) {
      const size = v.getUint32(o + 4)
      if (tag(o) === 'COMM' && o + 26 <= head.length) {
        // 80-bit extended float at offset 16 of the chunk data.
        const exp = v.getUint16(o + 16) & 0x7fff
        const mant = v.getUint32(o + 18)
        return Math.round(mant * Math.pow(2, exp - 16383 - 31)) || null
      }
      o += 8 + size + (size & 1)
    }
  }
  return null
}

/** Rates the Web Audio API decodes reliably. */
export function decodeRate(native: number | null): number {
  if (native && native >= 22050 && native <= 192000) return native
  return 44100
}
