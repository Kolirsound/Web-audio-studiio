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

Write scopes work only while the key owner is a resident or admin.

## MCP (Claude and other MCP clients)

Endpoint: `POST /mcp`, Streamable HTTP with JSON responses (protocol 2025-03-26 to 2025-11-25).
Claude Code: `claude mcp add --transport http kolab <API>/mcp --header "Authorization: Bearer kolab_..."`.
Tools: `whoami`, `list_tracks`, `update_track`, `list_sets`, `create_set`, `radio_schedule`, `create_show`.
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

Errors: `{"error": {"code", "message"}}` with 400, 401, 403, 404, 409.

## Code and deploy

- `supabase/functions/agents-api/core.ts`: auth, scopes, validation, REST and MCP (pure, unit-tested).
- `supabase/functions/agents-api/index.ts`: Deno entry with the service-role store.
- Deployed with JWT verification off (`supabase/config.toml`): the function checks agent keys itself.
- `supabase functions deploy agents-api --no-verify-jwt`
