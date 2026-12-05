-- Hilo (Dec 2026): the printed album (plan: vault Senior-App/18-una-app-plan, step 5). Once a family has 30 things
-- in Hilo (photos and pages of their books), they can make an album: what goes in, its cover, a preview, where to
-- send it. The order is saved here; at first Arnau lays it out (InDesign) and orders the print himself (Prodigi),
-- then marks how it's going. Payment (Apple Pay through Stripe) comes later: until then an order is 'requested'.

create table public.print_orders (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families on delete cascade,
  created_by  uuid not null,
  title       text not null check (char_length(title) between 1 and 80),
  subtitle    text check (char_length(subtitle) <= 80),
  -- the books (photo_albums) chosen; the family's photos go in too when `photos` is true
  book_ids    uuid[] not null default '{}',
  photos      boolean not null default true,
  -- name, street, city, postcode, country, phone
  address     jsonb not null,
  status      text not null default 'requested' check (status in ('requested', 'paid', 'printing', 'sent', 'cancelled')),
  price_cents integer,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (created_by, family_id) references public.people (id, family_id) on delete cascade
);

create index print_orders_family_idx on public.print_orders (family_id, created_at desc);

alter table public.print_orders enable row level security;

-- The family's members read their orders; only the server and Arnau change their status
create policy "members read print orders" on public.print_orders
  for select to authenticated using (public.family_role(family_id) = 'member');

-- How many things the family has for an album: photos and written pages
create function public.album_items(fid uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.is_family_member(fid) then
    (select count(*) from public.family_photos where family_id = fid)::int
    + (select count(*) from public.album_pages where family_id = fid)::int
  else 0 end;
$$;

revoke all on function public.album_items(uuid) from public, anon;
grant execute on function public.album_items(uuid) to authenticated;

-- A family member orders the album (needs 30 things)
create function public.order_print(fid uuid, album_title text, album_subtitle text, books uuid[], with_photos boolean, ship_to jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid;
  new_id uuid;
begin
  select id into me from public.people where family_id = fid and user_id = auth.uid() and role = 'member';
  if me is null then
    raise exception 'Not allowed';
  end if;
  if public.album_items(fid) < 30 then
    raise exception 'Not enough yet';
  end if;
  if exists (select 1 from unnest(books) b where not exists (select 1 from public.photo_albums a where a.id = b and a.family_id = fid)) then
    raise exception 'Not this family''s book';
  end if;
  insert into public.print_orders (family_id, created_by, title, subtitle, book_ids, photos, address)
  values (fid, me, trim(album_title), nullif(trim(coalesce(album_subtitle, '')), ''), books, with_photos, ship_to)
  returning id into new_id;
  return new_id;
end;
$$;

revoke all on function public.order_print(uuid, text, text, uuid[], boolean, jsonb) from public, anon;
grant execute on function public.order_print(uuid, text, text, uuid[], boolean, jsonb) to authenticated;
