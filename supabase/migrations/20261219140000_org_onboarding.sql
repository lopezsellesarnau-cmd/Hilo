-- Hilo B2B: organisations sign up on their own and give Hilo their own look.
--
-- Until now Hilo created every organisation and staff account by hand. Small home-care agencies (UK first)
-- need to try it alone: sign in with a work email, name the organisation, pick its bot's shape, done.
-- The bot is the organisation's (always ink, only the shape is theirs): the staff web shows it instead of Hilo's hexagon, with the organisation's name.
--
-- A self-made organisation is a trial: up to 5 people (families) until Hilo marks it verified. Each person
-- costs talk/voice money and the organisation's subscription is free (product 'organisation'), so a stranger
-- can't run up the bill. Organisations made by hand before this are verified.

alter table public.organizations
  add column bot_shape text
    check (bot_shape in ('circle', 'squircle', 'pill', 'arch', 'drop', 'triangle', 'cloud', 'clover', 'hexagon')),
  add column verified boolean not null default false;

update public.organizations set verified = true;

-- A signed-in, non-anonymous account that isn't staff anywhere yet makes an organisation and becomes its
-- coordinator. No second step needed here: the web asks for it right after, and nothing is readable without it.
create function public.create_my_organisation(org_name text, my_name text, shape text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  oid uuid;
begin
  if uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in with your work email first';
  end if;
  if exists (select 1 from public.org_members where user_id = uid) then
    raise exception 'Already in an organisation';
  end if;
  if exists (select 1 from public.people where user_id = uid) then
    raise exception 'This email is used in the family app: use your work email';
  end if;

  if length(btrim(coalesce(org_name, ''))) < 2 or length(btrim(coalesce(my_name, ''))) < 2 then
    raise exception 'Write the organisation''s name and yours';
  end if;

  insert into public.organizations (name, bot_shape)
  values (btrim(org_name), shape)
  returning id into oid;

  insert into public.org_members (org_id, user_id, role, display_name)
  values (oid, uid, 'admin', btrim(my_name));

  return oid;
end;
$$;

-- Coordinators change the organisation's bot later (and pick it once, for organisations made by hand)
create function public.staff_set_org_bot(shape text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.organizations o
  set bot_shape = shape
  where o.id in (select m.org_id from public.org_members m where m.user_id = auth.uid() and m.role = 'admin')
    and public.staff_mfa_ok();
  if not found then
    raise exception 'Only coordinators change the organisation''s bot';
  end if;
end;
$$;

revoke all on function public.create_my_organisation(text, text, text) from public, anon;
revoke all on function public.staff_set_org_bot(text) from public, anon;
grant execute on function public.create_my_organisation(text, text, text) to authenticated;
grant execute on function public.staff_set_org_bot(text) to authenticated;

-- Trial: up to 5 people in an organisation that isn't verified
create function public.families_trial_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.org_id is not null
     and not (select o.verified from public.organizations o where o.id = new.org_id)
     and (select count(*) from public.families f where f.org_id = new.org_id and f.id <> new.id) >= 5 then
    raise exception 'Trial: up to 5 people. Write to Hilo to add more.';
  end if;
  return new;
end;
$$;

create trigger families_trial_limit
  before insert or update of org_id on public.families
  for each row execute function public.families_trial_limit();
