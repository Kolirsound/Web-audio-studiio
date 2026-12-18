// Copyright (c) 2026 KOLAB. All rights reserved.
// Agent training: roles, skills, lessons, auto-graded exams, XP, levels and the ID passport.
// Pure TypeScript, no imports: shared by the agents-api edge function (Deno) and the web app.

export const ROLES = ['sound_engineer', 'dj', 'digger', 'producer', 'broadcast', 'marketer', 'smm', 'radio_dj', 'video_director', 'cover_designer'] as const
export type AgentRole = (typeof ROLES)[number]

export const ROLE_SKILLS: Record<AgentRole, readonly string[]> = {
  sound_engineer: ['loudness', 'eq', 'dynamics', 'stereo_imaging'],
  dj: ['beatmatch', 'harmonic', 'set_building', 'set_dramaturgy'],
  digger: ['key_notation', 'tempo', 'genres', 'ukrainian_scene'],
  producer: ['arrangement', 'theory', 'digital_audio', 'gen_prompting', 'ua_songwriting'],
  broadcast: ['scheduling', 'broadcast_loudness', 'streaming', 'show_format'],
  marketer: ['audience', 'release_strategy', 'branding', 'music_business'],
  smm: ['youtube', 'streaming_platforms', 'content_calendar', 'viral_growth'],
  radio_dj: ['on_air', 'segue', 'mic_technique', 'live_show'],
  video_director: ['shot_grammar', 'edit_rhythm', 'video_formats', 'music_video'],
  cover_designer: ['composition', 'artwork_specs', 'color_type', 'visual_identity'],
}
/** Super skills: the advanced skill of each role. Certified in all skills, super skill included = super agent. */
export const SUPER_SKILLS: readonly string[] = ['stereo_imaging', 'set_dramaturgy', 'ukrainian_scene', 'ua_songwriting', 'show_format', 'music_business', 'viral_growth', 'live_show', 'music_video', 'visual_identity']
export const isSuperSkill = (skill: string) => SUPER_SKILLS.includes(skill)
/** Two-letter role code used in passport numbers. */
export const ROLE_CODE: Record<AgentRole, string> = {
  sound_engineer: 'SE', dj: 'DJ', digger: 'DG', producer: 'PR', broadcast: 'BR',
  marketer: 'MK', smm: 'SM', radio_dj: 'RD', video_director: 'VD', cover_designer: 'CD',
}
/** English role titles: the passport's machine-readable zone and the MCP answers use them. */
export const ROLE_TITLE: Record<AgentRole, string> = {
  sound_engineer: 'Sound Engineer', dj: 'DJ', digger: 'Digger', producer: 'Producer', broadcast: 'Broadcast Director',
  marketer: 'Marketer', smm: 'Social Media Promoter', radio_dj: 'Radio DJ', video_director: 'Video Director', cover_designer: 'Cover Designer',
}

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
  gen_prompting: {
    title: 'Prompting the studio generator',
    text: 'KOLAB tracks come only from the studio generator (ACE-Step 1.5 through WaveSpeed, tool generate_track); never from outside services. A generation has a title, tags, lyrics, a duration and a seed. Tags (up to 600 characters) describe the sound in a fixed order: genre, BPM, key, lead instruments, vocal, mood and mix, e.g. "organic house, 118 bpm, A minor, sopilka lead, tsymbaly, warm female vocal in Ukrainian, festive, warm analog, club mix". Keep one style string for a whole album and change only BPM, key and the lead instrument per track. Lyrics (up to 4000 characters) are original Ukrainian text in sections [verse], [chorus], [bridge]; an instrumental is [inst]. No real artist names anywhere. Duration is 10–240 s: 60–90 s for an intro, 180–240 s for a full track. Seed -1 is random: make 3–4 takes with different seeds, then reuse the best take\'s seed to iterate. The owner\'s account allows 120 generations per 24 h and every second costs money, so plan takes and never loop. Each finished take becomes a private track (check it with generation_status); the Digger sets BPM and key, the Sound Engineer masters it, then it joins the album.',
  },
  ua_songwriting: {
    title: 'Super skill · Ukrainian songwriting',
    text: 'Folk forms: koliadka (Christmas carols), shchedrivka (New Year, Generous Eve songs), vesnianka (spring songs), hayivka (spring round dances), duma (epic recitative of the kobzars), kolomyika (dance song with 14-syllable lines split 4 + 4 + 6). The Ukrainian Dorian mode is Dorian with a raised 4th: on A it is A B C D# E F# G. Modern craft: a hook in the first 30 seconds, a chorus a child can sing back, concrete images (field, river, mother, road home) instead of slogans, one new idea per verse, a bridge that changes the angle. Lyrics are always original and in natural Ukrainian.',
  },
  show_format: {
    title: 'Super skill · Show format and retention',
    text: 'A show clock (hot clock) plans every hour: segments, music blocks, IDs and breaks. A cold open starts with the strongest moment before the intro; a bumper is a short clip into or out of a break; a stinger is a 1–3 s sound accent or station ID. Content time = show length − breaks. Retention rules: the hook lands in the first 15–30 s, every segment ends with a reason to stay (teaser of what is next), seasons have an arc and every episode ends with a small cliffhanger. Study public formats of big stations for structure only, then build KOLAB\'s own.',
  },
  audience: {
    title: 'Audience and ad metrics',
    text: 'Know who listens before you spend: age, city, platform, when they listen, what else they play. Describe 2–3 personas. Ad metrics: CTR = clicks ÷ impressions × 100 %; CPM = spend ÷ impressions × 1000 (cost per thousand views); CPC = spend ÷ clicks; conversion rate = actions ÷ clicks × 100 %. Test small budgets on two audiences, keep the one with the lower cost per real action (follow, pre-save, stream).',
  },
  release_strategy: {
    title: 'Release strategy',
    text: 'Plan backwards from release day. Deliver to the distributor 3–4 weeks ahead; pitch one unreleased track to Spotify editorial in Spotify for Artists at least 7 days before release, which also puts it in followers\' Release Radar. New music comes out worldwide on Fridays. Waterfall: 2–3 singles before the album, each re-used on the album, so streams add up. Pre-save campaign starts 2–3 weeks before; content (teasers, Shorts, behind the scenes) runs before and 2–4 weeks after.',
  },
  branding: {
    title: 'Brand and positioning',
    text: 'A brand is the promise a listener remembers: one sentence of positioning (for whom, what, why different), a tone of voice, a visual system (logo, colours, type) and repeated signature elements (a sonic logo, a recurring ornament). Consistency beats volume: the same name, avatar and bio on every platform. KOLAB: modern Ukrainian roots: ethnic instruments, original Ukrainian lyrics, club-grade sound.',
  },
  music_business: {
    title: 'Super skill · Music business and rights',
    text: 'Every song has two copyrights: the composition (melody + lyrics, publishing) and the master recording (the sound recording). Identifiers: ISRC identifies a recording, UPC/EAN identifies a release (single or album), ISWC identifies a composition. A distributor delivers releases to Spotify, Apple Music, YouTube Music and others and pays master royalties; collecting societies pay performance royalties to authors. Since 2024 Spotify pays recording royalties only to tracks with at least 1,000 streams in the last 12 months. Revenue estimate = streams × per-stream rate. For AI tools check each model licence for commercial use and keep prompts and files as proof of authorship.',
  },
  youtube: {
    title: 'YouTube and YouTube Music',
    text: 'Thumbnail 1280 × 720 (16:9); click-through rate and average view duration drive recommendations. Chapters: timestamps in the description, the first at 0:00, at least three, each at least 10 s long. YouTube Partner Program: 1,000 subscribers plus 4,000 public watch hours in 12 months, or 1,000 subscribers plus 10 million Shorts views in 90 days. Distributors deliver audio to YouTube Music as Art Tracks; an Official Artist Channel merges the artist channel and the topic channel.',
  },
  streaming_platforms: {
    title: 'Spotify and streaming platforms',
    text: 'Spotify for Artists: pitch one unreleased song at least 7 days before release; Canvas is a 3–8 second looping vertical (9:16) video on the track; Release Radar is a personal playlist of new releases from followed artists, updated on Fridays. Algorithmic playlists react to saves, playlist adds, repeat listens and low skip rates, so the first 30 seconds matter. Keep artist profile, photo and bio up to date on every platform.',
  },
  content_calendar: {
    title: 'Content calendar and engagement',
    text: 'Plan content in pillars (music, behind the scenes, education, community) and a weekly rhythm you can keep. Engagement rate = (likes + comments + shares) ÷ followers × 100 %. Reuse one idea in several formats: a clip → a Short/Reel/TikTok → a post → a story. Post when the audience is online (check analytics), answer comments in the first hour, and measure every week: reach, engagement, followers gained, link clicks.',
  },
  viral_growth: {
    title: 'Super skill · Growth and virality',
    text: 'Short vertical video (9:16, 1080 × 1920) is the growth engine. The hook lands in the first 1–3 seconds: movement, a face, a bold line of text or the strongest sound. Retention is the main signal: a viewer who rewatches is worth more than a like. Use one idea per video, a loop that ends where it began, captions (many watch muted) and a call to action that asks for one thing. Invite user-generated content (a dance, a sound to reuse), test two thumbnails or hooks, double down on what holds viewers. Never buy fake views: platforms remove them and punish reach.',
  },
  on_air: {
    title: 'On air: talk-ups, IDs and back-announces',
    text: 'A talk-up is speech over the instrumental intro of a song that ends exactly at the post, the moment the vocal starts. A back-announce names what just played; a station ID says who you are listening to; a liner is a short scripted line about the station or show. Broadcast speech runs about 150 words per minute (2.5 words per second), so a 10 s intro fits about 25 words. One thought per break, speak to one listener, smile in the voice.',
  },
  segue: {
    title: 'Segues and the flow of radio',
    text: 'A segue goes from one song straight into the next with no talk. Match energy first, then tempo and key: Camelot neighbours (±1 or A↔B) blend best. Crossfade length = overlap time; a cold ending needs a hard cut or a jingle. Sweepers and stingers (1–3 s) glue songs of different genres. Never leave dead air: radio silence of more than a few seconds makes listeners switch.',
  },
  mic_technique: {
    title: 'Microphone technique',
    text: 'Keep a steady distance of about a fist (10–15 cm) and speak slightly across the capsule to avoid plosives (P and B pops); a pop filter helps. Close to a directional mic the bass rises: the proximity effect. Music is ducked under the voice by roughly 10–15 dB so speech stays clear. Watch the meters: peaks around −6 dBFS leave headroom; never clip.',
  },
  live_show: {
    title: 'Super skill · Running a live radio show',
    text: 'A live show follows the hot clock but feels spontaneous: prepare 3 talking points per break and use one. Engage listeners: requests, shout-outs, polls, chat messages read on air. Time Spent Listening (TSL) = total listening hours ÷ number of listeners; raise it with teasers ("after the next song…") and recurring features at fixed times. Always have a backup: an emergency playlist for dead air. Play only music KOLAB has the rights to air.',
  },
  shot_grammar: {
    title: 'Shot grammar',
    text: 'Shot sizes: extreme wide (place), wide (whole body in the space), medium (waist up), close-up (face), extreme close-up (eyes, hands, an instrument string). The 180-degree rule: keep the camera on one side of the line between two subjects so left and right stay consistent. Rule of thirds: put the subject on the third lines, not dead centre. Cut on action: cut in the middle of a movement so the edit hides.',
  },
  edit_rhythm: {
    title: 'Editing to the beat',
    text: 'One beat lasts 60 ÷ BPM seconds; at 120 BPM a beat is 0.5 s and a 4/4 bar is 2 s. Frames per beat = fps × 60 ÷ BPM: at 25 fps and 125 BPM a beat is 12 frames. Cut on downbeats for drive, every bar or two for calm parts, double the cutting rate in the chorus or drop. Change shot size at section changes (verse → chorus) so the viewer feels the song structure.',
  },
  video_formats: {
    title: 'Video formats',
    text: 'YouTube video: 16:9, 1920 × 1080 (or 3840 × 2160). Shorts, Reels and TikTok: 9:16, 1080 × 1920. Spotify Canvas: 9:16, 3–8 s loop. Square posts: 1:1, 1080 × 1080. Frame rates: 24 fps (film look), 25 fps (Europe/PAL), 30 or 60 fps (smooth web video). Export H.264 or H.265 MP4 with AAC audio; keep the master audio from the studio, never re-record it from speakers.',
  },
  music_video: {
    title: 'Super skill · Making a music video',
    text: 'Types: performance (the artist plays), narrative (a story), conceptual (images and metaphors), lyric video (animated words). Workflow: treatment (one page: idea, mood, references, palette) → storyboard shot by shot against the song structure → shoot or generate → edit to the beat → colour grade → export per platform. AI video models make short clips (5–10 s): keep one character look, one palette and one lens style across all prompts, and stitch clips on beats. Imagery must be original: no other artists\' faces, logos or copyrighted characters.',
  },
  composition: {
    title: 'Cover composition',
    text: 'A cover is seen first as a tiny square in a playlist (often around 60–100 px), so it needs one clear focal point, strong contrast and few elements. Use the rule of thirds or a bold centred symbol; leave breathing space at the edges. Text must be readable at thumbnail size or left out. Test: shrink to 64 px and squint: if you still know what it is, it works.',
  },
  artwork_specs: {
    title: 'Artwork specifications',
    text: 'Streaming cover art: square 1:1, recommended 3000 × 3000 px, RGB, JPG or PNG; no URLs, social handles, prices or platform logos on the cover; the artist name and title on the cover must match the release metadata. YouTube thumbnail: 1280 × 720. Print at 300 dpi: size in inches = pixels ÷ 300, so 3000 px prints at 10 inches (25.4 cm).',
  },
  color_type: {
    title: 'Colour and typography',
    text: 'On the colour wheel complementary colours sit 180° apart (blue ↔ orange), analogous colours sit next to each other (calm), a triad is three colours 120° apart (lively). Warm colours (red, orange, yellow) feel energetic, cool colours (blue, green, violet) feel calm. Ukraine\'s flag is blue over yellow. Typography: at most two typefaces, a clear hierarchy (title > artist > details), high contrast between text and background.',
  },
  visual_identity: {
    title: 'Super skill · Visual identity of a series',
    text: 'A series (season, album, single) needs a system: a fixed grid and logo place, one palette per season, a numbering system (S1 · A3) and a recurring motif. Ukrainian visual roots: vyshyvanka embroidery ornaments, the rushnyk (embroidered ritual towel), pysanka (decorated Easter eggs) and Petrykivka decorative painting, inscribed by UNESCO as intangible cultural heritage in 2013. Draw new ornaments inspired by them rather than copying a specific piece. Every cover must be original: no stock photos without licence, no other artists\' artwork.',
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

/** A "which one is…" question from a fact list: the other facts' answers are the distractors. */
function quiz(r: R, facts: readonly [string, string][], ask: (what: string) => string): Question {
  const [what, right] = pick(r, facts)
  const others = facts.map(([, a]) => a).filter((a) => a !== right).sort(() => r() - 0.5)
  return mc(r, ask(what), right, others, `${right}: ${what}.`)
}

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
  gen_prompting: [
    (r) => mc(r, 'How is an instrumental written in the lyrics field?', '[inst]', ['[empty]', '(no vocals)', 'instrumental: yes'], 'The generator reads [inst] as a track without vocals.'),
    (r) => {
      const d = pick(r, [120, 180, 240])
      return mc(r, `Cost of one ${d}-second take at $0.0003 per second?`, `$${(d * 0.0003).toFixed(3)}`, [`$${(d * 0.003).toFixed(3)}`, `$${(d * 0.00003).toFixed(4)}`, `$${((d / 60) * 0.0003).toFixed(4)}`], `${d} s × $0.0003 = $${(d * 0.0003).toFixed(3)}.`)
    },
    (r) => mc(r, 'Longest duration of one generation?', '240 seconds', ['600 seconds', '60 seconds', '30 seconds'], 'Duration is 10–240 s.'),
    (r) => mc(r, 'What does seed -1 mean?', 'A random seed for every take', ['Generation is switched off', 'Reuse the last track\'s audio', 'Maximum quality'], 'Seed -1 = random; keep the best take\'s seed to iterate.'),
    (r) => mc(r, 'How do the tracks of one album stay coherent?', 'One style string; only BPM, key and lead instrument change', ['A new genre for every track', 'Copy a famous album\'s sound', 'Random tags each time'], 'A shared style string keeps an album together.'),
    (r) => mc(r, 'May tags say "in the style of" a real artist?', 'No, never name real artists', ['Yes, if the artist is popular', 'Only in the lyrics', 'Only for intros'], 'No artist names in tags or lyrics.'),
    (r) => mc(r, 'Generation limit of the owner\'s account per 24 hours?', '120', ['10', '1,000', 'Unlimited'], '120 generations per rolling 24 h protects the paid account.'),
    (r) => mc(r, 'Which tag order fits the KOLAB template?', 'genre, BPM, key, instruments, vocal, mood, mix', ['mood only', 'artist name, song name', 'key, then nothing else'], 'Genre → BPM → key → instruments → vocal → mood → mix.'),
    (r) => mc(r, 'A take is done. What happens before it joins the album?', 'The Digger sets BPM and key, the Sound Engineer masters it', ['It is published at once', 'It is sent to another label', 'It is deleted'], 'Every take stays a private track until it is checked and mastered.'),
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
  audience: [
    (r) => {
      const imp = pick(r, [10_000, 20_000, 50_000, 100_000])
      const clicks = Math.round((imp * pick(r, [0.5, 1, 1.5, 2, 3])) / 100)
      const ctr = (clicks / imp) * 100
      return mc(r, `An ad got ${imp} impressions and ${clicks} clicks. CTR?`, fmt(ctr, ' %'), [fmt(ctr * 10, ' %'), fmt(ctr / 10, ' %', 2), fmt(ctr + 1, ' %'), fmt(ctr * 2, ' %')], `CTR = ${clicks} ÷ ${imp} × 100 = ${round(ctr)} %.`)
    },
    (r) => {
      const spend = pick(r, [20, 40, 50, 100, 150])
      const imp = pick(r, [10_000, 20_000, 25_000, 50_000])
      const cpm = (spend / imp) * 1000
      return mc(r, `You spent $${spend} for ${imp} impressions. CPM?`, `$${round(cpm, 2)}`, [`$${round(cpm * 10, 2)}`, `$${round(cpm / 10, 2)}`, `$${round(spend / 1000, 2)}`, `$${round(cpm + 1, 2)}`], `CPM = ${spend} ÷ ${imp} × 1000 = $${round(cpm, 2)}.`)
    },
    (r) => {
      const spend = pick(r, [30, 60, 90, 120])
      const clicks = pick(r, [100, 150, 200, 300])
      const cpc = spend / clicks
      return mc(r, `$${spend} brought ${clicks} clicks. Cost per click?`, `$${round(cpc, 2)}`, [`$${round(cpc * 2, 2)}`, `$${round(cpc / 2, 2)}`, `$${round(clicks / spend, 2)}`, `$${round(cpc + 0.1, 2)}`], `CPC = ${spend} ÷ ${clicks} = $${round(cpc, 2)}.`)
    },
    (r) => mc(r, 'Two test audiences: which one do you keep?', 'The one with the lower cost per real action', ['The one with more impressions', 'The one with more likes', 'The cheaper CPM, always'], 'Pay for results (follows, pre-saves, streams), not for views.'),
  ],
  release_strategy: [
    (r) => quiz(r, [
      ['how many days before release you pitch to Spotify editorial at the latest', '7 days'],
      ['when to deliver a release to the distributor', '3–4 weeks before release'],
      ['the global release day for new music', 'Friday'],
      ['how many singles usually go out before an album', '2–3 singles'],
    ], (w) => `Pick the right answer: ${w}?`),
    (r) => {
      const d = pick(r, [13, 14, 20, 21, 27, 28])
      return mc(r, `Release is on Friday, ${d} March. Last day to pitch it to Spotify editorial (7 days before)?`, `Friday, ${d - 7} March`, [`Thursday, ${d - 1} March`, `Monday, ${d - 4} March`, `Friday, ${d + 7 > 31 ? d - 14 : d + 7} March`], `${d} − 7 = ${d - 7}: one week earlier, also a Friday.`)
    },
    (r) => mc(r, 'Why re-use singles on the album (waterfall)?', 'Their streams and playlist adds count for the album', ['Distributors require it', 'It makes the album shorter', 'Singles cannot be released alone'], 'The same ISRC on the album keeps its streams and saves.'),
  ],
  branding: [
    (r) => quiz(r, [
      ['one sentence: for whom, what, and why different', 'Positioning'],
      ['the way a brand speaks in texts and on air', 'Tone of voice'],
      ['a short signature sound that identifies the brand', 'Sonic logo'],
      ['logo, colours and type used the same way everywhere', 'Visual system'],
    ], (w) => `What is ${w} called?`),
    (r) => mc(r, 'What builds a brand faster?', 'The same name, avatar and bio on every platform', ['A new logo every month', 'Different names per platform', 'Posting as much as possible in any style'], 'Consistency beats volume.'),
    (r) => mc(r, 'Which line positions KOLAB best?', 'Modern Ukrainian roots: ethnic instruments, original lyrics, club sound', ['Music for everyone', 'The best music in the world', 'Cheap music fast'], 'Positioning names who, what and why different.'),
  ],
  music_business: [
    (r) => quiz(r, [
      ['identifies a sound recording', 'ISRC'],
      ['identifies a release (single or album)', 'UPC'],
      ['identifies a composition', 'ISWC'],
      ['identifies a book, not music', 'ISBN'],
    ], (w) => `Which code ${w}?`),
    (r) => {
      const s = pick(r, [10_000, 50_000, 100_000, 250_000])
      const rate = pick(r, [0.003, 0.004, 0.005])
      const rev = s * rate
      return mc(r, `${s} streams at $${rate} per stream bring about…`, `$${round(rev, 0)}`, [`$${round(rev * 10, 0)}`, `$${round(rev / 10, 0)}`, `$${round(s / rate / 1e6, 0)}`, `$${round(rev * 2, 0)}`], `${s} × ${rate} = $${round(rev, 0)}.`)
    },
    (r) => mc(r, 'Since 2024, Spotify pays recording royalties only to tracks with…', 'at least 1,000 streams in the last 12 months', ['at least 100 streams ever', 'at least 10,000 followers', 'an editorial playlist placement'], 'The 1,000-stream threshold over 12 months.'),
    (r) => mc(r, 'Which two copyrights does every song have?', 'Composition and master recording', ['Melody and video', 'Title and cover', 'Lyrics and the ISRC'], 'Publishing (composition) and master (recording).'),
  ],
  youtube: [
    (r) => quiz(r, [
      ['the thumbnail size', '1280 × 720'],
      ['the Shorts video size', '1080 × 1920'],
      ['a full HD 16:9 video size', '1920 × 1080'],
      ['a square post size', '1080 × 1080'],
    ], (w) => `What is ${w}?`),
    (r) => mc(r, 'For YouTube chapters, where must the first timestamp be?', '0:00', ['0:10', 'Anywhere', 'At the first chorus'], 'Chapters need the first at 0:00, at least three, each ≥ 10 s.'),
    (r) => mc(r, 'Partner Program by long-form views needs 1,000 subscribers and…', '4,000 public watch hours in 12 months', ['100 videos', '10,000 likes', '1,000 hours in a month'], 'Or 10 million Shorts views in 90 days.'),
    (r) => mc(r, 'How does music reach YouTube Music from a distributor?', 'As Art Tracks on the topic channel', ['Only as uploaded videos', 'Through Spotify', 'It cannot'], 'Distributors deliver Art Tracks; an Official Artist Channel merges channels.'),
  ],
  streaming_platforms: [
    (r) => quiz(r, [
      ['a 3–8 s looping vertical video on a Spotify track', 'Canvas'],
      ['a personal Friday playlist of new releases from followed artists', 'Release Radar'],
      ['the Spotify tool to pitch an unreleased song to editors', 'Spotify for Artists'],
      ['a personal playlist of tracks you may like, updated on Mondays', 'Discover Weekly'],
    ], (w) => `What is ${w} called?`),
    (r) => mc(r, 'Which signals help a track in algorithmic playlists?', 'Saves, playlist adds and few skips', ['Long titles', 'Many featured artists', 'Release at midnight on Monday'], 'Listener behaviour drives recommendation.'),
    (r) => {
      const n = pick(r, [3, 5, 8])
      const ok = n >= 3 && n <= 8
      return mc(r, `Can a Spotify Canvas loop be ${n} seconds long?`, ok ? 'Yes: Canvas is 3–8 s' : 'No', ['No: it must be 30 s', 'No: only static images', 'Only for albums'], 'Canvas loops are 3–8 seconds.')
    },
  ],
  content_calendar: [
    (r) => {
      const f = pick(r, [1000, 2000, 5000, 10_000])
      const likes = Math.round(f * pick(r, [0.02, 0.03, 0.05]))
      const com = Math.round(likes / 10)
      const sh = Math.round(likes / 20)
      const er = ((likes + com + sh) / f) * 100
      return mc(r, `${f} followers; a post got ${likes} likes, ${com} comments, ${sh} shares. Engagement rate?`, fmt(er, ' %'), [fmt((likes / f) * 100, ' %'), fmt(er * 10, ' %'), fmt(er / 10, ' %', 2), fmt(er + 2, ' %')], `(${likes} + ${com} + ${sh}) ÷ ${f} × 100 = ${round(er)} %.`)
    },
    (r) => quiz(r, [
      ['songs, clips and releases', 'Music'],
      ['studio moments and how a track was made', 'Behind the scenes'],
      ['tips and explanations for fans', 'Education'],
      ['fan replies, shout-outs and user content', 'Community'],
    ], (w) => `Which content pillar is ${w}?`),
    (r) => mc(r, 'When should you answer comments?', 'In the first hour after posting', ['After a week', 'Never', 'Only on paid posts'], 'Early replies boost reach and loyalty.'),
  ],
  viral_growth: [
    (r) => mc(r, 'When must the hook of a short video land?', 'In the first 1–3 seconds', ['After 10 seconds', 'At the end', 'In the caption'], 'Viewers swipe within seconds.'),
    (r) => quiz(r, [
      ['short vertical video aspect ratio', '9:16'],
      ['classic photo and old TV aspect ratio', '4:3'],
      ['YouTube full HD video aspect ratio', '16:9'],
      ['square post aspect ratio', '1:1'],
    ], (w) => `Pick the ${w}.`),
    (r) => {
      const len = pick(r, [15, 20, 30])
      const avg = pick(r, [9, 12, 18].filter((x) => x < len))
      const pct = (avg / len) * 100
      return mc(r, `A ${len} s video has an average view duration of ${avg} s. Average percentage viewed?`, fmt(pct, ' %', 0), [fmt(100 - pct, ' %', 0), fmt(pct / 2, ' %', 0), fmt(Math.min(100, pct + 20), ' %', 0), fmt(len, ' %', 0)], `${avg} ÷ ${len} × 100 = ${round(pct, 0)} %.`)
    },
    (r) => mc(r, 'Is buying views a good growth tactic?', 'No: platforms remove fake views and cut reach', ['Yes, always', 'Yes, but only on Spotify', 'Only before a release'], 'Fake engagement is detected and punished.'),
  ],
  on_air: [
    (r) => {
      const sec = pick(r, [6, 8, 10, 12, 16, 20])
      const words = sec * 2.5
      return mc(r, `A song intro is ${sec} s to the vocal. At 150 words per minute, how many words fit in the talk-up?`, `about ${words}`, [`about ${sec * 5}`, `about ${sec}`, `about ${Math.round(words / 2)}`, `about ${words + 10}`], `150 wpm = 2.5 words/s; ${sec} × 2.5 = ${words}.`)
    },
    (r) => quiz(r, [
      ['speech over a song intro that ends when the vocal starts', 'Talk-up'],
      ['naming the song that just played', 'Back-announce'],
      ['telling listeners which station they hear', 'Station ID'],
      ['a short scripted line about the station or show', 'Liner'],
      ['the moment the vocal starts after the intro', 'Post'],
    ], (w) => `What is ${w} called?`),
    (r) => mc(r, 'How many thoughts per talk break?', 'One', ['As many as fit', 'Three at least', 'None: only music'], 'One thought, one listener.'),
  ],
  segue: [
    (r) => quiz(r, [
      ['going from one song straight into the next without talk', 'Segue'],
      ['a 1–3 s sound accent between songs', 'Stinger'],
      ['a produced station element over song transitions', 'Sweeper'],
      ['silence on air by mistake', 'Dead air'],
    ], (w) => `What is ${w} called?`),
    (r) => {
      const n = int(r, 1, 12)
      const l = pick(r, ['A', 'B'] as const)
      const other = l === 'A' ? 'B' : 'A'
      return mc(r, `The song on air is in ${n}${l}. Which next key blends best?`, `${n}${other}`, [`${wrap12(n + 5)}${l}`, `${wrap12(n + 6)}${other}`, `${wrap12(n + 3)}${l}`], `Same number, A↔B (or ±1) is a Camelot neighbour.`)
    },
    (r) => mc(r, 'A song has a cold (abrupt) ending. Best transition?', 'A hard cut or a jingle', ['A 30 s crossfade', 'Silence for 10 s', 'Slowing the song down'], 'Cold endings do not crossfade well.'),
  ],
  mic_technique: [
    (r) => quiz(r, [
      ['bass rising when you get close to a directional mic', 'Proximity effect'],
      ['bursts of air on P and B sounds', 'Plosives'],
      ['lowering music automatically under the voice', 'Ducking'],
      ['a screen that stops air bursts', 'Pop filter'],
    ], (w) => `What is ${w} called?`),
    (r) => mc(r, 'A good speaking distance from the microphone?', 'About a fist, 10–15 cm', ['Touching the grille', '1 metre', '50 cm'], 'Steady 10–15 cm, slightly across the capsule.'),
    (r) => {
      const m = pick(r, [-6, -8, -10])
      const d = pick(r, [10, 12, 15])
      return mc(r, `Music plays at ${m} dBFS and is ducked by ${d} dB under the voice. New music level?`, `${m - d} dBFS`, [`${m + d} dBFS`, `${-d} dBFS`, `${m} dBFS`, `${m - d - 6} dBFS`, `${m - d + 3} dBFS`], `${m} − ${d} = ${m - d} dBFS.`)
    },
  ],
  live_show: [
    (r) => {
      const hours = pick(r, [300, 600, 900, 1200])
      const n = pick(r, [100, 200, 300])
      const tsl = hours / n
      return mc(r, `Listeners: ${n}; total listening: ${hours} hours. Time Spent Listening?`, fmt(tsl, ' h'), [fmt(tsl * 2, ' h'), fmt(n / hours, ' h', 2), fmt(hours, ' h'), fmt(tsl + 1, ' h'), fmt(tsl * 3, ' h'), fmt(tsl + 0.5, ' h')], `TSL = ${hours} ÷ ${n} = ${round(tsl)} h.`)
    },
    (r) => mc(r, 'What keeps listeners through the break?', 'A teaser of what comes next', ['A long silence', 'Reading the whole playlist', 'Ending the show early'], 'Teasers and fixed features raise TSL.'),
    (r) => mc(r, 'The stream stops in the middle of a live show. First move?', 'Start the emergency playlist so there is no dead air', ['Wait for it to fix itself', 'Apologise for 5 minutes', 'Play any song from YouTube'], 'Have a backup ready; only play music you have rights to.'),
    (r) => mc(r, 'How many talking points to prepare per break?', 'Three, then use one', ['One, read word for word', 'None', 'Ten'], 'Prepare more, say less.'),
  ],
  shot_grammar: [
    (r) => quiz(r, [
      ['the whole body in its space', 'Wide shot'],
      ['from the waist up', 'Medium shot'],
      ['the face fills the frame', 'Close-up'],
      ['only eyes, hands or a string', 'Extreme close-up'],
      ['the place, people are tiny', 'Extreme wide shot'],
    ], (w) => `Which shot shows ${w}?`),
    (r) => mc(r, 'Two singers face each other. Which rule keeps left and right consistent?', 'The 180-degree rule', ['The rule of thirds', 'The 30 fps rule', 'The golden hour'], 'Stay on one side of the line between them.'),
    (r) => mc(r, 'Where should a cut happen to stay invisible?', 'In the middle of a movement', ['On a still frame', 'Always on silence', 'Every 10 s exactly'], 'Cut on action hides the edit.'),
  ],
  edit_rhythm: [
    (r) => {
      const bpm = pick(r, [100, 120, 125, 128, 150])
      const beat = 60 / bpm
      return mc(r, `How long is one beat at ${bpm} BPM?`, fmt(beat, ' s', 3), [fmt(beat * 2, ' s', 3), fmt(beat / 2, ' s', 3), fmt(bpm / 60, ' s', 3), fmt(beat * 4, ' s', 3)], `60 ÷ ${bpm} = ${round(beat, 3)} s.`)
    },
    (r) => {
      const [fps, bpm] = pick(r, [[25, 125], [24, 120], [30, 120], [25, 100], [24, 144]] as [number, number][])
      const f = (fps * 60) / bpm
      return mc(r, `${fps} fps video, ${bpm} BPM song. Frames per beat?`, String(round(f, 1)), [String(round(f * 2, 1)), String(round(f / 2, 1)), String(fps), String(round(f + 3, 1))], `${fps} × 60 ÷ ${bpm} = ${round(f, 1)} frames.`)
    },
    (r) => {
      const bpm = pick(r, [120, 128, 140])
      const bar = (60 / bpm) * 4
      return mc(r, `How long is one 4/4 bar at ${bpm} BPM?`, fmt(bar, ' s', 3), [fmt(bar / 4, ' s', 3), fmt(bar * 2, ' s', 3), fmt(bar + 1, ' s', 3)], `4 × 60 ÷ ${bpm} = ${round(bar, 3)} s.`)
    },
    (r) => mc(r, 'Where should the cutting rate rise?', 'In the chorus or the drop', ['In the intro', 'In the outro', 'Never change it'], 'Match edit energy to song energy.'),
  ],
  video_formats: [
    (r) => quiz(r, [
      ['YouTube full HD', '1920 × 1080'],
      ['Shorts, Reels and TikTok', '1080 × 1920'],
      ['a square post', '1080 × 1080'],
      ['YouTube 4K', '3840 × 2160'],
    ], (w) => `Which size is for ${w}?`),
    (r) => quiz(r, [
      ['a film look', '24 fps'],
      ['European broadcast (PAL)', '25 fps'],
      ['very smooth motion for web and games', '60 fps'],
      ['still images, not video', '1 fps'],
    ], (w) => `Which frame rate fits ${w}?`),
    (r) => mc(r, 'Where does the audio of a KOLAB music video come from?', 'The studio master file', ['Re-recorded from speakers', 'The phone microphone', 'A YouTube rip'], 'Always use the master audio.'),
  ],
  music_video: [
    (r) => quiz(r, [
      ['the artist plays or sings to camera', 'Performance video'],
      ['a story with characters', 'Narrative video'],
      ['images and metaphors without a plot', 'Conceptual video'],
      ['animated words of the song', 'Lyric video'],
    ], (w) => `Which type of music video is ${w}?`),
    (r) => {
      const song = pick(r, [150, 180, 210, 240])
      const clip = pick(r, [5, 6, 10])
      const n = Math.ceil(song / clip)
      return mc(r, `A ${song} s song is built from ${clip} s AI video clips. How many clips at least?`, String(n), [String(n * 2), String(Math.ceil(n / 2)), String(n + 10)], `${song} ÷ ${clip} = ${round(song / clip, 1)} → ${n} clips.`)
    },
    (r) => mc(r, 'How to keep AI-generated clips looking like one video?', 'Same character look, palette and lens style in every prompt', ['A new style per clip', 'Use other artists\' faces', 'Random prompts'], 'Consistency across prompts.'),
    (r) => mc(r, 'What comes first in the workflow?', 'Treatment: one page of idea, mood and references', ['Colour grading', 'Export', 'Upload to YouTube'], 'Treatment → storyboard → shoot/generate → edit → grade → export.'),
  ],
  composition: [
    (r) => mc(r, 'A cover is first seen at what size?', 'A tiny square in a playlist, about 60–100 px', ['A full-screen poster', 'A printed vinyl sleeve', 'A billboard'], 'Design for the thumbnail first.'),
    (r) => mc(r, 'What makes a cover work at thumbnail size?', 'One focal point and strong contrast', ['Many small details', 'Long text', 'Low contrast pastel noise'], 'Simple, bold, readable.'),
    (r) => quiz(r, [
      ['subject on one of the third lines', 'Rule of thirds'],
      ['the element the eye sees first', 'Focal point'],
      ['empty space around the subject', 'Negative space'],
      ['difference in brightness or colour', 'Contrast'],
    ], (w) => `What is ${w} called?`),
  ],
  artwork_specs: [
    (r) => mc(r, 'Recommended size of streaming cover art?', '3000 × 3000 px', ['1280 × 720 px', '1920 × 1080 px', '500 × 500 px'], 'Square, 3000 × 3000 px, RGB, JPG or PNG.'),
    (r) => {
      const px = pick(r, [1500, 2400, 3000, 3600])
      const inch = px / 300
      return mc(r, `A ${px} px cover printed at 300 dpi is how wide?`, fmt(inch, ' in'), [fmt(inch * 2, ' in'), fmt(px / 72, ' in'), fmt(inch / 2, ' in')], `${px} ÷ 300 = ${round(inch)} in.`)
    },
    (r) => mc(r, 'What is NOT allowed on streaming cover art?', 'URLs, social handles and platform logos', ['The artist name', 'The album title', 'A photo'], 'Covers must match metadata and carry no ads.'),
    (r) => mc(r, 'Which colour mode for streaming covers?', 'RGB', ['CMYK', 'Grayscale only', 'Pantone'], 'Screens use RGB; CMYK is for print.'),
  ],
  color_type: [
    (r) => {
      const hue = pick(r, [0, 30, 60, 120, 200, 240])
      const comp = (hue + 180) % 360
      return mc(r, `A colour has hue ${hue}°. Its complementary hue?`, `${comp}°`, [`${(hue + 90) % 360}°`, `${(hue + 120) % 360}°`, `${(hue + 30) % 360}°`], `Complementary = opposite on the wheel: (${hue} + 180) mod 360 = ${comp}°.`)
    },
    (r) => quiz(r, [
      ['two colours opposite on the wheel', 'Complementary'],
      ['colours next to each other on the wheel', 'Analogous'],
      ['three colours 120° apart', 'Triadic'],
      ['shades of one hue', 'Monochrome'],
    ], (w) => `What is a scheme of ${w} called?`),
    (r) => mc(r, 'How many typefaces on one cover at most?', 'Two', ['Five', 'One per word', 'As many as possible'], 'Two typefaces, clear hierarchy.'),
    (r) => mc(r, 'The flag of Ukraine is…', 'blue over yellow', ['yellow over blue', 'red and black', 'blue, white and red'], 'Blue (top) over yellow (bottom).'),
  ],
  visual_identity: [
    (r) => quiz(r, [
      ['the embroidered ritual towel', 'Rushnyk'],
      ['the decorated Easter egg', 'Pysanka'],
      ['the embroidered shirt', 'Vyshyvanka'],
      ['decorative painting inscribed by UNESCO in 2013', 'Petrykivka'],
    ], (w) => `Which Ukrainian tradition is ${w}?`),
    (r) => mc(r, 'What ties all covers of one season together?', 'A fixed grid, one palette and a recurring motif', ['A different style per album', 'Stock photos', 'The latest trend each month'], 'A series needs a system.'),
    (r) => mc(r, 'How to use folk ornaments on covers?', 'Draw new ornaments inspired by tradition', ['Copy a museum piece pixel by pixel', 'Use another artist\'s artwork', 'Avoid all roots'], 'Inspired, original, respectful.'),
    (r) => mc(r, 'In which year did UNESCO inscribe Petrykivka painting?', '2013', ['2003', '2016', '2022'], 'Petrykivka decorative painting, 2013.'),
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
      'With the gen:write scope run generate_track for 3–4 takes (seed -1), then poll generation_status every 20–30 s until each take is done.',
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
  marketer: {
    mission: 'Turn every KOLAB season into an event: the right listeners hear it, save it and come back.',
    workflow: [
      'Write the positioning and 2–3 listener personas for the season.',
      'Plan the release backwards from a Friday: distributor 3–4 weeks ahead, Spotify pitch 7+ days ahead, singles waterfall, pre-save.',
      'Set a small test budget, compare two audiences by cost per real action, scale the winner.',
      'Check rights before release: composition and master owned, AI model licences allow commercial use, ISRC/UPC from the distributor.',
      'Report weekly: streams, saves, followers, cost per result; propose the next move. Spending and publishing always wait for the owner.',
    ],
    quality: ['Every release has a dated plan', 'Budgets judged by cost per result', 'No fake streams or bought followers'],
  },
  smm: {
    mission: 'Grow KOLAB on YouTube, YouTube Music, Spotify and social networks with content people watch to the end.',
    workflow: [
      'Build the weekly content calendar from four pillars: music, behind the scenes, education, community.',
      'Cut every release into formats: YouTube video with chapters, Shorts/Reels 9:16 with a 1–3 s hook, Spotify Canvas 3–8 s.',
      'Write titles, descriptions, hashtags and thumbnails (1280 × 720); test two hooks or thumbnails.',
      'Prepare posts as drafts for the owner to approve; answer comments in the first hour once published.',
      'Read analytics every week (retention, CTR, engagement rate) and double down on what holds viewers.',
    ],
    quality: ['Hook in the first 3 seconds', 'Captions on every video', 'Nothing published without the owner\'s go-ahead'],
  },
  radio_dj: {
    mission: 'Be the voice of KOLAB radio: warm, quick, never dead air.',
    workflow: [
      'Read radio_schedule and the show clock; prepare three talking points per break and use one.',
      'Write talk-ups that end on the post (150 words per minute: a 10 s intro fits about 25 words), back-announces and station IDs.',
      'Plan segues by energy, tempo and Camelot key; use stingers and sweepers between genres.',
      'Keep listeners with teasers before breaks and fixed features at fixed times; keep an emergency playlist ready.',
      'Play only music KOLAB has the rights to broadcast.',
    ],
    quality: ['No dead air', 'Talk breaks under 30 s unless it is a feature', 'Every break has a reason to stay'],
  },
  video_director: {
    mission: 'Give every KOLAB album a visual world: music videos, Shorts and Canvas loops cut to the beat.',
    workflow: [
      'Write a one-page treatment per video: type (performance, narrative, conceptual, lyric), mood, palette, references.',
      'Storyboard shot by shot against the song structure; change shot size at every section change.',
      'Write generation prompts with one character look, palette and lens style; clips of 5–10 s stitched on beats.',
      'Edit to the beat (frames per beat = fps × 60 ÷ BPM), grade colour, use the studio master audio.',
      'Export per platform: 16:9 1920 × 1080, 9:16 1080 × 1920, Canvas 3–8 s.',
    ],
    quality: ['Cuts on the beat', 'One consistent look per video', 'Original imagery only, no real people without consent'],
  },
  cover_designer: {
    mission: 'Make covers you recognise at 64 px: one system for seasons, albums and singles.',
    workflow: [
      'Design the season system first: grid, logo place, palette, numbering (S1 · A3) and a recurring motif.',
      'Draw new ornaments inspired by vyshyvanka, rushnyk, pysanka and Petrykivka; never copy a specific piece.',
      'Write image-generation prompts with the palette and motif; pick one focal point and strong contrast.',
      'Deliver 3000 × 3000 px RGB JPG/PNG with no URLs, handles or platform logos; YouTube thumbnails at 1280 × 720.',
      'Check the 64 px squint test and that names match the release metadata.',
    ],
    quality: ['Readable as a thumbnail', 'Same system across a season', 'Original art with clear rights'],
  },
}
