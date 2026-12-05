import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { loadTodayDoses } from '@/components/today-pills';
import { PressScale } from '@/components/press-scale';
import { toast } from '@/components/toast';
import { WideFrame } from '@/components/wide-split';
import { t } from '@/i18n';
import { selectedSenior } from '@/lib/grandparents';
import { supabase } from '@/lib/supabase';
import { useMe } from '@/lib/me';
import { groupDoses, groupName, listNames, type DoseGroup } from '@/lib/pill-groups';
import { localNow, showTime, type Dose } from '@/lib/time';
import { colors, fontWeight } from '@/theme';
import { goBack } from '@/lib/nav';

import { Pressable } from '@/components/pressable';
const text = t.herPills;

type Senior = { id: string; family_id: string; timezone: string; display_name: string };

/**
 * Sus pastillas: today, one big card per time of day (Desayuno · 9:00 and the pills she takes then), Dec 2026.
 * Dark while it's still to come, light once taken. When a group is due, one button marks all of it: someone who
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

  const load = useCallback(async () => {
    const { data: s } = await selectedSenior('id, family_id, timezone, display_name');
    if (!s) return;
    setSenior(s as Senior);
    setNow(localNow(s.timezone).time);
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

          <Text style={styles.title} accessibilityRole="header">
            {text.title}
          </Text>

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
                  <View style={[styles.card, !done && styles.cardDark]} accessible={!due} accessibilityLabel={`${meal}, ${showTime(g.time)}. ${names}. ${done ? text.takenAll : text.later}`}>
                    <View style={styles.cardHead}>
                      <Text style={[styles.name, !done && styles.onInk]}>{meal}</Text>
                      <Text style={[styles.times, !done && styles.timesDark]}>{done && g.takenAt ? t.pillGroups.takenAt(g.doses.length, showTime(g.takenAt)) : showTime(g.time)}</Text>
                    </View>
                    {/* the pills of this time, a tick on each one already marked */}
                    <View style={styles.list}>
                      {g.doses.map((d) => (
                        <Text key={d.key} style={[styles.dose, !done && styles.onInk]} numberOfLines={1}>
                          {d.takenAt ? '✓  ' : '•  '}
                          {d.name}
                        </Text>
                      ))}
                    </View>
                    {done ? null : due ? (
                      <PressScale onPress={() => mark(g)} accessibilityRole="button" accessibilityLabel={text.markAllA11y(meal, showTime(g.time))} style={[styles.pill, styles.pillWide, busy === g.time && styles.busy]}>
                        <Text style={styles.pillText}>{markLabel}</Text>
                      </PressScale>
                    ) : (
                      <View style={[styles.pill, styles.pillLater]}>
                        <Text style={[styles.pillText, styles.onInk]}>{text.later}</Text>
                      </View>
                    )}
                  </View>
                </Animated.View>
              );
            })}
          </View>

          {next ? (
            <View style={styles.next} accessible accessibilityLabel={`${text.next}: ${groupName(next.time)}, ${showTime(next.time)}`}>
              <Text style={styles.nextLabel}>{text.next}</Text>
              <Text style={styles.nextTime}>{showTime(next.time)}</Text>
            </View>
          ) : groups.length && groups.every((g) => g.takenAt) ? (
            <Text style={styles.allDone}>{text.allDone}</Text>
          ) : null}
        </ScrollView>
      </WideFrame>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  screen: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 8, paddingBottom: 120 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 },
  back: { fontSize: 17, fontWeight: fontWeight.semibold, color: colors.muted },
  edit: { fontSize: 17, fontWeight: fontWeight.bold, color: colors.ink },
  title: { marginTop: 18, fontSize: 64, lineHeight: 62, fontWeight: fontWeight.bold, letterSpacing: -3, color: colors.ink },
  spinner: { marginTop: 60 },
  empty: { marginTop: 24, fontSize: 18, fontWeight: fontWeight.semibold, color: colors.muted },
  cards: { marginTop: 32, gap: 12 },
  card: { gap: 14, paddingHorizontal: 24, paddingVertical: 22, borderRadius: 30, backgroundColor: colors.surface },
  cardHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  list: { gap: 6 },
  dose: { fontSize: 18, fontWeight: fontWeight.semibold, color: colors.ink },
  cardDark: { backgroundColor: colors.ink },
  name: { fontSize: 28, lineHeight: 30, fontWeight: fontWeight.bold, letterSpacing: -1, color: colors.ink },
  times: { fontSize: 15, fontWeight: fontWeight.semibold, color: 'rgba(0,0,0,0.45)', fontVariant: ['tabular-nums'] },
  timesDark: { color: 'rgba(255,255,255,0.55)' },
  onInk: { color: colors.onAccent },
  pill: { height: 44, borderRadius: 22, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.onAccent },
  pillWide: { height: 56, borderRadius: 28 },
  pillLater: { alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.14)' },
  pillText: { fontSize: 15, fontWeight: fontWeight.bold, color: colors.ink },
  busy: { opacity: 0.5 },
  next: { marginTop: 'auto', paddingTop: 40, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  nextLabel: { fontSize: 15, fontWeight: fontWeight.semibold, color: colors.muted, marginBottom: 10 },
  nextTime: { fontSize: 64, lineHeight: 64, fontWeight: fontWeight.bold, letterSpacing: -3, color: colors.ink, fontVariant: ['tabular-nums'] },
  allDone: { marginTop: 'auto', paddingTop: 40, fontSize: 28, fontWeight: fontWeight.bold, letterSpacing: -1, color: colors.ink },
});
