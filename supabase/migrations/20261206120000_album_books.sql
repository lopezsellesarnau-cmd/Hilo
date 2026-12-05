-- Hilo (Dec 2026): each photo album has a book the whole family writes. Someone writes a page (by hand, or Hilo
-- writes it from what they say), then passes the pen to someone else ("@Carla"), who is told it's their turn.
-- Plan: vault Senior-App/18-una-app-plan, step 4.

create table public.album_pages (
  id          uuid primary key default gen_random_uuid(),
  album_id    uuid not null,
  family_id   uuid not null,
  author_id   uuid not null,
  body        text not null check (char_length(body) between 1 and 6000),
  -- 'hand': typed; 'hilo': Hilo wrote it from what they said (they read it before saving)
  written     text not null default 'hand' check (written in ('hand', 'hilo')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (album_id, family_id) references public.photo_albums (id, family_id) on delete cascade,
  foreign key (author_id, family_id) references public.people (id, family_id) on delete cascade
);

create index album_pages_album_idx on public.album_pages (album_id, created_at);
create index album_pages_family_idx on public.album_pages (family_id);

-- Whose turn it is to write in an album (one at a time; nobody: the row goes)
create table public.album_turns (
  album_id    uuid primary key,
  family_id   uuid not null,
  person_id   uuid not null,
  asked_by    uuid not null,
  asked_at    timestamptz not null default now(),
  -- when the "your turn" push went out (page-turn function): once per turn
  pushed_at   timestamptz,
  foreign key (album_id, family_id) references public.photo_albums (id, family_id) on delete cascade,
  foreign key (person_id, family_id) references public.people (id, family_id) on delete cascade,
  foreign key (asked_by, family_id) references public.people (id, family_id) on delete cascade
);

create index album_turns_person_idx on public.album_turns (person_id);

alter table public.album_pages enable row level security;
alter table public.album_turns enable row level security;

-- The whole family reads (a grandparent's phone too). Writes go through the functions below.
create policy "family reads album pages" on public.album_pages
  for select to authenticated using (public.is_family_member(family_id));
create policy "family reads album turns" on public.album_turns
  for select to authenticated using (public.is_family_member(family_id));

-- Writes a page in an album, as the person this user is in that family, and passes the pen (or not: null).
-- Whoever had the turn and wrote, gives it away; passing to nobody clears it.
create function public.write_album_page(album uuid, page text, by_hilo boolean, next_person uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  fid uuid;
  me uuid;
  new_id uuid;
begin
  select family_id into fid from public.photo_albums where id = album;
  if fid is null then
    raise exception 'No album';
  end if;
  select id into me from public.people where family_id = fid and user_id = auth.uid() limit 1;
  if me is null then
    raise exception 'Not allowed';
  end if;
  if next_person is not null and not exists (select 1 from public.people where id = next_person and family_id = fid) then
    raise exception 'Not in this family';
  end if;

  insert into public.album_pages (album_id, family_id, author_id, body, written)
  values (album, fid, me, page, case when by_hilo then 'hilo' else 'hand' end)
  returning id into new_id;

  if next_person is null or next_person = me then
    delete from public.album_turns where album_id = album;
  else
    insert into public.album_turns (album_id, family_id, person_id, asked_by)
    values (album, fid, next_person, me)
    on conflict (album_id) do update set person_id = excluded.person_id, asked_by = excluded.asked_by, asked_at = now(), pushed_at = null;
  end if;
  return new_id;
end;
$$;

revoke all on function public.write_album_page(uuid, text, boolean, uuid) from public, anon;
grant execute on function public.write_album_page(uuid, text, boolean, uuid) to authenticated;

-- Its author changes or deletes their own page (an empty text deletes it)
create function public.edit_album_page(page_id uuid, page text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.album_pages a join public.people p on p.id = a.author_id
    where a.id = page_id and p.user_id = auth.uid()
  ) then
    raise exception 'Not allowed';
  end if;
  if coalesce(trim(page), '') = '' then
    delete from public.album_pages where id = page_id;
  else
    update public.album_pages set body = page, updated_at = now() where id = page_id;
  end if;
end;
$$;

revoke all on function public.edit_album_page(uuid, text) from public, anon;
grant execute on function public.edit_album_page(uuid, text) to authenticated;

