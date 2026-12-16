-- Copyright (c) 2026 KOLAB. All rights reserved.
-- Agent keys: only known scopes, a well-formed hash, and from the client only renaming or revoking.
-- A revoked key stays revoked; its hash, owner and scopes never change after creation.

alter table public.agent_keys
  add constraint agent_keys_scopes_known check (scopes <@ array['read', 'tracks:write', 'sets:write', 'radio:write']::text[]),
  add constraint agent_keys_hash_hex check (key_hash ~ '^[0-9a-f]{64}$'),
  add constraint agent_keys_name_len check (char_length(name) between 1 and 60);

create or replace function private.guard_agent_key() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.key_hash is distinct from old.key_hash or new.owner_id is distinct from old.owner_id
     or new.scopes is distinct from old.scopes or new.created_at is distinct from old.created_at then
    raise exception 'agent key hash, owner, scopes and creation time cannot change';
  end if;
  if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
    raise exception 'a revoked agent key stays revoked';
  end if;
  return new;
end $$;

revoke execute on function private.guard_agent_key() from public, anon, authenticated;

create trigger agent_keys_guard before update on public.agent_keys
  for each row execute function private.guard_agent_key();
