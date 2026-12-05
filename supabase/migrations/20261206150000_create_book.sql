-- Hilo (Dec 2026): "+ Libro" on Fotos makes a book with a name. A book is a photo album (photo_albums): it starts
-- with no photos, its pages are written by the family, and the next 10 photos of that grandparent go into it
-- (photos_to_album reuses the newest album with no photos, 20261206140000_open_chapter_book).

create function public.create_book(senior uuid, book_title text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  fid uuid;
  book uuid;
begin
  select family_id into fid from public.people where id = senior and role = 'senior';
  if fid is null or not public.is_family_member(fid) then
    raise exception 'Not allowed';
  end if;
  if char_length(trim(coalesce(book_title, ''))) not between 1 and 120 then
    raise exception 'Bad title';
  end if;
  perform pg_advisory_xact_lock(hashtext('photos_to_album' || senior::text));
  insert into public.photo_albums (family_id, senior_id, number, title)
  values (fid, senior, coalesce((select max(number) from public.photo_albums where senior_id = senior), 0) + 1, trim(book_title))
  returning id into book;
  return book;
end;
$$;

revoke all on function public.create_book(uuid, text) from public, anon;
grant execute on function public.create_book(uuid, text) to authenticated;
