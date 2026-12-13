import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BigButton } from '@/components/big-button';
import { CalendarIcon, CapsuleIcon, FolderIcon, IdCardIcon, ScaleIcon } from '@/components/health-icons';
import { PageHero } from '@/components/health-motion';
import { PressScale } from '@/components/press-scale';
import { Pressable } from '@/components/pressable';
import { toast } from '@/components/toast';
import { WideFrame } from '@/components/wide-split';
import { dateLocale, t } from '@/i18n';
import { loadDoctorSummary, SUMMARY_DAYS, type DoctorSummary } from '@/lib/doctor-summary';
import { selectedSenior } from '@/lib/grandparents';
import { ageOf } from '@/lib/health-profile';
import { goBack } from '@/lib/nav';
import { showTime } from '@/lib/time';
import { visitWhen } from '@/lib/visits';
import { colors, fontWeight } from '@/theme';

const text = t.summary;
type Senior = { id: string; display_name: string; timezone: string };
const day = (iso: string, year = false) => new Date(iso).toLocaleDateString(dateLocale, { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
const kg = (n: number) => n.toFixed(1).replace('.', ',');

/** A section of the sheet: its small 3D icon, a quiet label, its rows */
function Section({ icon, label, first, children }: { icon: ReactNode; label: string; first?: boolean; children: ReactNode }) {
  return (
    <View style={[styles.section, first && styles.first]}>
      <View style={styles.icon}>{icon}</View>
      <View style={styles.rows}>
        <Text style={styles.label}>{label}</Text>
        {children}
      </View>
    </View>
  );
}
function Row({ a, b }: { a: string; b?: string }) {
  return (
    <View>
      <Text style={styles.a}>{a}</Text>
      {b ? <Text style={styles.b}>{b}</Text> : null}
    </View>
  );
}
/** A chip in the black widget: allergies in red */
function Chip({ x, alert }: { x: string; alert?: boolean }) {
  return (
    <View style={[styles.chip, alert && styles.chipAlert]}>
      <Text style={[styles.chipText, alert && styles.chipTextAlert]}>{alert ? `! ${x}` : x}</Text>
    </View>
  );
}
const None = () => <Text style={styles.none}>{text.none}</Text>;

/**
 * For the doctor (1.4, sketch ~/hilo/sketches/health-pages.html): the ID card big on top, allergies and conditions
 * in a black widget, the rest a white sheet with a small 3D icon per section (a doctor reads it). One sheet with what Hilo already knows, in the order a doctor reads it. Allergies first,
 * then conditions, pills and how they're taken, weight, the next visit, the latest documents and who to call.
 */
export default function DoctorSummaryScreen() {
  const [senior, setSenior] = useState<Senior | null>(null);
  const [sum, setSum] = useState<DoctorSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [sharing, setSharing] = useState(false);

  // loaded only when tapped: expo-print is native, and a build without it still opens the sheet
  const sharePdf = async () => {
    if (!senior || !sum || sharing) return;
    setSharing(true);
    try {
      const { shareSummaryPdf } = await import('@/lib/doctor-summary-pdf');
      await shareSummaryPdf(senior.display_name, senior.timezone, sum);
    } catch (e) {
      if (__DEV__) console.warn('sharePdf', e);
      toast.error(text.pdfFailed);
    }
    setSharing(false);
  };

  useFocusEffect(
    useCallback(() => {
      (async () => {
        const { data: s } = await selectedSenior('id, display_name, timezone');
        if (!s) return;
        setSenior(s as Senior);
        setSum(await loadDoctorSummary(s.id, s.timezone));
      })().catch(() => setFailed(true));
    }, []),
  );

  const p = sum && sum.profile !== 'locked' ? sum.profile : null;
  const pct = sum && sum.pills.expected ? Math.round((sum.pills.taken / sum.pills.expected) * 100) : null;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <WideFrame>
        <ScrollView contentContainerStyle={styles.screen}>
          <Pressable onPress={() => goBack('/family/health')} accessibilityRole="button" hitSlop={12} style={styles.back}>
            <Text style={styles.backText}>‹ {t.health.title}</Text>
          </Pressable>

          <PageHero
            icon={<IdCardIcon size={104} />}
            title={[senior?.display_name ?? ' ', p?.birthDate ? String(ageOf(p.birthDate)) : null].filter(Boolean).join(', ')}
            status={[text.title, p?.bloodType ?? null, day(new Date().toISOString(), true)].filter(Boolean).join(' · ')}
            ink={colors.ink}
            muted={colors.muted}
          />

          {failed ? <Text style={styles.none}>{t.common.loadFailed}</Text> : null}
          {!sum && !failed ? <ActivityIndicator style={styles.loading} color={colors.ink} /> : null}

          {sum ? (
            <>
              {sum.profile === 'locked' ? (
                <View style={styles.lockedBox}>
                  <Text style={styles.none}>{t.profile.locked}</Text>
                  <BigButton scale="family" variant="outline" label={t.profile.openDocs} onPress={() => router.push('/documents')} />
                </View>
              ) : (
                // what a doctor must know first, in the dashboard's black
                <View style={styles.alerts} accessible accessibilityLabel={[`${t.profile.allergies}: ${p?.allergies.join(', ') || text.noAllergies}`, p?.conditions.length ? `${t.profile.conditions}: ${p.conditions.join(', ')}` : '', p?.operations.length ? `${t.profile.operations}: ${p.operations.join(', ')}` : ''].filter(Boolean).join('. ')}>
                  <Text style={styles.alertsLabel}>{p?.allergies.length ? `${t.profile.allergies} · ${t.profile.conditions}` : text.noAllergies}</Text>
                  <View style={styles.chips}>
                    {p?.allergies.map((x) => <Chip key={`a-${x}`} x={x} alert />)}
                    {p?.conditions.map((x) => <Chip key={`c-${x}`} x={x} />)}
                    {p?.operations.map((x) => <Chip key={`o-${x}`} x={x} />)}
                  </View>
                </View>
              )}

              <View style={styles.sheet}>
                <Section icon={<CapsuleIcon size={40} />} label={text.meds} first>
                  {sum.meds.length ? sum.meds.map((m, i) => <Row key={`${m.name}-${i}`} a={m.name} b={m.times.map(showTime).join(' · ')} />) : <None />}
                </Section>

                {pct !== null ? (
                  <Section icon={<CapsuleIcon size={40} />} label={text.taken(SUMMARY_DAYS)}>
                    <Row a={`${pct} %`} b={text.doses(sum.pills.taken, sum.pills.expected)} />
                  </Section>
                ) : null}

                <Section icon={<ScaleIcon size={40} />} label={t.health.weight}>
                  {sum.weight ? (
                    <Row
                      a={`${kg(sum.weight.kg)} kg`}
                      b={[day(sum.weight.at), sum.weight.change !== null && sum.weight.since ? text.since(`${sum.weight.change > 0 ? '+' : sum.weight.change < 0 ? '−' : '±'}${kg(Math.abs(sum.weight.change))}`, day(sum.weight.since)) : null].filter(Boolean).join(' · ')}
                    />
                  ) : (
                    <None />
                  )}
                </Section>

                {sum.next && senior ? (
                  <Section icon={<CalendarIcon size={40} weekday="" day="" />} label={text.next}>
                    <Row a={sum.next.title} b={[visitWhen(sum.next.startsAt, senior.timezone), sum.next.place].filter(Boolean).join(' · ')} />
                  </Section>
                ) : null}

                {sum.docs.length ? (
                  <Section icon={<FolderIcon size={40} />} label={text.docs}>
                    {sum.docs.map((d) => (
                      <Row key={d.id} a={d.title} b={[d.kind, day(d.date, true)].filter(Boolean).join(' · ')} />
                    ))}
                  </Section>
                ) : null}

                {p && (p.doctor.name || p.emergency.name) ? (
                  <Section icon={<IdCardIcon size={40} />} label={text.contacts}>
                    {p.doctor.name ? <Row a={p.doctor.name} b={[t.profile.doctor, p.doctor.phone].filter(Boolean).join(' · ')} /> : null}
                    {p.emergency.name ? <Row a={p.emergency.name} b={[t.profile.emergency, p.emergency.phone].filter(Boolean).join(' · ')} /> : null}
                  </Section>
                ) : null}
              </View>

              <Text style={styles.foot}>{text.foot}</Text>
              <PressScale onPress={sharing ? undefined : sharePdf} accessibilityRole="button" accessibilityLabel={text.sharePdf} style={styles.thin}>
                <Text style={styles.thinText}>{sharing ? text.making : text.sharePdf}</Text>
                <View style={styles.pdf}>
                  <Text style={styles.pdfText}>PDF</Text>
                </View>
              </PressScale>
            </>
          ) : null}
        </ScrollView>
      </WideFrame>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  screen: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40 },
  back: { alignSelf: 'flex-start', paddingVertical: 4, paddingHorizontal: 8 },
  backText: { fontSize: 17, fontWeight: fontWeight.semibold, color: colors.muted },
  loading: { marginTop: 40 },
  lockedBox: { gap: 14 },
  alerts: { padding: 18, borderRadius: 28, backgroundColor: '#0d0d0e', gap: 8 },
  alertsLabel: { fontSize: 13, fontWeight: '500', color: 'rgba(255,255,255,0.55)' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 12, height: 32, borderRadius: 16, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  chipAlert: { backgroundColor: 'rgba(255,90,79,0.22)' },
  chipText: { fontSize: 15, fontWeight: fontWeight.semibold, color: '#fff' },
  chipTextAlert: { color: '#ff8f86' },
  sheet: { marginTop: 10, paddingHorizontal: 16, borderRadius: 24, backgroundColor: colors.surface },
  section: { flexDirection: 'row', gap: 12, paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(0,0,0,0.1)' },
  first: { borderTopWidth: 0 },
  icon: { width: 40, paddingTop: 2 },
  rows: { flex: 1, gap: 6 },
  label: { fontSize: 13, fontWeight: '500', color: colors.muted },
  a: { fontSize: 17, lineHeight: 22, fontWeight: fontWeight.semibold, color: colors.ink },
  b: { fontSize: 14, lineHeight: 19, color: colors.muted },
  none: { fontSize: 16, lineHeight: 22, color: colors.muted },
  foot: { marginTop: 16, marginHorizontal: 8, fontSize: 13, lineHeight: 18, color: colors.muted },
  thin: { marginTop: 14, height: 54, borderRadius: 27, backgroundColor: '#0d0d0e', flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 8 },
  thinText: { flex: 1, fontSize: 16, fontWeight: fontWeight.semibold, color: '#fff' },
  pdf: { height: 38, paddingHorizontal: 16, borderRadius: 19, justifyContent: 'center', backgroundColor: '#fff' },
  pdfText: { fontSize: 14, fontWeight: fontWeight.semibold, color: '#000' },
});
