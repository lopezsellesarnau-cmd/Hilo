-- Hilo (Dec 2026): one account, several families. A family is one side (its grandparents, up to two);
-- the father's and the mother's side are two families. Básico: one family. Familia: more families, all
-- covered by the subscription of the family that pays.

-- The family whose Familia plan covers this one (null: it pays for itself, or has no plan).
-- Members can't set it themselves: on families they may only update the name (20261025120000_organizations),
-- and families are only made by create_family / create_extra_family.
alter table public.families add column covered_by uuid references public.families (id) on delete set null;

-- True while a subscription is in force (trial or paid, not expired)
create function public.subscription_active(s public.subscriptions)
returns boolean
language sql
stable
set search_path = ''
as $$
  select s.status <> 'expired' and (s.expires_at is null or s.expires_at > now());
$$;

-- The plan that applies to a family: its own subscription, or the Familia plan of the family that covers it.
-- Null without one. For the app (paywall, "+ Añadir una familia"): only for that family's own people.
create function public.family_plan(fid uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when not public.is_family_member(fid) then null else coalesce(
    (select s.plan from public.subscriptions s where s.family_id = fid and public.subscription_active(s)),
    (select 'family' from public.families f join public.subscriptions s on s.family_id = f.covered_by
      where f.id = fid and s.plan = 'family' and public.subscription_active(s))
  ) end;
$$;

revoke all on function public.family_plan(uuid) from public, anon;
grant execute on function public.family_plan(uuid) to authenticated;

-- Inviting more family members is part of the Familia plan: a covered family has it too
create or replace function public.has_family_plan(fid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.subscriptions s
    where s.family_id = fid and s.plan = 'family' and public.subscription_active(s)
  ) or exists (
    select 1 from public.families f join public.subscriptions s on s.family_id = f.covered_by
    where f.id = fid and s.plan = 'family' and public.subscription_active(s)
  );
$$;

-- "+ Añadir una familia": another family (the other side) for someone whose own family has the Familia plan.
-- They are its first member, and that plan covers it. Not for grandparents' phones (anonymous).
create function public.create_extra_family(family_name text, member_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  payer uuid;
  new_id uuid;
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Not signed in';
  end if;
  select p.family_id into payer
  from public.people p
  join public.subscriptions s on s.family_id = p.family_id
  where p.user_id = auth.uid() and p.role = 'member' and s.plan = 'family' and public.subscription_active(s)
  limit 1;
  if payer is null then
    raise exception 'Familia plan needed';
  end if;
  insert into public.families (name, covered_by) values (family_name, payer) returning id into new_id;
  insert into public.people (family_id, user_id, role, display_name)
  values (new_id, auth.uid(), 'member', member_name);
  return new_id;
end;
$$;

revoke all on function public.create_extra_family(text, text) from public, anon;
grant execute on function public.create_extra_family(text, text) to authenticated;

-- Invites for a given family (someone in two families invites to the one they're looking at).
-- The old create_family_invite() stays for older app versions (it picks their first family).
create function public.create_family_invite(for_family uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_code text;
begin
  if public.family_role(for_family) is distinct from 'member' then
    raise exception 'Not allowed';
  end if;
  if not public.has_family_plan(for_family) then
    raise exception 'Family plan only';
  end if;

  delete from public.family_invites where family_id = for_family or expires_at < now();

  loop
    -- 32 random bits from pgcrypto, cut down to 8 digits
    new_code := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint & 2147483647) % 100000000)::text, 8, '0');
    exit when not exists (select 1 from public.family_invites where code = new_code);
  end loop;

  insert into public.family_invites (code, family_id, created_by) values (new_code, for_family, auth.uid());
  return new_code;
end;
$$;

revoke all on function public.create_family_invite(uuid) from public, anon;
grant execute on function public.create_family_invite(uuid) to authenticated;

-- Joining with an invite: someone already in another family (the other side) can join this one too.
-- Only joining the same family twice is refused.
create or replace function public.join_family(invite_code text, member_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  fid uuid;
begin
  -- A grandparent's anonymous phone cannot join as a family member
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Not signed in';
  end if;
  if (select count(*) from public.family_invite_attempts
      where user_id = auth.uid() and at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many attempts';
  end if;

  select family_id into fid from public.family_invites where code = invite_code and expires_at > now();
  if fid is null then
    insert into public.family_invite_attempts (user_id) values (auth.uid());
    return null;
  end if;
  if exists (select 1 from public.people where user_id = auth.uid() and family_id = fid) then
    raise exception 'Already in a family';
  end if;
  if not public.has_family_plan(fid) then
    raise exception 'Family plan only';
  end if;

  insert into public.people (family_id, user_id, role, display_name) values (fid, auth.uid(), 'member', member_name);
  delete from public.family_invite_attempts where user_id = auth.uid();
  return fid;
end;
$$;
