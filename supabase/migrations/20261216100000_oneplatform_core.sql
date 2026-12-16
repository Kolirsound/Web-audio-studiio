-- Copyright (c) 2026 KOLAB. All rights reserved.
-- KOLAB OnePlatform core schema: resident profiles, tracks, DJ sets, radio schedule, agent API keys.
-- Every table has row level security; owners write their own rows, public rows are readable by anyone.

create type public.user_role as enum ('listener', 'resident', 'admin');
create type public.show_status as enum ('scheduled', 'live', 'ended');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  slug text unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}$'),
  display_name text not null default '',
  role public.user_role not null default 'listener',
  bio text not null default '',
  avatar_path text,
  socials jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin')
$$;

create or replace function public.is_resident() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role in ('resident', 'admin'))
$$;

-- New sign-ups get a listener profile automatically.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Users may not promote themselves: only admins change role.
create or replace function public.guard_role() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role is distinct from old.role and not public.is_admin() then
    raise exception 'only admins can change roles';
  end if;
  return new;
end $$;

create trigger profiles_guard_role before update on public.profiles
  for each row execute function public.guard_role();

create table public.tracks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  artist text not null default '',
  bpm numeric(6, 2),
  musical_key text,
  duration_sec numeric(8, 2),
  audio_path text not null,
  cover_path text,
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);
create index tracks_owner_idx on public.tracks (owner_id);

create table public.sets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  description text not null default '',
  audio_path text,
  cover_path text,
  tracklist jsonb not null default '[]'::jsonb,
  recorded_at timestamptz,
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);
create index sets_owner_idx on public.sets (owner_id);

create table public.radio_shows (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  description text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  stream_url text,
  status public.show_status not null default 'scheduled',
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index radio_shows_host_idx on public.radio_shows (host_id);
create index radio_shows_starts_idx on public.radio_shows (starts_at);

-- Only a SHA-256 hash of an agent key is stored; the key itself is shown once on creation.
create table public.agent_keys (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  key_hash text not null unique,
  scopes text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index agent_keys_owner_idx on public.agent_keys (owner_id);

alter table public.profiles enable row level security;
alter table public.tracks enable row level security;
alter table public.sets enable row level security;
alter table public.radio_shows enable row level security;
alter table public.agent_keys enable row level security;

create policy "profiles readable by all" on public.profiles for select using (true);
create policy "update own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid()) or public.is_admin())
  with check (id = (select auth.uid()) or public.is_admin());

create policy "public or own tracks" on public.tracks for select
  using (is_public or owner_id = (select auth.uid()) or public.is_admin());
create policy "residents add tracks" on public.tracks for insert to authenticated
  with check (owner_id = (select auth.uid()) and public.is_resident());
create policy "owner edits tracks" on public.tracks for update to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin())
  with check (owner_id = (select auth.uid()) or public.is_admin());
create policy "owner deletes tracks" on public.tracks for delete to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin());

create policy "public or own sets" on public.sets for select
  using (is_public or owner_id = (select auth.uid()) or public.is_admin());
create policy "residents add sets" on public.sets for insert to authenticated
  with check (owner_id = (select auth.uid()) and public.is_resident());
create policy "owner edits sets" on public.sets for update to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin())
  with check (owner_id = (select auth.uid()) or public.is_admin());
create policy "owner deletes sets" on public.sets for delete to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin());

create policy "schedule readable by all" on public.radio_shows for select using (true);
create policy "residents add shows" on public.radio_shows for insert to authenticated
  with check (host_id = (select auth.uid()) and public.is_resident());
create policy "host edits shows" on public.radio_shows for update to authenticated
  using (host_id = (select auth.uid()) or public.is_admin())
  with check (host_id = (select auth.uid()) or public.is_admin());
create policy "host deletes shows" on public.radio_shows for delete to authenticated
  using (host_id = (select auth.uid()) or public.is_admin());

create policy "own agent keys" on public.agent_keys for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "add own agent keys" on public.agent_keys for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "revoke own agent keys" on public.agent_keys for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "delete own agent keys" on public.agent_keys for delete to authenticated
  using (owner_id = (select auth.uid()));

-- Storage: audio is private (read through signed URLs or public rows), covers and avatars are public.
-- Files live under "<user id>/..." so each person writes only into their own folder.
insert into storage.buckets (id, name, public) values
  ('audio', 'audio', false),
  ('covers', 'covers', true)
on conflict (id) do nothing;

create policy "own folder read audio" on storage.objects for select to authenticated
  using (bucket_id = 'audio' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "residents upload audio" on storage.objects for insert to authenticated
  with check (bucket_id = 'audio' and (storage.foldername(name))[1] = (select auth.uid())::text and public.is_resident());
create policy "own folder delete audio" on storage.objects for delete to authenticated
  using (bucket_id = 'audio' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "covers readable" on storage.objects for select using (bucket_id = 'covers');
create policy "own folder upload covers" on storage.objects for insert to authenticated
  with check (bucket_id = 'covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own folder delete covers" on storage.objects for delete to authenticated
  using (bucket_id = 'covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
