-- Hilo 1.4: a grandparent's health profile (conditions, allergies, operations, blood type, GP, emergency contact).
-- Encrypted end to end like the documents: the JSON is locked on a family phone with the family key
-- (base64(nonce ‖ secretbox)). The server only sees bytes. Members only: never the senior's phone, never anon.

create table public.health_profiles (
  -- one profile per grandparent
  person_id   uuid primary key references public.people (id) on delete cascade,
  family_id   uuid not null references public.families (id) on delete cascade,
  data        text not null,
  updated_by  uuid references public.people (id) on delete set null,
  updated_at  timestamptz not null default now()
);

alter table public.health_profiles enable row level security;

-- the person must be a grandparent of that same family
create policy "members read health profiles" on public.health_profiles
  for select to authenticated using (public.family_role(family_id) = 'member');
create policy "members add health profiles" on public.health_profiles
  for insert to authenticated
  with check (
    public.family_role(family_id) = 'member'
    and exists (select 1 from public.people p where p.id = person_id and p.family_id = health_profiles.family_id and p.role = 'senior')
  );
create policy "members change health profiles" on public.health_profiles
  for update to authenticated
  using (public.family_role(family_id) = 'member')
  with check (public.family_role(family_id) = 'member');

-- Only the locked data and who changed it can change; the grandparent and the family stay
revoke update on public.health_profiles from authenticated;
grant update (data, updated_by, updated_at) on public.health_profiles to authenticated;
