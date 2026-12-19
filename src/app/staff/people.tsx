import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextStyle } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { usePeopleOverview, useStaffActionsToday, useStaffSignals, useStaffToday } from '@/staff/data';
import { PersonBot, shapesFor } from '@/staff/icons';
import { useStaff } from '@/staff/session';
import { staffColors, staffFont } from '@/staff/theme';

type Filter = 'all' | 'need' | 'mine' | 'unpaired';

const faint = '#b9b8b4';
const red = '#d2453b';
const display = '"SF Pro Display", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif';

/**
 * People: everyone in the organisation as a grid of their bots and names, nothing else. A bot is faded
 * until the person talks with Hilo today and has a red dot while they need you (an alert nobody has
 * followed up yet). Click one for their page. Search and a few filters on top.
 */
export default function People() {
  const me = useStaff();
  const people = usePeopleOverview();
  const signals = useStaffSignals();
  const actions = useStaffActionsToday();
  const today = useStaffToday();
  // From everyone, not the filtered list, so a search doesn't change anyone's shape
  const shapes = shapesFor(people.data ?? []);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const all = people.data ?? [];
  const followed = new Set((actions.data ?? []).map((a) => a.person_id));
  const needs = new Set((signals.data ?? []).map((s) => s.person_id).filter((id) => !followed.has(id)));
  const talked = new Set((today.data?.people ?? []).filter((p) => p.talked).map((p) => p.id));
  const counts: Record<Filter, number> = {
    all: all.length,
    need: all.filter((p) => needs.has(p.id)).length,
    mine: all.filter((p) => p.carer_id === me.userId).length,
    unpaired: all.filter((p) => !p.paired).length,
  };
  const q = query.trim().toLocaleLowerCase();
  const shown = all
    .filter((p) =>
      filter === 'need'
        ? needs.has(p.id)
        : filter === 'mine'
          ? p.carer_id === me.userId
          : filter === 'unpaired'
            ? !p.paired
            : true,
    )
    .filter((p) => !q || p.display_name.toLocaleLowerCase().includes(q));

  const filters: [Filter, string][] = [
    ['all', 'All'],
    ['need', 'Need you'],
    ['mine', 'My people'],
    ['unpaired', 'Phone not paired'],
  ];

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <View>
          <Text style={styles.h1} accessibilityRole="header">
            People
          </Text>
          <Text style={styles.sub}>
            {people.data
              ? `${all.length} ${all.length === 1 ? 'person' : 'people'}${counts.need ? ` · ${counts.need} need you today` : ''}`
              : ' '}
          </Text>
        </View>
        <Pressable onPress={() => router.push('/staff/new')} style={styles.btn} accessibilityRole="link">
          <Text style={styles.btnText}>+ New person</Text>
        </Pressable>
      </View>

      <View style={styles.controls}>
        {filters
          .filter(([value]) => value === 'all' || counts[value])
          .map(([value, label]) => {
            const on = filter === value;
            return (
              <Pressable
                key={value}
                onPress={() => setFilter(value)}
                style={[styles.chip, on && styles.chipOn]}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}>
                {value === 'need' ? <View style={[styles.chipDot, on && { backgroundColor: '#fff' }]} /> : null}
                <Text style={[styles.chipText, on && { color: '#fff' }]}>{label}</Text>
              </Pressable>
            );
          })}
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search"
          placeholderTextColor={faint}
          style={styles.search}
          accessibilityLabel="Search by name"
        />
      </View>

      {people.error ? (
        <View style={styles.problem}>
          <Text style={styles.problemText}>The list didn’t load. Check the connection.</Text>
          <Pressable onPress={people.reload} style={styles.btnGrey} accessibilityRole="button">
            <Text style={[styles.btnText, { color: staffColors.ink }]}>Try again</Text>
          </Pressable>
        </View>
      ) : !people.data ? null : !all.length ? (
        <Text style={styles.note}>Nobody here yet. Add the first person you visit with + New person.</Text>
      ) : shown.length ? (
        <View style={styles.grid}>
          {shown.map((p, i) => (
            <Animated.View key={p.id} entering={FadeIn.delay(Math.min(i, 30) * 18).duration(300)}>
              <Pressable
                onPress={() => router.push(`/staff/person/${p.id}` as Href)}
                accessibilityRole="button"
                accessibilityLabel={`${p.display_name}${needs.has(p.id) ? ', needs you today' : ''}`}
                style={({ hovered }: { hovered?: boolean }) => [styles.tile, hovered && styles.tileHover]}>
                <View style={{ opacity: !today.data || talked.has(p.id) ? 1 : 0.3 }}>
                  <PersonBot shape={shapes[p.id]} size={46} />
                </View>
                {needs.has(p.id) ? <View style={styles.flag} /> : null}
                <Text style={styles.name} numberOfLines={2}>
                  {p.display_name}
                </Text>
              </Pressable>
            </Animated.View>
          ))}
        </View>
      ) : (
        <Text style={styles.note}>
          {filter === 'mine' && !q ? 'Nobody has you as their carer yet.' : 'Nobody matches.'}
        </Text>
      )}
      {people.data && all.length ? (
        <Text style={styles.key}>Faded: hasn’t talked with Hilo today · red: needs you</Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: staffColors.page },
  content: { paddingTop: 40, paddingHorizontal: 40, paddingBottom: 64, maxWidth: 1180 },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 },
  h1: { fontFamily: display, fontSize: 24, fontWeight: '600', letterSpacing: -0.6, color: staffColors.ink },
  sub: { fontFamily: staffFont, fontSize: 13, color: staffColors.muted, marginTop: 4 },
  controls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 22 },
  chip: {
    height: 28,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: '#f4f4f2',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chipOn: { backgroundColor: staffColors.ink },
  chipDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: red },
  chipText: { fontFamily: staffFont, fontSize: 12, color: staffColors.ink },
  search: {
    marginLeft: 'auto',
    height: 30,
    width: 200,
    borderRadius: 15,
    backgroundColor: '#f4f4f2',
    paddingHorizontal: 14,
    fontFamily: staffFont,
    fontSize: 12,
    color: staffColors.ink,
    outlineWidth: 0,
  } as TextStyle,
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 22 },
  tile: {
    width: 132,
    height: 128,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 8,
  },
  tileHover: { backgroundColor: '#f4f4f2' },
  flag: { position: 'absolute', top: 18, right: 34, width: 8, height: 8, borderRadius: 4, backgroundColor: red },
  name: { fontFamily: staffFont, fontSize: 12.5, fontWeight: '500', color: staffColors.ink, textAlign: 'center' },
  key: { fontFamily: staffFont, fontSize: 11, color: faint, marginTop: 24 },
  note: { fontFamily: staffFont, fontSize: 13, color: staffColors.muted, marginTop: 24 },
  btn: {
    height: 30,
    paddingHorizontal: 14,
    borderRadius: 15,
    backgroundColor: staffColors.ink,
    alignItems: 'center',
    justifyContent: 'center',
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
});
