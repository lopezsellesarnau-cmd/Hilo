import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { HEX_TONES, HexDays, HexLegend } from '@/components/hex-days';
import { LiveBot } from '@/components/live-bot';
import { PressScale } from '@/components/press-scale';
import { WideFrame } from '@/components/wide-split';
import { dateLocale, t } from '@/i18n';
import { dayLabel, iCalled, iVisited, loadContacts, loadMonth, type ContactDay, type MemberCalls, type TodayContact } from '@/lib/calls';
import { loadMessages, markMessagesRead, type FamilyMessage } from '@/lib/messages';
import { playSound } from '@/lib/sounds';
import { selectedSenior } from '@/lib/grandparents';
import { colors, family, fontWeight, spacing } from '@/theme';

const text = t.talks;

type Senior = { id: string; display_name: string; timezone: string };

/** Same as quiet-alert: after this long without a call, the row asks for one */
const CALL_DAYS = 3;

const initial = (name: string) => name.trim().charAt(0).toUpperCase();

/**
 * Familia (the file keeps the old Charlas name, so the "llama a la abuela" push still opens it).
 * The family dashboard (prototype of 1 Dec 2026): who talked with her today, "I called" / "I visited",
 * a honeycomb of the last weeks (darker = more of you), then this month one row each and her messages.
 */
export default function FamilyScreen() {
  const [senior, setSenior] = useState<Senior | null>(null);
  const [members, setMembers] = useState<MemberCalls[]>([]);
  const [messages, setMessages] = useState<FamilyMessage[]>([]);
  const [contacts, setContacts] = useState<{ days: ContactDay[]; today: TodayContact[] } | null>(null);
  // the honeycomb: 4 weeks (a week a row) or 12 (two weeks a row), and the day tapped
  const [weeks, setWeeks] = useState<4 | 12>(4);
  const [day, setDay] = useState<ContactDay | null>(null);
  // what you noted today on this screen (the server keeps it to one an hour / three hours)
  const [noted, setNoted] = useState<{ called?: boolean; visited?: boolean }>({});
  const { width } = useWindowDimensions();
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // When the data was loaded: "a call today?" is decided against this, not during render
  const [loadedAt, setLoadedAt] = useState(0);

  const load = useCallback(
    () =>
      selectedSenior('id, display_name, timezone')
        .then(async ({ data, error: e }) => {
          if (e) return setError(t.common.loadFailed);
          setError(null);
          setSenior(data as Senior | null);
          if (!data) return;
          const [month, sent, seen] = await Promise.all([
            loadMonth(data.id, data.timezone),
            loadMessages(data.id).catch(() => []),
            loadContacts(data.id, data.timezone).catch(() => null),
          ]);
          setMembers(month);
          setContacts(seen);
          setMessages(sent);
          setLoadedAt(Date.now());
          // Shown once as new (the dot), then read: the badge clears on the next tab change
          if (sent.some((m) => m.unread)) markMessagesRead(data.id).catch(() => {});
        }),
    [],
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Load at start too, so this tab is ready before it's opened
  useEffect(() => {
    load();
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  // "I called" / "I visited": noted at once, then the screen reloads with it
  const note = async (kind: 'called' | 'visited') => {
    if (!senior || noted[kind]) return;
    try {
      await (kind === 'called' ? iCalled(senior.id) : iVisited(senior.id));
      playSound('success');
      setNoted((n) => ({ ...n, [kind]: true }));
      await load();
    } catch {
      setError(t.common.saveFailed);
    }
  };

  if (!senior) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </SafeAreaView>
    );
  }

  const name = senior.display_name;
  const today = contacts?.today ?? [];
  const familyToday = today.filter((c) => !c.hilo && c.at).length;
  const shown = (contacts?.days ?? []).slice(-weeks * 7);
  const count = (f: (d: ContactDay) => boolean) => text.days(shown.filter(f).length);
  // the honeycomb fills the card: screen minus the page and card padding, up to the content width
  const hexWidth = Math.min(width, spacing.contentMax) - spacing.screenX * 2 - 36;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <WideFrame>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={styles.screen}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.ink} />}>
          {/* Today: one sentence, then a face each; dark when they talked with her today */}
          <View style={styles.head}>
            <Text style={styles.small}>
              {text.todayLabel} · {name}
            </Text>
            <Text style={styles.big} accessibilityRole="header">
              {text.dashHead(familyToday, name)}
            </Text>
          </View>
          {error ? <Text style={styles.error}>{error}</Text> : null}

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.faces}>
            {today.map((c) => (
              <View key={c.name + (c.hilo ? '-hilo' : '')} style={styles.face} accessible accessibilityLabel={`${c.mine ? text.you : c.name}, ${c.at ?? '–'}`}>
                <View style={[styles.faceDot, c.at ? styles.faceOn : null]}>
                  {c.hilo ? (
                    <LiveBot size={32} color={c.at ? colors.onAccent : '#b0b0ae'} eyeColor={c.at ? colors.ink : colors.surface} />
                  ) : (
                    <Text style={[styles.faceInitial, c.at ? styles.onInk : null]}>{initial(c.name)}</Text>
                  )}
                </View>
                <Text style={styles.faceName} numberOfLines={1}>
                  {c.mine ? text.you : c.name}
                </Text>
                <Text style={styles.faceAt}>{c.at ?? '–'}</Text>
              </View>
            ))}
            {/* + : someone new in the family (their invite code) */}
            <PressScale onPress={() => router.push('/invite')} accessibilityRole="button" accessibilityLabel={t.settings.invite} style={styles.face}>
              <View style={[styles.faceDot, styles.addDot]}>
                <Text style={styles.addPlus}>+</Text>
              </View>
              <Text style={styles.faceName} numberOfLines={1}>
                {text.add}
              </Text>
            </PressScale>
          </ScrollView>

          {/* What you did today, in one tap each (a visit counts like a call) */}
          <View style={styles.buttons}>
            <PressScale onPress={() => note('called')} sound={noted.called ? false : 'tap'} accessibilityRole="button" containerStyle={styles.flex} style={[styles.pillButton, styles.pillInk, noted.called && styles.pillDone]}>
              <Text style={[styles.pillText, !noted.called && styles.onInk]}>{noted.called ? text.calledNoted : text.iCalled}</Text>
            </PressScale>
            <PressScale onPress={() => note('visited')} sound={noted.visited ? false : 'tap'} accessibilityRole="button" containerStyle={styles.flex} style={[styles.pillButton, noted.visited && styles.pillDone]}>
              <Text style={styles.pillText}>{noted.visited ? text.visitedNoted : text.iVisited}</Text>
            </PressScale>
          </View>

          {/* The honeycomb: a hexagon a day, darker = more of you talked with her */}
          {contacts ? (
            <View style={[styles.card, styles.hexCard]}>
              <View style={styles.hexTop}>
                <Text style={styles.hexTitle}>{text.hexTitle(name)}</Text>
                <View style={styles.tabs}>
                  {([4, 12] as const).map((w) => (
                    <PressScale
                      key={w}
                      sound={false}
                      onPress={() => {
                        playSound(w === 12 ? 'toggleOn' : 'toggleOff');
                        setWeeks(w);
                        setDay(null);
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: weeks === w }}
                      animateColor
                      style={[styles.tab, weeks === w && styles.tabOn]}>
                      <Text style={[styles.tabText, weeks === w && styles.tabTextOn]}>{w === 4 ? text.weeks4 : text.months3}</Text>
                    </PressScale>
                  ))}
                </View>
              </View>
              <Text style={styles.dayDetail}>
                {day ? `${dayLabel(`${day.date}T12:00:00Z`, senior.timezone)} · ${text.dayDetail(day.family, day.hilo)}` : ' '}
              </Text>
              <HexDays days={shown} columns={weeks === 4 ? 7 : 14} width={hexWidth} onPick={setDay} />
              <HexLegend
                items={[
                  { tone: HEX_TONES.many, label: text.threePlus, value: count((d) => d.family >= 3) },
                  { tone: HEX_TONES.two, label: text.two, value: count((d) => d.family === 2) },
                  { tone: HEX_TONES.one, label: text.one, value: count((d) => d.family === 1) },
                ]}
              />
            </View>
          ) : null}

          {messages.length ? (
            <View style={[styles.card, styles.list]}>
              <Text style={styles.label}>{text.messagesLabel(name).toUpperCase()}</Text>
              {messages.map((m, i) => (
                <View key={m.id} style={[styles.message, i > 0 && styles.rowLine]}>
                  <Text style={[styles.messageBody, m.kind === 'alert' && styles.alert]}>
                    {m.kind === 'alert' ? `${text.alert}: ` : ''}«{m.body}»
                  </Text>
                  <Text style={styles.rowDetail}>
                    {m.unread ? <Text style={styles.nudge}>● </Text> : null}
                    {dayLabel(m.at, senior.timezone)} ·{' '}
                    {new Date(m.at).toLocaleTimeString(dateLocale, {
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: senior.timezone,
                    })}{' '}
                    · {m.forEveryone ? text.forEveryone : text.forYou}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          <Text style={[styles.label, styles.labelOut]}>{text.thisMonth}</Text>
          <View style={[styles.card, styles.list]}>
            {members.map((m, i) => {
              const quiet = !m.last || loadedAt - Date.parse(m.last.at) >= CALL_DAYS * 86_400_000;
              const detail = m.last
                ? dayLabel(m.last.at, senior.timezone) + (m.last.source === 'talk' ? ` · ${text.toldHilo(name)}` : '')
                : text.noCallsMonth;
              const top = i === 0 && m.count > 0;
              return (
                <View key={m.name + i} style={[styles.row, i > 0 && styles.rowLine]}>
                  <View style={[styles.rowAvatar, top && styles.rowAvatarTop]}>
                    <Text style={[styles.rowInitial, top && styles.onInk]}>{initial(m.name)}</Text>
                  </View>
                  <View style={styles.rowText}>
                    <Text style={styles.rowName}>{m.mine ? `${m.name} (${text.you.toLowerCase()})` : m.name}</Text>
                    <Text style={styles.rowDetail}>
                      {detail}
                      {quiet ? <Text style={styles.nudge}>{` · ${text.nudge}`}</Text> : null}
                    </Text>
                  </View>
                  <Text style={styles.rowCount}>{m.count}</Text>
                </View>
              );
            })}
          </View>

          <View style={styles.actions}>
            <Text style={styles.note}>{text.countsHint(name)}</Text>
            <Text style={styles.note}>{text.callsHint}</Text>
          </View>

        </ScrollView>
      </WideFrame>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  screen: {
    width: '100%',
    maxWidth: spacing.contentMax,
    alignSelf: 'center',
    paddingHorizontal: spacing.screenX,
    paddingTop: spacing.screenTop + spacing.tabsTop,
    paddingBottom: 48,
    gap: 14,
  },
  head: {
    gap: 6,
    paddingHorizontal: 8,
  },
  small: {
    fontSize: 15,
    fontWeight: fontWeight.semibold,
    color: colors.muted,
  },
  big: {
    fontSize: 36,
    lineHeight: 38,
    fontWeight: fontWeight.bold,
    letterSpacing: -1.4,
    color: colors.ink,
  },
  faces: { gap: 14, paddingHorizontal: 8 },
  face: { width: 64, alignItems: 'center', gap: 4 },
  faceDot: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  faceOn: { backgroundColor: colors.ink },
  addDot: { backgroundColor: colors.background, borderWidth: 2, borderColor: colors.ink, borderStyle: 'dashed' },
  addPlus: { fontSize: 28, lineHeight: 30, fontWeight: fontWeight.bold, color: colors.ink },
  faceInitial: { fontSize: 20, fontWeight: fontWeight.bold, color: '#b0b0ae' },
  faceName: { fontSize: 14, fontWeight: fontWeight.semibold, color: colors.ink },
  faceAt: { marginTop: -2, fontSize: 13, color: colors.muted, fontVariant: ['tabular-nums'] },
  buttons: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  pillButton: { height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, backgroundColor: colors.surface },
  pillInk: { backgroundColor: colors.ink },
  pillDone: { backgroundColor: colors.surface },
  pillText: { fontSize: 17, fontWeight: fontWeight.bold, color: colors.ink },
  hexCard: { padding: 18, gap: 10, backgroundColor: colors.background },
  hexTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  hexTitle: { flexShrink: 1, fontSize: 19, fontWeight: fontWeight.bold, letterSpacing: -0.3, color: colors.ink },
  tabs: { flexDirection: 'row', padding: 3, borderRadius: 999, backgroundColor: colors.surface },
  tab: { height: 32, paddingHorizontal: 12, borderRadius: 999, justifyContent: 'center' },
  tabOn: { backgroundColor: colors.background },
  tabText: { fontSize: 13, fontWeight: fontWeight.semibold, color: colors.muted },
  tabTextOn: { color: colors.ink },
  dayDetail: { fontSize: 14, color: colors.muted },
  labelOut: { paddingHorizontal: 8 },
  card: {
    borderRadius: 28,
    backgroundColor: colors.surface,
  },
  onInk: {
    color: colors.onAccent,
  },
  list: {
    paddingHorizontal: 18,
    paddingVertical: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
  },
  label: {
    paddingTop: 12,
    fontSize: 13,
    fontWeight: fontWeight.bold,
    letterSpacing: 0.4,
    color: colors.muted,
  },
  message: {
    gap: 4,
    paddingVertical: 14,
  },
  messageBody: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: fontWeight.semibold,
    color: colors.ink,
  },
  alert: {
    color: colors.error,
  },
  rowLine: {
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  rowAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#e6e6e6',
  },
  rowAvatarTop: {
    backgroundColor: colors.ink,
  },
  rowInitial: {
    fontSize: 16,
    fontWeight: fontWeight.heavy,
    color: colors.ink,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  rowName: {
    fontSize: 17,
    fontWeight: fontWeight.bold,
    color: colors.ink,
  },
  rowDetail: {
    fontSize: 14,
    color: colors.muted,
  },
  nudge: {
    fontWeight: fontWeight.semibold,
    color: colors.nudge,
  },
  rowCount: {
    fontSize: 20,
    fontWeight: fontWeight.heavy,
    color: colors.ink,
  },
  actions: {
    gap: 10,
  },
  note: {
    paddingHorizontal: 8,
    fontSize: family.fontSize.note,
    lineHeight: 21,
    color: colors.muted,
  },
  error: {
    fontSize: family.fontSize.note,
    color: colors.error,
    fontWeight: '600',
    textAlign: 'center',
  },
});
