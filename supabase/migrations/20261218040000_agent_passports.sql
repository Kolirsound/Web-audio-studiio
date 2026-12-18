-- Copyright (c) 2026 KOLAB. All rights reserved.
-- Agent ID passports and training progress.
-- agents: one passport per AI agent (role, name, optional linked agent key, the owner's training notes).
-- agent_training_events: every lesson, exam, real task and owner rating, with the XP it earned.
-- Lessons, exams and tasks are written only by the agents-api edge function (service role);
-- from the browser the owner can only add ratings of ±10 XP.

create table public.agents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  serial bigint generated always as identity unique,
  name text not null,
  role text not null,
  key_id uuid unique references public.agent_keys (id) on delete set null,
  instructions text not null default '',
  created_at timestamptz not null default now(),
  constraint agents_role_known check (role in ('sound_engineer', 'dj', 'digger', 'producer', 'broadcast')),
  constraint agents_name_len check (char_length(name) between 1 and 40),
  constraint agents_instructions_len check (char_length(instructions) <= 4000)
);
create index agents_owner_idx on public.agents (owner_id);

create table public.agent_training_events (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  skill text not null,
  kind text not null,
  xp integer not null,
  score integer,
  total integer,
  note text not null default '',
  created_at timestamptz not null default now(),
  constraint training_kind_known check (kind in ('lesson', 'exam', 'task', 'rating')),
  constraint training_skill_shape check (skill ~ '^[a-z_]{2,32}$'),
  constraint training_xp_range check (xp between -100 and 100),
  constraint training_note_len check (char_length(note) <= 200)
);
create index agent_training_events_agent_idx on public.agent_training_events (agent_id, created_at);
create index agent_training_events_owner_idx on public.agent_training_events (owner_id);

alter table public.agents enable row level security;
alter table public.agent_training_events enable row level security;

create policy "own agents" on public.agents for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "add own agents" on public.agents for insert to authenticated
  with check (owner_id = (select auth.uid())
    and (key_id is null or exists (select 1 from public.agent_keys k where k.id = key_id and k.owner_id = (select auth.uid()))));
create policy "edit own agents" on public.agents for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid())
    and (key_id is null or exists (select 1 from public.agent_keys k where k.id = key_id and k.owner_id = (select auth.uid()))));
create policy "delete own agents" on public.agents for delete to authenticated
  using (owner_id = (select auth.uid()));

create policy "own training events" on public.agent_training_events for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "owner rates own agents" on public.agent_training_events for insert to authenticated
  with check (owner_id = (select auth.uid()) and kind = 'rating' and xp in (-10, 10) and score in (-1, 1)
    and exists (select 1 from public.agents a where a.id = agent_id and a.owner_id = (select auth.uid())));

-- Serial, owner, role and creation time never change; a passport keeps its number for life.
create or replace function private.guard_agent() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.serial is distinct from old.serial or new.owner_id is distinct from old.owner_id
     or new.role is distinct from old.role or new.created_at is distinct from old.created_at then
    raise exception 'agent serial, owner, role and issue date cannot change';
  end if;
  return new;
end $$;
revoke execute on function private.guard_agent() from public, anon, authenticated;
create trigger agents_guard before update on public.agents
  for each row execute function private.guard_agent();

-- At most 30 passports per owner.
create or replace function private.limit_agents() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.agents where owner_id = new.owner_id) >= 30 then
    raise exception 'at most 30 agents per owner';
  end if;
  return new;
end $$;
revoke execute on function private.limit_agents() from public, anon, authenticated;
create trigger agents_limit before insert on public.agents
  for each row execute function private.limit_agents();
