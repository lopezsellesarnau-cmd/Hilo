-- Hilo B2B: Today as "the day so far" for the whole organisation.
--
-- The staff web's Today used to be a list of alerts. Coordinators also want to see the day moving: who has
-- talked with Hilo, how the pills are going, what happened (talks, family calls, the team's Done, a pill not
-- confirmed) and what comes next (Hilo's calls still to make, pills later today). Like staff_signals this
-- gives times and counts, never what anyone said: a talk is its time, its length and the day's
-- feeling (1 good, 2 so-so, 3 bad).
--
-- Each person's day is their own local day (their timezone). A pill counts as not confirmed one hour after
-- it was due; before that it's still "on its way".

create function public.staff_today()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with seniors as (
    select p.id, p.display_name, p.family_id, p.timezone as tz, p.talk_time, p.user_id is not null as paired,
           (now() at time zone p.timezone)::date as today,
           ((now() at time zone p.timezone)::date)::timestamp at time zone p.timezone as midnight
    from public.people p
    where p.role = 'senior'
      and public.is_org_staff_for_family(p.family_id)
  ),

  talks as (
    select s.id as person_id, t.started_at,
           round(extract(epoch from (coalesce(t.ended_at, t.started_at) - t.started_at)) / 60)::int as minutes
    from seniors s
    join public.talk_sessions t on t.person_id = s.id and t.started_at >= s.midnight
  ),

  feel as (
    select s.id as person_id, c.feeling
    from seniors s
    join public.checkins c on c.person_id = s.id and c.day = s.today
  ),

  doses as (
    select s.id as person_id, ((s.today + d.dose_time) at time zone s.tz) as due_at,
           exists (
             select 1 from public.medication_events e
             where e.medication_id = m.id and e.scheduled_date = s.today
               and e.scheduled_time = d.dose_time and e.status = 'taken'
           ) as taken
    from seniors s
    join public.medications m on m.person_id = s.id and m.active
    cross join lateral unnest(m.times) as d(dose_time)
    where extract(isodow from s.today)::smallint = any (m.weekdays)
      and (m.created_at at time zone s.tz)::date <= s.today
  ),

  events as (
    select t.started_at as at, 'talk' as kind, t.person_id, t.minutes, null::text as by, f.feeling
    from talks t left join feel f on f.person_id = t.person_id
    union all
    select c.called_at, 'call', c.senior_id, null, m.display_name, null
    from seniors s
    join public.family_calls c on c.senior_id = s.id and c.called_at >= s.midnight
    left join public.people m on m.id = c.member_id
    union all
    select a.created_at, 'done', a.person_id, null, om.display_name, null
    from seniors s
    join public.staff_actions a on a.person_id = s.id and a.created_at >= s.midnight
    join public.families fa on fa.id = s.family_id and fa.org_id = a.org_id
    left join public.org_members om on om.org_id = a.org_id and om.user_id = a.user_id
    union all
    select d.due_at, 'missed', d.person_id, null, null, null
    from doses d
    where not d.taken and d.due_at <= now() - interval '1 hour'
  )

  select jsonb_build_object(
    'now', now(),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'paired', s.paired,
        'talked', exists (select 1 from talks t where t.person_id = s.id),
        'feeling', (select f.feeling from feel f where f.person_id = s.id)
      ))
      from seniors s
    ), '[]'),
    'pills', jsonb_build_object(
      'due', (select count(*) from doses d where d.due_at <= now()),
      'taken', (select count(*) from doses d where d.due_at <= now() and d.taken),
      'later', (select count(*) from doses d where d.due_at > now())
    ),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'at', e.at, 'kind', e.kind, 'person', e.person_id, 'minutes', e.minutes, 'by', e.by, 'feeling', e.feeling
      ) order by e.at desc)
      from (select * from events order by at desc limit 80) e
    ), '[]'),
    -- What's still to come today: Hilo's calls to people who haven't talked yet, and pills by the hour
    'next', coalesce((
      select jsonb_agg(x.item order by x.at)
      from (
        select ((s.today + s.talk_time) at time zone s.tz) as at,
               jsonb_build_object('at', (s.today + s.talk_time) at time zone s.tz, 'kind', 'talk', 'person', s.id) as item
        from seniors s
        where s.paired and s.talk_time is not null
          and (s.today + s.talk_time) at time zone s.tz > now()
          and not exists (select 1 from talks t where t.person_id = s.id)
        union all
        select date_trunc('hour', d.due_at),
               jsonb_build_object('at', date_trunc('hour', d.due_at), 'kind', 'pills', 'count', count(*))
        from doses d
        where d.due_at > now()
        group by date_trunc('hour', d.due_at)
      ) x
    ), '[]')
  );
$$;

revoke all on function public.staff_today() from public, anon;
grant execute on function public.staff_today() to authenticated;
