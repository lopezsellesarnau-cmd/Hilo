-- Hilo B2B: an agency's documents (care plans, GP letters, hospital discharges), encrypted end to end.
--
-- Same design as the family's documents (vault: Senior-App/11-documentos-cifrados-plan), for an organisation:
--  · The organisation key (32 random bytes) locks every document. It is never stored in the clear.
--  · Each browser of the team has its own X25519 key pair; the private key never leaves that browser.
--  · The server keeps the organisation key sealed for each approved browser (org_key_wraps), and once more
--    locked with a recovery code (Argon2id) that the coordinator saves when the folder is made.
--  · A new browser asks for access; a coordinator approves it from a browser that's already in.
--  · Each document has its own key (locked with the organisation key) and its title, type and file name are
--    locked too. The server sees the size, the date, who added it and whose document it is. Nothing else.
-- Only the organisation's staff with the second sign-in step see any of it. Families and Hilo don't.

create function public.is_org_staff(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.org_members m
    where m.org_id = org and m.user_id = auth.uid() and public.staff_mfa_ok()
  );
$$;

create function public.is_org_admin(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.org_members m
    where m.org_id = org and m.user_id = auth.uid() and m.role = 'admin' and public.staff_mfa_ok()
  );
$$;

-- Is this senior one of the organisation's people? (staff can't read people directly)
create function public.is_org_person(person uuid, org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.people p join public.families f on f.id = p.family_id
    where p.id = person and p.role = 'senior' and f.org_id = org
  );
$$;

revoke all on function public.is_org_person(uuid, uuid) from public, anon;
grant execute on function public.is_org_person(uuid, uuid) to authenticated;
revoke all on function public.is_org_staff(uuid) from public, anon;
revoke all on function public.is_org_admin(uuid) from public, anon;
grant execute on function public.is_org_staff(uuid) to authenticated;
grant execute on function public.is_org_admin(uuid) to authenticated;

-- The organisation key, locked with the recovery code: base64(nonce ‖ secretbox), Argon2id salt
create table public.org_vault (
  org_id         uuid primary key references public.organizations (id) on delete cascade,
  recovery_wrap  text not null,
  recovery_salt  text not null,
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now()
);

-- A browser of the team: its public key, and a name to recognise it ("Ana · Chrome on Mac")
create table public.org_devices (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  public_key  text not null,
  name        text not null check (char_length(name) between 1 and 80),
  created_at  timestamptz not null default now(),
  unique (org_id, public_key)
);

-- The organisation key sealed for one approved browser (crypto_box_seal)
create table public.org_key_wraps (
  device_id    uuid primary key references public.org_devices (id) on delete cascade,
  org_id       uuid not null references public.organizations (id) on delete cascade,
  wrapped_key  text not null,
  approved_by  uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);

-- A document about one person
create table public.org_documents (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  person_id   uuid not null references public.people (id) on delete cascade,
  -- the locked file in the org-docs bucket: <org_id>/<random>
  path        text not null unique,
  size        integer not null check (size > 0),
  -- the document's key, locked with the organisation key: base64(nonce ‖ secretbox)
  key_wrap    text not null,
  -- {title, mime, name, by}, locked with the document's key: base64(nonce ‖ secretbox)
  meta        text not null,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);

create index org_documents_person_idx on public.org_documents (person_id, created_at desc);
create index org_devices_org_idx on public.org_devices (org_id);

alter table public.org_vault enable row level security;
alter table public.org_devices enable row level security;
alter table public.org_key_wraps enable row level security;
alter table public.org_documents enable row level security;

-- Vault: the staff read it (to recover with the code); a coordinator makes it, once
create policy "staff read the vault" on public.org_vault
  for select to authenticated using (public.is_org_staff(org_id));
create policy "coordinators make the vault" on public.org_vault
  for insert to authenticated with check (public.is_org_admin(org_id) and created_by = auth.uid());

-- Browsers: the staff see the list; each adds only their own; a coordinator (or its owner) removes one
create policy "staff read devices" on public.org_devices
  for select to authenticated using (public.is_org_staff(org_id));
create policy "staff add their own device" on public.org_devices
  for insert to authenticated with check (public.is_org_staff(org_id) and user_id = auth.uid());
create policy "coordinators or owners remove devices" on public.org_devices
  for delete to authenticated
  using (public.is_org_staff(org_id) and (user_id = auth.uid() or public.is_org_admin(org_id)));

-- Sealed keys: readable by the staff (each opens only with its own browser's private key).
-- A coordinator approves any browser; anyone may seal for their own browser (they had the key or the code).
create policy "staff read wraps" on public.org_key_wraps
  for select to authenticated using (public.is_org_staff(org_id));
create policy "approve a device" on public.org_key_wraps
  for insert to authenticated
  with check (
    public.is_org_staff(org_id)
    and exists (select 1 from public.org_devices d where d.id = device_id and d.org_id = org_key_wraps.org_id)
    and (
      public.is_org_admin(org_id)
      or exists (select 1 from public.org_devices d where d.id = device_id and d.user_id = auth.uid())
    )
  );
create policy "own or coordinator removes a wrap" on public.org_key_wraps
  for delete to authenticated
  using (
    public.is_org_staff(org_id)
    and (
      public.is_org_admin(org_id)
      or exists (select 1 from public.org_devices d where d.id = device_id and d.user_id = auth.uid())
    )
  );

-- Documents: the staff of the person's organisation
create policy "staff read documents" on public.org_documents
  for select to authenticated using (public.is_org_staff(org_id));
create policy "staff add documents" on public.org_documents
  for insert to authenticated
  with check (
    public.is_org_staff(org_id)
    and created_by = auth.uid()
    and split_part(path, '/', 1) = org_id::text
    and public.is_org_person(person_id, org_id)
  );
create policy "staff rename documents" on public.org_documents
  for update to authenticated
  using (public.is_org_staff(org_id))
  with check (public.is_org_staff(org_id));
create policy "coordinators or authors delete documents" on public.org_documents
  for delete to authenticated
  using (public.is_org_staff(org_id) and (created_by = auth.uid() or public.is_org_admin(org_id)));

-- Only the meta can change (a new title)
revoke update on public.org_documents from authenticated;
grant update (meta) on public.org_documents to authenticated;

-- The files: a private bucket of locked bytes, one folder per organisation, 25 MB each
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('org-docs', 'org-docs', false, 26214400, array['application/octet-stream']);

create policy "staff read org docs" on storage.objects
  for select to authenticated
  using (bucket_id = 'org-docs' and public.is_org_staff(((storage.foldername(name))[1])::uuid));
create policy "staff add org docs" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'org-docs' and public.is_org_staff(((storage.foldername(name))[1])::uuid));
create policy "staff delete org docs" on storage.objects
  for delete to authenticated
  using (bucket_id = 'org-docs' and public.is_org_staff(((storage.foldername(name))[1])::uuid));
