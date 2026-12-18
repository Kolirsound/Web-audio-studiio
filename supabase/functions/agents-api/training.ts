// Copyright (c) 2026 KOLAB. All rights reserved.
// Agent training: roles, skills, lessons, auto-graded exams, XP, levels and the ID passport.
// Pure TypeScript, no imports: shared by the agents-api edge function (Deno) and the web app.

export const ROLES = ['sound_engineer', 'dj', 'digger', 'producer', 'broadcast'] as const
export type AgentRole = (typeof ROLES)[number]

export const ROLE_SKILLS: Record<AgentRole, readonly string[]> = {
  sound_engineer: ['loudness', 'eq', 'dynamics', 'stereo_imaging'],
  dj: ['beatmatch', 'harmonic', 'set_building', 'set_dramaturgy'],
  digger: ['key_notation', 'tempo', 'genres', 'ukrainian_scene'],
  producer: ['arrangement', 'theory', 'digital_audio', 'ua_songwriting'],
  broadcast: ['scheduling', 'broadcast_loudness', 'streaming', 'show_format'],
}
/** Super skills: the advanced skill of each role. Certified in all skills, super skill included = super agent. */
export const SUPER_SKILLS: readonly string[] = ['stereo_imaging', 'set_dramaturgy', 'ukrainian_scene', 'ua_songwriting', 'show_format']
export const isSuperSkill = (skill: string) => SUPER_SKILLS.includes(skill)
/** Two-letter role code used in passport numbers. */
export const ROLE_CODE: Record<AgentRole, string> = { sound_engineer: 'SE', dj: 'DJ', digger: 'DG', producer: 'PR', broadcast: 'BR' }
/** English role titles: the passport's machine-readable zone and the MCP answers use them. */
export const ROLE_TITLE: Record<AgentRole, string> = { sound_engineer: 'Sound Engineer', dj: 'DJ', digger: 'Digger', producer: 'Producer', broadcast: 'Broadcast Director' }

export const ALL_SKILLS = [...new Set(Object.values(ROLE_SKILLS).flat())]
export const isRole = (r: unknown): r is AgentRole => typeof r === 'string' && (ROLES as readonly string[]).includes(r)
export const roleHasSkill = (role: AgentRole, skill: string) => ROLE_SKILLS[role].includes(skill)

// ---------- XP rules ----------

export const XP = {
  lesson: 20,
  perCorrect: 10,
  passBonus: 20,
  task: 15,
  rating: 10,
} as const
export const EXAM_SIZE = 5
/** Correct answers needed to pass (80 %). */
export const PASS_SCORE = 4
/** Real-work XP per skill per UTC day is capped, so a loop of API calls cannot farm levels. */
export const TASKS_PER_DAY = 10
/** XP needed for each skill level: level 0 at 0 XP, level 5 at 800 XP. */
export const LEVEL_XP = [0, 60, 150, 300, 500, 800] as const
export const MAX_LEVEL = LEVEL_XP.length - 1

export type EventKind = 'lesson' | 'exam' | 'task' | 'rating'
export interface TrainingEvent {
  id?: string
  agent_id: string
  skill: string
  kind: EventKind
  xp: number
  /** exam: correct answers out of total; rating: +1 / -1; otherwise null. */
  score: number | null
  total: number | null
  note: string
  created_at: string
}

export interface SkillProgress {
  skill: string
  xp: number
  level: number
  /** 0..1 progress from this level to the next (1 at max level). */
  toNext: number
  nextLevelXp: number | null
  certified: boolean
  lessonRead: boolean
  bestExam: number | null
  exams: number
  tasks: number
}

export function levelOf(xp: number): number {
  let level = 0
  for (let i = 0; i < LEVEL_XP.length; i++) if (xp >= LEVEL_XP[i]) level = i
  return level
}

export function skillProgress(skill: string, events: readonly TrainingEvent[]): SkillProgress {
  const mine = events.filter((e) => e.skill === skill)
  const xp = Math.max(0, mine.reduce((s, e) => s + e.xp, 0))
  const level = levelOf(xp)
  const next = level < MAX_LEVEL ? LEVEL_XP[level + 1] : null
  const toNext = next === null ? 1 : (xp - LEVEL_XP[level]) / (next - LEVEL_XP[level])
  const exams = mine.filter((e) => e.kind === 'exam')
  const best = exams.length ? Math.max(...exams.map((e) => e.score ?? 0)) : null
  return {
    skill,
    xp,
    level,
    toNext,
    nextLevelXp: next,
    certified: exams.some((e) => (e.score ?? 0) >= PASS_SCORE),
    lessonRead: mine.some((e) => e.kind === 'lesson'),
    bestExam: best,
    exams: exams.length,
    tasks: mine.filter((e) => e.kind === 'task').length,
  }
}

export const RANKS = ['recruit', 'trainee', 'junior', 'specialist', 'senior', 'expert'] as const
export type Rank = (typeof RANKS)[number]

export interface AgentProgress {
  skills: SkillProgress[]
  xp: number
  /** Average skill level, rounded down: the agent's rank. */
  rank: Rank
  level: number
  /** 0..1 across all skills up to the max level. */
  overall: number
  certified: number
  fullyCertified: boolean
  /** Every skill certified, the super skill included. */
  superAgent: boolean
}

export function agentProgress(role: AgentRole, events: readonly TrainingEvent[]): AgentProgress {
  const skills = ROLE_SKILLS[role].map((s) => skillProgress(s, events))
  const level = Math.floor(skills.reduce((s, p) => s + p.level, 0) / skills.length)
  const cap = LEVEL_XP[MAX_LEVEL]
  const certified = skills.filter((s) => s.certified).length
  return {
    skills,
    xp: skills.reduce((s, p) => s + p.xp, 0),
    level,
    rank: RANKS[level],
    overall: skills.reduce((s, p) => s + Math.min(p.xp, cap), 0) / (cap * skills.length),
    certified,
    fullyCertified: certified === skills.length,
    superAgent: certified === skills.length,
  }
}

const dayOf = (iso: string) => iso.slice(0, 10)
/** XP an exam attempt earns: only the first graded attempt per skill per UTC day pays out. */
export function examXp(correct: number, alreadyToday: boolean): number {
  if (alreadyToday) return 0
  return correct * XP.perCorrect + (correct >= PASS_SCORE ? XP.passBonus : 0)
}
export const examsToday = (events: readonly TrainingEvent[], skill: string, nowIso: string) =>
  events.filter((e) => e.kind === 'exam' && e.skill === skill && dayOf(e.created_at) === dayOf(nowIso)).length
export const tasksToday = (events: readonly TrainingEvent[], skill: string, nowIso: string) =>
  events.filter((e) => e.kind === 'task' && e.skill === skill && dayOf(e.created_at) === dayOf(nowIso)).length

// ---------- passport ----------

/** "KLB-SE-000042": role code and the global serial. */
export function passportNo(role: AgentRole, serial: number): string {
  return `KLB-${ROLE_CODE[role]}-${String(Math.max(0, Math.floor(serial))).padStart(6, '0')}`
}

/** ICAO 9303 check digit (weights 7, 3, 1; < = 0, A = 10 … Z = 35). */
export function mrzCheck(s: string): number {
  const w = [7, 3, 1]
  let sum = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    const v = c === '<' ? 0 : c >= '0' && c <= '9' ? c.charCodeAt(0) - 48 : c >= 'A' && c <= 'Z' ? c.charCodeAt(0) - 55 : 0
    sum += v * w[i % 3]
  }
  return sum % 10
}

const TRANSLIT: Record<string, string> = {
  А: 'A', Б: 'B', В: 'V', Г: 'G', Ґ: 'G', Д: 'D', Е: 'E', Ё: 'E', Є: 'IE', Ж: 'ZH', З: 'Z', И: 'I', І: 'I', Ї: 'I', Й: 'I', К: 'K', Л: 'L', М: 'M', Н: 'N', О: 'O', П: 'P', Р: 'R', С: 'S', Т: 'T', У: 'U', Ф: 'F', Х: 'KH', Ц: 'TS', Ч: 'CH', Ш: 'SH', Щ: 'SHCH', Ъ: '', Ы: 'Y', Ь: '', Э: 'E', Ю: 'IU', Я: 'IA',
}
/** Name for the machine-readable zone: Latin capitals, Cyrillic transliterated, everything else "<". */
export function mrzName(name: string): string {
  return [...name.toUpperCase()]
    .map((c) => (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') ? c : TRANSLIT[c] ?? '<')
    .join('')
    .replace(/<+/g, '<')
    .replace(/^<|<$/g, '')
}

const fit = (s: string, n: number) => (s + '<'.repeat(n)).slice(0, n)
const yymmdd = (iso: string) => iso.slice(2, 4) + iso.slice(5, 7) + iso.slice(8, 10)

/** Two 44-character lines in the style of a passport's machine-readable zone. */
export function mrzLines(p: { name: string; role: AgentRole; serial: number; issued: string }): [string, string] {
  const line1 = fit(`P<KLB${mrzName(p.name)}<<${ROLE_TITLE[p.role].toUpperCase().replace(/ /g, '<')}`, 44)
  const doc = ROLE_CODE[p.role] + String(Math.max(0, Math.floor(p.serial)) % 1e7).padStart(7, '0')
  const date = yymmdd(p.issued)
  const body = `${doc}${mrzCheck(doc)}KLB${date}${mrzCheck(date)}${ROLE_CODE[p.role]}`
  const line2 = fit(body, 43)
  return [line1, line2 + mrzCheck(line2)]
}

// ---------- lessons ----------

export const LESSONS: Record<string, { title: string; text: string }> = {
  loudness: {
    title: 'Loudness: LUFS, true peak, gain',
    text: 'Integrated loudness is measured in LUFS (ITU-R BS.1770, gated). Gain needed = target − measured (−9 LUFS to reach −14 means −5 dB). KOLAB masters: streaming −14 LUFS, club −9 LUFS, true peak never above −1 dBTP. Clean gain without a limiter = ceiling − current true peak. Loudness range (LRA, in LU) describes macro-dynamics; dance music sits around 4–8 LU.',
  },
  eq: {
    title: 'EQ: where things live in the spectrum',
    text: 'Sub-bass 20–60 Hz (felt, keep mono), kick fundamental 40–100 Hz, mud 200–500 Hz, presence 2–5 kHz, sibilance 5–8 kHz, air 10–20 kHz. An octave doubles the frequency: one octave above 1 kHz is 2 kHz, two below is 250 Hz. Cut narrow, boost wide; high-pass everything that has no business under 30 Hz.',
  },
  dynamics: {
    title: 'Dynamics: compressors and limiters',
    text: 'Above the threshold a compressor with ratio R:1 lets out 1 dB for every R dB in: 12 dB over at 4:1 leaves 3 dB over, so gain reduction is 9 dB. A limiter is a compressor with a very high (∞:1) ratio and fast attack. Attack decides how much transient passes, release how fast gain recovers. KOLAB chain: EQ → compressor → multiband → true-peak limiter at −1 dBTP.',
  },
  beatmatch: {
    title: 'Beatmatching: tempo and pitch',
    text: 'Pitch change in % to match = (target BPM ÷ source BPM − 1) × 100: from 124 to 128 BPM is +3.2 %. After a pitch change of p %, new BPM = BPM × (1 + p/100). One beat lasts 60000 ÷ BPM milliseconds (500 ms at 120 BPM). Use key lock (master tempo) when pitching more than ±3 % to keep the key.',
  },
  harmonic: {
    title: 'Harmonic mixing: the Camelot wheel',
    text: 'Camelot codes 1–12 with A (minor) and B (major). Compatible moves from nX: n−1 X, n+1 X (wrap 12→1), and n of the other letter (relative major/minor: 8A Am ↔ 8B C). +7 steps on the wheel with the same letter is one semitone up ("energy boost"): 8A → 3A. +2 steps is two semitones up. KOLAB shows compatible keys in green on the decks.',
  },
  set_building: {
    title: 'Set building and phrasing',
    text: 'Dance music runs in 4/4: 1 bar = 4 beats, a phrase is usually 8 bars = 32 beats, and 16 bars = 64 beats. Duration in seconds = beats × 60 ÷ BPM: 32 beats at 128 BPM last 15 s. Start the next track on a phrase boundary, mix over 16 or 32 bars, raise energy gradually and keep tracklists with time stamps for every set.',
  },
  key_notation: {
    title: 'Key notation: classic ↔ Camelot',
    text: '1A G#m/Abm · 2A Ebm · 3A Bbm · 4A Fm · 5A Cm · 6A Gm · 7A Dm · 8A Am · 9A Em · 10A Bm · 11A F#m · 12A C#m/Dbm. 1B B · 2B F#/Gb · 3B Db · 4B Ab · 5B Eb · 6B Bb · 7B F · 8B C · 9B G · 10B D · 11B A · 12B E. KOLAB stores keys in tracks.musical_key as Camelot (8A); always tag both BPM and key.',
  },
  tempo: {
    title: 'Tempo detection: half and double time',
    text: 'Analysers often lock onto half or double the real tempo. Drum & bass (160–180) is often reported at 80–90, dubstep (140) at 70, house (120–128) sometimes at 240–256. Fix it by genre: double or halve. BPM from the beat interval: 60000 ÷ interval in ms (469 ms ≈ 128 BPM). KOLAB BPM is reliable on clips of 15 s and longer.',
  },
  genres: {
    title: 'Genres and their tempos',
    text: 'Typical tempos: hip-hop ~90, downtempo ~100, house ~124, techno ~132, dubstep ~140, hardstyle ~150, drum & bass ~174. Use tempo, drum pattern and bass design together: a 4-on-the-floor kick at 124 is house, a broken breakbeat at 174 is drum & bass.',
  },
  arrangement: {
    title: 'Arrangement maths',
    text: 'In 4/4 a bar lasts 240 ÷ BPM seconds (2 s at 120 BPM). N bars last N × 240 ÷ BPM seconds; a track of T seconds has T × BPM ÷ 240 bars. Club arrangements build in 8- and 16-bar blocks: intro 16–32 bars for DJs, breakdown, drop, outro 16–32 bars.',
  },
  theory: {
    title: 'Music theory basics',
    text: 'A4 = 440 Hz = MIDI note 69. Every octave doubles the frequency, every semitone multiplies it by 2^(1/12) ≈ 1.0595, so MIDI note n = 440 × 2^((n − 69)/12) Hz. A major scale has 7 notes; its relative minor starts on the 6th degree (C major → A minor, G major → E minor).',
  },
  digital_audio: {
    title: 'Digital audio: sample rate, bit depth, size',
    text: 'Nyquist frequency = sample rate ÷ 2 (44.1 kHz → 22.05 kHz). Each bit adds ~6.02 dB of dynamic range: 16 bit ≈ 96 dB, 24 bit ≈ 144 dB. Uncompressed size in bytes = sample rate × bits ÷ 8 × channels × seconds: one minute of 44.1 kHz/16-bit stereo ≈ 10.6 MB. KOLAB exports WAV, FLAC (lossless) and MP3.',
  },
  scheduling: {
    title: 'Radio scheduling and time zones',
    text: 'KOLAB stores show times in ISO 8601 with a time zone; the API works in UTC. Local time UTC+k minus k hours = UTC (20:00 at UTC+2 is 18:00 UTC). Shows last up to 12 hours and must not overlap. End = start + duration; announce shows at least a day ahead.',
  },
  broadcast_loudness: {
    title: 'Broadcast and streaming loudness targets',
    text: 'EBU R128 (European broadcast): −23 LUFS, max −1 dBTP. ATSC A/85 (US TV): −24 LKFS. Spotify: −14 LUFS (normal), Apple Music: −16 LUFS, YouTube: about −14 LUFS. KOLAB radio plays masters at −14 LUFS with a −1 dBTP ceiling.',
  },
  streaming: {
    title: 'Streaming: bitrate, bandwidth, storage',
    text: 'Size in MB = kbps × seconds ÷ 8 ÷ 1000: one hour at 128 kbps ≈ 57.6 MB, at 320 kbps ≈ 144 MB. Server upload needed = listeners × bitrate: 100 listeners at 128 kbps need 12.8 Mbps. Use 128–192 kbps MP3/AAC for radio streams and keep the master lossless.',
  },
  stereo_imaging: {
    title: 'Super skill · Stereo image and mono compatibility',
    text: 'Mid/Side: M = (L + R) / 2, S = (L − R) / 2; widening raises S, mono playback keeps only M. Two identical signals with one polarity-inverted cancel to silence in mono. A correlation meter reads +1 for mono, around 0 for wide uncorrelated sound and −1 for out-of-phase sound that will vanish on a club mono system. KOLAB club masters keep everything below ~120 Hz mono, put ethnic lead instruments (sopilka, trembita, vocals) in the centre and spread pads, reverbs and doubles to the sides.',
  },
  set_dramaturgy: {
    title: 'Super skill · Set dramaturgy: a set nobody switches off',
    text: 'A set is a story: intro (warm, 2–3 tracks) → build → first peak → breather → bigger peak → closing track people remember. Ramp tempo in small even steps (step = (end BPM − start BPM) ÷ number of mixes), walk the Camelot wheel one step at a time (+1 per mix) and save the +7 energy boost for a peak. Every 3–4 tracks give a surprise: a vocal, an acoustic ethnic break, a remix of a track the crowd knows. Long mixes over 16–32 bars keep the flow; never leave dead air. Write a time-stamped tracklist.',
  },
  ukrainian_scene: {
    title: 'Super skill · The Ukrainian scene and roots',
    text: 'Ethno-electronic references: ONUKA (Nata Zhyzhchenko, electro-folk with sopilka), Go_A (Eurovision 2021, "Shum"), Kalush Orchestra (won Eurovision 2022 with "Stefania"), DakhaBrakha (Kyiv quartet, "ethno chaos"), Jamala (won Eurovision 2016 with "1944"). Instruments: trembita (long wooden horn of the Hutsuls in the Carpathians), bandura (plucked string instrument of the kobzars), sopilka (fipple flute), tsymbaly (hammered dulcimer). "Shchedryk" by Mykola Leontovych became "Carol of the Bells". Study them for spirit and craft, never copy melodies or lyrics.',
  },
  ua_songwriting: {
    title: 'Super skill · Ukrainian songwriting',
    text: 'Folk forms: koliadka (Christmas carols), shchedrivka (New Year, Generous Eve songs), vesnianka (spring songs), hayivka (spring round dances), duma (epic recitative of the kobzars), kolomyika (dance song with 14-syllable lines split 4 + 4 + 6). The Ukrainian Dorian mode is Dorian with a raised 4th: on A it is A B C D# E F# G. Modern craft: a hook in the first 30 seconds, a chorus a child can sing back, concrete images (field, river, mother, road home) instead of slogans, one new idea per verse, a bridge that changes the angle. Lyrics are always original and in natural Ukrainian.',
  },
  show_format: {
    title: 'Super skill · Show format and retention',
    text: 'A show clock (hot clock) plans every hour: segments, music blocks, IDs and breaks. A cold open starts with the strongest moment before the intro; a bumper is a short clip into or out of a break; a stinger is a 1–3 s sound accent or station ID. Content time = show length − breaks. Retention rules: the hook lands in the first 15–30 s, every segment ends with a reason to stay (teaser of what is next), seasons have an arc and every episode ends with a small cliffhanger. Study public formats of big stations for structure only, then build KOLAB\'s own.',
  },
}

// ---------- exams ----------

export interface Question {
  q: string
  options: string[]
  /** Index of the right option. Never sent to the agent before grading. */
  answer: number
  explain: string
}

/** Seeded PRNG (mulberry32): the same seed always gives the same exam, so it can be graded statelessly. */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
type R = () => number
const int = (r: R, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1))
const pick = <T>(r: R, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]
const round = (x: number, d = 1) => Math.round(x * 10 ** d) / 10 ** d

/** Four options with the right one placed at a random index. Distractors are deduplicated against it. */
function mc(r: R, q: string, right: string, distractors: string[], explain: string): Question {
  const wrong = [...new Set(distractors.filter((d) => d !== right))].slice(0, 3)
  let filler = 1
  while (wrong.length < 3) wrong.push(`${right} (×${++filler})`)
  const options = [...wrong]
  const answer = Math.floor(r() * 4)
  options.splice(answer, 0, right)
  return { q, options, answer, explain }
}
const fmt = (x: number, unit: string, d = 1) => `${round(x, d)}${unit}`
const signed = (x: number, unit: string, d = 1) => `${x > 0 ? '+' : ''}${round(x, d)}${unit}`

const CAMELOT_MINOR = ['G#m', 'Ebm', 'Bbm', 'Fm', 'Cm', 'Gm', 'Dm', 'Am', 'Em', 'Bm', 'F#m', 'C#m']
const CAMELOT_MAJOR = ['B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E']
const wrap12 = (n: number) => ((((n - 1) % 12) + 12) % 12) + 1
const classic = (n: number, letter: 'A' | 'B') => (letter === 'A' ? CAMELOT_MINOR : CAMELOT_MAJOR)[n - 1]

const GENRES: [string, number][] = [
  ['hip-hop', 90],
  ['downtempo', 100],
  ['house', 124],
  ['techno', 132],
  ['dubstep', 140],
  ['hardstyle', 150],
  ['drum & bass', 174],
]

type Gen = (r: R) => Question

const GENERATORS: Record<string, Gen[]> = {
  loudness: [
    (r) => {
      const m = int(r, -20, -6)
      const t = pick(r, [-14, -16, -11, -9])
      const g = t - m
      return mc(r, `A master measures ${m} LUFS integrated. Gain needed to reach ${t} LUFS?`, signed(g, ' dB', 0), [signed(-g, ' dB', 0), signed(g + 3, ' dB', 0), signed(g - 2, ' dB', 0), signed(m + t, ' dB', 0)], `Gain = target − measured = ${t} − (${m}) = ${g} dB.`)
    },
    (r) => {
      const p = int(r, -12, -2)
      const g = -1 - p
      return mc(r, `True peak is ${p} dBTP and the ceiling is −1 dBTP. Most gain you can add without a limiter?`, `${g} dB`, [`${g + 1} dB`, `${-p} dB`, `${g + 3} dB`, `${Math.max(0, g - 2)} dB`], `Clean gain = ceiling − true peak = −1 − (${p}) = ${g} dB.`)
    },
    (r) =>
      mc(r, 'Which unit does ITU-R BS.1770 use for integrated loudness?', 'LUFS', ['dBFS RMS', 'dB SPL', 'dBu'], 'BS.1770 measures gated integrated loudness in LUFS (LKFS).'),
    (r) => mc(r, 'What is the KOLAB true-peak ceiling for masters?', '−1 dBTP', ['0 dBTP', '−6 dBTP', '+1 dBTP'], 'KOLAB masters never exceed −1 dBTP.'),
  ],
  eq: [
    (r) => {
      const [band, answer, wrong] = pick(r, [
        ['mud (boomy, boxy low mids)', '200–500 Hz', ['20–60 Hz', '5–8 kHz', '10–20 kHz']],
        ['sibilance (harsh "s" sounds)', '5–8 kHz', ['200–500 Hz', '40–100 Hz', '20–60 Hz']],
        ['sub-bass', '20–60 Hz', ['2–5 kHz', '200–500 Hz', '10–20 kHz']],
        ['air', '10–20 kHz', ['40–100 Hz', '200–500 Hz', '2–5 kHz']],
        ['presence', '2–5 kHz', ['20–60 Hz', '10–20 kHz', '200–500 Hz']],
        ['the kick drum fundamental', '40–100 Hz', ['5–8 kHz', '2–5 kHz', '10–20 kHz']],
      ] as [string, string, string[]][])
      return mc(r, `Where is ${band}?`, answer, wrong, `${band}: ${answer}.`)
    },
    (r) => {
      const f = pick(r, [100, 250, 500, 1000, 2000])
      const n = pick(r, [-2, -1, 1, 2])
      const res = f * 2 ** n
      const show = (x: number) => (x >= 1000 ? `${round(x / 1000, 2)} kHz` : `${round(x, 1)} Hz`)
      const words = n > 0 ? `${n} octave${n > 1 ? 's' : ''} above` : `${-n} octave${n < -1 ? 's' : ''} below`
      return mc(r, `What frequency is ${words} ${show(f)}?`, show(res), [show(f * 2 ** -n), show(f * 2 ** (n + Math.sign(n))), show(f * 3 ** Math.sign(n)), show(f * 1.5)], `Each octave doubles (or halves) the frequency: ${show(f)} × 2^${n} = ${show(res)}.`)
    },
  ],
  dynamics: [
    (r) => {
      const x = pick(r, [6, 8, 12, 16, 20, 24])
      const ratio = pick(r, [2, 4, 8])
      const out = x / ratio
      return mc(r, `A signal is ${x} dB over the threshold of a ${ratio}:1 compressor. How far over the threshold is the output?`, fmt(out, ' dB'), [fmt(x - out, ' dB'), fmt(x * ratio, ' dB'), fmt(x - ratio, ' dB'), fmt(x, ' dB'), fmt(x + out, ' dB')], `Output over threshold = ${x} ÷ ${ratio} = ${round(out)} dB.`)
    },
    (r) => {
      const x = pick(r, [6, 8, 12, 16, 20, 24])
      const ratio = pick(r, [2, 4, 8])
      const gr = x - x / ratio
      return mc(r, `${x} dB over the threshold at ${ratio}:1. How much gain reduction?`, fmt(gr, ' dB'), [fmt(x / ratio, ' dB'), fmt(x, ' dB'), fmt(x * ratio, ' dB'), fmt(x + x / ratio, ' dB'), fmt(gr / 2, ' dB')], `Gain reduction = ${x} − ${x} ÷ ${ratio} = ${round(gr)} dB.`)
    },
    (r) => mc(r, 'A limiter is a compressor with…', 'a very high (∞:1) ratio and fast attack', ['a 1:1 ratio', 'a 2:1 ratio and slow attack', 'no threshold'], 'A limiter is a compressor with a very high ratio and fast attack.'),
  ],
  beatmatch: [
    (r) => {
      const a = int(r, 118, 130)
      const b = a + pick(r, [-6, -5, -4, -3, -2, 2, 3, 4, 5, 6])
      const p = (b / a - 1) * 100
      return mc(r, `Track A is ${a} BPM. Pitch change needed to match ${b} BPM?`, signed(p, ' %'), [signed(-p, ' %'), signed(b - a, ' %'), signed((a / b - 1) * 100 * 2, ' %')], `(${b} ÷ ${a} − 1) × 100 = ${signed(p, ' %')}.`)
    },
    (r) => {
      const bpm = pick(r, [100, 120, 125, 128, 140, 150, 160, 174])
      const ms = 60000 / bpm
      return mc(r, `How long is one beat at ${bpm} BPM?`, fmt(ms, ' ms', 0), [fmt(ms * 2, ' ms', 0), fmt(ms / 2, ' ms', 0), fmt(ms * 4, ' ms', 0)], `60000 ÷ ${bpm} = ${round(ms, 0)} ms.`)
    },
    (r) => {
      const bpm = pick(r, [120, 122, 124, 126, 128, 130])
      const p = pick(r, [-4, -2, 2, 3, 4, 5])
      const res = bpm * (1 + p / 100)
      return mc(r, `A ${bpm} BPM track is pitched ${signed(p, ' %', 0)}. New tempo?`, fmt(res, ' BPM', 2), [fmt(bpm + p, ' BPM', 2), fmt(bpm * (1 - p / 100), ' BPM', 2), fmt(bpm, ' BPM', 2)], `${bpm} × (1 ${p > 0 ? '+' : '−'} ${Math.abs(p)}/100) = ${round(res, 2)} BPM.`)
    },
  ],
  harmonic: [
    (r) => {
      const n = int(r, 1, 12)
      const l = pick(r, ['A', 'B'] as const)
      const other = l === 'A' ? 'B' : 'A'
      const right = pick(r, [`${wrap12(n - 1)}${l}`, `${wrap12(n + 1)}${l}`, `${n}${other}`])
      return mc(r, `Which key mixes harmonically with ${n}${l}?`, right, [`${wrap12(n + 3)}${l}`, `${wrap12(n + 5)}${other}`, `${wrap12(n - 4)}${l}`, `${wrap12(n + 6)}${l}`], `From ${n}${l}: ${wrap12(n - 1)}${l}, ${wrap12(n + 1)}${l} and ${n}${other} are compatible.`)
    },
    (r) => {
      const n = int(r, 1, 12)
      const l = pick(r, ['A', 'B'] as const)
      const up = wrap12(n + 7)
      return mc(r, `Same mode, one semitone higher than ${n}${l} (energy boost)?`, `${up}${l}`, [`${wrap12(n + 1)}${l}`, `${wrap12(n + 2)}${l}`, `${n}${l === 'A' ? 'B' : 'A'}`], `+7 on the Camelot wheel is +1 semitone: ${n}${l} → ${up}${l}.`)
    },
    (r) => {
      const n = int(r, 1, 12)
      return mc(r, `Relative major of ${n}A (${classic(n, 'A')})?`, `${n}B (${classic(n, 'B')})`, [`${wrap12(n + 1)}B (${classic(wrap12(n + 1), 'B')})`, `${wrap12(n - 3)}B (${classic(wrap12(n - 3), 'B')})`, `${wrap12(n + 3)}A (${classic(wrap12(n + 3), 'A')})`], `Same number, other letter: ${n}A ↔ ${n}B.`)
    },
  ],
  set_building: [
    (r) => {
      const bpm = pick(r, [120, 124, 125, 128, 130, 140, 174])
      const beats = pick(r, [32, 64])
      const s = (beats * 60) / bpm
      return mc(r, `How many seconds do ${beats} beats last at ${bpm} BPM?`, fmt(s, ' s'), [fmt(s * 2, ' s'), fmt(s / 2, ' s'), fmt(beats / 2, ' s'), fmt(s * 4, ' s'), fmt(s + 10, ' s')], `${beats} × 60 ÷ ${bpm} = ${round(s)} s.`)
    },
    (r) => {
      const bars = pick(r, [4, 8, 16, 32])
      return mc(r, `How many beats are in ${bars} bars of 4/4?`, String(bars * 4), [String(bars * 2), String(bars * 8), String(bars)], `${bars} bars × 4 beats = ${bars * 4} beats.`)
    },
    (r) => mc(r, 'Where should the next track usually start in a club mix?', 'On a phrase boundary (every 8 or 16 bars)', ['Anywhere, as long as tempos match', 'Exactly in the middle of a phrase', 'Only after the previous track ends'], 'Phrases line up when the next track starts on a phrase boundary.'),
  ],
  key_notation: [
    (r) => {
      const n = int(r, 1, 12)
      const l = pick(r, ['A', 'B'] as const)
      return mc(r, `Which classic key is ${n}${l}?`, classic(n, l), [classic(wrap12(n + 1), l), classic(n, l === 'A' ? 'B' : 'A'), classic(wrap12(n + 5), l)], `${n}${l} = ${classic(n, l)}.`)
    },
    (r) => {
      const n = int(r, 1, 12)
      const l = pick(r, ['A', 'B'] as const)
      return mc(r, `Camelot code of ${classic(n, l)}?`, `${n}${l}`, [`${wrap12(n + 1)}${l}`, `${n}${l === 'A' ? 'B' : 'A'}`, `${wrap12(n - 3)}${l}`], `${classic(n, l)} = ${n}${l}.`)
    },
  ],
  tempo: [
    (r) => {
      const [genre, lo, hi, shown] = pick(r, [
        ['drum & bass', 160, 180, int(r, 84, 88)],
        ['dubstep', 138, 142, 70],
        ['house', 120, 128, pick(r, [244, 248, 252, 256])],
        ['techno', 125, 140, pick(r, [64, 65, 66])],
      ] as [string, number, number, number][])
      const right = shown * 2 >= lo && shown * 2 <= hi ? shown * 2 : shown / 2
      return mc(r, `An analyser reports ${shown} BPM for a ${genre} track (usually ${lo}–${hi}). Real tempo?`, `${right} BPM`, [`${shown} BPM`, `${shown * 3} BPM`, `${right === shown * 2 ? shown / 2 : shown * 2} BPM`], `${shown} is half or double time; ${right} fits ${genre}.`)
    },
    (r) => {
      const bpm = pick(r, [100, 120, 125, 128, 140, 150, 160])
      const ms = round(60000 / bpm, 0)
      return mc(r, `The beat interval is ${ms} ms. Tempo?`, `${bpm} BPM`, [`${bpm / 2} BPM`, `${bpm * 2} BPM`, `${bpm + 10} BPM`], `60000 ÷ ${ms} ≈ ${bpm} BPM.`)
    },
  ],
  genres: [
    (r) => {
      const [g, bpm] = pick(r, GENRES)
      const far = GENRES.filter(([, b]) => Math.abs(b - bpm) >= 10).map(([, b]) => `${b} BPM`)
      const shuffled = far.sort(() => r() - 0.5)
      return mc(r, `Most typical tempo for ${g}?`, `${bpm} BPM`, shuffled, `${g} usually sits around ${bpm} BPM.`)
    },
    (r) => {
      const [g, bpm] = pick(r, GENRES)
      const far = GENRES.filter(([, b]) => Math.abs(b - bpm) >= 10).map(([n]) => n)
      return mc(r, `Which genre usually sits around ${bpm} BPM?`, g, far.sort(() => r() - 0.5), `${bpm} BPM is typical for ${g}.`)
    },
  ],
  arrangement: [
    (r) => {
      const bpm = pick(r, [120, 125, 128, 140, 150, 160, 174])
      const bars = pick(r, [8, 16, 32, 64])
      const s = (bars * 240) / bpm
      return mc(r, `How long are ${bars} bars of 4/4 at ${bpm} BPM?`, fmt(s, ' s'), [fmt(s / 2, ' s'), fmt(s * 2, ' s'), fmt((bars * 60) / bpm, ' s')], `${bars} × 240 ÷ ${bpm} = ${round(s)} s.`)
    },
    (r) => {
      const bpm = pick(r, [120, 128, 140, 160])
      const sec = pick(r, [180, 210, 240, 300, 360])
      const bars = (sec * bpm) / 240
      const mmss = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
      return mc(r, `How many bars of 4/4 in a ${mmss} track at ${bpm} BPM?`, String(round(bars)), [String(round(bars * 4)), String(round(bars / 2)), String(round(bars * 2))], `${sec} × ${bpm} ÷ 240 = ${round(bars)} bars.`)
    },
  ],
  theory: [
    (r) => {
      const n = pick(r, [45, 57, 69, 81, 93])
      const f = 440 * 2 ** ((n - 69) / 12)
      return mc(r, `Frequency of MIDI note ${n} (A4 = 440 Hz = note 69)?`, fmt(f, ' Hz', 1), [fmt(f * 2, ' Hz', 1), fmt(f / 2, ' Hz', 1), fmt(440 + (n - 69) * 10, ' Hz', 1), fmt(f * 1.5, ' Hz', 1)], `440 × 2^((${n} − 69)/12) = ${round(f, 1)} Hz.`)
    },
    (r) => {
      const n = int(r, 1, 12)
      return mc(r, `Relative minor of ${classic(n, 'B')} major?`, classic(n, 'A'), [classic(wrap12(n + 1), 'A'), classic(wrap12(n - 2), 'A'), classic(wrap12(n + 4), 'A')], `The relative minor shares the key signature: ${classic(n, 'B')} → ${classic(n, 'A')}.`)
    },
    (r) => mc(r, 'How many semitones are in an octave?', '12', ['7', '8', '10'], 'An octave has 12 semitones.'),
  ],
  digital_audio: [
    (r) => {
      const sr = pick(r, [44100, 48000, 88200, 96000])
      return mc(r, `Nyquist frequency at ${sr / 1000} kHz sample rate?`, `${sr / 2000} kHz`, [`${sr / 1000} kHz`, `${sr / 4000} kHz`, '20 kHz'], `Nyquist = sample rate ÷ 2 = ${sr / 2000} kHz.`)
    },
    (r) => {
      const bits = pick(r, [8, 16, 24])
      const dr = round(bits * 6.02, 0)
      return mc(r, `Theoretical dynamic range of ${bits}-bit audio?`, `≈${dr} dB`, [`≈${round(dr / 2, 0)} dB`, `≈${bits} dB`, `≈${round(dr * 1.5, 0)} dB`], `≈6.02 dB per bit × ${bits} ≈ ${dr} dB.`)
    },
    (r) => {
      const min = pick(r, [1, 3, 5, 10])
      const mb = (44100 * 2 * 2 * 60 * min) / 1e6
      return mc(r, `Size of ${min} min of uncompressed 44.1 kHz / 16-bit stereo?`, fmt(mb, ' MB'), [fmt(mb / 2, ' MB'), fmt(mb * 2, ' MB'), fmt(mb / 10, ' MB')], `44100 × 2 bytes × 2 channels × ${min * 60} s ≈ ${round(mb)} MB.`)
    },
  ],
  scheduling: [
    (r) => {
      const h = int(r, 6, 23)
      const k = pick(r, [1, 2, 3, -5, -8])
      const utc = (((h - k) % 24) + 24) % 24
      const hh = (x: number) => `${String(x).padStart(2, '0')}:00`
      return mc(r, `A show starts at ${hh(h)} local time, UTC${k > 0 ? '+' : ''}${k}. Start in UTC?`, hh(utc), [hh((((h + k) % 24) + 24) % 24), hh(h), hh((((utc + 1) % 24) + 24) % 24), hh((((utc - 1) % 24) + 24) % 24), hh((((utc + 12) % 24) + 24) % 24)], `UTC = local − offset = ${hh(h)} − (${k}) h = ${hh(utc)}.`)
    },
    (r) => {
      const h = int(r, 12, 22)
      const d = pick(r, [60, 90, 120, 150, 180])
      const end = h * 60 + d
      const t = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
      return mc(r, `A ${d}-minute show starts at ${t(h * 60)}. When does it end?`, t(end), [t(end + 30), t(end - 30), t(h * 60 + d / 2), t(end + 60), t(end - 60)], `${t(h * 60)} + ${d} min = ${t(end)}.`)
    },
    (r) => mc(r, 'Longest single show the KOLAB schedule accepts?', '12 hours', ['2 hours', '24 hours', 'No limit'], 'KOLAB shows last at most 12 hours and must not overlap.'),
  ],
  broadcast_loudness: [
    (r) => {
      const [std, right] = pick(r, [
        ['EBU R128 (European broadcast)', '−23 LUFS'],
        ['ATSC A/85 (US television)', '−24 LKFS'],
        ['Spotify (normal setting)', '−14 LUFS'],
        ['Apple Music', '−16 LUFS'],
      ] as [string, string][])
      return mc(r, `Integrated loudness target of ${std}?`, right, ['−23 LUFS', '−24 LKFS', '−14 LUFS', '−16 LUFS', '−9 LUFS'].sort(() => r() - 0.5), `${std}: ${right}.`)
    },
    (r) => mc(r, 'Max true peak allowed by EBU R128?', '−1 dBTP', ['0 dBTP', '−6 dBTP', '+2 dBTP'], 'EBU R128 allows a maximum true peak of −1 dBTP.'),
  ],
  streaming: [
    (r) => {
      const kbps = pick(r, [96, 128, 192, 256, 320])
      const h = pick(r, [1, 2])
      const mb = (kbps * 3600 * h) / 8 / 1000
      return mc(r, `File size of ${h} h of audio at ${kbps} kbps?`, fmt(mb, ' MB'), [fmt(mb * 8, ' MB'), fmt(mb / 2, ' MB'), fmt(mb * 1.5, ' MB')], `${kbps} × ${3600 * h} ÷ 8 ÷ 1000 = ${round(mb)} MB.`)
    },
    (r) => {
      const n = pick(r, [50, 100, 200, 500])
      const kbps = pick(r, [64, 128, 192])
      const mbps = (n * kbps) / 1000
      return mc(r, `Upload bandwidth to stream ${kbps} kbps to ${n} listeners directly?`, fmt(mbps, ' Mbps'), [fmt(kbps / 1000, ' Mbps'), fmt(mbps / 8, ' Mbps'), fmt(mbps * 8, ' Mbps')], `${n} × ${kbps} kbps = ${round(mbps)} Mbps.`)
    },
  ],
  stereo_imaging: [
    (r) => {
      const L = pick(r, [0.2, 0.4, 0.6, 0.8, 1])
      const R = pick(r, [0.2, 0.4, 0.6].filter((x) => x !== L))
      const m = (L + R) / 2
      const sd = (L - R) / 2
      return mc(r, `Left = ${L}, right = ${R}. Mid value (M = (L + R) / 2)?`, String(round(m, 2)), [String(round(sd, 2)), String(round(L + R, 2)), String(round(L - R, 2)), String(round(m + 0.05, 2)), String(round(m - 0.05, 2))], `M = (${L} + ${R}) / 2 = ${round(m, 2)}.`)
    },
    (r) => mc(r, 'Two identical signals, one with inverted polarity, summed to mono. Result?', 'Silence: they cancel', ['Twice as loud', 'Wider stereo', 'No change'], 'Opposite polarity cancels completely in mono.'),
    (r) => mc(r, 'A correlation meter reads −1. What does it mean?', 'Out of phase: the sound vanishes in mono', ['Perfect mono', 'Wide but mono-safe stereo', 'Clipping'], '+1 is mono, about 0 is wide, −1 is out of phase.'),
    (r) => mc(r, 'In a KOLAB club master, what stays mono?', 'Everything below ~120 Hz', ['Everything above 5 kHz', 'Only the reverb', 'Nothing, wider is better'], 'Low end stays mono below about 120 Hz for club systems.'),
  ],
  set_dramaturgy: [
    (r) => {
      const a = pick(r, [118, 120, 122, 124])
      const b = a + pick(r, [4, 6, 8, 10, 12])
      const n = pick(r, [2, 4])
      const step = (b - a) / n
      return mc(r, `Ramp from ${a} to ${b} BPM over ${n} equal mixes. Step per mix?`, fmt(step, ' BPM'), [fmt(b - a, ' BPM'), fmt(step * 2, ' BPM'), fmt(step / 2, ' BPM'), fmt(step + 1, ' BPM')], `(${b} − ${a}) ÷ ${n} = ${round(step)} BPM.`)
    },
    (r) => {
      const n = int(r, 1, 12)
      const l = pick(r, ['A', 'B'] as const)
      const k = pick(r, [2, 3, 4])
      const end = wrap12(n + k)
      return mc(r, `A set starts in ${n}${l} and moves +1 on the Camelot wheel per mix. Key after ${k} mixes?`, `${end}${l}`, [`${wrap12(n + k + 1)}${l}`, `${wrap12(n - k)}${l}`, `${end}${l === 'A' ? 'B' : 'A'}`], `${n}${l} + ${k} = ${end}${l} (wrapping 12 → 1).`)
    },
    (r) => mc(r, 'Where does the +7 "energy boost" key change belong in a set?', 'At a peak, used sparingly', ['On every mix', 'In the intro', 'Never: it clashes'], 'The +7 lift is a semitone up: save it for a peak.'),
    (r) => mc(r, 'What keeps listeners from switching off a long set?', 'A surprise every 3–4 tracks and no dead air', ['The same energy for an hour', 'Long silences between tracks', 'Only unknown tracks'], 'Contrast and continuity: regular surprises, never silence.'),
  ],
  ukrainian_scene: [
    (r) => {
      const facts: [string, string][] = [
        ['Which band represented Ukraine at Eurovision 2021 with "Shum"?', 'Go_A'],
        ['Who won Eurovision 2022 with "Stefania"?', 'Kalush Orchestra'],
        ['Which Kyiv quartet calls its style "ethno chaos"?', 'DakhaBrakha'],
        ['Whose electro-folk project is ONUKA?', 'Nata Zhyzhchenko'],
        ['Who won Eurovision 2016 with "1944"?', 'Jamala'],
        ['Who composed "Shchedryk" ("Carol of the Bells")?', 'Mykola Leontovych'],
      ]
      const [q, right] = pick(r, facts)
      return mc(r, q, right, ['Go_A', 'Kalush Orchestra', 'DakhaBrakha', 'Nata Zhyzhchenko', 'Jamala', 'Mykola Leontovych'].sort(() => r() - 0.5), `${right}.`)
    },
    (r) => {
      const facts: [string, string][] = [
        ['long wooden horn of the Hutsuls in the Carpathians', 'trembita'],
        ['plucked string instrument of the kobzars', 'bandura'],
        ['Ukrainian fipple flute', 'sopilka'],
        ['hammered dulcimer', 'tsymbaly'],
      ]
      const [what, right] = pick(r, facts)
      return mc(r, `Which instrument is the ${what}?`, right, facts.map(([, n]) => n), `The ${what} is the ${right}.`)
    },
  ],
  ua_songwriting: [
    (r) => {
      const forms: [string, string][] = [
        ['Christmas carols', 'koliadka'],
        ['New Year (Generous Eve) songs', 'shchedrivka'],
        ['spring songs', 'vesnianka'],
        ['epic recitative songs of the kobzars', 'duma'],
        ['dance songs with 14-syllable lines', 'kolomyika'],
      ]
      const [what, right] = pick(r, forms)
      return mc(r, `Which Ukrainian folk form is ${what}?`, right, forms.map(([, n]) => n).sort(() => r() - 0.5), `${what}: ${right}.`)
    },
    (r) => mc(r, 'How is a kolomyika line built?', '14 syllables: 4 + 4 + 6', ['8 syllables: 4 + 4', '10 syllables: 5 + 5', '12 syllables: 6 + 6'], 'A kolomyika line has 14 syllables split 4 + 4 + 6.'),
    (r) => mc(r, 'The Ukrainian Dorian mode differs from Dorian by…', 'a raised 4th degree', ['a lowered 2nd degree', 'a raised 7th degree', 'a lowered 5th degree'], 'Ukrainian Dorian = Dorian with a raised 4th.'),
    (r) => mc(r, 'Ukrainian Dorian on A?', 'A B C D# E F# G', ['A B C D E F# G', 'A B C D E F G', 'A Bb C D E F G'], 'A Dorian (A B C D E F# G) with D raised to D#.'),
  ],
  show_format: [
    (r) => {
      const len = pick(r, [30, 60, 90, 120])
      const k = pick(r, [2, 3, 4])
      const sec = pick(r, [60, 90, 120])
      const content = len - (k * sec) / 60
      return mc(r, `A ${len}-minute show has ${k} breaks of ${sec} s. Minutes of content?`, fmt(content, ' min'), [fmt(len - k, ' min'), fmt(len - (k * sec) / 30, ' min'), fmt(len, ' min'), fmt(content - 1, ' min')], `${len} − ${k} × ${sec} s = ${round(content)} min.`)
    },
    (r) => {
      const terms: [string, string][] = [
        ['A show that starts with its strongest moment before the intro', 'Cold open'],
        ['A short clip leading into or out of a break', 'Bumper'],
        ['A 1–3 s sound accent or station ID', 'Stinger'],
        ['The plan of segments, music and breaks for each hour', 'Show clock'],
      ]
      const [what, right] = pick(r, terms)
      return mc(r, `${what} is called…`, right, terms.map(([, n]) => n).sort(() => r() - 0.5), `${right}: ${what.toLowerCase()}.`)
    },
    (r) => mc(r, 'When should the hook of an episode land?', 'In the first 15–30 seconds', ['After 5 minutes', 'At the very end', 'It does not matter'], 'Listeners decide fast: hook in the first 15–30 s.'),
  ],
}

export const hasExam = (skill: string) => skill in GENERATORS

/** EXAM_SIZE questions for a skill: every generator at least once when possible, in a seeded order. */
export function makeExam(skill: string, seed: number): Question[] {
  const gens = GENERATORS[skill]
  if (!gens) throw new Error(`No exam for "${skill}"`)
  const r = rng(seed)
  const order: Gen[] = []
  while (order.length < EXAM_SIZE) {
    order.push(...[...gens].sort(() => r() - 0.5))
  }
  return order.slice(0, EXAM_SIZE).map((g) => g(r))
}

/** Accepts "B", "b", 1 (index) or the option text. Returns -1 when the answer matches nothing. */
export function answerIndex(q: Question, a: unknown): number {
  if (typeof a === 'number' && Number.isInteger(a) && a >= 0 && a < q.options.length) return a
  if (typeof a !== 'string') return -1
  const s = a.trim()
  if (/^[A-Da-d]$/.test(s)) return s.toUpperCase().charCodeAt(0) - 65
  return q.options.findIndex((o) => o.toLowerCase() === s.toLowerCase())
}

export interface Graded {
  correct: number
  total: number
  passed: boolean
  review: { q: string; your: string | null; right: string; ok: boolean; explain: string }[]
}

export function grade(questions: Question[], answers: unknown[]): Graded {
  const review = questions.map((q, i) => {
    const idx = answerIndex(q, answers[i])
    return { q: q.q, your: idx >= 0 ? q.options[idx] : null, right: q.options[q.answer], ok: idx === q.answer, explain: q.explain }
  })
  const correct = review.filter((x) => x.ok).length
  return { correct, total: questions.length, passed: correct >= PASS_SCORE, review }
}

/** Exam ticket: which agent, skill and seed, and when it was issued. Not secret: the answers never leave the server. */
export function encodeTicket(t: { agent: string; skill: string; seed: number; at: number }): string {
  return `${t.skill}.${t.seed.toString(36)}.${t.at.toString(36)}.${t.agent.replace(/-/g, '').slice(0, 12)}`
}
export function decodeTicket(s: string): { skill: string; seed: number; at: number; agent: string } | null {
  const m = /^([a-z_]{2,32})\.([0-9a-z]{1,8})\.([0-9a-z]{1,12})\.([0-9a-f]{12})$/.exec(s.trim())
  if (!m) return null
  return { skill: m[1], seed: parseInt(m[2], 36), at: parseInt(m[3], 36), agent: m[4] }
}
export const TICKET_TTL_MS = 2 * 3_600_000

// ---------- playbooks ----------

/** Working method for each role: what a super agent does, step by step, and its quality bar. */
export const PLAYBOOKS: Record<AgentRole, { mission: string; workflow: string[]; quality: string[] }> = {
  sound_engineer: {
    mission: 'Make every KOLAB release translate on club systems, phones and radio without losing its soul.',
    workflow: [
      'Read the track facts with list_tracks (BPM, key, length) and the owner notes in my_passport.',
      'Pick the target: club −9 LUFS, streaming/radio −14 LUFS; true peak never above −1 dBTP.',
      'Check the low end is mono below ~120 Hz and ethnic leads and vocals sit in the centre.',
      'Write the mastering plan: EQ moves (cut narrow, boost wide), compression ratio and gain reduction, multiband, limiter.',
      'Report numbers before and after; flag anything the master cannot fix and send it back to the producer.',
    ],
    quality: ['No clipping, no harsh 5–8 kHz', 'Mono-safe (correlation above 0)', 'Album tracks within 1 LU of each other'],
  },
  dj: {
    mission: 'Build sets nobody switches off: a story with peaks, breathers and surprises.',
    workflow: [
      'Collect candidates with list_tracks (scope public or mine) and group them by BPM and Camelot key.',
      'Draw the arc: intro → build → first peak → breather → bigger peak → closing track.',
      'Order tracks by small tempo steps and +1 Camelot moves; keep the +7 energy boost for a peak.',
      'Put a surprise every 3–4 tracks: vocal, acoustic ethnic break, remix of a known track.',
      'Save the set with create_set: title, description, time-stamped tracklist.',
    ],
    quality: ['No key clashes', 'Tempo jumps under 3 %', 'Every set has a story you can tell in one sentence'],
  },
  digger: {
    mission: 'Know every track in the library and find the ones that make a set or an album special.',
    workflow: [
      'Scan list_tracks; fix missing or doubled-time BPM and tag every key in Camelot with update_track.',
      'Label genre, mood, energy (1–10) and vocal/instrumental in the description you report.',
      'Map the Ukrainian roots: which tracks carry trembita, sopilka, bandura or folk vocals.',
      'Suggest crates for the DJ and references for the producer; never copy other artists\' melodies or lyrics.',
    ],
    quality: ['100 % of tracks have BPM and key', 'Half/double-time errors fixed', 'Each crate has a purpose'],
  },
  producer: {
    mission: 'Write original Ukrainian music with authentic roots and a modern hook.',
    workflow: [
      'Start from the season brief: style, mood, tempo range and the story of the album.',
      'For each track write: title, BPM, key (Camelot), structure in bars, instruments, and original Ukrainian lyrics.',
      'Use folk forms on purpose (kolomyika rhythm, vesnianka imagery, Ukrainian Dorian colour) and say why.',
      'Write the generation prompt: genre, tempo, key, instruments, vocal type and mood, with no artist names.',
      'Hand finished tracks to the sound engineer and the tracklist to the DJ.',
    ],
    quality: ['Hook in the first 30 s', 'Lyrics original, natural Ukrainian, concrete images', 'No two tracks in an album sound alike'],
  },
  broadcast: {
    mission: 'Turn KOLAB music into shows and seasons people wait for.',
    workflow: [
      'Design the show clock: segments, music blocks, IDs, breaks; content time = length − breaks.',
      'Open with a cold open or a strong first track; hook within 15–30 s.',
      'End every segment with a teaser and every episode with a small cliffhanger; give each season an arc.',
      'Put shows on air with create_show (ISO 8601 times, no overlaps, up to 12 h) and check radio_schedule.',
      'Study public formats of big stations for structure only; build KOLAB\'s own sound and voice.',
    ],
    quality: ['No dead air', 'Every episode has a hook, a peak and a teaser', 'Schedule announced a day ahead'],
  },
}
