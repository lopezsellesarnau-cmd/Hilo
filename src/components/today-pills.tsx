import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { DayDot } from '@/components/day-dot';
import { ListRow } from '@/components/list-row';
import { t } from '@/i18n';
import { supabase } from '@/lib/supabase';
import { groupDoses, groupName, listNames } from '@/lib/pill-groups';
import { buildDoses, localNow, showTime, type Dose } from '@/lib/time';
import { colors, family, fontWeight } from '@/theme';

type Props = { seniorId: string; seniorName: string; timezone: string };


/** Her doses today, taken or not (also the pills in the sentence at the top of Hoy) */
export async function loadTodayDoses(seniorId: string, timezone: string): Promise<Dose[]> {
  const today = localNow(timezone);
  const { data: meds, error: e1 } = await supabase
    .from('medications')
    .select('id, name, times, weekdays')
    .eq('person_id', seniorId)
    .eq('active', true);
  if (e1 || !meds) throw e1 ?? new Error('medications');
  const ids = meds.map((m) => m.id);
  const { data: events, error: e2 } = ids.length
    ? await supabase
        .from('medication_events')
        .select('id, medication_id, scheduled_time, status, confirmed_at')
        .in('medication_id', ids)
        .eq('scheduled_date', today.date)
    : { data: [], error: null };
  if (e2 || !events) throw e2 ?? new Error('medication_events');
  return buildDoses(meds, events, timezone, today.weekday);
}

/** Hoy: today's pills for the family, by time of day: one row per group, as she takes them. */
export function TodayPills({ seniorId, seniorName, timezone }: Props) {
  const [doses, setDoses] = useState<Dose[] | null>(null);
  const [error, setError] = useState(false);
  const now = localNow(timezone);

  useFocusEffect(
    useCallback(() => {
      loadTodayDoses(seniorId, timezone)
        .then((list) => {
          setError(false);
          setDoses(list);
        })
        .catch(() => setError(true));
    }, [seniorId, timezone]),
  );

  if (error) return <Text style={styles.error}>{t.todayPills.loadFailed}</Text>;
  if (!doses) return null;

  const add = () => router.push({ pathname: '/onboarding/pills', params: { seniorId, seniorName, from: 'today' } });

  if (doses.length === 0) {
    return (
      <View style={styles.wrap}>
        <Text style={styles.heading}>{t.todayPills.title}</Text>
        <ListRow title={t.todayPills.add} detail={t.todayPills.none} onPress={add} />
      </View>
    );
  }

  const taken = doses.filter((d) => d.takenAt).length;

  return (
    <View style={styles.card}>
      {/* Like the top row of her Pills screen: the title and how many she has taken */}
      <View style={styles.headRow} accessible accessibilityLabel={t.todayPills.summary(taken, doses.length)}>
        <Text style={styles.heading}>{t.todayPills.title}</Text>
        <Text style={styles.count}>{t.pills.countToday(taken, doses.length)}</Text>
      </View>

      {/* One row per time of day (Desayuno · 9:00): the pills taken together, and whether they're marked */}
      {groupDoses(doses).map((g, j) => {
        const late = g.taken < g.doses.length && g.time <= now.time;
        const state = g.takenAt ? 'done' : late ? 'now' : 'later';
        const status = g.takenAt
          ? t.pillGroups.takenAt(g.doses.length, showTime(g.takenAt))
          : g.taken
            ? t.pillGroups.some(g.taken, g.doses.length)
            : late
              ? t.pillGroups.missed(showTime(g.time))
              : t.pillGroups.at(showTime(g.time));
        return (
          <View key={g.time} style={[styles.row, j > 0 && styles.rowLine]} accessible accessibilityLabel={`${groupName(g.time)}. ${listNames(g.doses.map((d) => d.name))}. ${status}`}>
            {/* The same dots she sees: done, the one waiting now, later */}
            <DayDot state={state} size={32} />
            <View style={styles.rowText}>
              <Text style={styles.momentLabel}>
                {groupName(g.time).toUpperCase()} · {showTime(g.time)}
              </Text>
              <Text style={styles.name}>{listNames(g.doses.map((d) => d.name))}</Text>
              <Text style={[styles.detail, late && !g.taken && styles.late]}>{status}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 14,
  },
  // One grey card, like the widgets of Hoy
  card: {
    gap: 14,
    padding: 20,
    borderRadius: 28,
    backgroundColor: colors.surface,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  heading: {
    fontSize: 22,
    fontWeight: fontWeight.heavy,
    color: colors.ink,
  },
  count: {
    fontSize: 16,
    fontWeight: fontWeight.bold,
    color: colors.muted,
  },
  momentLabel: {
    marginBottom: 2,
    fontSize: 12,
    fontWeight: fontWeight.bold,
    letterSpacing: 0.8,
    color: colors.muted,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
  },
  rowLine: {
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  name: {
    fontSize: 17,
    fontWeight: fontWeight.bold,
    color: colors.ink,
  },
  detail: {
    fontSize: 14,
    color: colors.muted,
  },
  late: {
    fontWeight: fontWeight.semibold,
    color: colors.nudge,
  },
  error: {
    fontSize: family.fontSize.note,
    color: colors.error,
    fontWeight: '600',
  },
});
