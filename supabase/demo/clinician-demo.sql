-- Demo organisation data for the clinician timeline (fiction, for investor demos and screenshots).
-- Adds 6 older people ("Demo · …" families) to the organisation of the staff member whose email is
-- target_email, with 90 days of talks, pills, check-ins, family calls, weights, appointments, carers' notes,
-- loneliness checks and a nurse's readings. Also 3 fictional staff (a nurse, two carers) who wrote them.
--
-- The story to show: Dolores Ferrer. Each source alone looks small (a missed evening pill, a "bad" day, a
-- shorter talk, 1 kg less, a carer's note); in the timeline, the last three weeks line up.
--
-- Nobody gets a push, a ring or an email: the demo families have no push tokens, Hilo's calls are off,
-- and the fake accounts use @demo.hilo.invalid (they can't sign in).
-- target_email must be a coordinator (admin) or clinician to open timelines.
-- Run in the SQL Editor after 20261219120000_clinician_timeline.sql. To remove it all, run the block at the end.

do $$
declare
  target_email text := 'YOUR_EMAIL';
  tz constant text := 'Europe/Madrid';
  org uuid;
  my_role text;
  nurse uuid;
  carers uuid[];
  today date := (now() at time zone tz)::date;
  now_local time := (now() at time zone tz)::time;
  cfg jsonb;
  fid uuid;
  senior uuid;
  members uuid[];
  med record;
  t time;
  d int;
  day date;
  recent boolean;
  late boolean;
  p float;
  r float;
  mins int;
  kg numeric;
  wid uuid;
  x jsonb;
  i int := 0;
begin
  perform setseed(0.42);

  select m.org_id, m.role into org, my_role
  from auth.users u join public.org_members m on m.user_id = u.id
  where u.email = target_email
  order by m.created_at limit 1;
  if org is null then raise exception 'No organisation for %', target_email; end if;
  if my_role = 'carer' then
    raise notice '% is a carer: make them admin or clinician to open timelines', target_email;
  end if;
  if exists (select 1 from public.families where org_id = org and name like 'Demo · %') then
    raise exception 'Demo already there: run the removal block at the end first';
  end if;

  -- ── Fictional staff ──
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'nurse.laura@demo.hilo.invalid', '{"provider":"email","providers":["email"]}', '{}', now(), now())
  returning id into nurse;
  insert into public.org_members (org_id, user_id, role, display_name, created_at)
  values (org, nurse, 'clinician', 'Laura Pérez (nurse)', now() - interval '120 days');

  for x in select * from jsonb_array_elements('["Marta Ruiz", "Joan Vidal"]') loop
    insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            lower(replace(x #>> '{}', ' ', '.')) || '@demo.hilo.invalid', '{"provider":"email","providers":["email"]}', '{}', now(), now())
    returning id into wid;
    carers := carers || wid;
    insert into public.org_members (org_id, user_id, role, display_name, created_at)
    values (org, wid, 'carer', x #>> '{}', now() - interval '120 days');
  end loop;

  -- ── The people ──
  -- d = days ago (negative = ahead). adherence = share of doses confirmed. decline = the last 3 weeks slip.
  for cfg in select * from jsonb_array_elements($json$[
    {"name": "Dolores Ferrer", "family": "Ferrer", "members": ["Elena", "Jordi"], "decline": true,
     "adherence": 0.95, "talk": 0.93, "calls_week": 3.5, "kg": 68.4,
     "pills": [{"name": "Enalapril 10 mg", "times": ["09:00"]},
               {"name": "Metformina 850 mg", "times": ["09:00", "21:00"]},
               {"name": "Omeprazol 20 mg", "times": ["09:00"]}],
     "appointments": [{"d": 33, "title": "Análisis de sangre", "place": "Centro de Salud La Fábrica"},
                      {"d": -6, "title": "Endocrinología", "place": "Hospital Virgen de los Lirios, planta 2"}],
     "carer": [{"d": 52, "c": 0, "note": "All good. Talked about the fiestas and her granddaughter."},
               {"d": 26, "c": 0, "note": "Fine. Asked for a new pill box, the old one is broken."},
               {"d": 9, "c": 0, "note": "Sounded tired. Says she sometimes forgets the night pill."},
               {"d": 3, "c": 1, "note": "Didn't answer the first call. Says she isn't hungry lately and sleeps badly."}],
     "lonely": [{"d": 61, "score": 4}, {"d": 4, "score": 7}],
     "clinical": [{"d": 47, "sys": 132, "dia": 78, "pulse": 72, "note": "Routine home visit. Well, walking without help."},
                  {"d": 19, "sys": 138, "dia": 82, "pulse": 76, "kg": 67.4, "note": "Routine visit. No complaints."},
                  {"d": 2, "sys": 151, "dia": 91, "pulse": 88, "kg": 65.6,
                   "note": "Ankles a little swollen. Reviewed the evening dose with her; daughter will set up a weekly pill box. Mention at endocrinology on the 25th."}]},
    {"name": "Josefa Martí", "family": "Martí", "members": [], "decline": false,
     "adherence": 0.9, "talk": 0.88, "calls_week": 0, "kg": 59.2,
     "pills": [{"name": "Levotiroxina 50 mcg", "times": ["08:00"]}],
     "appointments": [{"d": -14, "title": "Oftalmología", "place": "Hospital Virgen de los Lirios"}],
     "carer": [{"d": 40, "c": 1, "note": "Lives alone, no family nearby. Enjoys the talks a lot."},
               {"d": 12, "c": 1, "note": "Asked about the day centre. Sent her the timetable."}],
     "lonely": [{"d": 70, "score": 8}, {"d": 12, "score": 7}],
     "clinical": [{"d": 35, "sys": 124, "dia": 74, "pulse": 70, "note": "Well. Lonely more than ill: day centre suggested."}]},
    {"name": "Vicente Llorens", "family": "Llorens", "members": ["Pau"], "decline": false,
     "adherence": 0.97, "talk": 0.8, "calls_week": 4, "kg": 81.0,
     "pills": [{"name": "Atorvastatina 20 mg", "times": ["21:00"]},
               {"name": "Adiro 100 mg", "times": ["09:00"]}],
     "appointments": [{"d": -21, "title": "Cardiología", "place": "Hospital Virgen de los Lirios, consultas externas"}],
     "carer": [{"d": 20, "c": 0, "note": "Very well. Son visits on Sundays."}],
     "lonely": [{"d": 55, "score": 3}],
     "clinical": [{"d": 28, "sys": 128, "dia": 80, "pulse": 64, "kg": 80.6, "note": "Stable."}]},
    {"name": "Amparo Gil", "family": "Gil", "members": ["Rosa", "Miguel"], "decline": false,
     "adherence": 0.86, "talk": 0.9, "calls_week": 5, "kg": 63.5,
     "pills": [{"name": "Losartán 50 mg", "times": ["09:00"]},
               {"name": "Calcio + vitamina D", "times": ["14:00"]}],
     "appointments": [],
     "carer": [{"d": 15, "c": 0, "note": "Happy, her grandson is staying for the holidays."}],
     "lonely": [{"d": 50, "score": 3}],
     "clinical": [{"d": 22, "sys": 134, "dia": 80, "pulse": 74}]},
    {"name": "Rafael Sanchis", "family": "Sanchis", "members": ["Carla"], "decline": false,
     "adherence": 0.93, "talk": 0.75, "calls_week": 2, "kg": 74.8,
     "pills": [{"name": "Tamsulosina 0,4 mg", "times": ["22:00"]}],
     "appointments": [{"d": -3, "title": "Urología", "place": "Hospital Virgen de los Lirios"}],
     "carer": [],
     "lonely": [{"d": 45, "score": 5}],
     "clinical": []},
    {"name": "Pilar Domènech", "family": "Domènech", "members": ["Núria"], "decline": false,
     "adherence": 0.99, "talk": 0.95, "calls_week": 3, "kg": 55.1,
     "pills": [{"name": "Paracetamol 1 g", "times": ["09:00", "21:00"]}],
     "appointments": [{"d": 10, "title": "Traumatología", "place": "Hospital Virgen de los Lirios"}],
     "carer": [{"d": 30, "c": 1, "note": "Knee better since the physio."}],
     "lonely": [{"d": 33, "score": 4}],
     "clinical": [{"d": 11, "sys": 126, "dia": 76, "pulse": 68, "note": "Knee: walking better. Continue physio."}]}
  ]$json$) loop
    i := i + 1;

    insert into public.families (name, org_id, carer_id, created_at)
    values ('Demo · ' || (cfg ->> 'family'), org, carers[1 + (i % 2)], now() - interval '110 days')
    returning id into fid;

    -- her phone, paired (a fake account that can't sign in)
    insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'senior' || i || '@demo.hilo.invalid', '{"provider":"email","providers":["email"]}', '{}', now(), now())
    returning id into wid;
    insert into public.people (family_id, user_id, role, display_name, timezone, locale, hilo_calls, talk_time, created_at)
    values (fid, wid, 'senior', cfg ->> 'name', tz, 'es', false, null, now() - interval '110 days')
    returning id into senior;

    members := '{}';
    for x in select * from jsonb_array_elements(cfg -> 'members') loop
      insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
              'family' || i || '.' || lower(x #>> '{}') || '@demo.hilo.invalid', '{"provider":"email","providers":["email"]}', '{}', now(), now())
      returning id into wid;
      insert into public.people (family_id, user_id, role, display_name, timezone, locale, created_at)
      values (fid, wid, 'member', x #>> '{}', tz, 'es', now() - interval '110 days')
      returning id into wid;
      members := members || wid;
    end loop;

    for x in select * from jsonb_array_elements(cfg -> 'pills') loop
      insert into public.medications (family_id, person_id, name, times, created_at)
      values (fid, senior, x ->> 'name',
              (select array_agg(v::time) from jsonb_array_elements_text(x -> 'times') v),
              now() - interval '100 days');
    end loop;

    -- ── 90 days, day by day ──
    for d in 0..89 loop
      day := today - d;
      recent := (cfg ->> 'decline')::boolean and d < 21;

      -- talk with Hilo, late morning
      p := (cfg ->> 'talk')::float * case when recent then 0.6 else 1 end;
      if random() < p and (d > 0 or now_local > time '12:00') then
        mins := case when recent then 3 + floor(random() * 5) else 8 + floor(random() * 9) end;
        t := time '11:00' + random() * interval '50 minutes';
        insert into public.talk_sessions (family_id, person_id, locale, started_at, ended_at, answers)
        values (fid, senior, 'es',
                (day + t) at time zone tz,
                (day + t + mins * interval '1 minute') at time zone tz,
                case when recent then 2 + floor(random() * 3) else 5 + floor(random() * 5) end);
      end if;

      -- pills: confirmed or left unconfirmed
      for med in select m.id, m.times from public.medications m where m.person_id = senior loop
        foreach t in array med.times loop
          continue when d = 0 and t > now_local;
          late := t >= time '20:00';
          p := (cfg ->> 'adherence')::float;
          if recent then p := case when late then 0.4 else 0.8 end; end if;
          if random() < p then
            insert into public.medication_events (family_id, medication_id, scheduled_date, scheduled_time, status, confirmed_at, source)
            values (fid, med.id, day, t, 'taken',
                    (day + t + random() * interval '40 minutes') at time zone tz,
                    case when random() < 0.3 then 'talk' else 'app' end);
          end if;
        end loop;
      end loop;

      -- "How are you?" (her own answer)
      if random() < 0.85 and (d > 0 or now_local > time '10:00') then
        r := random();
        insert into public.checkins (family_id, person_id, day, feeling, answered_at)
        values (fid, senior, day,
                case when recent then (case when r < 0.3 then 1 when r < 0.62 then 2 else 3 end)
                     else (case when r < 0.78 then 1 when r < 0.97 then 2 else 3 end) end,
                (day + time '10:30') at time zone tz);
      end if;

      -- family calls and visits
      p := (cfg ->> 'calls_week')::float / 7 * case when recent then 0.3 else 1 end;
      if cardinality(members) > 0 and random() < p and d > 0 then
        insert into public.family_calls (family_id, senior_id, member_id, source, called_at)
        values (fid, senior, members[1 + floor(random() * cardinality(members))::int],
                case when random() < 0.25 then 'talk' else 'button' end,
                (day + time '18:00' + random() * interval '3 hours') at time zone tz);
      end if;

      -- the family weighs her every two weeks
      if d % 14 = 6 and cardinality(members) > 0 then
        kg := (cfg ->> 'kg')::numeric + round((random() * 0.6 - 0.3)::numeric, 1)
              - case when (cfg ->> 'decline')::boolean and d < 45 then round((45 - d) / 45.0 * 2.6, 1) else 0 end;
        insert into public.weights (family_id, person_id, kg, measured_at, source, added_by)
        values (fid, senior, kg, (day + time '09:15') at time zone tz, 'family', members[1]);
      end if;
    end loop;

    for x in select * from jsonb_array_elements(cfg -> 'appointments') loop
      insert into public.appointments (family_id, person_id, title, place, starts_at, added_by)
      values (fid, senior, x ->> 'title', x ->> 'place',
              ((today - (x ->> 'd')::int) + time '10:30') at time zone tz, members[1]);
    end loop;

    for x in select * from jsonb_array_elements(cfg -> 'carer') loop
      insert into public.staff_actions (org_id, person_id, user_id, kind, note, created_at)
      values (org, senior, carers[1 + (x ->> 'c')::int], 'done', x ->> 'note',
              ((today - (x ->> 'd')::int) + time '12:40') at time zone tz);
    end loop;

    for x in select * from jsonb_array_elements(cfg -> 'lonely') loop
      -- three answers 1-3 that add up to the score
      insert into public.loneliness_checks (org_id, person_id, user_id, companionship, left_out, isolated, taken_at)
      values (org, senior, carers[1],
              least(3, greatest(1, (x ->> 'score')::int - 4)),
              least(3, greatest(1, (x ->> 'score')::int - 1 - least(3, greatest(1, (x ->> 'score')::int - 4)))),
              (x ->> 'score')::int - least(3, greatest(1, (x ->> 'score')::int - 4))
                - least(3, greatest(1, (x ->> 'score')::int - 1 - least(3, greatest(1, (x ->> 'score')::int - 4)))),
              ((today - (x ->> 'd')::int) + time '12:45') at time zone tz);
    end loop;

    for x in select * from jsonb_array_elements(cfg -> 'clinical') loop
      wid := null;
      if x ? 'kg' then
        insert into public.weights (family_id, person_id, kg, measured_at, source)
        values (fid, senior, (x ->> 'kg')::numeric, ((today - (x ->> 'd')::int) + time '11:30') at time zone tz, 'clinic')
        returning id into wid;
      end if;
      insert into public.clinical_notes (org_id, person_id, user_id, note, systolic, diastolic, pulse, weight_id, taken_at, created_at)
      values (org, senior, nurse, x ->> 'note', (x ->> 'sys')::int, (x ->> 'dia')::int, (x ->> 'pulse')::int, wid,
              ((today - (x ->> 'd')::int) + time '11:30') at time zone tz,
              ((today - (x ->> 'd')::int) + time '11:30') at time zone tz);
    end loop;
  end loop;

  raise notice 'Demo added to organisation %', org;
end;
$$;

-- ── Remove the demo (run on its own) ──
-- delete from public.families where name like 'Demo · %';
-- delete from auth.users where email like '%@demo.hilo.invalid';
