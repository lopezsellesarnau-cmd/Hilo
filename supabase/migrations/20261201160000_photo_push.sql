-- Hilo: a push when the family shares a photo (plan: vault Senior-App/17-fotos-plan, step 5).
-- The family's phones already have push_tokens. Her phone gets its own table: quiet-alert, ring-scheduled and talk
-- send to every push_token of a family (alerts about her), and those must never reach her own phone.

create table public.senior_push_tokens (
  -- APNs device token of her phone
  token       text primary key check (char_length(token) between 16 and 200),
  user_id     uuid not null references auth.users on delete cascade,
  family_id   uuid not null references public.families on delete cascade,
  senior_id   uuid not null,
  locale      text not null default 'es' check (locale in ('es', 'en', 'nl')),
  updated_at  timestamptz not null default now(),
  foreign key (senior_id, family_id) references public.people (id, family_id) on delete cascade
);

create index senior_push_tokens_family_idx on public.senior_push_tokens (family_id);

-- Only the server (service role) reads it
alter table public.senior_push_tokens enable row level security;

-- Her phone saves its token (the anonymous sign-in linked to her row)
create function public.save_senior_push_token(device_token text, phone_locale text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.people;
begin
  select * into me from public.people where user_id = auth.uid() and role = 'senior' limit 1;
  if me.id is null then
    raise exception 'Not her phone';
  end if;
  insert into public.senior_push_tokens (token, user_id, family_id, senior_id, locale)
  values (device_token, auth.uid(), me.family_id, me.id, coalesce(nullif(phone_locale, ''), 'es'))
  on conflict (token) do update set
    user_id    = excluded.user_id,
    family_id  = excluded.family_id,
    senior_id  = excluded.senior_id,
    locale     = excluded.locale,
    updated_at = now();
end;
$$;

revoke all on function public.save_senior_push_token(text, text) from public, anon;
grant execute on function public.save_senior_push_token(text, text) to authenticated;

-- When the photo's push went out: the photo-added function sends it once, even if called twice
alter table public.family_photos add column pushed_at timestamptz;
