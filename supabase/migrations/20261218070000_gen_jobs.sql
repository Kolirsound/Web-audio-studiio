-- Copyright (c) 2026 KOLAB. All rights reserved.
-- Music generation jobs run by the music-gen edge function (service role).
-- Owners can read their own jobs; only the function writes them.
create table public.gen_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null,
  provider_id text,
  title text not null check (char_length(title) between 1 and 200),
  tags text not null check (char_length(tags) between 1 and 600),
  lyrics text not null default '' check (char_length(lyrics) <= 4000),
  duration_sec integer not null check (duration_sec between 10 and 240),
  seed integer,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  error text,
  audio_path text,
  track_id uuid references public.tracks (id) on delete set null,
  cost_usd numeric(8, 4) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index gen_jobs_owner_idx on public.gen_jobs (owner_id, created_at desc);

alter table public.gen_jobs enable row level security;
create policy gen_jobs_owner_select on public.gen_jobs for select to authenticated using (owner_id = (select auth.uid()));
