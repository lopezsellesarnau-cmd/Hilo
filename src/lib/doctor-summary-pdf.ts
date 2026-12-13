import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import { dateLocale, t } from '@/i18n';
import { SUMMARY_DAYS, type DoctorSummary } from '@/lib/doctor-summary';
import { ageOf } from '@/lib/health-profile';
import { showTime } from '@/lib/time';
import { visitWhen } from '@/lib/visits';

/**
 * The doctor's sheet as an A4 PDF: printed on this phone (the profile and documents never leave it unlocked
 * except in this file), shared with the system sheet, then deleted from the phone.
 */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const day = (iso: string, year = false) => new Date(iso).toLocaleDateString(dateLocale, { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
const kg = (n: number) => n.toFixed(1).replace('.', ',');

function section(label: string, rows: [string, string?][], alert = false) {
  const body = rows.length
    ? rows.map(([a, b]) => `<div class="row"><div class="a">${esc(a)}</div>${b ? `<div class="b">${esc(b)}</div>` : ''}</div>`).join('')
    : `<div class="none">${esc(t.summary.none)}</div>`;
  return `<section><h2${alert ? ' class="alert"' : ''}>${esc(label)}</h2><div>${body}</div></section>`;
}

export function summaryHtml(name: string, timeZone: string, sum: DoctorSummary) {
  const s = t.summary;
  const p = sum.profile !== 'locked' ? sum.profile : null;
  const pct = sum.pills.expected ? Math.round((sum.pills.taken / sum.pills.expected) * 100) : null;
  const w = sum.weight;
  const parts = [
    p ? section(t.profile.allergies, p.allergies.length ? p.allergies.map((x) => [x]) : [[s.noAllergies]], true) : '',
    p ? section(t.profile.conditions, p.conditions.map((x) => [x])) : '',
    p?.operations.length ? section(t.profile.operations, p.operations.map((x) => [x])) : '',
    section(s.meds, sum.meds.map((m) => [m.name, m.times.map(showTime).join(' · ')])),
    pct !== null ? section(s.taken(SUMMARY_DAYS), [[`${pct} %`, s.doses(sum.pills.taken, sum.pills.expected)]]) : '',
    section(
      t.health.weight,
      w
        ? [[`${kg(w.kg)} kg`, [day(w.at), w.change !== null && w.since ? s.since(`${w.change > 0 ? '+' : w.change < 0 ? '−' : '±'}${kg(Math.abs(w.change))}`, day(w.since)) : null].filter(Boolean).join(' · ')]]
        : [],
    ),
    sum.next ? section(s.next, [[sum.next.title, [visitWhen(sum.next.startsAt, timeZone), sum.next.place].filter(Boolean).join(' · ')]]) : '',
    sum.docs.length ? section(s.docs, sum.docs.map((d) => [d.title, [d.kind, day(d.date, true)].filter(Boolean).join(' · ')])) : '',
    p && (p.doctor.name || p.emergency.name)
      ? section(
          s.contacts,
          [
            p.doctor.name ? ([p.doctor.name, [t.profile.doctor, p.doctor.phone].filter(Boolean).join(' · ')] as [string, string]) : null,
            p.emergency.name ? ([p.emergency.name, [t.profile.emergency, p.emergency.phone].filter(Boolean).join(' · ')] as [string, string]) : null,
          ].filter((x): x is [string, string] => Boolean(x)),
        )
      : '',
  ];
  const sub = [p?.birthDate ? s.born(ageOf(p.birthDate), day(`${p.birthDate}T12:00:00`, true)) : null, p?.bloodType ? `${t.profile.bloodType} ${p.bloodType}` : null, s.made(day(new Date().toISOString(), true))].filter(Boolean).join(' · ');

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  @page { size: A4; margin: 18mm 18mm 16mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #000; }
  .kicker { font-size: 9pt; font-weight: 700; letter-spacing: 0.12em; color: #6b6b6b; text-transform: uppercase; }
  h1 { margin: 2pt 0 0; font-size: 30pt; line-height: 1.05; letter-spacing: -0.03em; }
  .sub { margin-top: 4pt; font-size: 11pt; font-weight: 600; color: #6b6b6b; }
  section { display: grid; grid-template-columns: 42mm 1fr; gap: 6mm; padding: 9pt 0; border-top: 0.5pt solid #bbb; break-inside: avoid; }
  section:first-of-type { margin-top: 14pt; }
  h2 { margin: 2pt 0 0; font-size: 8.5pt; font-weight: 700; letter-spacing: 0.1em; color: #6b6b6b; text-transform: uppercase; }
  h2.alert { color: #b3261e; }
  .row + .row { margin-top: 5pt; }
  .a { font-size: 12pt; font-weight: 600; }
  .b { margin-top: 1pt; font-size: 10pt; color: #555; }
  .none { font-size: 11pt; color: #6b6b6b; }
  footer { margin-top: 16pt; padding-top: 8pt; border-top: 0.5pt solid #bbb; font-size: 8.5pt; color: #6b6b6b; }
</style></head><body>
  <div class="kicker">${esc(s.title)}</div>
  <h1>${esc(name)}</h1>
  <div class="sub">${esc(sub)}</div>
  ${parts.join('')}
  <footer>${esc(s.foot)} · Hilo</footer>
</body></html>`;
}

/** Prints the sheet to a PDF named after them, opens the share sheet, and deletes the file after */
export async function shareSummaryPdf(name: string, timeZone: string, sum: DoctorSummary) {
  const { uri } = await Print.printToFileAsync({ html: summaryHtml(name, timeZone, sum), width: 595, height: 842 });
  const printed = new File(uri);
  const named = new File(Paths.cache, `${`${t.summary.title} - ${name}`.replace(/[\\/:*?"<>|]/g, '').slice(0, 80)}.pdf`);
  try {
    if (named.exists) named.delete();
    printed.move(named);
    await Sharing.shareAsync(named.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: t.summary.title });
  } finally {
    if (printed.exists) printed.delete();
    if (named.exists) named.delete();
  }
}
