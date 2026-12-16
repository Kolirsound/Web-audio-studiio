-- Copyright (c) 2026 KOLAB. All rights reserved.
-- Keep SECURITY DEFINER helpers out of the public API: role checks move to a private schema
-- (policies keep working, they reference functions by id), trigger functions are not callable over RPC.
create schema if not exists private;
grant usage on schema private to anon, authenticated;

alter function public.is_admin() set schema private;
alter function public.is_resident() set schema private;
revoke execute on function private.is_admin(), private.is_resident() from public;
grant execute on function private.is_admin(), private.is_resident() to anon, authenticated;

create or replace function public.guard_role() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role is distinct from old.role and not private.is_admin() then
    raise exception 'only admins can change roles';
  end if;
  return new;
end $$;

revoke execute on function public.guard_role(), public.handle_new_user() from public, anon, authenticated;
