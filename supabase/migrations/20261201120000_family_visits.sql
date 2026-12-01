-- Hilo: "I visited" next to "I called" (family dashboard, 1 Dec 2026).
-- A visit counts like a call for "who talked with her" and for the 3-day reminder (quiet-alert reads family_calls).
-- 'button' stays the name for "I called", so nothing that reads it changes.

alter table public.family_calls drop constraint family_calls_source_check;
alter table public.family_calls add constraint family_calls_source_check check (source in ('button', 'talk', 'visit'));

-- "I visited her": the signed-in family member was with their senior. Once every 3 hours is enough.
create function public.i_visited(senior uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.people;
  fid uuid;
begin
  select family_id into fid from public.people where id = senior and role = 'senior';
  select * into me from public.people where family_id = fid and user_id = auth.uid() and role = 'member';
  if me.id is null then
    raise exception 'Not allowed';
  end if;
  if exists (
    select 1 from public.family_calls
    where member_id = me.id and senior_id = senior and source = 'visit' and called_at > now() - interval '3 hours'
  ) then
    return;
  end if;
  insert into public.family_calls (family_id, senior_id, member_id, source) values (fid, senior, me.id, 'visit');
end;
$$;

revoke all on function public.i_visited(uuid) from public, anon;
grant execute on function public.i_visited(uuid) to authenticated;
