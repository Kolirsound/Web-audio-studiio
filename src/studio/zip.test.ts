// Copyright (c) 2026 KOLAB. All rights reserved.
/// <reference types="node" />
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { crc32, uniqueNames, zip } from './zip'

const has = (cmd: string) => {
  try {
    execFileSync(cmd, ['-h'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

describe('zip', () => {
  it('crc32 matches the standard check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
  })

  it('keeps names unique and safe', () => {
    expect(uniqueNames(['a.wav', 'A.wav', 'a.wav', 'b/c.mp3', ''])).toEqual(['a.wav', 'A (2).wav', 'a (3).wav', 'b_c.mp3', 'file'])
  })

  it('writes an archive any unzip can read, Cyrillic names included', () => {
    const a = new Uint8Array(100000).map((_, i) => (i * 7) & 0xff)
    const b = new TextEncoder().encode('KOLAB')
    const file = zip([{ name: 'Колир — Ночь (KOLAB master).flac', data: a }, { name: 'b.txt', data: b }])
    // end of central directory: 2 entries
    const v = new DataView(file.buffer)
    expect(v.getUint32(file.length - 22, true)).toBe(0x06054b50)
    expect(v.getUint16(file.length - 12, true)).toBe(2)
    if (!has('python3')) return
    const dir = mkdtempSync(join(tmpdir(), 'kolab-zip-'))
    writeFileSync(join(dir, 'a.zip'), file)
    const listing = execFileSync('python3', ['-I', '-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print("|".join(f"{i.filename}:{i.file_size}" for i in z.infolist()));print(z.read("b.txt").decode(),end="")', join(dir, 'a.zip')], { encoding: 'utf8' })
    expect(listing).toBe('Колир — Ночь (KOLAB master).flac:100000|b.txt:5\nKOLAB')
  })
})
