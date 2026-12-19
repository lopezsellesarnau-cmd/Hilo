import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { toast } from '@/components/toast';
import {
  clock,
  markDone,
  setVoiceSpeed,
  signalSentence,
  undoDone,
  usePersonPage,
  useStaffActionsToday,
  useStaffPeople,
  useStaffSignals,
  useStaffToday,
  type PersonWeek,
} from '@/staff/data';
import { PersonBot, shapesFor } from '@/staff/icons';
import { DocumentsSection } from '@/staff/documents-section';
import { LonelinessCard } from '@/staff/loneliness-card';
import { PairCard } from '@/staff/pair-card';
import { seesTimeline, useStaff } from '@/staff/session';
import { staffColors, staffFont } from '@/staff/theme';
import { VoiceCard } from '@/staff/voice-card';

const faint = '#b9b8b4';
const red = '#d2453b';
const display = '"SF Pro Display", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif';
const feelings: Record<number, string> = { 1: 'good', 2: 'so-so', 3: 'bad' };

const date = (iso: string, withYear = false) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(withYear && { year: 'numeric' }) });
// "2026-10-25" is a local day: read it at noon so no timezone moves it to the day before
const dayLetter = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short' }).slice(0, 1);
const daysAgo = (iso: string) => {
  const n = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
};

/**
 * A person, as one page that reads top to bottom (no pile of cards): their bot and how they are in one
 * sentence with what to do, then today as a line, their week, their family, the team's notes, and at the
 * end the things you set up once (pairing, loneliness check, Hilo's voice). Counts and times only.
 */
export default function PersonPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useStaff();
  const people = useStaffPeople();
  const signals = useStaffSignals();
  const actions = useStaffActionsToday();
  const today = useStaffToday();
  const page = usePersonPage(id);
  // Hilo's voice speed: what's saved, until staff change it here (each step is saved straight away)
  const [speedEdit, setSpeedEdit] = useState<number | null>(null);
  const speed = speedEdit ?? page.data?.week.voice_speed ?? 1;
  const changeSpeed = (v: number) => {
    const before = speed;
    setSpeedEdit(v);
    setVoiceSpeed(id, v).then((ok) => {
      if (ok) return;
      setSpeedEdit(before);
      toast.error('Couldn’t save the voice speed');
    });
  };

  const person = people.data?.find((p) => p.id === id && p.role === 'senior');
  const failed = people.error || signals.error || page.error;
  const loading = !people.data || !signals.data || !page.data || !actions.data;

  if (failed || loading || !person || !page.data) {
    return (
      <View style={styles.page}>
        <View style={styles.column}>
          <Back />
          {failed ? (
            <View style={styles.problem}>
              <Text style={styles.text}>This page didn’t load. Check the connection.</Text>
              <Pressable
                onPress={() => {
                  people.reload();
                  signals.reload();
                  page.reload();
                }}
                style={styles.btnGrey}
                accessibilityRole="button">
                <Text style={[styles.btnText, { color: staffColors.ink }]}>Try again</Text>
              </Pressable>
            </View>
          ) : loading ? null : (
            <Text style={[styles.text, { marginTop: 24 }]}>This person is not in your organisation.</Text>
          )}
        </View>
      </View>
    );
  }

  const { week, notes } = page.data;
  const first = (person.display_name ?? '').split(/\s+/)[0];
  const alerts = (signals.data ?? []).filter((s) => s.person_id === id);
  const followed = (actions.data ?? []).find((a) => a.person_id === id);
  const family = (people.data ?? []).filter((p) => p.role === 'member' && p.family_id === person.family_id);
  const shape = shapesFor((people.data ?? []).filter((p) => p.role === 'senior'))[person.id];
  const events = (today.data?.events ?? []).filter((e) => e.person === id);
  const nextTalk = (today.data?.next ?? []).find((n) => n.kind === 'talk' && n.person === id);
  const lastTalkToday = events.find((e) => e.kind === 'talk');

  const done = async () => {
    const action = await markDone(id, '');
    if (!action) return toast.error('Couldn’t save it. Try again.');
    actions.reload();
    page.reload();
    today.reload();
    toast(`${first} followed up`, {
      action: {
        label: 'Undo',
        onPress: async () => {
          if (!(await undoDone(action))) return toast.error('Couldn’t undo. Try again.');
          actions.reload();
          page.reload();
          today.reload();
        },
      },
    });
  };

  // How they are, in one sentence
  const needs = alerts.length > 0 && !followed;
  const status: [string, string] = needs
    ? ['Needs you today. ', signalSentence(alerts)]
    : followed && alerts.length
      ? ['', `Followed up today by ${followed.by} at ${clock(followed.created_at)}.`]
      : !person.paired
        ? ['', 'Hilo can’t call yet: pair their phone below.']
        : lastTalkToday
          ? [
              '',
              `All good today. Talked with Hilo at ${clock(lastTalkToday.at)}${lastTalkToday.feeling ? ` and said “${feelings[lastTalkToday.feeling]}”` : ''}.`,
            ]
          : ['', `Hasn’t talked with Hilo yet today.${nextTalk ? ` Hilo calls at ${clock(nextTalk.at)}.` : ''}`];

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.column}>
      <View style={styles.top}>
        <Back />
        {seesTimeline(me.role) ? (
          <Pressable onPress={() => router.push(`/staff/timeline/${person.id}` as Href)} accessibilityRole="link">
            <Text style={styles.link}>Clinical timeline →</Text>
          </Pressable>
        ) : null}
      </View>

      <Animated.View entering={FadeIn.duration(400)} style={styles.hero}>
        <View style={{ opacity: person.paired ? 1 : 0.35 }}>
          <PersonBot shape={shape} size={76} />
        </View>
        <View style={styles.heroText}>
          <Text style={styles.name} accessibilityRole="header">
            {person.display_name}
          </Text>
          <Text style={styles.status}>
            <Text style={[styles.statusStrong, needs && { color: red }]}>{status[0]}</Text>
            {status[1]}
          </Text>
          {needs ? (
            <Pressable onPress={done} style={styles.btn} accessibilityRole="button">
              <Text style={styles.btnText}>Done, I followed up</Text>
            </Pressable>
          ) : null}
          <Text style={styles.since}>
            With {me.orgName} since {date(person.created_at, true)}
          </Text>
        </View>
      </Animated.View>

      {person.paired ? null : (
        <View style={styles.section}>
          <PairCard personId={person.id} name={person.display_name} />
        </View>
      )}

      <View style={styles.columns}>
        <View style={styles.main}>
          <Section title="Today">
            {nextTalk ? <Line at={nextTalk.at} dot="soon" faded text={['Hilo calls ', first, '']} /> : null}
            {events.length ? (
              events.map((e, i) => (
                <Animated.View key={`${e.kind}-${e.at}`} entering={FadeInDown.delay(i * 80).duration(320)}>
                  <Line
                    at={e.at}
                    dot={e.kind === 'missed' ? 'red' : e.kind === 'talk' ? 'ink' : 'ring'}
                    red={e.kind === 'missed'}
                    text={
                      e.kind === 'talk'
                        ? [
                            '',
                            'Talked with Hilo',
                            ` · ${e.minutes ?? 0} min${e.feeling ? ` · “${feelings[e.feeling]}”` : ''}`,
                          ]
                        : e.kind === 'call'
                          ? ['', `${e.by ?? 'Family'} called`, '']
                          : e.kind === 'done'
                            ? ['', `${e.by ?? 'Your team'} followed up`, '']
                            : ['', 'Pill not confirmed', ' · an hour after it was due']
                    }
                  />
                </Animated.View>
              ))
            ) : (
              <Text style={styles.quiet}>Nothing yet today.</Text>
            )}
          </Section>

          <Section
            title="This week"
            note={week.last_talk ? `last talk ${date(week.last_talk)}, ${clock(week.last_talk)}` : 'no talk yet'}>
            <Week week={week} shape={shape} />
          </Section>

          <Section title="Family" note={week.last_call ? `last call ${daysAgo(week.last_call)}` : undefined}>
            {family.length ? (
              family.map((f) => (
                <View key={f.id} style={styles.member}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>{f.display_name.slice(0, 1).toUpperCase()}</Text>
                  </View>
                  <Text style={styles.memberName}>{f.display_name}</Text>
                </View>
              ))
            ) : (
              <Text style={styles.quiet}>No family in Hilo yet.</Text>
            )}
          </Section>

          <Section title="Team notes">
            {notes.length ? (
              notes.map((n) => (
                <View key={n.id} style={styles.noteRow}>
                  <Text style={styles.noteDate}>{date(n.created_at)}</Text>
                  <Text style={styles.text}>
                    <Text style={styles.statusStrong}>{n.by}</Text>
                    <Text style={{ color: staffColors.muted }}> followed up</Text>
                    {n.note ? ` · ${n.note}` : ''}
                  </Text>
                </View>
              ))
            ) : (
              <Text style={styles.quiet}>Nothing yet. Done on Today or here adds a line.</Text>
            )}
          </Section>
        </View>

        <View style={styles.side}>
          <Section title="Documents" note="encrypted">
            <DocumentsSection me={me} personId={person.id} shape={shape} />
          </Section>

          <Section title="Set up">
            <View style={styles.setup}>
              <LonelinessCard personId={person.id} locale={person.locale} me={me.userId} />
              <VoiceCard
                compact
                locale={person.locale}
                name={person.display_name}
                speed={speed}
                onSpeed={changeSpeed}
              />
            </View>
          </Section>

          <Text style={styles.privacy}>
            Staff see whether they talked, their pills, family calls and the team’s notes. Never what they say word for
            word, nor their book.
          </Text>
        </View>
      </View>
    </ScrollView>
  );
}

function Back() {
  return (
    <Pressable
      onPress={() => (router.canGoBack() ? router.back() : router.push('/staff/people'))}
      accessibilityRole="link">
      <Text style={styles.link}>← Back</Text>
    </Pressable>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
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
      <Text style={styles.text}>
        {text[0]}
        <Text style={[styles.statusStrong, isRed && { color: red }]}>{text[1]}</Text>
        <Text style={{ color: staffColors.muted }}>{text[2]}</Text>
      </Text>
    </View>
  );
}

/** Seven days in three rows: their bot (faded on a day without a talk, a red dot when they said "bad"), pills and family calls */
function Week({ week, shape }: { week: PersonWeek; shape: Parameters<typeof PersonBot>[0]['shape'] }) {
  return (
    <View style={styles.week}>
      <View style={styles.weekRow}>
        <Text style={styles.weekLabel} />
        {week.days.map((d) => (
          <Text key={d.day} style={styles.weekDay}>
            {dayLetter(d.day)}
          </Text>
        ))}
      </View>
      <View style={styles.weekRow}>
        <Text style={styles.weekLabel}>Talked</Text>
        {week.days.map((d) => (
          <View
            key={d.day}
            style={styles.weekCell}
            accessibilityLabel={`${d.talks ? 'Talked' : 'No talk'}${d.feeling ? `, said ${feelings[d.feeling]}` : ''}`}>
            <View style={{ opacity: d.talks ? 1 : 0.22 }}>
              <PersonBot shape={shape} size={20} />
            </View>
            {d.feeling === 3 ? <View style={styles.badDot} /> : null}
          </View>
        ))}
      </View>
      <View style={styles.weekRow}>
        <Text style={styles.weekLabel}>Pills</Text>
        {week.days.map((d) => (
          <View
            key={d.day}
            style={styles.weekCell}
            accessibilityLabel={d.due ? `${d.taken} of ${d.due} pills` : 'No pills'}>
            {d.due ? (
              <View style={[styles.pill, d.taken >= d.due ? styles.pillAll : d.taken ? styles.pillSome : null]} />
            ) : (
              <Text style={styles.none}>–</Text>
            )}
          </View>
        ))}
      </View>
      <View style={styles.weekRow}>
        <Text style={styles.weekLabel}>Family call</Text>
        {week.days.map((d) => (
          <View
            key={d.day}
            style={styles.weekCell}
            accessibilityLabel={d.calls ? `${d.calls} family calls` : 'No family call'}>
            <View style={[styles.pill, d.calls ? styles.pillAll : null]} />
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: staffColors.page },
  column: { width: '100%', maxWidth: 1180, paddingTop: 28, paddingHorizontal: 44, paddingBottom: 72 },
  columns: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 56, alignItems: 'flex-start' },
  main: { flexGrow: 3, flexShrink: 1, flexBasis: 460, minWidth: 0 },
  side: { flexGrow: 2, flexShrink: 1, flexBasis: 320, minWidth: 0, maxWidth: 460 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  link: { fontFamily: staffFont, fontSize: 12, color: staffColors.muted },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 22, paddingTop: 22, paddingBottom: 26 },
  heroText: { flex: 1, minWidth: 0, gap: 6, alignItems: 'flex-start' },
  name: {
    fontFamily: display,
    fontSize: 26,
    fontWeight: '600',
    letterSpacing: -0.8,
    color: staffColors.ink,
  },
  status: {
    fontFamily: staffFont,
    fontSize: 14,
    lineHeight: 20,
    color: staffColors.soft,
    maxWidth: 560,
  },
  statusStrong: { fontWeight: '600', color: staffColors.ink },
  since: { fontFamily: staffFont, fontSize: 11, color: faint, marginTop: 2 },
  section: { borderTopWidth: 1, borderTopColor: '#ecebe8', paddingVertical: 22, gap: 6 },
  sectionTitle: { fontFamily: staffFont, fontSize: 13, fontWeight: '600', color: staffColors.ink, marginBottom: 6 },
  sectionNote: { fontWeight: '400', fontSize: 12, color: faint },
  text: { flex: 1, fontFamily: staffFont, fontSize: 13, lineHeight: 18, color: staffColors.soft },
  quiet: { fontFamily: staffFont, fontSize: 13, color: faint },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 4 },
  lineTime: {
    width: 38,
    fontFamily: staffFont,
    fontSize: 11,
    color: staffColors.muted,
    fontVariant: ['tabular-nums'],
    paddingTop: 2,
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: staffColors.ink, marginTop: 5 },
  dotRing: { backgroundColor: '#fff', borderWidth: 1.5, borderColor: staffColors.ink },
  dotRed: { backgroundColor: red },
  dotSoon: { backgroundColor: '#cfcecb' },
  week: { gap: 10 },
  weekRow: { flexDirection: 'row', alignItems: 'center' },
  weekLabel: { width: 90, fontFamily: staffFont, fontSize: 12, color: staffColors.muted },
  weekDay: { flex: 1, textAlign: 'center', fontFamily: staffFont, fontSize: 11, color: faint },
  weekCell: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 22 },
  badDot: { position: 'absolute', top: -1, right: '30%', width: 6, height: 6, borderRadius: 3, backgroundColor: red },
  pill: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#e6e5e2' },
  pillAll: { backgroundColor: staffColors.ink },
  pillSome: { backgroundColor: '#8a8985' },
  none: { fontFamily: staffFont, fontSize: 11, color: '#d6d5d1' },
  member: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 3 },
  avatar: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#f4f4f2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontFamily: staffFont, fontSize: 11, fontWeight: '600', color: staffColors.ink },
  memberName: { fontFamily: staffFont, fontSize: 13, fontWeight: '500', color: staffColors.ink },
  noteRow: { flexDirection: 'row', gap: 10, paddingVertical: 3 },
  noteDate: { width: 50, fontFamily: staffFont, fontSize: 11, color: staffColors.muted, paddingTop: 2 },
  setup: { gap: 22 },
  privacy: { fontFamily: staffFont, fontSize: 11, lineHeight: 16, color: faint, marginTop: 8 },
  problem: { marginTop: 24, gap: 12, alignItems: 'flex-start' },
  btn: {
    height: 30,
    paddingHorizontal: 14,
    borderRadius: 15,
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
});
