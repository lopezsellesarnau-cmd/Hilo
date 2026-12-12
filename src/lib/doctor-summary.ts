import { listDocuments } from '@/lib/documents';
import { tagLabel } from '@/lib/doc-read';
import { loadProfile, type HealthProfile } from '@/lib/health-profile';
import { supabase } from '@/lib/supabase';
import { loadVisitNotes, type VisitNotes } from '@/lib/visit-notes';
import { loadVisits, type Visit } from '@/lib/visits';

/**
 * "For the doctor" (1.4, vault Senior-App/20): everything Hilo already knows about a grandparent's health in one
 * place, in the order a doctor reads it. Built on this phone (the profile and documents are locked with the family key).
 */

const DAY = 86_400_000;
export const SUMMARY_DAYS = 30;

export type SummaryDoc = { id: string; title: string; kind: string | null; date: string };
export type DoctorSummary = {
  profile: HealthProfile | 'locked';
  meds: { name: string; times: string[] }[];
  /** pills taken over the last SUMMARY_DAYS days */
  pills: VisitNotes;
  weight: { kg: number; at: string; change: number | null; since: string | null } | null;
  next: Visit | null;
  docs: SummaryDoc[];
};

export async function loadDoctorSummary(seniorId: string, timeZone: string): Promise<DoctorSummary> {
  const [profile, { data: meds }, pills, { data: w }, visits] = await Promise.all([
    loadProfile(seniorId),
    supabase.from('medications').select('name, times').eq('person_id', seniorId).eq('active', true).order('created_at'),
    loadVisitNotes(seniorId, timeZone, SUMMARY_DAYS),
    supabase.from('weights').select('kg, measured_at').eq('person_id', seniorId).order('measured_at', { ascending: false }).limit(200),
    loadVisits(seniorId).catch(() => []),
  ]);

  // the last weighing, and how it moved over the three months before it
  const weights = (w ?? []).map((r) => ({ kg: Number(r.kg), at: r.measured_at as string }));
  const last = weights[0];
  const before = last ? weights.filter((x) => Date.parse(x.at) >= Date.parse(last.at) - 92 * DAY).pop() : undefined;
  const weight = last
    ? { kg: last.kg, at: last.at, change: before && before !== last ? last.kg - before.kg : null, since: before && before !== last ? before.at : null }
    : null;

  // the newest documents (the family's folder must be open on this phone, like for the profile)
  const docs =
    profile === 'locked'
      ? []
      : (await listDocuments().catch(() => [])).slice(0, 6).map((d) => ({
          id: d.id,
          title: d.meta.title,
          kind: d.meta.kind ? tagLabel(d.meta.kind) : null,
          date: d.meta.date ? `${d.meta.date}T12:00:00` : d.createdAt,
        }));

  return {
    profile,
    meds: (meds ?? []).map((m) => ({ name: m.name, times: (m.times as string[]).map((x) => x.slice(0, 5)) })),
    pills,
    weight,
    next: visits[0] ?? null,
    docs,
  };
}
