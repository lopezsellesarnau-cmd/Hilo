-- Hilo (Dec 2026): switches the app reads from the server, so a feature can be turned on without a new build.
-- print_enabled: the printed album (off until Arnau's Stripe account is live: KVK first). Arnau flips it here:
--   update public.app_settings set value = 'true' where key = 'print_enabled';

create table public.app_settings (
  key   text primary key,
  value jsonb not null
);

alter table public.app_settings enable row level security;

-- Anyone signed in reads them; only Arnau changes them (SQL Editor)
create policy "signed in read app settings" on public.app_settings
  for select to authenticated using (true);

insert into public.app_settings (key, value) values ('print_enabled', 'false');

-- The server refuses printing too while it's off
create or replace function public.print_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select value = 'true'::jsonb from public.app_settings where key = 'print_enabled'), false);
$$;

revoke all on function public.print_on() from public, anon, authenticated;

create or replace function public.order_book_print(book uuid, album_title text, album_subtitle text, ship_to jsonb)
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
  if not public.print_on() then
    raise exception 'Printing is off';
  end if;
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
