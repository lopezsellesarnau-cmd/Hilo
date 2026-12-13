import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BigButton } from '@/components/big-button';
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

/** A section of the sheet: a small label on the left line, its rows under it */
function Section({ label, alert, children }: { label: string; alert?: boolean; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={[styles.label, alert && styles.alert]}>{label.toUpperCase()}</Text>
      <View style={styles.rows}>{children}</View>
    </View>
  );
}
function Row({ a, b, strong }: { a: string; b?: string; strong?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={[styles.a, strong && styles.aStrong]}>{a}</Text>
      {b ? <Text style={styles.b}>{b}</Text> : null}
    </View>
  );
}
const None = () => <Text style={styles.none}>{text.none}</Text>;

/**
 * For the doctor (1.4): one sheet with what Hilo already knows, in the order a doctor reads it. Allergies first,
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

          <Text style={styles.kicker}>{text.title.toUpperCase()}</Text>
          <Text style={styles.name} accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
            {senior?.display_name ?? ' '}
          </Text>
          <Text style={styles.sub}>{[p?.birthDate ? text.born(ageOf(p.birthDate), day(`${p.birthDate}T12:00:00`, true)) : null, p?.bloodType ? `${t.profile.bloodType} ${p.bloodType}` : null, text.made(day(new Date().toISOString(), true))].filter(Boolean).join(' · ')}</Text>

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
                <>
                  <Section label={t.profile.allergies} alert>
                    {p?.allergies.length ? p.allergies.map((x) => <Row key={x} a={x} strong />) : <Row a={text.noAllergies} />}
                  </Section>
                  <Section label={t.profile.conditions}>{p?.conditions.length ? p.conditions.map((x) => <Row key={x} a={x} />) : <None />}</Section>
                  {p?.operations.length ? (
                    <Section label={t.profile.operations}>
                      {p.operations.map((x) => (
                        <Row key={x} a={x} />
                      ))}
                    </Section>
                  ) : null}
                </>
              )}

              <Section label={text.meds}>
                {sum.meds.length ? sum.meds.map((m, i) => <Row key={`${m.name}-${i}`} a={m.name} b={m.times.map(showTime).join(' · ')} />) : <None />}
              </Section>

              {pct !== null ? (
                <Section label={text.taken(SUMMARY_DAYS)}>
                  <Row a={`${pct} %`} b={text.doses(sum.pills.taken, sum.pills.expected)} strong />
                </Section>
              ) : null}

              <Section label={t.health.weight}>
                {sum.weight ? (
                  <Row
                    a={`${kg(sum.weight.kg)} kg`}
                    b={[day(sum.weight.at), sum.weight.change !== null && sum.weight.since ? text.since(`${sum.weight.change > 0 ? '+' : sum.weight.change < 0 ? '−' : '±'}${kg(Math.abs(sum.weight.change))}`, day(sum.weight.since)) : null].filter(Boolean).join(' · ')}
                    strong
                  />
                ) : (
                  <None />
                )}
              </Section>

              {sum.next && senior ? (
                <Section label={text.next}>
                  <Row a={sum.next.title} b={[visitWhen(sum.next.startsAt, senior.timezone), sum.next.place].filter(Boolean).join(' · ')} />
                </Section>
              ) : null}

              {sum.docs.length ? (
                <Section label={text.docs}>
                  {sum.docs.map((d) => (
                    <Row key={d.id} a={d.title} b={[d.kind, day(d.date, true)].filter(Boolean).join(' · ')} />
                  ))}
                </Section>
              ) : null}

              {p && (p.doctor.name || p.emergency.name) ? (
                <Section label={text.contacts}>
                  {p.doctor.name ? <Row a={p.doctor.name} b={[t.profile.doctor, p.doctor.phone].filter(Boolean).join(' · ')} /> : null}
                  {p.emergency.name ? <Row a={p.emergency.name} b={[t.profile.emergency, p.emergency.phone].filter(Boolean).join(' · ')} /> : null}
                </Section>
              ) : null}

              <Text style={styles.foot}>{text.foot}</Text>
              <View style={styles.share}>
                <BigButton scale="family" label={sharing ? text.making : text.sharePdf} onPress={sharing ? undefined : sharePdf} />
              </View>
            </>
          ) : null}
        </ScrollView>
      </WideFrame>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  screen: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 40 },
  back: { alignSelf: 'flex-start', paddingVertical: 4 },
  backText: { fontSize: 17, fontWeight: fontWeight.semibold, color: colors.muted },
  kicker: { marginTop: 18, fontSize: 13, fontWeight: fontWeight.bold, letterSpacing: 1, color: colors.muted },
  name: { marginTop: 4, fontSize: 44, lineHeight: 48, fontWeight: fontWeight.bold, letterSpacing: -1.8, color: colors.ink },
  sub: { marginTop: 6, fontSize: 16, fontWeight: fontWeight.semibold, color: colors.muted },
  loading: { marginTop: 40 },
  lockedBox: { marginTop: 28, gap: 14 },
  section: { marginTop: 24, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(0,0,0,0.2)', gap: 10 },
  label: { fontSize: 12, fontWeight: fontWeight.bold, letterSpacing: 1, color: colors.muted },
  alert: { color: colors.error },
  rows: { gap: 10 },
  row: { gap: 2 },
  a: { fontSize: 19, lineHeight: 24, fontWeight: fontWeight.semibold, color: colors.ink },
  aStrong: { fontWeight: fontWeight.bold },
  b: { fontSize: 15, lineHeight: 20, color: colors.muted },
  none: { fontSize: 16, lineHeight: 22, color: colors.muted },
  share: { marginTop: 24 },
  foot: { marginTop: 32, fontSize: 13, lineHeight: 18, color: colors.muted },
});
