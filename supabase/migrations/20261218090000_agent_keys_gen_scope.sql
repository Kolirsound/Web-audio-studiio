-- Copyright (c) 2026 KOLAB. All rights reserved.
-- Agent keys may carry the "gen:write" scope: the agent runs the studio generator (ACE-Step via WaveSpeed)
-- on the owner's account. The agents-api function also checks that the key owner is an admin.
alter table public.agent_keys drop constraint agent_keys_scopes_known;
alter table public.agent_keys add constraint agent_keys_scopes_known
  check (scopes <@ array['read', 'tracks:write', 'sets:write', 'radio:write', 'gen:write']::text[]);
