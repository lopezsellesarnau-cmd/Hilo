import { dateLocale, t } from '@/i18n';
import { supabase } from '@/lib/supabase';
import { loadMe } from '@/lib/me';
import { localNow } from '@/lib/time';

/**
 * The members of the family shown, not every family I belong to: in two families I have a row in each,
 * and RLS lets me read both, so without this the other family's members (and me twice) showed up.
 */
async function familyMembers() {
  const me = await loadMe();
  return supabase.from('people').select('id, display_name, user_id').eq('role', 'member').eq('family_id', me?.familyId ?? '');
}

/** A call to her: who, when, and whether it came from the button, from what she told Hilo, or was a visit */
export type Call = { name: string; mine: boolean; at: string; source: 'button' | 'talk' | 'visit' };

/** Her latest calls, newest first, with the family member's name */
export async function loadCalls(seniorId: string, limit = 5): Promise<Call[]> {
  const [{ data: calls }, { data: members }, { data: session }] = await Promise.all([
    supabase
      .from('family_calls')
      .select('member_id, called_at, source')
      .eq('senior_id', seniorId)
      .order('called_at', { ascending: false })
      .limit(limit),
    familyMembers(),
    supabase.auth.getSession(),
  ]);
  return (calls ?? []).map((c) => {
    const m = members?.find((x) => x.id === c.member_id);
    return { name: m?.display_name ?? '', mine: m?.user_id === session.session?.user.id, at: c.called_at, source: c.source };
  });
}

/** "La he llamado": counts for "Llama a la abuela", so nobody is nudged the day someone called */
export async function iCalled(seniorId: string) {
  const { error } = await supabase.rpc('i_called', { senior: seniorId });
  if (error) throw error;
}

/** "La he visitado": a visit counts like a call (who talked with her, the 3-day reminder) */
export async function iVisited(seniorId: string) {
  const { error } = await supabase.rpc('i_visited', { senior: seniorId });
  if (error) throw error;
}

/** One day for the family dashboard's honeycomb: did Hilo chat with her, and how many of the family talked with her */
export type ContactDay = { date: string; hilo: boolean; family: number };
/** Who talked with her today, in order: Hilo first, then each family member (time empty if not yet) */
export type TodayContact = { name: string; mine: boolean; hilo: boolean; at: string | null };

/** The last `days` days (her dates, oldest first) and today's contacts, from her talks and the family's calls and visits */
export async function loadContacts(seniorId: string, timeZone: string, days = 84): Promise<{ days: ContactDay[]; today: TodayContact[] }> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const [{ data: talks }, { data: calls }, { data: members }, { data: session }] = await Promise.all([
    supabase.from('talk_sessions').select('started_at').eq('person_id', seniorId).gte('started_at', since),
    supabase.from('family_calls').select('member_id, called_at').eq('senior_id', seniorId).gte('called_at', since),
    familyMembers(),
    supabase.auth.getSession(),
  ]);
  const dayOf = (iso: string) => localNow(timeZone, new Date(iso)).date;
  const timeOf = (iso: string) => localNow(timeZone, new Date(iso)).time.replace(/^0/, '');
  const hiloDays = new Set((talks ?? []).map((x) => dayOf(x.started_at)));
  const familyDays = new Map<string, Set<string>>();
  for (const c of calls ?? []) {
    const d = dayOf(c.called_at);
    if (!familyDays.has(d)) familyDays.set(d, new Set());
    familyDays.get(d)!.add(c.member_id);
  }
  const today = localNow(timeZone).date;
  const out: ContactDay[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = localNow(timeZone, new Date(Date.parse(`${today}T12:00:00Z`) - i * 86_400_000)).date;
    out.push({ date, hilo: hiloDays.has(date), family: familyDays.get(date)?.size ?? 0 });
  }
  // today: the latest time each one talked with her
  const latest = (list: string[]) => (list.length ? timeOf(list.sort().at(-1)!) : null);
  const hiloToday = latest((talks ?? []).map((x) => x.started_at).filter((x) => dayOf(x) === today));
  const people = (members ?? []).map((m) => ({
    name: m.display_name,
    mine: m.user_id === session.session?.user.id,
    hilo: false,
    at: latest((calls ?? []).filter((c) => c.member_id === m.id && dayOf(c.called_at) === today).map((c) => c.called_at)),
  }));
  return { days: out, today: [{ name: 'Hilo', mine: false, hilo: true, at: hiloToday }, ...people] };
}

/** 'hoy', 'ayer', or the weekday (and the date after a week), in her time zone */
export function dayLabel(iso: string, timeZone: string) {
  const day = localNow(timeZone, new Date(iso)).date;
  const today = localNow(timeZone).date;
  const diff = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
  if (diff === 0) return t.talks.today;
  if (diff === 1) return t.talks.yesterday;
  return new Date(iso).toLocaleDateString(dateLocale, {
    timeZone,
    weekday: 'long',
    ...(diff > 6 ? { day: 'numeric', month: 'short' } : {}),
  });
}

/** One family member's calls to her this month, for the podium in Familia */
export type MemberCalls = { name: string; mine: boolean; count: number; last: Call | null };

/** Every family member with their calls to her since the 1st of this month (her date, midnight UTC: an hour off at most), most calls first */
export async function loadMonth(seniorId: string, timeZone: string): Promise<MemberCalls[]> {
  const since = `${localNow(timeZone).date.slice(0, 8)}01`;
  const [{ data: calls }, { data: members }, { data: session }] = await Promise.all([
    supabase
      .from('family_calls')
      .select('member_id, called_at, source')
      .eq('senior_id', seniorId)
      .gte('called_at', since)
      .order('called_at', { ascending: false }),
    familyMembers(),
    supabase.auth.getSession(),
  ]);
  return (members ?? [])
    .map((m) => {
      const mine = m.user_id === session.session?.user.id;
      const own = (calls ?? []).filter((c) => c.member_id === m.id);
      const last = own[0] ? { name: m.display_name, mine, at: own[0].called_at, source: own[0].source } : null;
      return { name: m.display_name, mine, count: own.length, last };
    })
    .sort((a, b) => b.count - a.count || (b.last?.at ?? '').localeCompare(a.last?.at ?? ''));
}
