/**
 * The clinical timeline's logic, without React: what changed between two fortnights, and one feed with every
 * source in it. Arithmetic on what was recorded, nothing else: Hilo doesn't interpret or diagnose (MDR / AI Act).
 * "Moved" means a number changed by more than a fixed amount, written next to it, never "worse" or "at risk".
 */

import type { Timeline, TimelineDay } from './data';

export type Source = 'her' | 'family' | 'team' | 'clinic';

export const sources: Record<Source, { label: string; color: string; from: string }> = {
  her: { label: 'Her phone', color: '#141310', from: 'Pills she confirmed, her talks with Hilo, "How are you?"' },
  family: { label: 'Family', color: '#8b7cf6', from: 'Weight, appointments, calls and visits' },
  team: { label: 'Care team', color: '#1aa6c9', from: 'Carers’ notes and the loneliness check' },
  clinic: { label: 'Clinic', color: '#e5577f', from: 'The nurse’s readings and notes' },
};

export type Change = {
  key: string;
  label: string;
  source: Source[];
  before: string;
  after: string;
  /** one more fact under the numbers */
  extra?: string;
  /** the rule that made it "moved", shown under it */
  rule: string;
  moved: boolean;
};

const sum = (days: TimelineDay[], f: (d: TimelineDay) => number) => days.reduce((n, d) => n + f(d), 0);
const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : null);
const kg1 = (n: number) => n.toFixed(1).replace(/\.0$/, '');
const DAY = 86_400_000;

/** The last 14 days against the 14 before (needs 28 days in the timeline). */
export function changes(t: Timeline): Change[] {
  const after = t.days.slice(-14);
  const before = t.days.slice(-28, -14);
  const out: Change[] = [];
  if (before.length < 14) return out;

  const pa = pct(
    sum(after, (d) => d.taken),
    sum(after, (d) => d.due),
  );
  const pb = pct(
    sum(before, (d) => d.taken),
    sum(before, (d) => d.due),
  );
  if (pa !== null && pb !== null) {
    out.push({
      key: 'pills',
      label: 'Pills confirmed',
      source: ['her'],
      before: `${pb} %`,
      after: `${pa} %`,
      rule: '10 points or more',
      moved: Math.abs(pa - pb) >= 10,
    });
  }

  const ta = after.filter((d) => d.talks).length;
  const tb = before.filter((d) => d.talks).length;
  const ma = Math.round(
    sum(after, (d) => d.minutes) /
      Math.max(
        1,
        sum(after, (d) => d.talks),
      ),
  );
  const mb = Math.round(
    sum(before, (d) => d.minutes) /
      Math.max(
        1,
        sum(before, (d) => d.talks),
      ),
  );
  out.push({
    key: 'talk',
    label: 'Days she talked with Hilo',
    source: ['her'],
    before: `${tb}`,
    after: `${ta} of 14`,
    extra: `Minutes a talk: ${mb} → ${ma}`,
    rule: '3 days or more, or half the minutes',
    moved: Math.abs(ta - tb) >= 3 || (mb > 0 && Math.abs(ma - mb) / mb >= 0.5),
  });

  const ba = after.filter((d) => d.feeling === 3).length;
  const bb = before.filter((d) => d.feeling === 3).length;
  out.push({
    key: 'feeling',
    label: 'Days she said “bad”',
    source: ['her'],
    before: `${bb}`,
    after: `${ba}`,
    rule: '3 days more or fewer',
    moved: Math.abs(ba - bb) >= 3,
  });

  const ca = sum(after, (d) => d.calls);
  const cb = sum(before, (d) => d.calls);
  out.push({
    key: 'calls',
    label: 'Family calls and visits',
    source: ['family'],
    before: `${cb}`,
    after: `${ca}`,
    rule: 'Half or double, from 3',
    moved: Math.max(ca, cb) >= 3 && (ca <= cb / 2 || ca >= cb * 2),
  });

  // Weight: the latest against the one closest to six weeks before it (family, clinic, any source)
  const w = t.weights;
  if (w.length >= 2) {
    const last = w[w.length - 1];
    const target = new Date(last.at).getTime() - 42 * DAY;
    const earlier = w
      .slice(0, -1)
      .reduce((best, x) =>
        Math.abs(new Date(x.at).getTime() - target) < Math.abs(new Date(best.at).getTime() - target) ? x : best,
      );
    const weeks = Math.max(1, Math.round((new Date(last.at).getTime() - new Date(earlier.at).getTime()) / (7 * DAY)));
    const diff = last.kg - earlier.kg;
    out.push({
      key: 'weight',
      label: `Weight · ${weeks} weeks`,
      source: Array.from(
        new Set([earlier.source, last.source].map((s) => (s === 'clinic' ? 'clinic' : 'family'))),
      ) as Source[],
      before: `${kg1(earlier.kg)} kg`,
      after: `${kg1(last.kg)} kg`,
      rule: '2 kg or 3 % or more',
      moved: Math.abs(diff) >= 2 || Math.abs(diff) / earlier.kg >= 0.03,
    });
  }

  const bp = t.clinical.filter((c) => c.systolic && c.diastolic);
  if (bp.length >= 2) {
    const [b, a] = bp.slice(-2);
    out.push({
      key: 'bp',
      label: 'Blood pressure · last two',
      source: ['clinic'],
      before: `${b.systolic}/${b.diastolic}`,
      after: `${a.systolic}/${a.diastolic}`,
      rule: '10 mmHg or more',
      moved: Math.abs(a.systolic! - b.systolic!) >= 10 || Math.abs(a.diastolic! - b.diastolic!) >= 10,
    });
  }

  if (t.loneliness.length >= 2) {
    const [b, a] = t.loneliness.slice(-2);
    out.push({
      key: 'lonely',
      label: 'Loneliness (UCLA-3) · last two',
      source: ['team'],
      before: `${b.score} of 9`,
      after: `${a.score} of 9`,
      rule: '2 points or more',
      moved: Math.abs(a.score - b.score) >= 2,
    });
  }

  return out;
}

export type FeedItem = {
  key: string;
  /** her local day, YYYY-MM-DD */
  day: string;
  /** for the order within a day; day-level facts go last */
  at: number;
  time: string | null;
  source: Source;
  who: string | null;
  title: string;
  detail?: string;
  undoId?: string;
};

/** Her local day of a timestamp */
export const localDay = (iso: string, tz: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: tz });
const localTime = (iso: string, tz: string) =>
  new Date(iso).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' });

const WEIGHED_BY: Record<Timeline['weights'][number]['source'], string> = {
  family: 'Family',
  talk: 'She told Hilo',
  scale: 'Scale',
  clinic: 'Clinic',
};

/** Every source in one list, newest day first; within a day, timed things first, newest first. */
export function feed(t: Timeline): FeedItem[] {
  const tz = t.person.timezone;
  const first = t.days[0]?.day ?? t.today;
  const items: FeedItem[] = [];
  const at = (iso: string) => new Date(iso).getTime();
  const endOf = (day: string) => new Date(`${day}T23:59:00`).getTime();

  // Pills not confirmed, one line per day
  const missedByDay = new Map<string, string[]>();
  for (const m of t.missed) missedByDay.set(m.day, [...(missedByDay.get(m.day) ?? []), `${m.name} ${m.time}`]);
  for (const d of t.days) {
    const missed = missedByDay.get(d.day);
    if (missed) {
      items.push({
        key: `pills-${d.day}`,
        day: d.day,
        at: endOf(d.day) - 1,
        time: null,
        source: 'her',
        who: null,
        title: `${missed.length} of ${d.due} ${d.due === 1 ? 'dose' : 'doses'} not confirmed`,
        detail: missed.join(' · '),
      });
    }
    if (d.feeling === 3 || d.feeling === 2) {
      items.push({
        key: `feel-${d.day}`,
        day: d.day,
        at: endOf(d.day) - 2,
        time: null,
        source: 'her',
        who: null,
        title: d.feeling === 3 ? 'She said she feels bad' : 'She said she feels so-so',
        detail: 'Her answer to “How are you?”',
      });
    }
  }

  // No talk: one line on the day a gap of 2+ days ended (or today, if it's still going)
  let gap = 0;
  t.days.forEach((d, i) => {
    if (d.talks) {
      if (gap >= 2) items.push(noTalk(t.days[i - 1].day, gap, endOf));
      gap = 0;
    } else {
      gap++;
      if (i === t.days.length - 1 && gap >= 2) items.push(noTalk(d.day, gap, endOf));
    }
  });

  for (const w of t.weights) {
    const day = localDay(w.at, tz);
    if (day < first || w.source === 'clinic') continue; // clinic weights show in the clinic note
    items.push({
      key: `w-${w.at}`,
      day,
      at: at(w.at),
      time: localTime(w.at, tz),
      source: 'family',
      who: WEIGHED_BY[w.source],
      title: `Weighed ${kg1(w.kg)} kg`,
    });
  }

  for (const a of t.appointments) {
    const day = localDay(a.at, tz);
    if (day > t.today) continue; // ahead: in "Coming up"
    items.push({
      key: `a-${a.at}`,
      day,
      at: at(a.at),
      time: localTime(a.at, tz),
      source: 'family',
      who: 'Family',
      title: a.title,
      detail: a.place ?? undefined,
    });
  }

  for (const c of t.calls) {
    items.push({
      key: `c-${c.at}`,
      day: localDay(c.at, tz),
      at: at(c.at),
      time: localTime(c.at, tz),
      source: 'family',
      who: c.by,
      title:
        c.source === 'talk' ? `She told Hilo ${c.by ?? 'her family'} called or visited` : `${c.by ?? 'Family'} called`,
    });
  }

  for (const n of t.carer_notes) {
    items.push({
      key: `n-${n.at}`,
      day: localDay(n.at, tz),
      at: at(n.at),
      time: localTime(n.at, tz),
      source: 'team',
      who: n.by,
      title: n.note || 'Called · done',
    });
  }

  for (const l of t.loneliness) {
    const day = localDay(l.at, tz);
    if (day < first) continue;
    items.push({
      key: `l-${l.at}`,
      day,
      at: at(l.at),
      time: localTime(l.at, tz),
      source: 'team',
      who: l.by,
      title: `Loneliness check (UCLA-3): ${l.score} of 9`,
    });
  }

  for (const c of t.clinical) {
    const day = localDay(c.at, tz);
    if (day < first) continue;
    const readings = [
      c.systolic && c.diastolic ? `BP ${c.systolic}/${c.diastolic}` : null,
      c.pulse ? `pulse ${c.pulse}` : null,
      c.kg ? `${kg1(c.kg)} kg` : null,
    ].filter(Boolean);
    items.push({
      key: `k-${c.id}`,
      day,
      at: at(c.at),
      time: localTime(c.at, tz),
      source: 'clinic',
      who: c.by,
      title: readings.length ? readings.join(' · ') : (c.note ?? ''),
      detail: readings.length && c.note ? c.note : undefined,
      undoId: c.mine_undo ? c.id : undefined,
    });
  }

  return items.sort((a, b) => (a.day === b.day ? b.at - a.at : a.day < b.day ? 1 : -1));
}

function noTalk(day: string, n: number, endOf: (d: string) => number): FeedItem {
  return {
    key: `gap-${day}`,
    day,
    at: endOf(day) - 3,
    time: null,
    source: 'her',
    who: null,
    title: `No talk with Hilo for ${n} days`,
  };
}
