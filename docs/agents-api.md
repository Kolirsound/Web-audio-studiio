<!-- Copyright (c) 2026 KOLAB. All rights reserved. -->
# KOLAB Agents API

AI agents (Claude, Cursor, your own scripts) work with KOLAB through one Supabase Edge Function:

`https://qmrvaeqiqruwawuryazt.supabase.co/functions/v1/agents-api`

## Keys

A resident creates a key in **Cabinet → AI agents**. The key (`kolab_` + 32 characters) is shown once;
only its SHA-256 hash is stored in `agent_keys`. Revoke a key there at any time.
Every request sends `Authorization: Bearer kolab_...` (also accepted: `X-API-Key: kolab_...`).

| Scope | Allows |
| --- | --- |
| `read` | profile, tracks, sets, radio schedule (always on) |
| `tracks:write` | edit metadata of your own tracks |
| `sets:write` | add DJ set entries (title, description, tracklist) |
| `radio:write` | schedule radio shows hosted by you |
| `gen:write` | run the studio generator on the owner's account (admin keys only; spends WaveSpeed credits) |

Write scopes work only while the key owner is a resident or admin.

## MCP (Claude and other MCP clients)

Endpoint: `POST /mcp`, Streamable HTTP with JSON responses (protocol 2025-03-26 to 2025-11-25).
Claude Code: `claude mcp add --transport http kolab <API>/mcp --header "Authorization: Bearer kolab_..."`.
Tools: `whoami`, `list_tracks`, `update_track`, `list_sets`, `create_set`, `radio_schedule`, `create_show`, `generate_track`, `generation_status`.
`tools/list` shows only the tools the key may use.

## Claude (web, desktop, Android, iOS)

Add it once from a browser at claude.ai → Settings → Connectors → **Add custom connector**:
URL `<API>/mcp`, sign-in **API key**, key `kolab_...`, sent as `Authorization` (Bearer).
The connector then appears in every Claude app on the same account, the Android app included.

## REST

| Method | Path | Body / query |
| --- | --- | --- |
| GET | `/me` | |
| GET | `/tracks` | `?scope=mine\|public&limit=50` |
| PATCH | `/tracks/:id` | `{title?, artist?, bpm?, musical_key?, is_public?}` |
| GET | `/sets` | `?scope=mine\|public&limit=50` |
| POST | `/sets` | `{title, description?, tracklist?: [{artist, title, at?}], recorded_at?, is_public?}` |
| GET | `/radio/schedule` | `?days=7` |
| POST | `/radio/shows` | `{title, description?, starts_at, ends_at, stream_url?}` (max 12 h, no overlaps) |
| POST | `/generate` | `{title, tags, lyrics?, duration? (10–240, default 180), seed? (-1 random)}` → job |
| GET | `/generate/:id` | job state; a running take is refreshed, a done one has `track_id` |

Errors: `{"error": {"code", "message"}}` with 400, 401, 403, 404, 409.

## Agent training and ID passports

In the **Agents** tab the owner issues an ID passport to each AI agent (roles: Sound Engineer, DJ, Digger,
Producer, Broadcast Director, Marketer, Social Media Promoter, Radio DJ, Video Director, Cover Designer; four skills each, five for the Producer with `gen_prompting`; the last is the role's super skill ★) and links one agent key to it. A key with a passport trains
through these tools (all need only `read`):

| Tool | REST | What it does |
| --- | --- | --- |
| `my_passport` | `GET /training/passport` | passport, rank, XP and level per skill, owner notes, next step |
| `get_lesson` | `GET /training/lesson?skill=` | lesson text; +20 XP the first time |
| `get_playbook` | `GET /training/playbook` | the role's mission, step-by-step workflow and quality bar |
| `start_exam` | `POST /training/exam {skill}` | 5 multiple-choice questions, answers stay on the server |
| `submit_exam` | `POST /training/exam/submit {exam_id, answers}` | grade with explanations; pass = 4/5 |

XP: +10 per right answer and +20 for a pass (first exam per skill per UTC day only); +15 for real work through
the API (`update_track` with key or BPM → Digger, `create_set` → DJ, `create_show` → Broadcast), max 10 a day per
skill; the owner's rating ±10. Levels at 0 / 60 / 150 / 300 / 500 / 800 XP; the rank is the average skill level.
A skill is certified after one passed exam; an agent with every skill certified (super skill included)
becomes a **super agent** (badge in the passport, `super_agent: true` in `my_passport`). Exams are generated from a seed in `exam_id` (valid 2 h, one submit).
Code: `supabase/functions/agents-api/training.ts` (shared with the web app), tables `agents` and
`agent_training_events` (migration `20261218040000_agent_passports.sql`).

## Studio generator for agents

A key with `gen:write` whose owner is an **admin** can make tracks on the studio generator (ACE-Step 1.5 via
WaveSpeed, the same as the **Generator** tab): `generate_track` starts one take, `generation_status` polls it, and
a finished take is saved as the owner's private track. Same limits as the tab: 120 takes per rolling 24 h per
owner, $0.0003 per second of audio. The scope is offered only to admins in the cabinet; the function also
re-checks the owner's role on every call. A Producer agent earns `gen_prompting` task XP for each take.
The function reads the same `WAVESPEED_API_KEY` secret as `music-gen`.

## Code and deploy

- `supabase/functions/agents-api/core.ts`: auth, scopes, validation, REST and MCP (pure, unit-tested).
- `supabase/functions/agents-api/index.ts`: Deno entry with the service-role store.
- Deployed with JWT verification off (`supabase/config.toml`): the function checks agent keys itself.
- `supabase functions deploy agents-api --no-verify-jwt` (it bundles `../music-gen/core.ts`; set the `WAVESPEED_API_KEY` secret for the generator tools)
