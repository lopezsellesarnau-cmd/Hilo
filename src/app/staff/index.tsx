import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { LiveBot } from '@/components/live-bot';
import { toast } from '@/components/toast';
import {
  clock,
  markDone,
  undoDone,
  useStaffActionsToday,
  useStaffPeople,
  useStaffSignals,
  useStaffToday,
  type StaffAction,
  type StaffSignal,
  type TodayEvent,
  type TodayNext,
} from '@/staff/data';
import { PersonBot, shapesFor } from '@/staff/icons';
import { useStaff } from '@/staff/session';
import { staffColors, staffFont } from '@/staff/theme';

const faint = '#b9b8b4';
const red = '#d2453b';
const display = '"SF Pro Display", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif';
const feelings: Record<number, string> = { 1: 'good', 2: 'so-so', 3: 'bad' };

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 19 ? 'Good afternoon' : 'Good evening';
};

/** Why someone needs you, in one plain sentence (from the staff_signals rules) */
function reason(alerts: StaffSignal[]): string {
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

/**
 * Today: the day so far, so a coordinator sees what is happening at a glance. One sentence, three rings
 * (talked with Hilo, pills, followed up), who needs you and why, every person's bot (faded until they talk
 * with Hilo, a red dot while they need you), and the day as one line with Now on it: what's coming above,
 * what happened below. It refreshes every minute.
 */
export default function Today() {
  const me = useStaff();
  const people = useStaffPeople();
  const signals = useStaffSignals();
  const actions = useStaffActionsToday();
  const today = useStaffToday();
  const { width } = useWindowDimensions();
  const wide = width >= 1180;

  // Alerts and Done refresh with the day
  const { reload: reloadSignals } = signals;
  const { reload: reloadActions } = actions;
  useEffect(() => {
    const timer = setInterval(() => {
      reloadSignals();
      reloadActions();
    }, 60_000);
    return () => clearInterval(timer);
  }, [reloadSignals, reloadActions]);

  const ready = people.data && signals.data && actions.data && today.data;
  const error = people.error || signals.error || actions.error || today.error;
  const reload = () => {
    people.reload();
    signals.reload();
    actions.reload();
    today.reload();
  };

  const seniors = (people.data ?? []).filter((p) => p.role === 'senior');
  const names = Object.fromEntries(seniors.map((p) => [p.id, p.display_name]));
  const shapes = shapesFor(seniors);
  const alertsFor = (id: string) => (signals.data ?? []).filter((s) => s.person_id === id);
  const doneFor = (id: string): StaffAction | undefined => (actions.data ?? []).find((a) => a.person_id === id);
  const flagged = seniors.filter((p) => alertsFor(p.id).length);
  const open = flagged.filter((p) => !doneFor(p.id));
  const state = Object.fromEntries((today.data?.people ?? []).map((p) => [p.id, p]));
  const paired = seniors.filter((p) => state[p.id]?.paired);
  const talked = paired.filter((p) => state[p.id]?.talked);
  const pills = today.data?.pills;

  // A new organisation: one quiet screen, its bot and the first person to add
  if (people.data && !people.error && !seniors.length) {
    return (
      <View style={styles.first}>
        {me.bot ? <LiveBot size={64} shape={me.bot.shape} color={staffColors.ink} eyeColor="#fff" cursor /> : null}
        <Text style={styles.firstLabel}>First person you visit</Text>
        <Text style={styles.firstNote}>Hilo calls them once a day. No app needed.</Text>
        <Pressable onPress={() => router.push('/staff/new')} style={styles.btn} accessibilityRole="button">
          <Text style={styles.btnText}>Add them</Text>
        </Pressable>
      </View>
    );
  }

  const done = async (id: string) => {
    const action = await markDone(id, '');
    if (!action) return toast.error('Couldn’t save it. Try again.');
    actions.reload();
    today.reload();
    toast(`${names[id]} followed up`, {
      action: {
        label: 'Undo',
        onPress: async () => {
          if (!(await undoDone(action))) return toast.error('Couldn’t undo. Try again.');
          actions.reload();
          today.reload();
        },
      },
    });
  };

  const sentence = !open.length
    ? 'A quiet day. Everyone’s looked after.'
    : `${open.length} ${open.length === 1 ? 'person needs' : 'people need'} you today.`;

  return (
    <ScrollView style={styles.page} contentContainerStyle={[styles.content, wide && styles.contentWide]}>
      <View style={[styles.main, wide && styles.mainWide]}>
        <Text style={styles.h1} accessibilityRole="header">
          {greeting()}, {me.name.split(/\s+/)[0]}
        </Text>
        <Text style={styles.sub}>{ready ? sentence : ' '}</Text>

        {error && !ready ? (
          <View style={styles.problem}>
            <Text style={styles.problemText}>Today didn’t load. Check the connection.</Text>
            <Pressable onPress={reload} style={styles.btnGrey} accessibilityRole="button">
              <Text style={[styles.btnText, { color: staffColors.ink }]}>Try again</Text>
            </Pressable>
          </View>
        ) : !ready ? null : (
          <>
            <View style={styles.rings}>
              <Ring
                part={talked.length}
                whole={paired.length}
                value={`${talked.length}`}
                unit={` of ${paired.length}`}
                label="talked with Hilo"
              />
              <Ring
                part={pills?.taken ?? 0}
                whole={pills?.due ?? 0}
                value={pills?.due ? `${Math.round((100 * pills.taken) / pills.due)}` : '—'}
                unit={pills?.due ? ' %' : ''}
                label={pills?.due ? 'pills confirmed so far' : 'no pills due yet'}
              />
              <Ring
                part={flagged.length - open.length}
                whole={flagged.length}
                value={`${flagged.length - open.length}`}
                unit={` of ${flagged.length}`}
                label="followed up"
              />
            </View>

            <Section title="Need you" note={open.length ? String(open.length) : undefined}>
              {open.length ? (
                open.map((p, i) => (
                  <Animated.View key={p.id} entering={FadeInDown.delay(80 * i).duration(320)} style={styles.rowWrap}>
                    {/* The row opens the person; Done sits beside it, not inside (no button in a button) */}
                    <Pressable
                      onPress={() => router.push(`/staff/person/${p.id}` as Href)}
                      style={({ hovered }: { hovered?: boolean }) => [styles.row, hovered && styles.rowHover]}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${p.display_name}`}>
                      <PersonBot shape={shapes[p.id]} size={28} />
                      <View style={styles.rowText}>
                        <Text style={styles.name}>{p.display_name}</Text>
                        <Text style={styles.why}>{reason(alertsFor(p.id))}</Text>
                      </View>
                    </Pressable>
                    <Pressable
                      onPress={() => done(p.id)}
                      style={[styles.btnGrey, styles.rowDone]}
                      accessibilityRole="button"
                      accessibilityLabel={`Done: ${p.display_name} followed up`}>
                      <Text style={[styles.btnText, { color: staffColors.ink }]}>Done</Text>
                    </Pressable>
                  </Animated.View>
                ))
              ) : (
                <Animated.View entering={FadeIn.duration(400)} style={styles.calm}>
                  {me.bot ? (
                    <LiveBot size={40} shape={me.bot.shape} color={staffColors.ink} eyeColor="#fff" cursor />
                  ) : null}
                  <Text style={styles.calmText}>Everyone’s looked after. Hilo will tell you if that changes.</Text>
                </Animated.View>
              )}
            </Section>

            <Section title="Everyone today" note="faded: hasn’t talked yet · red: needs you">
              <View style={styles.board}>
                {seniors.map((p) => (
                  <Pressable
                    key={p.id}
                    onPress={() => router.push(`/staff/person/${p.id}` as Href)}
                    accessibilityRole="button"
                    accessibilityLabel={p.display_name}
                    style={({ hovered }: { hovered?: boolean }) => [styles.tile, hovered && styles.rowHover]}>
                    {({ hovered }: { hovered?: boolean }) => (
                      <>
                        <View style={{ opacity: state[p.id]?.talked ? 1 : 0.28 }}>
                          <PersonBot shape={shapes[p.id]} size={28} />
                        </View>
                        {open.some((o) => o.id === p.id) ? <View style={styles.flag} /> : null}
                        <Text style={[styles.tip, hovered && { opacity: 1 }]} numberOfLines={1}>
                          {p.display_name.split(/\s+/)[0]}
                        </Text>
                      </>
                    )}
                  </Pressable>
                ))}
              </View>
            </Section>
          </>
        )}
      </View>

      {ready && today.data ? (
        <View style={[styles.side, wide && styles.sideWide]}>
          <Day events={today.data.events} next={today.data.next} names={names} />
        </View>
      ) : null}
    </ScrollView>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>
        {title}
        {note ? (
          <Text style={styles.sectionNote}>
            {'  '}
            {note}
          </Text>
        ) : null}
      </Text>
      {children}
    </View>
  );
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const R = 15;
const C = 2 * Math.PI * R;

/** A ring that fills to part / whole when it loads and when the number changes */
function Ring({
  part,
  whole,
  value,
  unit,
  label,
}: {
  part: number;
  whole: number;
  value: string;
  unit: string;
  label: string;
}) {
  const fill = useSharedValue(0);
  useEffect(() => {
    fill.value = withTiming(whole ? Math.min(1, part / whole) : 0, { duration: 1100 });
  }, [part, whole, fill]);
  const props = useAnimatedProps(() => ({ strokeDashoffset: C * (1 - fill.value) }));
  return (
    <View style={styles.ring} accessibilityLabel={`${value}${unit} ${label}`}>
      <Svg width={34} height={34} viewBox="0 0 36 36" style={{ transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={18} cy={18} r={R} fill="none" stroke="#e2e1de" strokeWidth={3.4} />
        <AnimatedCircle
          cx={18}
          cy={18}
          r={R}
          fill="none"
          stroke={staffColors.ink}
          strokeWidth={3.4}
          strokeLinecap="round"
          strokeDasharray={`${C}`}
          animatedProps={props}
        />
      </Svg>
      <View>
        <Text style={styles.ringValue}>
          {value}
          <Text style={styles.ringUnit}>{unit}</Text>
        </Text>
        <Text style={styles.ringLabel}>{label}</Text>
      </View>
    </View>
  );
}

/** The day as one line: what's coming (grey, latest first), Now, then what happened (latest first) */
function Day({ events, next, names }: { events: TodayEvent[]; next: TodayNext[]; names: Record<string, string> }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const name = (id: string) => (names[id] ?? 'Someone').split(/\s+/)[0];

  return (
    <View>
      <View style={styles.dayHead}>
        <View style={styles.live} />
        <Text style={styles.sectionTitle}>The day</Text>
      </View>
      {[...next].reverse().map((n) => (
        <Line
          key={`n-${n.kind}-${n.at}-${n.kind === 'talk' ? n.person : ''}`}
          at={n.at}
          dot="soon"
          faded
          text={
            n.kind === 'talk'
              ? ['Hilo calls ', name(n.person), '']
              : ['', `${n.count} ${n.count === 1 ? 'pill' : 'pills'}`, ' due']
          }
        />
      ))}
      <View style={styles.now}>
        <Text style={styles.nowText}>Now · {clock(now.toISOString())}</Text>
        <View style={styles.nowLine} />
      </View>
      {events.length ? (
        events.map((e) => (
          <Animated.View key={`${e.kind}-${e.at}-${e.person}`} entering={FadeInDown.duration(400)}>
            <Line
              at={e.at}
              dot={e.kind === 'missed' ? 'red' : e.kind === 'done' || e.kind === 'call' ? 'ring' : 'ink'}
              red={e.kind === 'missed'}
              text={
                e.kind === 'talk'
                  ? [
                      'Hilo talked with ',
                      name(e.person),
                      ` · ${e.minutes ?? 0} min${e.feeling ? ` · “${feelings[e.feeling]}”` : ''}`,
                    ]
                  : e.kind === 'call'
                    ? ['', e.by ?? 'Family', ` called ${name(e.person)}`]
                    : e.kind === 'done'
                      ? ['', e.by ?? 'Your team', ` followed up ${name(e.person)}`]
                      : ['', name(e.person), ' didn’t confirm a pill']
              }
            />
          </Animated.View>
        ))
      ) : (
        <Text style={[styles.lineText, { color: faint, paddingVertical: 6 }]}>Nothing yet today.</Text>
      )}
    </View>
  );
}

function Line({
  at,
  dot,
  text,
  faded,
  red: isRed,
}: {
  at: string;
  dot: 'ink' | 'ring' | 'red' | 'soon';
  text: [string, string, string];
  faded?: boolean;
  red?: boolean;
}) {
  return (
    <View style={[styles.line, faded && { opacity: 0.5 }]}>
      <Text style={styles.lineTime}>{clock(at)}</Text>
      <View
        style={[
          styles.dot,
          dot === 'ring' && styles.dotRing,
          dot === 'red' && styles.dotRed,
          dot === 'soon' && styles.dotSoon,
        ]}
      />
      <Text style={styles.lineText}>
        {text[0]}
        <Text style={[styles.lineStrong, isRed && { color: red }]}>{text[1]}</Text>
        <Text style={{ color: staffColors.muted }}>{text[2]}</Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: staffColors.page },
  content: { paddingTop: 40, paddingHorizontal: 40, paddingBottom: 64, gap: 40 },
  contentWide: { flexDirection: 'row', alignItems: 'flex-start' },
  main: { maxWidth: 640, width: '100%' },
  mainWide: { flexShrink: 0, width: 640 },
  side: { maxWidth: 640 },
  sideWide: { flex: 1, minWidth: 0, borderLeftWidth: 1, borderLeftColor: '#ecebe8', paddingLeft: 28 },
  h1: { fontFamily: display, fontSize: 24, fontWeight: '600', letterSpacing: -0.6, color: staffColors.ink },
  sub: { fontFamily: staffFont, fontSize: 13, color: staffColors.muted, marginTop: 4 },
  rings: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 24 },
  ring: {
    flexGrow: 1,
    flexBasis: 180,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#f4f4f2',
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  ringValue: {
    fontFamily: display,
    fontSize: 22,
    fontWeight: '600',
    letterSpacing: -0.6,
    color: staffColors.ink,
    fontVariant: ['tabular-nums'],
  },
  ringUnit: { fontFamily: staffFont, fontSize: 12, fontWeight: '400', letterSpacing: 0, color: staffColors.muted },
  ringLabel: { fontFamily: staffFont, fontSize: 12, color: staffColors.muted },
  section: { marginTop: 32, gap: 6 },
  sectionTitle: { fontFamily: staffFont, fontSize: 13, fontWeight: '600', color: staffColors.ink },
  sectionNote: { fontWeight: '400', fontSize: 12, color: faint },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingLeft: 10,
    paddingRight: 84,
    borderRadius: 12,
  },
  rowWrap: { justifyContent: 'center' },
  rowDone: { position: 'absolute', right: 10 },
  rowHover: { backgroundColor: '#f4f4f2' },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontFamily: staffFont, fontSize: 14, fontWeight: '600', color: staffColors.ink },
  why: { fontFamily: staffFont, fontSize: 13, color: staffColors.soft },
  calm: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  calmText: { fontFamily: staffFont, fontSize: 13, color: staffColors.muted, flex: 1 },
  board: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  tile: { width: 44, height: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  flag: { position: 'absolute', top: 3, right: 4, width: 7, height: 7, borderRadius: 4, backgroundColor: red },
  tip: {
    position: 'absolute',
    bottom: -12,
    fontFamily: staffFont,
    fontSize: 11,
    color: staffColors.muted,
    opacity: 0,
    width: 80,
    textAlign: 'center',
  },
  btn: {
    height: 32,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: staffColors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  btnGrey: {
    height: 28,
    paddingHorizontal: 13,
    borderRadius: 14,
    backgroundColor: '#f4f4f2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: { fontFamily: staffFont, fontSize: 12, fontWeight: '500', color: '#fff' },
  problem: { marginTop: 24, gap: 12, alignItems: 'flex-start' },
  problemText: { fontFamily: staffFont, fontSize: 14, color: staffColors.ink },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  live: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#2fb36a' },
  now: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 8 },
  nowText: { fontFamily: staffFont, fontSize: 11, fontWeight: '600', color: staffColors.ink },
  nowLine: { flex: 1, height: 1, backgroundColor: staffColors.ink },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 5 },
  lineTime: {
    width: 38,
    fontFamily: staffFont,
    fontSize: 11,
    color: staffColors.muted,
    fontVariant: ['tabular-nums'],
    paddingTop: 1,
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: staffColors.ink, marginTop: 4 },
  dotRing: { backgroundColor: '#fff', borderWidth: 1.5, borderColor: staffColors.ink },
  dotRed: { backgroundColor: red },
  dotSoon: { backgroundColor: '#cfcecb' },
  lineText: { flex: 1, fontFamily: staffFont, fontSize: 12.5, lineHeight: 17, color: staffColors.soft },
  lineStrong: { fontWeight: '600', color: staffColors.ink },
  first: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: staffColors.page },
  firstLabel: {
    fontFamily: staffFont,
    fontSize: 18,
    fontWeight: '600',
    letterSpacing: -0.4,
    color: staffColors.ink,
    marginTop: 6,
  },
  firstNote: { fontFamily: staffFont, fontSize: 13, color: faint },
});
