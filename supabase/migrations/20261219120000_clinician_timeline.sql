-- Hilo B2B, the clinician's side: one timeline per person that puts together what today lives in different hands.
--
-- Today the picture of an older person's health is split up. Her pills and how she says she feels are on her
-- phone, her weight and her medical appointments are with her family, the carers' notes are on Today, the
-- loneliness check is on Person, and the nurse's own readings are on paper. Nobody sees all of it at once.
-- staff_open_timeline(person) returns all of it for one person, day by day, with where each thing came from.
--
-- Facts and sources only. Hilo does not interpret, score or diagnose (MDR / AI Act: no medical advice).
-- Comparisons ("pills confirmed 91 % → 64 %") are arithmetic on what was recorded, done in the web.
--
-- Who: a new staff role, 'clinician' (the organisation's nurse or doctor), and the coordinators ('admin').
-- Carers keep seeing what they saw before. Like the rest of staff: second step (aal2) required, and opening a
-- timeline is written to staff_access_log ('timeline').
--
-- New data: clinical_notes, written by clinicians (a note, blood pressure, pulse, weight). A weight taken at
-- the clinic is also saved in weights (source 'clinic'), so her family sees it on their side too.
--
-- Before a real pilot: weight, appointments and medication names were family-only. The organisation's consent
-- text (consent.tsx, orgPoints) has to say a clinician of the organisation sees them.

-- ── Roles and sources ───────────────────────────────────────────────────

alter table public.org_members drop constraint org_members_role_check;
alter table public.org_members
  add constraint org_members_role_check check (role in ('admin', 'carer', 'clinician'));

alter table public.staff_access_log drop constraint staff_access_log_what_check;
alter table public.staff_access_log
  add constraint staff_access_log_what_check check (what in ('person', 'report', 'timeline'));

alter table public.weights drop constraint weights_source_check;
alter table public.weights
  add constraint weights_source_check check (source in ('family', 'talk', 'scale', 'clinic'));

-- A clinician or coordinator of the organisation this family belongs to, after the second step
create function public.is_clinician_for_family(fid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.families f
    join public.org_members m on m.org_id = f.org_id
    where f.id = fid and m.user_id = auth.uid() and m.role in ('admin', 'clinician') and public.staff_mfa_ok()
  );
$$;

revoke all on function public.is_clinician_for_family(uuid) from public, anon;
grant execute on function public.is_clinician_for_family(uuid) to authenticated;

-- ── Clinical notes ──────────────────────────────────────────────────────

create table public.clinical_notes (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  person_id   uuid not null references public.people (id) on delete cascade,
  -- the clinician; kept as null if their account is deleted
  user_id     uuid references auth.users (id) on delete set null,
  note        text check (char_length(note) between 1 and 1000),
  systolic    smallint check (systolic between 60 and 260),
  diastolic   smallint check (diastolic between 30 and 160),
  pulse       smallint check (pulse between 30 and 220),
  -- the weight taken with this note lives in weights (her family sees it); gone if they delete it there
  weight_id   uuid references public.weights (id) on delete set null,
  -- when it was taken (a visit can be written up later the same day)
  taken_at    timestamptz not null default now(),
  created_at  timestamptz not null default now(),
  check ((systolic is null) = (diastolic is null)),
  check (note is not null or systolic is not null or pulse is not null or weight_id is not null)
);

create index clinical_notes_person_taken_idx on public.clinical_notes (person_id, taken_at desc);
create index clinical_notes_org_idx on public.clinical_notes (org_id);

-- No policies: read only through staff_open_timeline (logged), written only through the functions below
alter table public.clinical_notes enable row level security;
revoke all on public.clinical_notes from anon, authenticated;

create function public.clinician_add_note(
  person uuid,
  note text default null,
  systolic int default null,
  diastolic int default null,
  pulse int default null,
  kg numeric default null,
  taken_at timestamptz default now()
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  fid uuid;
  org uuid;
  wid uuid;
  nid uuid;
begin
  select p.family_id, f.org_id into fid, org
  from public.people p join public.families f on f.id = p.family_id
  where p.id = person and p.role = 'senior';
  if fid is null or not public.is_clinician_for_family(fid) then
    raise exception 'Not your organisation';
  end if;
  if taken_at > now() + interval '5 minutes' or taken_at < now() - interval '30 days' then
    raise exception 'Taken in the last 30 days';
  end if;
  note := nullif(btrim(note), '');

  if kg is not null then
    insert into public.weights (family_id, person_id, kg, measured_at, source)
    values (fid, person, kg, taken_at, 'clinic')
    returning id into wid;
  end if;

  insert into public.clinical_notes (org_id, person_id, user_id, note, systolic, diastolic, pulse, weight_id, taken_at)
  values (org, person, auth.uid(), note, systolic, diastolic, pulse, wid, taken_at)
  returning id into nid;
  return nid;
end;
$$;

-- Undo: only your own note, the same day (like staff_undo); its weight goes with it
create function public.clinician_undo_note(note_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  n public.clinical_notes;
begin
  select * into n from public.clinical_notes where id = note_id;
  if n.id is null or n.user_id is distinct from auth.uid() or n.created_at < now() - interval '18 hours'
     or not exists (
       select 1 from public.org_members m
       where m.org_id = n.org_id and m.user_id = auth.uid() and m.role in ('admin', 'clinician')
         and public.staff_mfa_ok()
     ) then
    raise exception 'Not yours to undo';
  end if;
  delete from public.clinical_notes where id = n.id;
  if n.weight_id is not null then
    delete from public.weights where id = n.weight_id and source = 'clinic';
  end if;
end;
$$;

revoke all on function public.clinician_add_note(uuid, text, int, int, int, numeric, timestamptz) from public, anon;
revoke all on function public.clinician_undo_note(uuid) from public, anon;
grant execute on function public.clinician_add_note(uuid, text, int, int, int, numeric, timestamptz) to authenticated;
grant execute on function public.clinician_undo_note(uuid) to authenticated;

-- ── The timeline ────────────────────────────────────────────────────────
--
-- staff_open_timeline(person, days) → jsonb, for her last `days` local days (today included):
--   person        name, since, paired, timezone
--   days[]        per day: talks, minutes, due, taken (pills), feeling (1-3, her own answer), calls
--   missed[]      each past dose not confirmed: day, time, pill name
--   medications[] what she takes now (as the family wrote it), and since when
--   weights[]     the last 365 days (longer than the range, for the trend), with source
--   appointments[] from the range's start to 90 days ahead
--   calls[]       family calls/visits: when, who, how it was recorded
--   carer_notes[] Today's "Save · done" lines
--   loneliness[]  UCLA-3 scores (3-9)
--   clinical[]    clinicians' notes and readings; `mine_undo` when the caller can still undo it
-- Opening it is logged once per minute, like the person page.

create function public.staff_open_timeline(person uuid, days int default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  tz text;
  fid uuid;
  org uuid;
  today date;
  first date;
  since timestamptz;
  result jsonb;
begin
  select p.timezone, p.family_id, f.org_id into tz, fid, org
  from public.people p join public.families f on f.id = p.family_id
  where p.id = person and p.role = 'senior';
  if fid is null or not public.is_clinician_for_family(fid) then
    raise exception 'Not your organisation';
  end if;
  if days not between 7 and 120 then
    raise exception 'Between 7 and 120 days';
  end if;

  today := (now() at time zone tz)::date;
  first := today - (days - 1);
  since := first::timestamp at time zone tz;

  with range as (
    select d::date as day from generate_series(first, today, interval '1 day') d
  ),
  talks as (
    select (t.started_at at time zone tz)::date as day,
           count(*)::int as n,
           round(sum(extract(epoch from (coalesce(t.ended_at, t.started_at) - t.started_at))) / 60)::int as minutes
    from public.talk_sessions t
    where t.person_id = person and t.started_at >= since
    group by 1
  ),
  doses as (
    select r.day, m.id as medication_id, m.name, dose_time
    from range r
    join public.medications m on m.person_id = person and m.active
    cross join lateral unnest(m.times) as dose_time
    where extract(isodow from r.day)::smallint = any (m.weekdays)
      and (m.created_at at time zone tz)::date <= r.day
      and (r.day < today or dose_time <= (now() at time zone tz)::time)
  ),
  dose_status as (
    select x.*, exists (
      select 1 from public.medication_events e
      where e.medication_id = x.medication_id and e.scheduled_date = x.day
        and e.scheduled_time = x.dose_time and e.status = 'taken'
    ) as taken
    from doses x
  ),
  pills as (
    select day, count(*)::int as due, count(*) filter (where taken)::int as taken
    from dose_status group by day
  ),
  calls as (
    select (c.called_at at time zone tz)::date as day, count(*)::int as n
    from public.family_calls c
    where c.senior_id = person and c.called_at >= since
    group by 1
  )
  select jsonb_build_object(
    'person', (
      select jsonb_build_object('name', p.display_name, 'since', p.created_at, 'paired', p.user_id is not null,
                                'timezone', p.timezone)
      from public.people p where p.id = person
    ),
    'today', today,
    'days', (
      select jsonb_agg(jsonb_build_object(
        'day', r.day,
        'talks', coalesce(t.n, 0),
        'minutes', coalesce(t.minutes, 0),
        'due', coalesce(p.due, 0),
        'taken', coalesce(p.taken, 0),
        'feeling', k.feeling,
        'calls', coalesce(c.n, 0)
      ) order by r.day)
      from range r
      left join talks t on t.day = r.day
      left join pills p on p.day = r.day
      left join calls c on c.day = r.day
      left join public.checkins k on k.person_id = person and k.day = r.day
    ),
    'missed', coalesce((
      select jsonb_agg(jsonb_build_object('day', s.day, 'time', to_char(s.dose_time, 'HH24:MI'), 'name', s.name)
                       order by s.day, s.dose_time)
      from dose_status s where not s.taken
    ), '[]'),
    'medications', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', m.name,
        'times', (select jsonb_agg(to_char(x, 'HH24:MI') order by x) from unnest(m.times) x),
        'weekdays', to_jsonb(m.weekdays),
        'since', m.created_at
      ) order by m.created_at)
      from public.medications m where m.person_id = person and m.active
    ), '[]'),
    'weights', coalesce((
      select jsonb_agg(jsonb_build_object('at', w.measured_at, 'kg', w.kg, 'source', w.source) order by w.measured_at)
      from public.weights w
      where w.person_id = person and w.measured_at >= now() - interval '365 days'
    ), '[]'),
    'appointments', coalesce((
      select jsonb_agg(jsonb_build_object('at', a.starts_at, 'title', a.title, 'place', a.place) order by a.starts_at)
      from public.appointments a
      where a.person_id = person and a.starts_at >= since and a.starts_at < now() + interval '90 days'
    ), '[]'),
    'calls', coalesce((
      select jsonb_agg(jsonb_build_object('at', c.called_at, 'by', m.display_name, 'source', c.source)
                       order by c.called_at)
      from public.family_calls c
      left join public.people m on m.id = c.member_id
      where c.senior_id = person and c.called_at >= since
    ), '[]'),
    'carer_notes', coalesce((
      select jsonb_agg(jsonb_build_object('at', a.created_at, 'by', om.display_name, 'note', a.note) order by a.created_at)
      from public.staff_actions a
      left join public.org_members om on om.org_id = a.org_id and om.user_id = a.user_id
      where a.person_id = person and a.org_id = org and a.created_at >= since
    ), '[]'),
    'loneliness', coalesce((
      select jsonb_agg(jsonb_build_object('at', l.taken_at, 'by', om.display_name, 'score', l.score) order by l.taken_at)
      from public.loneliness_checks l
      left join public.org_members om on om.org_id = l.org_id and om.user_id = l.user_id
      where l.person_id = person and l.org_id = org
    ), '[]'),
    'clinical', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id,
        'at', n.taken_at,
        'by', om.display_name,
        'note', n.note,
        'systolic', n.systolic,
        'diastolic', n.diastolic,
        'pulse', n.pulse,
        'kg', w.kg,
        'mine_undo', n.user_id = auth.uid() and n.created_at > now() - interval '18 hours'
      ) order by n.taken_at)
      from public.clinical_notes n
      left join public.org_members om on om.org_id = n.org_id and om.user_id = n.user_id
      left join public.weights w on w.id = n.weight_id
      where n.person_id = person and n.org_id = org
        and n.taken_at >= least(since, now() - interval '365 days')
    ), '[]')
  ) into result;

  perform public.log_staff_access(org, person, 'timeline');
  return result;
end;
$$;

revoke all on function public.staff_open_timeline(uuid, int) from public, anon;
grant execute on function public.staff_open_timeline(uuid, int) to authenticated;
