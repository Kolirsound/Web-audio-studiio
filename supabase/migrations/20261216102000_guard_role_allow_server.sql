-- Copyright (c) 2026 KOLAB. All rights reserved.
-- Let the owner bootstrap roles from the SQL editor or service role (no signed-in user there).
create or replace function public.guard_role() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Server-side calls (SQL editor, service role) have no user id and may set roles.
  if new.role is distinct from old.role and (select auth.uid()) is not null and not private.is_admin() then
    raise exception 'only admins can change roles';
  end if;
  return new;
end $$;
revoke execute on function public.guard_role() from public, anon, authenticated;
