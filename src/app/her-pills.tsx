import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CapsuleIcon, HEALTH_COLORS } from '@/components/health-icons';
import { PageHero, Ring } from '@/components/health-motion';
import { loadTodayDoses } from '@/components/today-pills';
import { PressScale } from '@/components/press-scale';
import { toast } from '@/components/toast';
import { WideFrame } from '@/components/wide-split';
import { dateLocale, t } from '@/i18n';
import { selectedSenior } from '@/lib/grandparents';
import { supabase } from '@/lib/supabase';
import { useMe } from '@/lib/me';
import { groupDoses, groupName, listNames, type DoseGroup } from '@/lib/pill-groups';
import { localNow, showTime, type Dose } from '@/lib/time';
import { colors, fontWeight } from '@/theme';
import { goBack } from '@/lib/nav';
import { loadVisitNotes, type VisitNotes } from '@/lib/visit-notes';

import { Pressable } from '@/components/pressable';
const text = t.herPills;

type Senior = { id: string; family_id: string; timezone: string; display_name: string };

/**
 * Sus pastillas (1.4, sketch ~/hilo/sketches/health-pages.html): the capsule big on top, then one black widget per
 * time of day (Desayuno · 9:00 and the pills she takes then), a capsule per pill that turns green once taken, the
 * times still to come dimmed. Below, the last 7 days as rings. When a group is due, one button marks all of it: someone who
 * is with her does it for her (source 'family'), or she does on her own phone (her group alarm opens this
 * screen; there it says "Ya me las he tomado", source 'app'). At the bottom, the next time.
 */
export default function HerPillsScreen() {
  const reduce = useReducedMotion();
  const [senior, setSenior] = useState<Senior | null>(null);
  const [doses, setDoses] = useState<Dose[] | null>(null);
  const [now, setNow] = useState('00:00');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [week, setWeek] = useState<VisitNotes | null>(null);

  const load = useCallback(async () => {
    const { data: s } = await selectedSenior('id, family_id, timezone, display_name');
    if (!s) return;
    setSenior(s as Senior);
    setNow(localNow(s.timezone).time);
    loadVisitNotes(s.id, s.timezone).then(setWeek).catch(() => {});
    setDoses(await loadTodayDoses(s.id, s.timezone));
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => setError(true));
    }, [load]),
  );

  // On her own phone it's her taking them; otherwise someone with her marks them for her
  const me = useMe();
  const self = Boolean(me && senior && me.personId === senior.id);

  // Marks every pill of a group that isn't marked yet
  const mark = async (group: DoseGroup) => {
    if (!senior || busy) return;
    const todo = group.doses.filter((d) => !d.takenAt);
    if (!todo.length) return;
    setBusy(group.time);
    const at = new Date().toISOString();
    const date = localNow(senior.timezone).date;
    const { error: e } = await supabase.from('medication_events').upsert(
      todo.map((d) => ({
        family_id: senior.family_id,
        medication_id: d.medicationId,
        scheduled_date: date,
        scheduled_time: d.time,
        status: 'taken',
        confirmed_at: at,
        confirmed_by: me?.personId ?? null,
        source: self ? 'app' : 'family',
      })),
      { onConflict: 'medication_id,scheduled_date,scheduled_time' },
    );
    setBusy(null);
    if (e) return toast.error(t.common.saveFailed);
    toast(text.markedGroup(groupName(group.time)));
    load().catch(() => {});
  };

  const groups = groupDoses(doses ?? []);
  const next = groups.find((g) => g.taken < g.doses.length && g.time > now);
  const layout = reduce ? undefined : LinearTransition.springify().damping(16);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <WideFrame>
        <ScrollView contentContainerStyle={styles.screen}>
          <View style={styles.top}>
            <Pressable onPress={() => goBack('/family/health')} accessibilityRole="button" hitSlop={12}>
              <Text style={styles.back}>‹ {t.health.title}</Text>
            </Pressable>
            {senior ? (
              <Pressable
                onPress={() => router.push({ pathname: '/onboarding/pills', params: { seniorId: senior.id, seniorName: senior.display_name, from: 'today' } })}
                accessibilityRole="button"
                hitSlop={12}>
                <Text style={styles.edit}>{text.edit}</Text>
              </Pressable>
            ) : null}
          </View>

          <PageHero
            icon={<CapsuleIcon size={104} />}
            title={text.heroTitle}
            status={doses?.length ? `${text.takenToday(doses.filter((d) => d.takenAt).length, doses.length)}${next ? ` · ${t.health.nextAt(showTime(next.time))}` : ''}` : undefined}
            ink={colors.ink}
            muted={colors.muted}
          />

          {!doses && !error ? <ActivityIndicator style={styles.spinner} color={colors.ink} /> : null}
          {error ? <Text style={styles.empty}>{t.common.loadFailed}</Text> : null}
          {doses && !doses.length ? <Text style={styles.empty}>{text.none}</Text> : null}

          <View style={styles.cards}>
            {groups.map((g, i) => {
              const done = Boolean(g.takenAt);
              const due = !done && g.time <= now;
              const meal = groupName(g.time);
              const names = listNames(g.doses.map((d) => d.name));
              const one = g.doses.length === 1;
              const markLabel = self ? (one ? t.reminders.taken : t.reminders.takenAll) : one ? text.mark : text.markAll;
              return (
                <Animated.View key={g.time} layout={layout} entering={reduce ? undefined : FadeInDown.delay(60 * i).springify().damping(15)}>
                  <View style={[styles.card, !done && !due && styles.later]} accessible={!due} accessibilityLabel={`${meal}, ${showTime(g.time)}. ${names}. ${done ? text.takenAll : text.later}`}>
                    <View style={styles.cardHead}>
                      <Text style={styles.name}>{meal}</Text>
                      <Text style={styles.times}>{done && g.takenAt ? t.pillGroups.takenAt(g.doses.length, showTime(g.takenAt)) : showTime(g.time)}</Text>
                    </View>
                    {/* the pills of this time, a capsule on each, green once taken */}
                    {g.doses.map((d) => (
                      <View key={d.key} style={styles.dose}>
                        <Text style={styles.doseName} numberOfLines={1}>
                          {d.name}
                        </Text>
                        <Text style={styles.doseTime}>{showTime(d.time)}</Text>
                        <View style={[styles.cap, d.takenAt && styles.capOn]} />
                      </View>
                    ))}
                    {due ? (
                      <PressScale onPress={() => mark(g)} accessibilityRole="button" accessibilityLabel={text.markAllA11y(meal, showTime(g.time))} style={[styles.pill, busy === g.time && styles.busy]}>
                        <Text style={styles.pillText}>{markLabel}</Text>
                      </PressScale>
                    ) : null}
                  </View>
                </Animated.View>
              );
            })}
          </View>

          {/* the last 7 days: a ring each, green when all were taken */}
          {week && week.expected ? (
            <>
              <Text style={styles.sec}>{text.thisWeek}</Text>
              <View style={styles.week} accessible accessibilityLabel={`${text.thisWeek}: ${t.health.pillsTaken(week.taken, week.expected)}`}>
                <View style={styles.weekText}>
                  <Text style={styles.name} numberOfLines={1}>
                    {text.daysAll(week.perDay.filter((d) => d.expected && d.taken === d.expected).length, week.perDay.filter((d) => d.expected).length)}
                    <Text style={styles.unit}>{` ${text.daysUnit}`}</Text>
                  </Text>
                  <Text style={styles.times} numberOfLines={1}>
                    {week.missed.length
                      ? text.missedOn(
                          week.missed
                            .slice(-2)
                            .map((m) => `${new Date(`${m.date}T12:00:00`).toLocaleDateString(dateLocale, { weekday: 'short' }).replace('.', '')} ${showTime(m.time)}`)
                            .join(', '),
                        )
                      : text.noneMissed}
                  </Text>
                </View>
                <View style={styles.rings}>
                  {week.perDay.map((d) =>
                    d.expected ? (
                      <Ring key={d.date} p={d.taken / d.expected} color={d.taken === d.expected ? HEALTH_COLORS.green : HEALTH_COLORS.pink} size={20} />
                    ) : (
                      <Ring key={d.date} p={0} color={HEALTH_COLORS.green} size={20} />
                    ),
                  )}
                </View>
              </View>
            </>
          ) : null}
        </ScrollView>
      </WideFrame>
    </SafeAreaView>
  );
}

const MUTED = 'rgba(255,255,255,0.55)';
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  screen: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 120 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4, paddingHorizontal: 8 },
  back: { fontSize: 17, fontWeight: fontWeight.semibold, color: colors.muted },
  edit: { fontSize: 17, fontWeight: fontWeight.semibold, color: colors.ink },
  spinner: { marginTop: 60 },
  empty: { marginTop: 8, paddingHorizontal: 8, fontSize: 17, color: colors.muted },
  cards: { gap: 10 },
  card: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 8, borderRadius: 28, backgroundColor: '#0d0d0e' },
  later: { opacity: 0.55 },
  cardHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 4 },
  name: { fontSize: 21, fontWeight: fontWeight.semibold, letterSpacing: -0.3, color: '#fff' },
  unit: { fontSize: 15, fontWeight: '500', letterSpacing: 0, color: MUTED },
  times: { fontSize: 13, fontWeight: '500', color: MUTED, fontVariant: ['tabular-nums'] },
  dose: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.14)' },
  doseName: { flex: 1, fontSize: 17, fontWeight: '500', color: '#fff' },
  doseTime: { fontSize: 13, color: MUTED, fontVariant: ['tabular-nums'] },
  cap: { width: 40, height: 22, borderRadius: 11, borderWidth: 2, borderColor: 'rgba(255,255,255,0.3)' },
  capOn: { backgroundColor: HEALTH_COLORS.green, borderColor: HEALTH_COLORS.green },
  pill: { height: 50, borderRadius: 25, marginTop: 4, marginBottom: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  pillText: { fontSize: 16, fontWeight: fontWeight.semibold, color: '#000' },
  busy: { opacity: 0.5 },
  sec: { marginTop: 22, marginBottom: 8, marginHorizontal: 8, fontSize: 13, fontWeight: fontWeight.semibold, letterSpacing: 0.4, textTransform: 'uppercase', color: colors.muted },
  week: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 16, borderRadius: 28, backgroundColor: '#0d0d0e' },
  weekText: { flex: 1, minWidth: 0 },
  rings: { flexDirection: 'row', gap: 5 },
});
