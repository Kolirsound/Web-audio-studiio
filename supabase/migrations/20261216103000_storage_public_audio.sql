-- Copyright (c) 2026 KOLAB. All rights reserved.
-- Audio of a public track or set is readable by everyone (listeners, radio, the console of other DJs).
-- Covers and avatars may be replaced in place (upsert needs update).
create or replace function private.is_public_audio(object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tracks where audio_path = object_name and is_public)
      or exists (select 1 from public.sets where audio_path = object_name and is_public)
$$;
revoke execute on function private.is_public_audio(text) from public;
grant execute on function private.is_public_audio(text) to anon, authenticated;

create policy "public audio readable" on storage.objects for select
  using (bucket_id = 'audio' and private.is_public_audio(name));

create policy "own folder update covers" on storage.objects for update to authenticated
  using (bucket_id = 'covers' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
