import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CalendarIcon, HEALTH_COLORS } from '@/components/health-icons';
import { PageHero, Ring } from '@/components/health-motion';
import { PressScale } from '@/components/press-scale';
import { toast } from '@/components/toast';
import { WheelPicker } from '@/components/wheel-picker';
import { WideFrame } from '@/components/wide-split';
import { dateLocale, t } from '@/i18n';
import { selectedSenior } from '@/lib/grandparents';
import { supabase } from '@/lib/supabase';
import { addVisit, deleteVisit, loadVisits, visitWhen, zonedIso, type Visit } from '@/lib/visits';
import { colors, fontWeight } from '@/theme';
import { goBack } from '@/lib/nav';

import { Pressable } from '@/components/pressable';
const text = t.visits;
type Senior = { id: string; family_id: string; timezone: string };

/** The next 120 days, as wheel options: 'Fri 27 Nov' */
function days(timeZone: string) {
  const out: { value: string; label: string }[] = [];
  for (let i = 0; i < 120; i++) {
    const d = new Date(Date.now() + i * 86_400_000);
    const value = d.toLocaleDateString('en-CA', { timeZone }); // 2026-11-27
    const label = d.toLocaleDateString(dateLocale, { weekday: 'short', day: 'numeric', month: 'short', timeZone }).replace(/\./g, '');
    out.push({ value, label: label.charAt(0).toUpperCase() + label.slice(1) });
  }
  return out;
}
const HOURS = Array.from({ length: 14 }, (_, i) => ({ value: String(i + 7).padStart(2, '0'), label: String(i + 7).padStart(2, '0') }));
const MINUTES = ['00', '15', '30', '45'].map((m) => ({ value: m, label: m }));

/**
 * Citas (1.4, sketch ~/hilo/sketches/health-pages.html): the desk calendar big on top with the next visit's day,
 * each visit a black widget (the next one with its countdown ring), and the form in white below:
 * what, where, which day, what time. The soonest one shows on Hoy as a split-flap board.
 */
const DAY = 86_400_000;
export default function VisitsScreen() {
  const reduce = useReducedMotion();
  const [senior, setSenior] = useState<Senior | null>(null);
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [title, setTitle] = useState('');
  const [place, setPlace] = useState('');
  const [day, setDay] = useState('');
  const [hour, setHour] = useState('10');
  const [minute, setMinute] = useState('00');
  const [saving, setSaving] = useState(false);
  const [sure, setSure] = useState<string | null>(null); // a visit whose ✕ was tapped once
  const [today, setToday] = useState(''); // her date, to count the days to each visit

  const load = useCallback(async () => {
    const { data: s } = await selectedSenior('id, family_id, timezone');
    if (!s) return;
    setSenior(s as Senior);
    const now = new Date().toLocaleDateString('en-CA', { timeZone: s.timezone });
    setToday(now);
    setDay((d) => d || now);
    setVisits(await loadVisits(s.id));
  }, []);
  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load]),
  );

  const save = async () => {
    if (!senior || saving || !title.trim()) return;
    setSaving(true);
    const { data: auth } = await supabase.auth.getUser();
    const { data: me } = await supabase.from('people').select('id').eq('user_id', auth.user?.id ?? '').maybeSingle();
    const ok = await addVisit({ familyId: senior.family_id, seniorId: senior.id, title, place, startsAt: zonedIso(day, `${hour}:${minute}`, senior.timezone), addedBy: me?.id ?? null });
    setSaving(false);
    if (!ok) return toast.error(t.common.saveFailed);
    toast(text.saved);
    setTitle('');
    setPlace('');
    setVisits(await loadVisits(senior.id));
  };

  const remove = async (v: Visit) => {
    if (sure !== v.id) return setSure(v.id);
    setSure(null);
    if (!(await deleteVisit(v.id))) return toast.error(t.common.saveFailed);
    setVisits((list) => list?.filter((x) => x.id !== v.id) ?? null);
    toast(text.deleted);
  };

  const layout = reduce ? undefined : LinearTransition.springify().damping(18);
  const tz = senior?.timezone ?? 'UTC';
  const daysTo = (iso: string) => (today ? Math.round((Date.parse(new Date(iso).toLocaleDateString('en-CA', { timeZone: tz })) - Date.parse(today)) / DAY) : 0);
  const next = visits?.[0];
  const nd = next ? new Date(next.startsAt) : null;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <WideFrame>
        <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => goBack('/family/health')} accessibilityRole="button" hitSlop={12} style={styles.back}>
            <Text style={styles.backText}>‹ {t.health.title}</Text>
          </Pressable>
          <PageHero
            icon={<CalendarIcon size={104} weekday={nd ? nd.toLocaleDateString(dateLocale, { weekday: 'short', timeZone: tz }).replace('.', '').slice(0, 3).toUpperCase() : ''} day={nd ? nd.toLocaleDateString('en-GB', { day: 'numeric', timeZone: tz }) : ''} />}
            title={t.health.visits}
            status={next ? t.health.inDays(daysTo(next.startsAt)) : visits ? text.none : undefined}
            ink={colors.ink}
            muted={colors.muted}
          />

          <View style={styles.list}>
            {senior && visits
              ? visits.map((v, i) => {
                  const n = daysTo(v.startsAt);
                  return (
                    <Animated.View key={v.id} entering={reduce ? undefined : FadeInDown.springify().damping(16)} layout={layout} style={[styles.visit, i > 0 && styles.visitSmall]}>
                      <View style={styles.visitText}>
                        <Text style={styles.visitWhen}>{visitWhen(v.startsAt, tz)}</Text>
                        <Text style={[styles.visitTitle, i > 0 && styles.visitTitleSmall]} numberOfLines={2}>
                          {v.title}
                        </Text>
                        {v.place ? (
                          <Text style={styles.visitWhen} numberOfLines={1}>
                            {v.place}
                          </Text>
                        ) : null}
                      </View>
                      {/* the next one counts down over a week; the others just say when */}
                      {i === 0 ? <Ring p={Math.max(0.08, 1 - n / 7)} color={HEALTH_COLORS.amber} size={40} label={t.health.inDays(n)} /> : <Text style={styles.visitWhen}>{t.health.inDays(n)}</Text>}
                      <PressScale onPress={() => remove(v)} accessibilityRole="button" accessibilityLabel={`${text.delete}: ${v.title}`} style={[styles.x, sure === v.id && styles.xSure]}>
                        <Text style={[styles.xText, sure === v.id && styles.xTextSure]}>{sure === v.id ? text.deleteSure : '✕'}</Text>
                      </PressScale>
                    </Animated.View>
                  );
                })
              : null}
          </View>

          {/* A new visit: what, where, when (the wheels) */}
          {senior ? (
            <View style={styles.form}>
              <Text style={styles.label}>{text.add.toUpperCase()}</Text>
              <TextInput value={title} onChangeText={setTitle} placeholder={text.whatPlaceholder} placeholderTextColor="rgba(0,0,0,0.3)" accessibilityLabel={text.what} style={styles.input} maxLength={60} />
              <TextInput value={place} onChangeText={setPlace} placeholder={text.wherePlaceholder} placeholderTextColor="rgba(0,0,0,0.3)" accessibilityLabel={text.where} style={styles.input} maxLength={120} />
              <View style={styles.wheels}>
                <View style={styles.dayWheel}>
                  <WheelPicker options={days(senior.timezone)} value={day} onChange={setDay} label={text.day} itemHeight={48} fontSize={19} />
                </View>
                <View style={styles.timeWheel}>
                  <WheelPicker options={HOURS} value={hour} onChange={setHour} label={text.hour} itemHeight={48} fontSize={24} />
                </View>
                <Text style={styles.colon}>:</Text>
                <View style={styles.timeWheel}>
                  <WheelPicker options={MINUTES} value={minute} onChange={setMinute} label={text.minute} itemHeight={48} fontSize={24} />
                </View>
              </View>
              <PressScale onPress={save} accessibilityRole="button" style={[styles.save, (!title.trim() || saving) && styles.saveOff]}>
                <Text style={styles.saveText}>{saving ? t.common.saving : text.save}</Text>
              </PressScale>
            </View>
          ) : null}
        </ScrollView>
      </WideFrame>
    </SafeAreaView>
  );
}

const MUTED = 'rgba(255,255,255,0.55)';
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  screen: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 56 },
  back: { alignSelf: 'flex-start', paddingVertical: 4, paddingHorizontal: 8 },
  backText: { fontSize: 17, fontWeight: fontWeight.semibold, color: colors.muted },
  list: { gap: 10 },
  visit: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 18, paddingRight: 12, paddingVertical: 16, borderRadius: 28, backgroundColor: '#0d0d0e' },
  visitSmall: { paddingVertical: 12 },
  visitText: { flex: 1 },
  visitTitle: { fontSize: 21, fontWeight: fontWeight.semibold, letterSpacing: -0.3, color: '#fff' },
  visitTitleSmall: { fontSize: 18 },
  visitWhen: { fontSize: 13, fontWeight: '500', color: MUTED },
  x: { minWidth: 32, height: 32, borderRadius: 16, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  xSure: { backgroundColor: HEALTH_COLORS.red },
  xText: { fontSize: 13, fontWeight: fontWeight.semibold, color: '#fff' },
  xTextSure: { color: '#fff' },
  form: { marginTop: 22, gap: 8 },
  label: { marginHorizontal: 8, marginBottom: 2, fontSize: 13, fontWeight: fontWeight.semibold, letterSpacing: 0.4, color: colors.muted },
  input: { height: 52, borderRadius: 18, paddingHorizontal: 16, fontSize: 17, color: colors.ink, backgroundColor: colors.surface },
  wheels: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 },
  dayWheel: { flex: 2.2 },
  timeWheel: { flex: 1 },
  colon: { fontSize: 26, fontWeight: fontWeight.semibold, color: colors.ink, marginBottom: 4 },
  save: { marginTop: 6, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0d0d0e' },
  saveOff: { opacity: 0.35 },
  saveText: { fontSize: 17, fontWeight: fontWeight.semibold, color: '#fff' },
});
