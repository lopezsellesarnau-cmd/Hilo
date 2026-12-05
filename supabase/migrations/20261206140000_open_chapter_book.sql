-- Hilo (Dec 2026): the book can be written from the first photo, not only once a chapter has its 10.
-- The chapter that's still filling up gets its album row as soon as someone opens its book ("Libro" on Fotos),
-- and when the 10th photo arrives the photos go into that same album instead of a new one, so its pages and its
-- photos end up together. Plan: vault Senior-App/18-una-app-plan, step 4.

-- The album of the chapter in progress for this grandparent (the newest with no photos yet), made if needed
create function public.open_chapter_album(senior uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  fid uuid;
  album uuid;
begin
  select family_id into fid from public.people where id = senior and role = 'senior';
  if fid is null or not public.is_family_member(fid) then
    raise exception 'Not allowed';
  end if;
  perform pg_advisory_xact_lock(hashtext('photos_to_album' || senior::text));
  select a.id into album from public.photo_albums a
  where a.senior_id = senior and not exists (select 1 from public.family_photos p where p.album_id = a.id)
  order by a.number desc
  limit 1;
  if album is null then
    insert into public.photo_albums (family_id, senior_id, number)
    values (fid, senior, coalesce((select max(number) from public.photo_albums where senior_id = senior), 0) + 1)
    returning id into album;
  end if;
  return album;
end;
$$;

revoke all on function public.open_chapter_album(uuid) from public, anon;
grant execute on function public.open_chapter_album(uuid) to authenticated;

-- Every 10 photos without a chapter make the next chapter: the one already open (its book started), or a new one
create or replace function public.photos_to_album()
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
  select a.id into album from public.photo_albums a
  where a.senior_id = new.senior_id and not exists (select 1 from public.family_photos p where p.album_id = a.id)
  order by a.number desc
  limit 1;
  if album is null then
    insert into public.photo_albums (family_id, senior_id, number)
    values (
      new.family_id,
      new.senior_id,
      coalesce((select max(number) from public.photo_albums where senior_id = new.senior_id), 0) + 1
    )
    returning id into album;
  end if;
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
