-- Hilo: family photos (plan: vault Senior-App/17-fotos-plan, prototype ?moments of 1 Dec 2026).
-- A family member shares a photo; everyone in the family sees it, her too. She can't upload (she only looks and
-- answers). Each person leaves one short note per photo. Every 10 photos become a chapter of photos (an album),
-- on a "Photos" shelf of the Book tab, apart from the chapters of her life written from her talks.
-- Not end-to-end encrypted (decided 1 Dec 2026): a private bucket in the EU, read only by that family, like the
-- story photos. Encrypting would need the family's recovery code before she could see a photo.

-- ── Storage ────────────────────────────────────────────────────────────────

-- Files at '<family_id>/<random>.jpg'
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('family-photos', 'family-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/heic', 'image/webp'])
on conflict (id) do nothing;

create policy "family reads family photos" on storage.objects
  for select to authenticated
  using (bucket_id = 'family-photos' and public.is_family_member(((storage.foldername(name))[1])::uuid));

create policy "members add family photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'family-photos' and public.family_role(((storage.foldername(name))[1])::uuid) = 'member');

create policy "members remove family photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'family-photos' and public.family_role(((storage.foldername(name))[1])::uuid) = 'member');

-- ── Tables ─────────────────────────────────────────────────────────────────

-- A chapter of photos: 10 of them, in the order they were shared
create table public.photo_albums (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null,
  senior_id   uuid not null,
  number      smallint not null check (number >= 1),
  -- null: shown as "Chapter N" until someone names it
  title       text check (char_length(title) between 1 and 120),
  created_at  timestamptz not null default now(),
  unique (senior_id, number),
  unique (id, family_id),
  foreign key (senior_id, family_id) references public.people (id, family_id) on delete cascade
);

create table public.family_photos (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null,
  senior_id   uuid not null,
  -- the family member who shared it
  added_by    uuid not null,
  path        text not null unique,
  caption     text check (char_length(caption) between 1 and 60),
  -- null until it is one of the 10 of a chapter
  album_id    uuid,
  created_at  timestamptz not null default now(),
  unique (id, family_id),
  foreign key (senior_id, family_id) references public.people (id, family_id) on delete cascade,
  foreign key (added_by, family_id) references public.people (id, family_id) on delete cascade,
  foreign key (album_id, family_id) references public.photo_albums (id, family_id) on delete set null (album_id)
);

create index family_photos_senior_created_idx on public.family_photos (senior_id, created_at desc);
create index family_photos_album_idx on public.family_photos (album_id);
create index family_photos_family_idx on public.family_photos (family_id);

-- One short note per person per photo (a family member or her), which they can change
create table public.photo_notes (
  id          uuid primary key default gen_random_uuid(),
  photo_id    uuid not null,
  family_id   uuid not null,
  author_id   uuid not null,
  body        text not null check (char_length(body) between 1 and 40),
  created_at  timestamptz not null default now(),
  unique (photo_id, author_id),
  foreign key (photo_id, family_id) references public.family_photos (id, family_id) on delete cascade,
  foreign key (author_id, family_id) references public.people (id, family_id) on delete cascade
);

create index photo_notes_family_idx on public.photo_notes (family_id);

-- The newest photo each person has seen: the card on Today / her home, and "Mum has seen it"
alter table public.people add column photos_seen_at timestamptz;

-- ── Who can do what ────────────────────────────────────────────────────────

alter table public.photo_albums enable row level security;
alter table public.family_photos enable row level security;
alter table public.photo_notes enable row level security;

-- The whole family reads (her phone too). Writes go through the functions below.
create policy "family reads photo albums" on public.photo_albums
  for select to authenticated using (public.is_family_member(family_id));
create policy "family reads family photos" on public.family_photos
  for select to authenticated using (public.is_family_member(family_id));
create policy "family reads photo notes" on public.photo_notes
  for select to authenticated using (public.is_family_member(family_id));

-- Only the one who shared a photo deletes it (its notes go with it)
create policy "sharer deletes own photo" on public.family_photos
  for delete to authenticated
  using (exists (select 1 from public.people p where p.id = added_by and p.user_id = auth.uid()));

-- ── Functions ──────────────────────────────────────────────────────────────

-- After the file is uploaded to '<family_id>/…': the photo for the family's senior. Returns its id.
-- At most 30 a day per family, so a slip of the finger (or a bug) can't fill the storage.
create function public.add_family_photo(photo_path text, photo_caption text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.people;
  senior uuid;
  new_id uuid;
begin
  select * into me from public.people where user_id = auth.uid() and role = 'member' limit 1;
  if me.id is null or split_part(photo_path, '/', 1) <> me.family_id::text then
    raise exception 'Not allowed';
  end if;
  select id into senior from public.people where family_id = me.family_id and role = 'senior' limit 1;
  if senior is null then
    raise exception 'No senior';
  end if;
  if (select count(*) from public.family_photos where family_id = me.family_id and created_at > now() - interval '1 day') >= 30 then
    raise exception 'Too many photos today';
  end if;
  insert into public.family_photos (family_id, senior_id, added_by, path, caption)
  values (me.family_id, senior, me.id, photo_path, nullif(btrim(photo_caption), ''))
  returning id into new_id;
  -- whoever shares it has seen it
  update public.people set photos_seen_at = now() where id = me.id;
  return new_id;
end;
$$;

-- Her note on a photo, or a family member's: written or changed (one each)
create function public.set_photo_note(photo uuid, note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  fid uuid;
  me uuid;
begin
  select family_id into fid from public.family_photos where id = photo;
  select id into me from public.people where family_id = fid and user_id = auth.uid() limit 1;
  if me is null then
    raise exception 'Not allowed';
  end if;
  insert into public.photo_notes (photo_id, family_id, author_id, body)
  values (photo, fid, me, btrim(note))
  on conflict (photo_id, author_id) do update set body = excluded.body, created_at = now();
end;
$$;

-- "I've seen the photos up to now"
create function public.mark_photos_seen()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.people set photos_seen_at = now() where user_id = auth.uid();
$$;

-- Every 10 photos without a chapter make the next chapter (the oldest 10)
create function public.photos_to_album()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  album uuid;
begin
  -- two photos shared at the same moment must not both make a chapter
  perform pg_advisory_xact_lock(hashtext('photos_to_album' || new.senior_id::text));
  if (select count(*) from public.family_photos where senior_id = new.senior_id and album_id is null) < 10 then
    return null;
  end if;
  insert into public.photo_albums (family_id, senior_id, number)
  values (
    new.family_id,
    new.senior_id,
    coalesce((select max(number) from public.photo_albums where senior_id = new.senior_id), 0) + 1
  )
  returning id into album;
  update public.family_photos set album_id = album
  where id in (
    select id from public.family_photos
    where senior_id = new.senior_id and album_id is null
    order by created_at
    limit 10
  );
  return null;
end;
$$;

create trigger family_photos_to_album
  after insert on public.family_photos
  for each row execute function public.photos_to_album();

revoke all on function public.add_family_photo(text, text) from public, anon;
grant execute on function public.add_family_photo(text, text) to authenticated;
revoke all on function public.set_photo_note(uuid, text) from public, anon;
grant execute on function public.set_photo_note(uuid, text) to authenticated;
revoke all on function public.mark_photos_seen() from public, anon;
grant execute on function public.mark_photos_seen() to authenticated;
revoke all on function public.photos_to_album() from public, anon, authenticated;
