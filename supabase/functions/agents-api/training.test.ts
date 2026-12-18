// Copyright (c) 2026 KOLAB. All rights reserved.
import { beforeEach, describe, expect, it } from 'vitest'
import { handle, sha256Hex, type AgentRow, type Store } from './core.ts'
import {
  agentProgress,
  ALL_SKILLS,
  answerIndex,
  decodeTicket,
  encodeTicket,
  EXAM_SIZE,
  grade,
  hasExam,
  LESSONS,
  levelOf,
  makeExam,
  mrzCheck,
  mrzLines,
  mrzName,
  passportNo,
  PLAYBOOKS,
  ROLES,
  SUPER_SKILLS,
  type TrainingEvent,
} from './training.ts'

const ev = (skill: string, kind: TrainingEvent['kind'], xp: number, score: number | null = null, created_at = '2026-12-18T10:00:00Z'): TrainingEvent => ({ agent_id: 'a', skill, kind, xp, score, total: score === null ? null : 5, note: '', created_at })

describe('curriculum', () => {
  it('has a lesson and an exam for every skill', () => {
    for (const s of ALL_SKILLS) {
      expect(LESSONS[s]?.text.length, s).toBeGreaterThan(100)
      expect(hasExam(s), s).toBe(true)
    }
    expect(ROLES).toHaveLength(10)
    for (const r of ROLES) expect(PLAYBOOKS[r].workflow.length, r).toBeGreaterThan(3)
    expect(SUPER_SKILLS.every((s) => ALL_SKILLS.includes(s))).toBe(true)
  })
  it('builds deterministic, well-formed exams for every skill and many seeds', () => {
    for (const s of ALL_SKILLS) {
      for (let seed = 1; seed < 400; seed += 7) {
        const exam = makeExam(s, seed)
        expect(exam).toHaveLength(EXAM_SIZE)
        expect(makeExam(s, seed)).toEqual(exam)
        for (const q of exam) {
          expect(q.options, `${s}/${seed}: ${q.q}`).toHaveLength(4)
          expect(new Set(q.options).size, `${s}/${seed}: ${q.q} ${q.options}`).toBe(4)
          expect(q.answer).toBeGreaterThanOrEqual(0)
          expect(q.answer).toBeLessThan(4)
          expect(q.options.join(' ')).not.toMatch(/NaN|undefined|Infinity|\(×/)
        }
      }
    }
  })
  it('asks right answers', () => {
    // Spot checks of the maths behind generated questions.
    const all = ALL_SKILLS.flatMap((s) => Array.from({ length: 30 }, (_, i) => makeExam(s, i * 13 + 1))).flat()
    const find = (re: RegExp) => all.find((q) => re.test(q.q))!
    const gain = find(/measures (-?\d+) LUFS integrated\. Gain needed to reach (-?\d+)/)
    const [, m, t] = gain.q.match(/measures (-?\d+) LUFS integrated\. Gain needed to reach (-?\d+)/)!
    expect(parseFloat(gain.options[gain.answer].replace('−', '-'))).toBe(Number(t) - Number(m))
    const boost = find(/one semitone higher than 8A/) ?? null
    if (boost) expect(boost.options[boost.answer]).toBe('3A')
    const ud = all.filter((q) => q.q === 'Ukrainian Dorian on A?')
    for (const q of ud) expect(q.options[q.answer]).toBe('A B C D# E F# G')
    const kn = all.filter((q) => /^Which classic key is 8A\?/.test(q.q))
    for (const q of kn) expect(q.options[q.answer]).toBe('Am')
  })
  it('grades letters, indexes and option text', () => {
    const exam = makeExam('harmonic', 42)
    const letters = exam.map((q) => String.fromCharCode(65 + q.answer))
    expect(grade(exam, letters).correct).toBe(5)
    expect(grade(exam, letters).passed).toBe(true)
    expect(grade(exam, exam.map((q) => q.answer)).correct).toBe(5)
    expect(grade(exam, exam.map((q) => q.options[q.answer])).correct).toBe(5)
    const wrong = exam.map((q) => String.fromCharCode(65 + ((q.answer + 1) % 4)))
    const g = grade(exam, [...letters.slice(0, 3), ...wrong.slice(3)])
    expect(g.correct).toBe(3)
    expect(g.passed).toBe(false)
    expect(g.review[4].ok).toBe(false)
    expect(g.review[4].explain.length).toBeGreaterThan(5)
    expect(answerIndex(exam[0], 'z')).toBe(-1)
    expect(grade(exam, []).correct).toBe(0)
  })
})

describe('progress', () => {
  it('turns XP into levels and ranks', () => {
    expect(levelOf(0)).toBe(0)
    expect(levelOf(59)).toBe(0)
    expect(levelOf(60)).toBe(1)
    expect(levelOf(5000)).toBe(5)
    const p = agentProgress('dj', [ev('beatmatch', 'lesson', 20), ev('beatmatch', 'exam', 70, 5), ev('harmonic', 'exam', 30, 3), ev('set_building', 'rating', -10), ev('other', 'task', 999)])
    expect(p.skills.map((s) => s.xp)).toEqual([90, 30, 0, 0])
    expect(p.skills[0]).toMatchObject({ level: 1, certified: true, lessonRead: true, bestExam: 5 })
    expect(p.skills[1].certified).toBe(false)
    expect(p.certified).toBe(1)
    expect(p.rank).toBe('recruit')
    expect(p.fullyCertified).toBe(false)
    expect(p.superAgent).toBe(false)
    const all = agentProgress('dj', ['beatmatch', 'harmonic', 'set_building', 'set_dramaturgy'].map((s) => ev(s, 'exam', 70, 5)))
    expect(all.superAgent).toBe(true)
  })
})

describe('passport', () => {
  it('numbers passports and writes a valid machine-readable zone', () => {
    expect(passportNo('sound_engineer', 42)).toBe('KLB-SE-000042')
    expect(mrzCheck('L898902C3')).toBe(6) // ICAO 9303 specimen
    expect(mrzCheck('740812')).toBe(2)
    expect(mrzName('Звукоинженер Макс')).toBe('ZVUKOINZHENER<MAKS')
    const [l1, l2] = mrzLines({ name: 'Digger One', role: 'digger', serial: 7, issued: '2026-12-18T03:00:00Z' })
    expect(l1).toHaveLength(44)
    expect(l2).toHaveLength(44)
    expect(l1.startsWith('P<KLBDIGGER<ONE<<DIGGER')).toBe(true)
    expect(l2.startsWith('DG0000007')).toBe(true)
    expect(l2).toContain('261218')
    expect(Number(l2[43])).toBe(mrzCheck(l2.slice(0, 43)))
  })
  it('round-trips exam tickets', () => {
    const t = { agent: 'abcdef12-3456-7890-abcd-ef1234567890', skill: 'key_notation', seed: 123456, at: 1_766_000_000_000 }
    expect(decodeTicket(encodeTicket(t))).toEqual({ ...t, agent: 'abcdef123456' })
    expect(decodeTicket('nope')).toBeNull()
  })
})

// ---------- API ----------

const NOW = Date.parse('2026-12-18T12:00:00Z')
const KEY = 'kolab_' + 'T'.repeat(32)
const UNLINKED = 'kolab_' + 'U'.repeat(32)
let agents: AgentRow[]
let events: (TrainingEvent & { owner_id: string })[]
let hashes: Record<string, string>

const store: Store = {
  findKey: async (hash) => (hash === hashes.k1 ? { id: 'k1', owner_id: 'res', name: 'Digger', scopes: ['read', 'tracks:write'], revoked_at: null } : hash === hashes.k2 ? { id: 'k2', owner_id: 'res', name: 'Free', scopes: ['read'], revoked_at: null } : null),
  touchKey: async () => {},
  owner: async () => ({ id: 'res', display_name: 'Kolir', slug: null, role: 'resident' }),
  listTracks: async () => [],
  getTrack: async (id) => ({ id, owner_id: 'res', title: 'T', artist: 'A', bpm: null, musical_key: null, duration_sec: 1, is_public: false, created_at: '' }),
  updateTrack: async (id, patch) => ({ id, owner_id: 'res', title: 'T', artist: 'A', bpm: null, musical_key: null, duration_sec: 1, is_public: false, created_at: '', ...patch }),
  listSets: async () => [],
  insertSet: async () => {
    throw new Error('unused')
  },
  listShows: async () => [],
  insertShow: async () => {
    throw new Error('unused')
  },
  findAgentByKey: async (keyId) => agents.find((a) => a.key_id === keyId) ?? null,
  listEvents: async (id) => events.filter((e) => e.agent_id === id),
  insertEvent: async (row) => {
    const e = { ...row, id: `e${events.length}`, created_at: new Date(NOW).toISOString() }
    events.push(e)
    return e
  },
}

const rpc = async (name: string, args: Record<string, unknown> = {}, key = KEY) => {
  const r = await handle(new Request('https://x/functions/v1/agents-api/mcp', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), store, NOW)
  const res = (await r.json()).result
  return { error: res.isError ? res.content[0].text as string : null, data: res.structuredContent }
}

beforeEach(async () => {
  hashes = { k1: await sha256Hex(KEY), k2: await sha256Hex(UNLINKED) }
  agents = [{ id: 'abcdef12-3456-7890-abcd-ef1234567890', owner_id: 'res', serial: 3, name: 'Digger', role: 'digger', key_id: 'k1', instructions: 'Tag keys in Camelot.', created_at: '2026-12-18T03:00:00Z' }]
  events = []
})

describe('training over MCP', () => {
  it('refuses a key without a passport', async () => {
    expect((await rpc('my_passport', {}, UNLINKED)).error).toMatch(/no agent passport/)
  })
  it('shows the passport with owner notes and a next step', async () => {
    const { data } = await rpc('my_passport')
    expect(data.passport.no).toBe('KLB-DG-000003')
    expect(data.owner_notes).toBe('Tag keys in Camelot.')
    expect(data.next_step).toContain('get_lesson')
    expect(data.skills.map((s: { skill: string }) => s.skill)).toEqual(['key_notation', 'tempo', 'genres', 'ukrainian_scene'])
    expect(data.super_skill).toBe('ukrainian_scene')
    expect(data.super_agent).toBe(false)
  })
  it('returns the role playbook', async () => {
    const { data } = await rpc('get_playbook')
    expect(data.role).toBe('digger')
    expect(data.workflow.length).toBeGreaterThan(2)
    expect(data.owner_notes).toBe('Tag keys in Camelot.')
  })
  it('pays the lesson once and refuses skills of other roles', async () => {
    expect((await rpc('get_lesson', { skill: 'tempo' })).data.xp_earned).toBe(20)
    expect((await rpc('get_lesson', { skill: 'tempo' })).data.xp_earned).toBe(0)
    expect((await rpc('get_lesson', { skill: 'loudness' })).error).toMatch(/must be one of/)
  })
  it('runs an exam: hidden answers, grading, XP once a day, no resubmits', async () => {
    const { data: exam } = await rpc('start_exam', { skill: 'key_notation' })
    expect(exam.questions).toHaveLength(5)
    expect(JSON.stringify(exam)).not.toContain('"answer"')
    const t = decodeTicket(exam.exam_id)!
    const right = makeExam('key_notation', t.seed).map((q) => String.fromCharCode(65 + q.answer))
    const { data: res } = await rpc('submit_exam', { exam_id: exam.exam_id, answers: right })
    expect(res).toMatchObject({ score: '5/5', passed: true, xp_earned: 70, certified: true })
    expect((await rpc('submit_exam', { exam_id: exam.exam_id, answers: right })).error).toMatch(/already submitted/)
    const { data: again } = await rpc('start_exam', { skill: 'key_notation' })
    const t2 = decodeTicket(again.exam_id)!
    const right2 = makeExam('key_notation', t2.seed).map((q) => q.answer)
    expect((await rpc('submit_exam', { exam_id: again.exam_id, answers: right2 })).data.xp_earned).toBe(0)
    expect((await rpc('submit_exam', { exam_id: 'key_notation.zz.zz.000000000000', answers: ['A'] })).error).toMatch(/Unknown exam_id/)
  })
  it('expires old exams', async () => {
    const old = encodeTicket({ agent: agents[0].id, skill: 'tempo', seed: 5, at: NOW - 3 * 3_600_000 })
    expect((await rpc('submit_exam', { exam_id: old, answers: ['A'] })).error).toMatch(/expired/)
  })
  it('real work through the API trains the matching skills, capped per day', async () => {
    await rpc('update_track', { id: '11111111-1111-1111-1111-111111111111', musical_key: '8A', bpm: 124 })
    expect(events.map((e) => `${e.kind}:${e.skill}:${e.xp}`)).toEqual(['task:key_notation:15', 'task:tempo:15'])
    for (let i = 0; i < 12; i++) await rpc('update_track', { id: '11111111-1111-1111-1111-111111111111', musical_key: '8A' })
    expect(events.filter((e) => e.skill === 'key_notation')).toHaveLength(10)
    await rpc('update_track', { id: '11111111-1111-1111-1111-111111111111', title: 'Only title' })
    expect(events).toHaveLength(11)
  })
})
