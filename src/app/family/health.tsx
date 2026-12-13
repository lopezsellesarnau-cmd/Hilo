import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Animated, { FadeIn, LinearTransition, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LockIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { loadTodayDoses } from '@/components/today-pills';
import { type WeightPoint } from '@/components/weight-chart';
import { WideFrame } from '@/components/wide-split';
import { dateLocale, t } from '@/i18n';
import { cachedDocs } from '@/lib/documents';
import { isGrandparent, useMe } from '@/lib/me';
import { selectedSenior } from '@/lib/grandparents';
import { supabase } from '@/lib/supabase';
import { showTime, type Dose } from '@/lib/time';
import { ageOf, loadProfile, profileSuggestions, type HealthProfile } from '@/lib/health-profile';
import { loadVisitNotes, type VisitNotes } from '@/lib/visit-notes';
import { loadVisits, visitDay, visitWhen, type Visit } from '@/lib/visits';
import { colors, fontWeight } from '@/theme';

/**
 * Salud (v2, frame "3 · Health"): the folder for her health. A grid that opens like the StackD Image accordion:
 * press a block and it takes its row, the row grows, the other row folds down to one line. Inside, a short
 * look (today's pills, the weight line, the last documents, the next visit) and an arrow to its own page.
 */

type Senior = { id: string; family_id: string; timezone: string; display_name: string };

/** The weight line, small: the last points, oldest on the left */
function Spark({ points, width = 280, height = 70 }: { points: number[]; width?: number; height?: number }) {
  if (points.length < 2) return null;
  const lo = Math.min(...points) - 0.3;
  const hi = Math.max(...points) + 0.3;
  const xy = points.map((v, i) => [4 + (i / (points.length - 1)) * (width - 8), 6 + (height - 12) * (1 - (v - lo) / (hi - lo))] as const);
  const d = xy.map(([x, y], i) => (i ? `C${(xy[i - 1][0] + x) / 2} ${xy[i - 1][1]} ${(xy[i - 1][0] + x) / 2} ${y} ${x} ${y}` : `M${x} ${y}`)).join(' ');
  return (
    <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
      <Path d={d} fill="none" stroke={colors.ink} strokeWidth={4} strokeLinecap="round" />
    </Svg>
  );
}

/** A line in an open block: bold first line, quiet second */
function Line({ a, b, dark, right }: { a: string; b: string; dark?: boolean; right?: ReactNode }) {
  return (
    <View style={[styles.line, dark && styles.lineDark]}>
      <View style={styles.lineText}>
        <Text style={[styles.lineA, dark && styles.onInk]} numberOfLines={1}>
          {a}
        </Text>
        <Text style={[styles.lineB, dark && styles.lineBDark]} numberOfLines={1}>
          {b}
        </Text>
      </View>
      {right}
    </View>
  );
}
/** The health profile on Health: a medical ID card, one tap opens the profile */
function ProfileCard({ name, profile, found, onPress }: { name: string; profile: HealthProfile | 'locked' | null; found: number; onPress: () => void }) {
  const text = t.health;
  const p = profile && profile !== 'locked' ? profile : null;
  const chips = p ? [...p.allergies.map((x) => ({ x, alert: true })), ...p.conditions.map((x) => ({ x, alert: false }))] : [];
  const shown = chips.slice(0, 4);
  const contacts = p ? [p.doctor.name, p.emergency.name && `${text.callLabel} ${p.emergency.name}`].filter(Boolean).join(' · ') : '';
  return (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityLabel={`${t.profile.title}: ${name}`} style={pc.card}>
      <View style={pc.top}>
        <View style={pc.names}>
          <Text style={pc.label}>{t.profile.title.toUpperCase()}</Text>
          <Text style={pc.name} numberOfLines={1} adjustsFontSizeToFit>
            {name}
            {p?.birthDate ? <Text style={pc.age}>{`  ${ageOf(p.birthDate)}`}</Text> : null}
          </Text>
        </View>
        <View style={[pc.blood, !p?.bloodType && pc.bloodEmpty]} accessible accessibilityLabel={`${t.profile.bloodType}: ${p?.bloodType ?? '?'}`}>
          <Text style={[pc.bloodText, !p?.bloodType && pc.bloodTextEmpty]}>{p?.bloodType ?? '?'}</Text>
        </View>
      </View>
      {shown.length ? (
        <View style={pc.chips}>
          {shown.map(({ x, alert }) => (
            <View key={`${alert}-${x}`} style={[pc.chip, alert && pc.chipAlert]}>
              <Text style={[pc.chipText, alert && pc.chipTextAlert]} numberOfLines={1}>
                {alert ? `! ${x}` : x}
              </Text>
            </View>
          ))}
          {chips.length > shown.length ? <Text style={pc.more}>+{chips.length - shown.length}</Text> : null}
        </View>
      ) : (
        <Text style={pc.empty}>{profile === 'locked' ? text.docsLocked : text.profileEmpty}</Text>
      )}
      <View style={pc.foot}>
        <Text style={[pc.contacts, found > 0 && pc.foundHint]} numberOfLines={1}>
          {found ? t.profile.found(found) : contacts || text.profileAdd}
        </Text>
        <Text style={pc.arrow}>→</Text>
      </View>
    </PressScale>
  );
}

const pc = StyleSheet.create({
  doctor: { marginTop: 10, marginBottom: -16, height: 60, borderRadius: 30, paddingHorizontal: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.ink },
  doctorText: { fontSize: 18, fontWeight: fontWeight.bold, color: colors.onAccent },
  doctorArrow: { fontSize: 20, fontWeight: fontWeight.bold, color: colors.onAccent },
  card: { marginTop: 28, padding: 22, gap: 16, borderRadius: 30, backgroundColor: colors.surface },
  top: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  names: { flex: 1, gap: 2 },
  label: { fontSize: 12, fontWeight: fontWeight.bold, letterSpacing: 1, color: colors.muted },
  name: { fontSize: 40, lineHeight: 44, fontWeight: fontWeight.bold, letterSpacing: -1.6, color: colors.ink },
  age: { fontSize: 24, fontWeight: fontWeight.bold, letterSpacing: -0.6, color: colors.muted },
  blood: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  bloodEmpty: { backgroundColor: 'transparent', borderWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(0,0,0,0.2)' },
  bloodText: { fontSize: 20, fontWeight: fontWeight.heavy, letterSpacing: -0.5, color: colors.onAccent },
  bloodTextEmpty: { color: 'rgba(0,0,0,0.3)' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: 'center', borderWidth: 1.5, borderColor: colors.ink },
  chipAlert: { backgroundColor: colors.error, borderColor: colors.error },
  chipText: { fontSize: 15, fontWeight: fontWeight.bold, color: colors.ink },
  chipTextAlert: { color: '#fff' },
  more: { fontSize: 15, fontWeight: fontWeight.bold, color: colors.muted },
  empty: { fontSize: 17, lineHeight: 23, color: colors.muted },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(0,0,0,0.15)' },
  contacts: { flex: 1, fontSize: 15, fontWeight: fontWeight.semibold, color: colors.muted },
  foundHint: { color: colors.ink, fontWeight: fontWeight.bold },
  arrow: { fontSize: 20, fontWeight: fontWeight.bold, color: colors.ink },
});

type BlockId = 'pills' | 'weight' | 'docs' | 'visits' | 'notes';
const DAY = 86_400_000;
const kg = (n: number) => n.toFixed(1).replace('.', ',');
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${kg(Math.abs(n))}`;

export default function HealthScreen() {
  const grandparent = isGrandparent(useMe());
  const text = t.health;
  const reduce = useReducedMotion();
  const [senior, setSenior] = useState<Senior | null>(null);
  const [docCount, setDocCount] = useState<number | null>(null);
  // "Ready for Friday": only with a visit in the next two weeks
  const [notes, setNotes] = useState<VisitNotes | null>(null);
  const [doses, setDoses] = useState<Dose[] | null>(null);
  const [weights, setWeights] = useState<WeightPoint[]>([]);
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [tz, setTz] = useState('UTC');
  const [open, setOpen] = useState<BlockId | null>(null);
  // the health profile, opened on this phone ('locked': the family's folder isn't open here)
  const [profile, setProfile] = useState<HealthProfile | 'locked' | null>(null);
  const [found, setFound] = useState(0);

  const load = useCallback(async () => {
    const { data: s } = await selectedSenior('id, family_id, timezone, display_name');
    if (!s) return;
    setSenior(s as Senior);
    setTz(s.timezone);
    if (!grandparent)
      loadProfile(s.id)
        .then((pr) => {
          setProfile(pr);
          if (pr !== 'locked') profileSuggestions(pr).then((f) => setFound(f.length)).catch(() => {});
        })
        .catch(() => setProfile(null));
    loadVisits(s.id)
      .then((v) => {
        setVisits(v);
        const soon = v[0] && Date.parse(v[0].startsAt) - Date.now() < 14 * DAY;
        if (soon) loadVisitNotes(s.id, s.timezone).then(setNotes).catch(() => {});
        else setNotes(null);
      })
      .catch(() => {});
    // How many documents (the server can count them; it can't read them)
    supabase
      .from('documents')
      .select('id', { count: 'exact', head: true })
      .then(({ count }) => setDocCount(count ?? 0));
    const [d, { data: w }] = await Promise.all([
      loadTodayDoses(s.id, s.timezone).catch(() => null),
      supabase.from('weights').select('kg, measured_at').eq('person_id', s.id).order('measured_at', { ascending: false }).limit(400),
    ]);
    setDoses(d);
    const list = (w ?? []).map((r) => ({ kg: Number(r.kg), at: r.measured_at as string }));
    setWeights(list);
  }, [grandparent]);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load]),
  );

  const taken = doses?.filter((d) => d.takenAt).length ?? 0;
  const last = weights[0];
  // The weight over the three months before the last weighing, oldest first
  const recent = last ? weights.filter((w) => Date.parse(w.at) > Date.parse(last.at) - 92 * 86_400_000).reverse() : [];
  const delta = recent.length >= 2 ? recent[recent.length - 1].kg - recent[0].kg : null;
  const opened = cachedDocs().slice(0, 3); // only if the folder is open on this phone
  const next = visits?.[0];
  // The weight a month before the last one
  const monthAgo = last ? weights.find((w) => Date.parse(w.at) <= Date.parse(last.at) - 25 * DAY) : undefined;
  const weightLine = last ? `${kg(last.kg)} kg` : text.noWeight;
  const weightSub = last && monthAgo ? text.inAMonth(signed(last.kg - monthAgo.kg)) : '';
  const missedLine = (n: VisitNotes) =>
    n.missed.length
      ? `${n.missed
          .slice(0, 2)
          .map((m) => `${m.name} · ${new Date(`${m.date}T12:00:00`).toLocaleDateString(dateLocale, { weekday: 'short' }).replace('.', '')} ${showTime(m.time)}`)
          .join(', ')}${n.missed.length > 2 ? ` +${n.missed.length - 2}` : ''}`
      : text.noneMissed;
  const shareNotes = () => {
    if (!notes || !senior || !next) return;
    Share.share({
      message: [
        text.notesHead(senior.display_name, next.title, visitWhen(next.startsAt, tz)),
        `${text.pillsTaken(notes.taken, notes.expected)}${notes.missed.length ? ` ${text.missedList(notes.missed.map((m) => `${m.name} ${new Date(`${m.date}T12:00:00`).toLocaleDateString(dateLocale, { weekday: 'short', day: 'numeric' })} ${showTime(m.time)}`).join(', '))}` : ''}`,
        last ? `${text.weight}: ${weightLine}${weightSub ? ` (${weightSub})` : ''}` : '',
        text.talked(notes.talkedDays, notes.days),
      ]
        .filter(Boolean)
        .join('\n'),
    });
  };
  const go = (label: string, onPress: () => void, dark?: boolean) => (
    <PressScale onPress={onPress} accessibilityRole="button" style={[styles.go, dark && styles.goDark]}>
      <Text style={[styles.goText, dark && styles.goTextDark]}>{label} →</Text>
    </PressScale>
  );

  const blocks: Record<BlockId, { small: string; big: string; dark?: boolean; soon?: boolean; detail?: ReactNode; more?: ReactNode }> = {
    pills: {
      small: text.pills,
      big: doses?.length ? `${taken}/${doses.length}` : '–',
      dark: true,
      detail: doses?.length ? (
        doses.map((d) => (
          <View key={d.key} style={styles.doseRow}>
            <View style={styles.doseText}>
              <Text style={[styles.doseName, styles.onInk]} numberOfLines={1}>
                {d.name}
              </Text>
              <Text style={styles.doseTime}>{showTime(d.time)}</Text>
            </View>
            <View style={[styles.cap, d.takenAt ? styles.capOn : styles.capOff]} />
          </View>
        ))
      ) : (
        <Text style={[styles.doseTime, styles.pad]}>{text.pillsNone}</Text>
      ),
      // the big cards and "Next 21:00": its own page, like the frame "4 · Her pills"
      more: go(text.herPills, () => router.push('/her-pills'), true),
    },
    weight: {
      small: text.weight,
      big: last ? String(last.kg).replace('.', ',') : '–',
      detail: (
        <>
          <Spark points={recent.map((w) => w.kg)} />
          {delta !== null ? (
            <Line
              a={text.since(`${delta > 0 ? '+' : delta < 0 ? '−' : '±'}${Math.abs(delta).toFixed(1).replace('.', ',')}`, new Date(recent[0].at).toLocaleDateString(dateLocale, { day: 'numeric', month: 'short' }))}
              b={last ? `${String(last.kg).replace('.', ',')} kg · ${new Date(last.at).toLocaleDateString(dateLocale, { day: 'numeric', month: 'short' })}` : ''}
            />
          ) : (
            <Text style={[styles.lineB, styles.pad]}>{text.weightEmpty}</Text>
          )}
        </>
      ),
      // the tape and the full chart: its own white page, like the frame "6 · Weight"
      more: go(text.weigh, () => router.push('/weight')),
    },
    docs: {
      small: text.docs,
      big: docCount === null ? '' : String(docCount),
      detail: opened.length ? (
        opened.map((d) => <Line key={d.id} a={d.meta.title} b={new Date(d.meta.date ? `${d.meta.date}T12:00:00` : d.createdAt).toLocaleDateString(dateLocale, { day: 'numeric', month: 'short', year: 'numeric' })} />)
      ) : (
        <Text style={[styles.lineB, styles.pad]}>{docCount ? text.docsLocked : text.docsNone}</Text>
      ),
      // Ask Hilo (frame 5) only when there's something to find
      more: (
        <View style={styles.goRow}>
          {go(text.openDocs, () => router.push('/documents'))}
          {docCount ? go(t.docs.askLabel, () => router.push('/ask')) : null}
        </View>
      ),
    },
    visits: {
      small: text.visits,
      big: next ? visitDay(next.startsAt, tz) : visits ? '–' : '',
      detail: next ? (
        <>
          <Text style={styles.visitWhat} numberOfLines={2}>
            {next.title}
          </Text>
          <Text style={styles.lineB}>{[visitWhen(next.startsAt, tz), next.place].filter(Boolean).join(' · ')}</Text>
          {visits && visits.length > 1 ? <Line a={visits[1].title} b={visitWhen(visits[1].startsAt, tz)} /> : null}
        </>
      ) : (
        <Text style={[styles.lineB, styles.pad]}>{t.visits.none}</Text>
      ),
      // the list and the form with the wheels
      more: go(text.allVisits, () => router.push('/visits')),
    },
    notes: {
      small: next ? text.readyFor(visitDay(next.startsAt, tz)) : '',
      big: text.visitNotes,
      detail: notes ? (
        <>
          <Line a={text.pillsTaken(notes.taken, notes.expected)} b={missedLine(notes)} />
          <Line a={weightLine} b={weightSub || text.weight} />
          <Line a={text.talked(notes.talkedDays, notes.days)} b={text.lastDays} />
        </>
      ) : null,
      more: go(text.shareNotes, shareNotes),
    },
  };
  // A grandparent doesn't get the documents: they're opened with the family's own keys (members only)
  const ROWS: BlockId[][] = [['pills', 'weight'], grandparent ? ['visits'] : ['docs', 'visits'], ...(notes && next ? [['notes'] as BlockId[]] : [])];
  const openRow = ROWS.findIndex((r) => r.includes(open as BlockId));
  const layout = reduce ? undefined : LinearTransition.springify().damping(16).stiffness(280).mass(0.8);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <WideFrame>
        <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.screen}>
          <View style={styles.head}>
            <Text style={styles.title} accessibilityRole="header">
              {text.title}
            </Text>
            <View accessible accessibilityLabel={text.locked}>
              <LockIcon />
            </View>
          </View>

          {/* The health profile as a medical ID: their name, blood type, allergies in red, conditions, who to call */}
          {!grandparent && senior ? (
            <>
              <ProfileCard name={senior.display_name} profile={profile} found={found} onPress={() => router.push('/health-profile')} />
              <PressScale onPress={() => router.push('/doctor-summary')} accessibilityRole="button" style={pc.doctor}>
                <Text style={pc.doctorText}>{text.forDoctor}</Text>
                <Text style={pc.doctorArrow}>→</Text>
              </PressScale>
            </>
          ) : null}

          <View style={styles.grid}>
            {ROWS.map((row, r) => {
              const tall = openRow === r;
              const fold = openRow >= 0 && !tall;
              return (
                <Animated.View key={r} layout={layout} style={[styles.row, fold && styles.rowFold]}>
                  {row.map((id) => {
                    const b = blocks[id];
                    const me = open === id;
                    if (tall && !me) return null; // the open block takes the whole row
                    return (
                      <Animated.View key={id} layout={layout} style={styles.cell}>
                        {me ? (
                          // open: only the header closes it, so the tape and the tabs inside get their touches
                          <View style={[styles.block, styles.blockOpen, b.dark && styles.dark]}>
                            <View style={styles.openHead}>
                              <Text style={[styles.small, b.dark && styles.smallDark]}>{b.small}</Text>
                              <PressScale onPress={() => setOpen(null)} accessibilityRole="button" accessibilityLabel={t.common.close} hitSlop={10} style={[styles.close, b.dark && styles.closeDark]}>
                                <Text style={[styles.closeText, b.dark && styles.onInk]}>✕</Text>
                              </PressScale>
                            </View>
                            <Animated.View entering={reduce ? undefined : FadeIn.delay(120).duration(220)} style={styles.detail}>
                              {b.detail}
                            </Animated.View>
                            {b.more ? (
                              <Animated.View entering={reduce ? undefined : FadeIn.delay(220).duration(220)} style={styles.more}>
                                {b.more}
                              </Animated.View>
                            ) : null}
                          </View>
                        ) : (
                          <PressScale
                            onPress={b.soon ? undefined : () => setOpen(id)}
                            disabled={b.soon}
                            accessibilityRole="button"
                            accessibilityLabel={`${b.small}: ${b.big}`}
                            accessibilityState={{ expanded: false }}
                            style={[styles.block, fold && styles.blockFold, b.dark && styles.dark]}>
                            <View style={fold ? styles.foldLine : undefined}>
                              <Text style={[styles.small, b.dark && styles.smallDark]}>{b.small}</Text>
                              <Text style={[b.soon ? styles.soon : fold ? styles.bigFold : styles.big, b.dark && styles.onInk]} numberOfLines={1} adjustsFontSizeToFit>
                                {b.big}
                              </Text>
                            </View>
                          </PressScale>
                        )}
                      </Animated.View>
                    );
                  })}
                </Animated.View>
              );
            })}
          </View>
        </ScrollView>
      </WideFrame>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  screen: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 120 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  openHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  closeDark: { backgroundColor: 'rgba(255,255,255,0.14)' },
  closeText: { fontSize: 15, fontWeight: fontWeight.bold, color: colors.ink },
  title: { fontSize: 48, fontWeight: fontWeight.bold, letterSpacing: -2, color: colors.ink },
  locked: { marginTop: 6, fontSize: 15, color: colors.muted },
  grid: { marginTop: 28, gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
  rowFold: {},
  cell: { flex: 1 },
  block: { minHeight: 178, borderRadius: 30, padding: 20, justifyContent: 'space-between', backgroundColor: colors.surface },
  blockFold: { minHeight: 72, paddingVertical: 0, justifyContent: 'center' },
  blockOpen: { minHeight: 340, justifyContent: 'flex-start' },
  dark: { backgroundColor: colors.ink },
  foldLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  small: { fontSize: 15, fontWeight: fontWeight.semibold, color: colors.muted },
  smallDark: { color: 'rgba(255,255,255,0.55)' },
  big: { marginTop: 70, fontSize: 56, fontWeight: fontWeight.bold, letterSpacing: -2.5, color: colors.ink },
  bigFold: { fontSize: 28, fontWeight: fontWeight.bold, letterSpacing: -1, color: colors.ink },
  onInk: { color: colors.onAccent },
  soon: { marginTop: 70, fontSize: 22, fontWeight: fontWeight.bold, letterSpacing: -0.5, color: 'rgba(0,0,0,0.25)' },
  detail: { marginTop: 14 },
  pad: { paddingVertical: 12 },
  more: { marginTop: 'auto', paddingTop: 16 },
  goRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  go: { alignSelf: 'flex-start', height: 44, borderRadius: 22, paddingHorizontal: 18, justifyContent: 'center', backgroundColor: colors.ink },
  goDark: { backgroundColor: colors.onAccent },
  goText: { fontSize: 16, fontWeight: fontWeight.bold, color: colors.onAccent },
  goTextDark: { color: colors.ink },
  line: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(0,0,0,0.12)' },
  lineDark: { borderTopColor: 'rgba(255,255,255,0.18)' },
  lineText: { flex: 1, paddingRight: 12 },
  lineA: { fontSize: 19, fontWeight: fontWeight.bold, letterSpacing: -0.4, color: colors.ink },
  lineB: { marginTop: 2, fontSize: 15, fontWeight: fontWeight.semibold, color: colors.muted },
  lineBDark: { color: 'rgba(255,255,255,0.55)' },
  visitWhat: { fontSize: 30, lineHeight: 33, fontWeight: fontWeight.bold, letterSpacing: -1, color: colors.ink, marginBottom: 6 },
  doseRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.18)' },
  doseText: { flex: 1, paddingRight: 12 },
  doseName: { fontSize: 22, fontWeight: fontWeight.bold, letterSpacing: -0.6 },
  doseTime: { marginTop: 2, fontSize: 15, fontWeight: fontWeight.semibold, color: 'rgba(255,255,255,0.55)' },
  cap: { width: 44, height: 24, borderRadius: 12 },
  capOn: { backgroundColor: colors.onAccent },
  capOff: { borderWidth: 2.5, borderColor: 'rgba(255,255,255,0.3)' },
  weightDetail: { gap: 16 },
  kg: { fontSize: 96, lineHeight: 96, fontWeight: fontWeight.bold, letterSpacing: -3.5, color: colors.ink, fontVariant: ['tabular-nums'] },
  kgUnit: { fontSize: 24, letterSpacing: 0, color: 'rgba(0,0,0,0.3)' },
  tape: { marginTop: 4 },
  save: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  saving: { opacity: 0.5 },
  saveText: { fontSize: 17, fontWeight: fontWeight.bold, color: colors.onAccent },
});
