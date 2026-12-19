import { useCallback, useEffect, useState } from 'react';

import type { Place } from '@/lib/place';
import { supabase } from '@/lib/supabase';

import type { StaffRole } from './session';

/** One row of staff_people(): only the safe columns (see the organizations migration). */
export type StaffPerson = {
  id: string;
  family_id: string;
  role: 'senior' | 'member';
  display_name: string;
  timezone: string;
  locale: string;
  paired: boolean;
  created_at: string;
};

/** One row of staff_signals(): one alert for one person (rules in the staff_signals migration). */
export type StaffSignal = {
  person_id: string;
  kind: 'no_talk' | 'pills' | 'no_family' | 'feels_bad';
  /** no_talk / no_family: days; pills: doses not confirmed yesterday; feels_bad: days she said "bad" */
  value: number;
  /** pills: doses due yesterday; feels_bad: 7 (the days looked at) */
  total: number | null;
  /** no_talk / no_family: the last talk or call (null if there never was one); feels_bad: her last "bad" */
  since: string | null;
};

type Loaded<T> = { data: T | null; error: boolean; reload: () => void };

/** Calls a staff function (security definer, RLS-safe) and keeps its rows; "Try again" calls it again. */
function useStaffRpc<T>(fn: 'staff_people' | 'staff_signals' | 'staff_people_overview'): Loaded<T[]> {
  const [data, setData] = useState<T[] | null>(null);
  const [error, setError] = useState(false);
  // "Try again" bumps this, which runs the effect again
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    supabase.rpc(fn).then(({ data: rows, error: e }) => {
      if (!live) return;
      setError(!!e);
      if (!e) setData((rows ?? []) as T[]);
    });
    return () => {
      live = false;
    };
  }, [fn, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  return { data, error, reload };
}

/** Everyone in the signed-in staff member's organisation: seniors and their family members. */
export const useStaffPeople = () => useStaffRpc<StaffPerson>('staff_people');

/** Today's alerts for the organisation's seniors. */
export const useStaffSignals = () => useStaffRpc<StaffSignal>('staff_signals');

/** One row of staff_people_overview(): a senior on the People page, as counts (never content). */
export type PersonOverview = {
  id: string;
  display_name: string;
  created_at: string;
  paired: boolean;
  carer_id: string | null;
  family_members: number;
  last_talk: string | null;
  talks_7d: number;
  pills_due_7d: number;
  pills_taken_7d: number;
  last_call: string | null;
};

/** Every senior of the organisation with her week in numbers, for People. */
export const usePeopleOverview = () => useStaffRpc<PersonOverview>('staff_people_overview');

/** The words on an alert chip. */
export function signalText(s: StaffSignal): string {
  if (s.kind === 'no_talk') return `No talk · ${s.value} days`;
  if (s.kind === 'no_family') return `No family call · ${s.value} days`;
  if (s.kind === 'feels_bad') return `Feels bad · ${s.value} of 7 days`;
  return s.total && s.total > 1 ? `${s.value} of ${s.total} pills not confirmed` : 'Pill not confirmed';
}

/** Why someone needs you, in one plain sentence (from the staff_signals rules) */
export function signalSentence(alerts: StaffSignal[]): string {
  return alerts
    .map((a) => {
      if (a.kind === 'pills')
        return a.value > 1 ? `Didn’t confirm ${a.value} pills yesterday` : 'Didn’t confirm a pill yesterday';
      if (a.kind === 'no_talk') return `No talk with Hilo for ${a.value} days`;
      if (a.kind === 'feels_bad') return `Felt “bad” ${a.value} of the last 7 days`;
      return `No family call for ${a.value} days`;
    })
    .join('. ')
    .concat('.');
}

/** A "Done" from Today, with the name of the staff member who did it. */
export type StaffAction = {
  id: string;
  person_id: string;
  user_id: string | null;
  note: string | null;
  created_at: string;
  by: string;
};

/** Today's "Done" actions in the organisation (since local midnight), newest first. */
export function useStaffActionsToday(): Loaded<StaffAction[]> {
  const [data, setData] = useState<StaffAction[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    Promise.all([
      supabase
        .from('staff_actions')
        .select('id, person_id, user_id, note, created_at')
        .gte('created_at', midnight.toISOString())
        .order('created_at', { ascending: false }),
      supabase.from('org_members').select('user_id, display_name'),
    ]).then(([actions, team]) => {
      if (!live) return;
      const e = actions.error || team.error;
      setError(!!e);
      if (e) return;
      const names = new Map((team.data ?? []).map((m) => [m.user_id, m.display_name as string]));
      setData((actions.data ?? []).map((a) => ({ ...a, by: (a.user_id && names.get(a.user_id)) || 'Someone' })));
    });
    return () => {
      live = false;
    };
  }, [attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  return { data, error, reload };
}

/** The new action's id (for Undo), or null if it wasn't saved. */
export async function markDone(personId: string, note: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('staff_mark_done', { person: personId, note });
  return error ? null : ((data as string | null) ?? null);
}

/** Hilo's voice speed for her, set by her organisation's staff (staff_set_voice_speed). */
export async function setVoiceSpeed(personId: string, speed: number): Promise<boolean> {
  const { error } = await supabase.rpc('staff_set_voice_speed', { person: personId, speed });
  return !error;
}

export async function undoDone(actionId: string): Promise<boolean> {
  const { error } = await supabase.rpc('staff_undo', { action: actionId });
  return !error;
}

export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** staff_person_week(): her last 7 days as counts (oldest first), never content. */
export type PersonWeek = {
  /** feeling: her answer to "How are you?" that day, 1 good · 2 so-so · 3 bad (null = she didn't answer) */
  days: { day: string; talks: number; due: number; taken: number; calls: number; feeling: 1 | 2 | 3 | null }[];
  last_talk: string | null;
  last_call: string | null;
  /** How fast Hilo talks to her, 0.70 to 1.20 (staff_open_person) */
  voice_speed?: number;
};

/** One person's week and the team's notes about her (newest first). */
export function usePersonPage(personId: string): Loaded<{ week: PersonWeek; notes: StaffAction[] }> {
  const [data, setData] = useState<{ week: PersonWeek; notes: StaffAction[] } | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    Promise.all([
      supabase.rpc('staff_open_person', { person: personId }),
      supabase
        .from('staff_actions')
        .select('id, person_id, user_id, note, created_at')
        .eq('person_id', personId)
        .order('created_at', { ascending: false })
        .limit(10),
      supabase.from('org_members').select('user_id, display_name'),
    ]).then(([week, actions, team]) => {
      if (!live) return;
      const e = week.error || actions.error || team.error;
      setError(!!e);
      if (e) return;
      const names = new Map((team.data ?? []).map((m) => [m.user_id, m.display_name as string]));
      setData({
        week: week.data as PersonWeek,
        notes: (actions.data ?? []).map((a) => ({ ...a, by: (a.user_id && names.get(a.user_id)) || 'Someone' })),
      });
    });
    return () => {
      live = false;
    };
  }, [personId, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  return { data, error, reload };
}

const shortDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });

/** An alert as a headline and the fact behind it, e.g. "No talk for 3 days" / "Last one Wednesday 22 Oct, 10:34". */
export function signalLines(s: StaffSignal): { title: string; detail: string } {
  if (s.kind === 'no_talk') {
    return {
      title: `No talk for ${s.value} days`,
      detail: s.since ? `Last one ${shortDay(s.since)}, ${clock(s.since)}` : 'No talk since she joined',
    };
  }
  if (s.kind === 'no_family') {
    return {
      title: `No family call for ${s.value} days`,
      detail: s.since ? `Last one ${shortDay(s.since)}` : 'No family call yet',
    };
  }
  if (s.kind === 'feels_bad') {
    return {
      title: `Said "bad" ${s.value} of the last 7 days`,
      detail: s.since ? `Last time ${shortDay(s.since)}` : 'This week',
    };
  }
  return {
    title: s.total && s.total > 1 ? `${s.value} of ${s.total} pills not confirmed` : 'Pill not confirmed',
    detail: 'Yesterday',
  };
}

/** A pill as staff type it on New person: a name and its times ("09:00"). */
export type NewPill = { name: string; times: string[] };

export type NewPerson = {
  name: string;
  locale: 'es' | 'en' | 'nl';
  talkTime: string;
  timezone: string;
  /** Hilo's voice speed, 0.7-1.2 */
  voiceSpeed: number;
  /** user_id of her carer in the team, or null */
  carerId: string | null;
  place: Place | null;
  pills: NewPill[];
};

/** Adds her to the organisation (family, subscription and pills in one go). Her person id, or null if it failed. */
export async function createPerson(orgId: string, p: NewPerson): Promise<string | null> {
  const { data, error } = await supabase.rpc('staff_create_person', {
    org: orgId,
    name: p.name,
    locale: p.locale,
    talk_time: p.talkTime,
    timezone: p.timezone,
    voice_speed: p.voiceSpeed,
    carer: p.carerId,
    city: p.place?.city ?? null,
    latitude: p.place?.latitude ?? null,
    longitude: p.place?.longitude ?? null,
    country_code: p.place?.country_code ?? null,
    region_code: p.place?.region_code ?? null,
    pills: p.pills,
  });
  if (error && __DEV__) console.warn('staff_create_person', error);
  return error ? null : (data as string);
}

/** A fresh 15-minute code for her phone (replaces any older one). Null if it failed. */
export async function pairingCode(personId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('staff_pairing_code', { senior: personId });
  return error ? null : (data as string);
}

/** One staff member of the organisation. */
export type TeamMember = { user_id: string; display_name: string; role: StaffRole; created_at: string };

/** The organisation's team (for "Carer" and the Team page), by name. */
export function useTeam(): Loaded<TeamMember[]> {
  const [data, setData] = useState<TeamMember[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    supabase
      .from('org_members')
      .select('user_id, display_name, role, created_at')
      .order('display_name')
      .then(({ data: rows, error: e }) => {
        if (!live) return;
        setError(!!e);
        if (!e) setData(rows ?? []);
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  return { data, error, reload };
}

/** One row of staff_access_log: who on the staff opened a person's page or the reports, and when. */
export type AccessEntry = {
  id: string;
  /** null once that staff member's account is deleted */
  user_id: string | null;
  /** null for the reports */
  person_id: string | null;
  what: 'person' | 'report';
  at: string;
};

/**
 * The organisation's access log for the last `days` days, newest first. Admins only: for carers RLS returns
 * nothing, so don't call it for them (`enabled`).
 */
export function useAccessLog(orgId: string, days: number, enabled: boolean): Loaded<AccessEntry[]> {
  const [data, setData] = useState<AccessEntry[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    supabase
      .from('staff_access_log')
      .select('id, user_id, person_id, what, at')
      .eq('org_id', orgId)
      .gte('at', new Date(Date.now() - days * 86_400_000).toISOString())
      .order('at', { ascending: false })
      .limit(1000)
      .then(({ data: rows, error: e }) => {
        if (!live) return;
        setError(!!e);
        if (!e) setData((rows ?? []) as AccessEntry[]);
      });
    return () => {
      live = false;
    };
  }, [orgId, days, enabled, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  return { data, error, reload };
}

/** A sample sentence in Hilo's talk voice (voice-sample function): its words and the mp3 in base64. */
export async function voiceSample(
  locale: string,
  speed: number,
  name: string,
): Promise<{ text: string; audio: string } | null> {
  const { data, error } = await supabase.functions.invoke('voice-sample', { body: { locale, speed, name } });
  if (error && __DEV__) console.warn('voice-sample', error);
  return error || !data?.audio ? null : (data as { text: string; audio: string });
}

/** staff_report(): every number on Reports for a period (totals only; see the staff_reports migration). */
export type Report = {
  first_day: string | null;
  people: number;
  joined: number;
  paired: number;
  talk_days: number;
  paired_days: number;
  doses_due: number;
  doses_taken: number;
  alerts: number;
  alerts_same_day: number;
  alerts_by_kind: Partial<Record<'no_talk' | 'pills' | 'no_family', number>>;
  weeks: { monday: string; people: number; engaged: number; partial: boolean }[];
  carers: { user_id: string; name: string; people: number; alerts: number; same_day: number; calls: number }[];
  loneliness: { people: number; followed: number; start: number | null; now: number | null; first_only: number | null };
};

const NO_LONELINESS: Report['loneliness'] = { people: 0, followed: 0, start: null, now: null, first_only: null };

/** A report with every part there, even if the database left one out (an older staff_report, or no data) */
function fillReport(raw: unknown): Report | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<Report>;
  return {
    ...(r as Report),
    alerts_by_kind: r.alerts_by_kind ?? {},
    weeks: r.weeks ?? [],
    carers: r.carers ?? [],
    loneliness: { ...NO_LONELINESS, ...(r.loneliness ?? {}) },
  };
}

/** The report for [from, to] (local days, 'YYYY-MM-DD') and, when given, the period before it to compare. */
export function useReport(
  orgId: string,
  from: string,
  to: string,
  before: { from: string; to: string } | null,
): Loaded<{ now: Report; before: Report | null }> {
  // Tagged with its period, so another period shows "Loading…" instead of the old numbers
  const [loaded, setLoaded] = useState<{ key: string; value: { now: Report; before: Report | null } } | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const beforeFrom = before?.from;
  const beforeTo = before?.to;
  const key = [orgId, from, to, beforeFrom, beforeTo].join('|');

  useEffect(() => {
    let live = true;
    Promise.all([
      supabase.rpc('staff_open_report', { org: orgId, from_day: from, to_day: to }),
      beforeFrom && beforeTo
        ? supabase.rpc('staff_open_report', { org: orgId, from_day: beforeFrom, to_day: beforeTo })
        : Promise.resolve({ data: null, error: null }),
    ]).then(([a, b]) => {
      if (!live) return;
      const e = a.error || b.error;
      if (e && __DEV__) console.warn('staff_report', e);
      setError(!!e);
      if (!e) setLoaded({ key, value: { now: fillReport(a.data)!, before: fillReport(b.data) } });
    });
    return () => {
      live = false;
    };
  }, [key, orgId, from, to, beforeFrom, beforeTo, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  return { data: loaded?.key === key ? loaded.value : null, error, reload };
}

/** One UCLA-3 check: three answers from 1 (hardly ever) to 3 (often), score 3-9. */
export type LonelinessCheck = {
  id: string;
  user_id: string | null;
  companionship: number;
  left_out: number;
  isolated: number;
  score: number;
  taken_at: string;
};

/** Her loneliness checks, newest first. */
export function useLoneliness(personId: string): Loaded<LonelinessCheck[]> {
  const [data, setData] = useState<LonelinessCheck[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    supabase
      .from('loneliness_checks')
      .select('id, user_id, companionship, left_out, isolated, score, taken_at')
      .eq('person_id', personId)
      .order('taken_at', { ascending: false })
      .then(({ data: rows, error: e }) => {
        if (!live) return;
        setError(!!e);
        if (!e) setData((rows ?? []) as LonelinessCheck[]);
      });
    return () => {
      live = false;
    };
  }, [personId, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  return { data, error, reload };
}

export async function addLoneliness(
  personId: string,
  a: { companionship: number; left_out: number; isolated: number },
) {
  const { error } = await supabase.rpc('staff_add_loneliness', { person: personId, ...a });
  return !error;
}

export async function deleteLoneliness(checkId: string) {
  const { error } = await supabase.rpc('staff_delete_loneliness', { check_id: checkId });
  return !error;
}

/** The organisation's first day (when its first person was added), as a local 'YYYY-MM-DD'; null until loaded. */
export function useFirstDay(orgId: string): string | null {
  const [day, setDay] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    supabase
      .from('families')
      .select('created_at')
      .eq('org_id', orgId)
      .order('created_at')
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (!live || !data) return;
        const d = new Date(data.created_at);
        setDay(
          `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
        );
      });
    return () => {
      live = false;
    };
  }, [orgId]);

  return day;
}

/** staff_open_timeline(): everything about one person, from every source (see the clinician_timeline migration). */
export type TimelineDay = {
  day: string;
  talks: number;
  minutes: number;
  due: number;
  taken: number;
  /** her own answer to "How are you?": 1 good, 2 so-so, 3 bad */
  feeling: 1 | 2 | 3 | null;
  calls: number;
};

export type ClinicalNote = {
  id: string;
  at: string;
  by: string | null;
  note: string | null;
  systolic: number | null;
  diastolic: number | null;
  pulse: number | null;
  kg: number | null;
  mine_undo: boolean;
};

export type Timeline = {
  person: { name: string; since: string; paired: boolean; timezone: string };
  today: string;
  days: TimelineDay[];
  missed: { day: string; time: string; name: string }[];
  medications: { name: string; times: string[]; weekdays: number[]; since: string }[];
  weights: { at: string; kg: number; source: 'family' | 'talk' | 'scale' | 'clinic' }[];
  appointments: { at: string; title: string; place: string | null }[];
  calls: { at: string; by: string | null; source: 'button' | 'talk' }[];
  carer_notes: { at: string; by: string | null; note: string | null }[];
  loneliness: { at: string; by: string | null; score: number }[];
  clinical: ClinicalNote[];
};

/** Opens the timeline (logged in staff_access_log). `days`: 7-120 local days, today included. */
export function useTimeline(personId: string, days: number): Loaded<Timeline> {
  const [data, setData] = useState<Timeline | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    supabase.rpc('staff_open_timeline', { person: personId, days }).then(({ data: t, error: e }) => {
      if (!live) return;
      setError(!!e);
      if (!e) setData(t as Timeline);
    });
    return () => {
      live = false;
    };
  }, [personId, days, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { data, error, reload };
}

export type NewClinicalNote = {
  note?: string;
  systolic?: number;
  diastolic?: number;
  pulse?: number;
  kg?: number;
};

/** A clinician's note or readings; a weight is also saved for her family (source 'clinic'). */
export async function addClinicalNote(personId: string, n: NewClinicalNote): Promise<string | null> {
  const { data, error } = await supabase.rpc('clinician_add_note', {
    person: personId,
    note: n.note ?? null,
    systolic: n.systolic ?? null,
    diastolic: n.diastolic ?? null,
    pulse: n.pulse ?? null,
    kg: n.kg ?? null,
  });
  return error ? null : (data as string);
}

/** Own notes only, within 18 hours. */
export async function undoClinicalNote(id: string): Promise<boolean> {
  const { error } = await supabase.rpc('clinician_undo_note', { note_id: id });
  return !error;
}

/** staff_today(): the organisation's day so far (times and counts, never what anyone said). */
export type TodayEvent = {
  at: string;
  kind: 'talk' | 'call' | 'done' | 'missed';
  person: string;
  /** talk: its length */
  minutes: number | null;
  /** call: the family member; done: the staff member */
  by: string | null;
  /** talk: the day's feeling, 1 good · 2 so-so · 3 bad */
  feeling: number | null;
};
export type TodayNext = { at: string; kind: 'talk'; person: string } | { at: string; kind: 'pills'; count: number };
export type StaffToday = {
  now: string;
  people: { id: string; paired: boolean; talked: boolean; feeling: number | null }[];
  pills: { due: number; taken: number; later: number };
  events: TodayEvent[];
  next: TodayNext[];
};

/** The day so far, refreshed every minute while the page is open (and on "reload"). */
export function useStaffToday(): Loaded<StaffToday> {
  const [data, setData] = useState<StaffToday | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    const load = () =>
      supabase.rpc('staff_today').then(({ data: t, error: e }) => {
        if (!live) return;
        // A failed refresh keeps what's on screen; only the first load shows the error
        if (e) return setData((d) => (d ? d : (setError(true), null)));
        setError(false);
        setData(t as StaffToday);
      });
    load();
    const timer = setInterval(load, 60_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  return { data, error, reload };
}
