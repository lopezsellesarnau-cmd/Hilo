import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import Animated, { useAnimatedProps } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CalendarIcon, CapsuleIcon, FolderIcon, HEALTH_COLORS as C, IdCardIcon, ScaleIcon } from '@/components/health-icons';
import { Float, RainbowEdge, Ring, RollingWord, useFill, useRoll } from '@/components/health-motion';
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
import { loadVisits, type Visit } from '@/lib/visits';
import { colors, fontWeight } from '@/theme';

/**
 * Salud (1.4, sketch ~/hilo/sketches/health-widgets.html): long black widgets like Live Activities, one per part,
 * all on one screen. Each has a 3D icon in StackD Finish's palette, a label, one value and one small picture.
 * A tap opens that part's own page. "For the doctor" is the thin one at the bottom.
 */

type Senior = { id: string; family_id: string; timezone: string; display_name: string };
const DAY = 86_400_000;
const kg = (n: number) => n.toFixed(1).replace('.', ',');
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${kg(Math.abs(n))}`;
const dayIn = (iso: string | number, timeZone: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone });

/** One long widget: icon, label, value, a quiet line, and a picture on the right */
function Widget({ icon, phase = 0, edge, label, value, unit, sub, right, onPress, a11y }: { icon: ReactNode; phase?: number; edge?: boolean; label: string; value: ReactNode; unit?: string; sub?: string; right?: ReactNode; onPress?: () => void; a11y: string }) {
  return (
    <PressScale onPress={onPress} disabled={!onPress} accessibilityRole="button" accessibilityLabel={a11y} style={s.wg}>
      {edge ? <RainbowEdge radius={32} /> : null}
      <Float phase={phase}>{icon}</Float>
      <View style={s.mid}>
        <Text style={s.lab} numberOfLines={1}>
          {label}
        </Text>
        {typeof value === 'string' ? (
          <Text style={s.val} numberOfLines={1}>
            {value}
            {unit ? <Text style={s.unit}>{` ${unit}`}</Text> : null}
          </Text>
        ) : (
          value
        )}
        {sub ? (
          <Text style={s.sub} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
      {right ? <View style={s.right}>{right}</View> : null}
    </PressScale>
  );
}

/** A small ring: done (green with a tick) or how far along */
const AnimatedPath = Animated.createAnimatedComponent(Path);

/** The weight line, small and cyan, ending in a dot */
function Spark({ points, width = 86, height = 34 }: { points: number[]; width?: number; height?: number }) {
  const draw = useFill(1);
  const line = useAnimatedProps(() => ({ strokeDashoffset: 300 * (1 - draw.value) }));
  if (points.length < 2) return null;
  const lo = Math.min(...points) - 0.3;
  const hi = Math.max(...points) + 0.3;
  const xy = points.map((v, i) => [2 + (i / (points.length - 1)) * (width - 4), 4 + (height - 8) * (1 - (v - lo) / (hi - lo))] as const);
  const d = xy.map(([x, y], i) => (i ? `C${(xy[i - 1][0] + x) / 2} ${xy[i - 1][1]} ${(xy[i - 1][0] + x) / 2} ${y} ${x} ${y}` : `M${x} ${y}`)).join(' ');
  const [ex, ey] = xy[xy.length - 1];
  return (
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <Defs>
        <LinearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={C.cyan} stopOpacity={0.25} />
          <Stop offset="1" stopColor={C.cyan} stopOpacity={0} />
        </LinearGradient>
        <LinearGradient id="spark-line" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={C.cyan} stopOpacity={0.25} />
          <Stop offset="1" stopColor={C.cyan} />
        </LinearGradient>
      </Defs>
      <Path d={`${d} L${ex} ${height} L2 ${height}Z`} fill="url(#spark-fill)" />
      <AnimatedPath d={d} fill="none" stroke="url(#spark-line)" strokeWidth={2.4} strokeLinecap="round" strokeDasharray={300} animatedProps={line} />
      <Circle cx={ex} cy={ey} r={7} fill={C.cyan} opacity={0.2} />
      <Circle cx={ex} cy={ey} r={3.4} fill={C.cyan} />
    </Svg>
  );
}

export default function HealthScreen() {
  const grandparent = isGrandparent(useMe());
  const text = t.health;
  const [senior, setSenior] = useState<Senior | null>(null);
  const [docCount, setDocCount] = useState<number | null>(null);
  const [doses, setDoses] = useState<Dose[] | null>(null);
  const [weights, setWeights] = useState<WeightPoint[]>([]);
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [tz, setTz] = useState('UTC');
  // the health profile, opened on this phone ('locked': the family's folder isn't open here)
  const [profile, setProfile] = useState<HealthProfile | 'locked' | null>(null);
  const [found, setFound] = useState(0);
  const [today, setToday] = useState('');

  const load = useCallback(async () => {
    const { data: sr } = await selectedSenior('id, family_id, timezone, display_name');
    if (!sr) return;
    setSenior(sr as Senior);
    setTz(sr.timezone);
    setToday(dayIn(Date.now(), sr.timezone));
    if (!grandparent)
      loadProfile(sr.id)
        .then((pr) => {
          setProfile(pr);
          if (pr !== 'locked') profileSuggestions(pr).then((f) => setFound(f.length)).catch(() => {});
        })
        .catch(() => setProfile(null));
    loadVisits(sr.id)
      .then(setVisits)
      .catch(() => {});
    // How many documents (the server can count them; it can't read them)
    supabase
      .from('documents')
      .select('id', { count: 'exact', head: true })
      .then(({ count }) => setDocCount(count ?? 0));
    const [d, { data: w }] = await Promise.all([
      loadTodayDoses(sr.id, sr.timezone).catch(() => null),
      supabase.from('weights').select('kg, measured_at').eq('person_id', sr.id).order('measured_at', { ascending: false }).limit(400),
    ]);
    setDoses(d);
    setWeights((w ?? []).map((r) => ({ kg: Number(r.kg), at: r.measured_at as string })));
  }, [grandparent]);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load]),
  );

  // Profile: the first thing a doctor must know, an allergy first
  const p = profile && profile !== 'locked' ? profile : null;
  const items = p
    ? [
        ...p.allergies.map((w) => ({ w, kind: t.profile.allergies, alert: true })),
        ...p.conditions.map((w) => ({ w, kind: t.profile.conditions, alert: false })),
        ...(p.doctor.name ? [{ w: p.doctor.name, kind: t.profile.doctor, alert: false }] : []),
      ]
    : [];
  const roll = items[useRoll(items.length)];
  const firstAllergy = roll?.alert;
  const headline = roll?.w;
  const kind = roll?.kind ?? '';
  const who = [senior?.display_name, p?.birthDate ? String(ageOf(p.birthDate)) : '', p?.bloodType].filter(Boolean).join(' · ');

  // Pills
  const taken = doses?.filter((d) => d.takenAt).length ?? 0;
  const nextDose = doses?.find((d) => !d.takenAt);

  // Weight: the line over three months, the change in a month
  const last = weights[0];
  const recent = last ? weights.filter((w) => Date.parse(w.at) > Date.parse(last.at) - 92 * DAY).reverse() : [];
  const monthAgo = last ? weights.find((w) => Date.parse(w.at) <= Date.parse(last.at) - 25 * DAY) : undefined;

  // Documents: the newest, if the folder is open on this phone
  const newest = cachedDocs()[0];

  // Next visit: its day on the calendar, how many days to go
  const next = visits?.[0];
  const days = next ? Math.round((Date.parse(dayIn(next.startsAt, tz)) - Date.parse(today || dayIn(next.startsAt, tz))) / DAY) : 0;
  const nd = next ? new Date(next.startsAt) : null;
  const weekday = nd ? nd.toLocaleDateString(dateLocale, { weekday: 'short', timeZone: tz }).replace('.', '') : '';
  const visitValue = nd ? `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${nd.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz })}` : '–';

  return (
    <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
      <WideFrame>
        <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={s.screen}>
          <View style={s.head}>
            <Text style={s.title} accessibilityRole="header">
              {text.title}
            </Text>
            <View accessible accessibilityLabel={text.locked}>
              <LockIcon />
            </View>
          </View>

          <View style={s.list}>
            {!grandparent && senior ? (
              <Widget
                icon={<IdCardIcon />}
                label={who}
                edge
                value={headline ? <RollingWord word={headline} style={[s.val, firstAllergy && s.alert]} /> : (profile === 'locked' ? t.profile.title : text.profileAdd)}
                sub={found ? t.profile.found(found) : undefined}
                right={kind ? <View style={[s.chip, firstAllergy && s.chipAlert]}><Text style={[s.chipText, firstAllergy && s.alert]}>{kind}</Text></View> : null}
                onPress={() => router.push('/health-profile')}
                a11y={`${t.profile.title}: ${[who, ...items.map((x) => x.w)].filter(Boolean).join(', ')}`}
              />
            ) : null}

            <Widget
              icon={<CapsuleIcon />}
              phase={.2}
              label={text.pillsToday}
              value={doses?.length ? text.ofTotal(taken, doses.length) : text.pillsNone}
              unit={doses?.length ? text.takenLower : undefined}
              sub={doses?.length ? (nextDose ? text.nextAt(showTime(nextDose.time)) : text.allTaken) : undefined}
              right={doses?.length ? doses.slice(0, 4).map((d) => (d.takenAt ? <Ring key={d.key} p={1} color={C.green} tick label={showTime(d.time)} /> : <Ring key={d.key} p={d === nextDose ? 0.25 : 0} color={C.pink} label={showTime(d.time)} />)) : null}
              onPress={() => router.push('/her-pills')}
              a11y={`${text.pillsToday}: ${doses?.length ? text.pillsTaken(taken, doses.length) : text.pillsNone}`}
            />

            <Widget
              icon={<ScaleIcon />}
              phase={.4}
              label={text.weight}
              value={last ? kg(last.kg) : text.noWeight}
              unit={last ? 'kg' : undefined}
              sub={last && monthAgo ? text.inAMonth(signed(last.kg - monthAgo.kg)) : undefined}
              right={<Spark points={recent.map((w) => w.kg)} />}
              onPress={() => router.push('/weight')}
              a11y={`${text.weight}: ${last ? `${kg(last.kg)} kg` : text.noWeight}`}
            />

            {!grandparent ? (
              <Widget
                icon={<FolderIcon />}
              phase={.6}
                label={text.docs}
                value={docCount === null ? '' : docCount ? String(docCount) : text.docsNone}
                unit={docCount ? text.saved : undefined}
                sub={newest?.meta.title}
                right={
                  found ? (
                    <View style={s.chip}>
                      <View style={s.dot} />
                      <Text style={s.chipText}>{text.foundShort(found)}</Text>
                    </View>
                  ) : null
                }
                onPress={() => router.push('/documents')}
                a11y={`${text.docs}: ${docCount ?? ''}`}
              />
            ) : null}

            <Widget
              phase={0.8}
              icon={<CalendarIcon weekday={nd ? weekday.slice(0, 3).toUpperCase() : '–'} day={nd ? nd.toLocaleDateString('en-GB', { day: 'numeric', timeZone: tz }) : ''} />}
              label={text.nextVisit}
              value={visitValue}
              sub={next ? [next.title, next.place].filter(Boolean).join(' · ') : t.visits.none}
              right={next ? <Ring p={Math.max(0.08, 1 - days / 7)} color={C.amber} size={40} label={text.inDays(days)} /> : null}
              onPress={() => router.push('/visits')}
              a11y={`${text.nextVisit}: ${next ? `${next.title}, ${visitValue}, ${text.inDays(days)}` : t.visits.none}`}
            />

            {!grandparent && senior ? (
              <PressScale onPress={() => router.push('/doctor-summary')} accessibilityRole="button" accessibilityLabel={text.forDoctor} style={s.thin}>
                <Svg width={20} height={22} viewBox="0 0 20 24">
                  <Path d="M3 1h10l6 6v14a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2Z" fill="none" stroke="#fff" strokeWidth={1.8} />
                  <Path d="M10 9v6M7 12h6" stroke={C.pink} strokeWidth={2} strokeLinecap="round" />
                </Svg>
                <Text style={s.thinText}>
                  {text.forDoctor}
                  <Text style={s.thinSub}>{`  ${text.onePage}`}</Text>
                </Text>
                <View style={s.pdf}>
                  <Text style={s.pdfText}>PDF</Text>
                </View>
              </PressScale>
            ) : null}
          </View>
        </ScrollView>
      </WideFrame>
    </SafeAreaView>
  );
}

const MUTED = 'rgba(255,255,255,0.55)';
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  screen: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 120 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  title: { fontSize: 48, fontWeight: fontWeight.bold, letterSpacing: -2, color: colors.ink },
  list: { marginTop: 20, gap: 12 },
  wg: { height: 96, borderRadius: 32, backgroundColor: '#0d0d0e', flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 12, paddingRight: 18 },
  mid: { flex: 1, minWidth: 0 },
  lab: { fontSize: 13, fontWeight: '500' as const, color: MUTED },
  val: { marginTop: 1, fontSize: 22, lineHeight: 28, fontWeight: fontWeight.semibold, letterSpacing: -0.3, color: '#fff' },
  unit: { fontSize: 15, fontWeight: '500' as const, letterSpacing: 0, color: MUTED },
  sub: { marginTop: 1, fontSize: 13, color: MUTED },
  alert: { color: '#ff8f86' },
  right: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 28, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.12)' },
  chipAlert: { backgroundColor: 'rgba(255,90,79,0.2)' },
  chipText: { fontSize: 12, fontWeight: fontWeight.semibold, color: '#fff' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.red },
  thin: { height: 50, borderRadius: 25, backgroundColor: '#0d0d0e', flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 16, paddingRight: 8 },
  thinText: { flex: 1, fontSize: 15, fontWeight: fontWeight.semibold, color: '#fff' },
  thinSub: { fontWeight: fontWeight.regular, color: MUTED },
  pdf: { height: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: '#fff', justifyContent: 'center' },
  pdfText: { fontSize: 14, fontWeight: fontWeight.semibold, color: '#000' },
});
