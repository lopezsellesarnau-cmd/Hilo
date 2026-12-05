-- Hilo (Dec 2026, Arnau): the book comes first. "+ Libro" makes it with a name; then every photo and every
-- written page goes into that book, the one in progress. At 30 things (photos + pages) it closes, the Fotos page
-- empties, and the next "+ Libro" starts another. A closed book of 30 can be printed. The cover is a photo the
-- family chooses. No more automatic chapters of 10 photos. Plan: vault Senior-App/18-una-app-plan, steps 4-5.

alter table public.photo_albums add column closed_at timestamptz;
alter table public.photo_albums add column cover_path text;

drop trigger if exists family_photos_to_album on public.family_photos;

-- How many things a book has (photos + written pages). For the server only.
create function public.book_items(book uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from public.family_photos where album_id = book)::int
       + (select count(*) from public.album_pages where album_id = book)::int;
$$;

revoke all on function public.book_items(uuid) from public, anon, authenticated;

-- A book with 30 things closes
create function public.close_full_book(book uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.photo_albums set closed_at = now()
  where id = book and closed_at is null and public.book_items(book) >= 30;
$$;

revoke all on function public.close_full_book(uuid) from public, anon, authenticated;

create function public.pages_close_book()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.close_full_book(new.album_id);
  return null;
end;
$$;

create trigger album_pages_close_book
  after insert on public.album_pages
  for each row execute function public.pages_close_book();

-- The book in progress for a grandparent: the newest one still open (null: none, "+ Libro" first)
create function public.current_book(senior uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.id from public.photo_albums a
  where a.senior_id = senior and a.closed_at is null and public.is_family_member(a.family_id)
  order by a.number desc
  limit 1;
$$;

revoke all on function public.current_book(uuid) from public, anon;
grant execute on function public.current_book(uuid) to authenticated;

-- A photo into a book (the one in progress), by a member of its family
create function public.add_book_photo(book uuid, photo_path text, photo_caption text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.photo_albums;
  me uuid;
  new_id uuid;
begin
  select * into b from public.photo_albums where id = book;
  if b.id is null or b.closed_at is not null then
    raise exception 'No open book';
  end if;
  select id into me from public.people where family_id = b.family_id and user_id = auth.uid() and role = 'member';
  if me is null or split_part(photo_path, '/', 1) <> b.family_id::text then
    raise exception 'Not allowed';
  end if;
  if (select count(*) from public.family_photos where family_id = b.family_id and created_at > now() - interval '1 day') >= 30 then
    raise exception 'Too many photos today';
  end if;
  insert into public.family_photos (family_id, senior_id, added_by, path, caption, album_id)
  values (b.family_id, b.senior_id, me, photo_path, nullif(btrim(photo_caption), ''), b.id)
  returning id into new_id;
  -- whoever shares it has seen it
  update public.people set photos_seen_at = now() where id = me;
  perform public.close_full_book(b.id);
  return new_id;
end;
$$;

revoke all on function public.add_book_photo(uuid, text, text) from public, anon;
grant execute on function public.add_book_photo(uuid, text, text) to authenticated;

-- The book's cover: a photo the family chose (uploaded to their folder of the photos bucket)
create function public.set_book_cover(book uuid, cover text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  fid uuid;
begin
  select family_id into fid from public.photo_albums where id = book;
  if fid is null or public.family_role(fid) is distinct from 'member' or split_part(cover, '/', 1) <> fid::text then
    raise exception 'Not allowed';
  end if;
  update public.photo_albums set cover_path = cover where id = book;
end;
$$;

revoke all on function public.set_book_cover(uuid, text) from public, anon;
grant execute on function public.set_book_cover(uuid, text) to authenticated;

-- Printing a book: a closed one, with its 30
create function public.order_book_print(book uuid, album_title text, album_subtitle text, ship_to jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.photo_albums;
  me uuid;
  new_id uuid;
begin
  select * into b from public.photo_albums where id = book;
  select id into me from public.people where family_id = b.family_id and user_id = auth.uid() and role = 'member';
  if b.id is null or me is null then
    raise exception 'Not allowed';
  end if;
  if public.book_items(b.id) < 30 then
    raise exception 'Not enough yet';
  end if;
  insert into public.print_orders (family_id, created_by, title, subtitle, book_ids, photos, address)
  values (b.family_id, me, trim(album_title), nullif(trim(coalesce(album_subtitle, '')), ''), array[b.id], true, ship_to)
  returning id into new_id;
  return new_id;
end;
$$;

revoke all on function public.order_book_print(uuid, text, text, jsonb) from public, anon;
grant execute on function public.order_book_print(uuid, text, text, jsonb) to authenticated;

-- ── What's there already ──────────────────────────────────────────────────────
-- Photos with no book: into a first book named like their family, for each grandparent who has none
insert into public.photo_albums (family_id, senior_id, number, title)
select distinct on (p.senior_id) p.family_id, p.senior_id, 1, f.name
from public.family_photos p
join public.families f on f.id = p.family_id
where p.album_id is null
  and not exists (select 1 from public.photo_albums a where a.senior_id = p.senior_id);

-- ...or into that grandparent's newest book
update public.family_photos p
set album_id = (select a.id from public.photo_albums a where a.senior_id = p.senior_id order by a.number desc limit 1)
where p.album_id is null;

-- Only each grandparent's newest book stays in progress; a full one closes
update public.photo_albums a set closed_at = now()
where a.closed_at is null and exists (select 1 from public.photo_albums b where b.senior_id = a.senior_id and b.number > a.number);
update public.photo_albums a set closed_at = now()
where a.closed_at is null and public.book_items(a.id) >= 30;
