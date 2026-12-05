import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition, useReducedMotion } from 'react-native-reanimated';

import { BigButton } from '@/components/big-button';
import { OnboardingStep } from '@/components/onboarding-step';
import { PressScale } from '@/components/press-scale';
import { WheelPicker } from '@/components/wheel-picker';
import { t } from '@/i18n';
import { seniorId as seniorIdNow } from '@/lib/grandparents';
import { goBack } from '@/lib/nav';
import { groupMeds, groupName, USUAL_TIMES } from '@/lib/pill-groups';
import { nextFamilyRoute } from '@/lib/onboarding';
import { supabase } from '@/lib/supabase';
import { showTime } from '@/lib/time';
import { colors, family, fontWeight } from '@/theme';

// The wheels: any hour of her day, in quarters
const HOURS = Array.from({ length: 19 }, (_, i) => String(i + 5).padStart(2, '0')).map((h) => ({ value: h, label: h }));
const MINUTES = ['00', '15', '30', '45'].map((m) => ({ value: m, label: m }));

/** medications.times allows up to 8 */
const MAX_TIMES = 8;
type Medication = { id: string; name: string; times: string[] };

const hm = (x: string) => x.slice(0, 5);
const same = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/**
 * Her pills by time of day (Dec 2026): each time is a group (Desayuno · 9:00) with the pills she takes then,
 * and Hilo rings once per group. A pill at two times (morning and night) is one medication with two times.
 * "+ Añadir una hora" offers the usual meals or any time on the wheels; a new time stays here until its
 * first pill is written (an empty group isn't saved).
 */
export default function PillsStep() {
  const { seniorId: given = '', seniorName = '', from = '' } = useLocalSearchParams<{
    seniorId: string;
    seniorName: string;
    /** 'today' or 'settings' when opened from Hoy or Ajustes: go back there instead of on to pairing */
    from?: string;
  }>();
  const reduce = useReducedMotion();
  // opened without one (a link): the grandparent shown
  const [seniorId, setSeniorId] = useState(given);
  useEffect(() => {
    if (!given) seniorIdNow().then((id) => id && setSeniorId(id)).catch(() => {});
  }, [given]);
  const [familyId, setFamilyId] = useState<string | null>(null);
  const [meds, setMeds] = useState<Medication[]>([]);
  // times added here that have no pill yet
  const [fresh, setFresh] = useState<string[]>([]);
  // what's typed in each group's field
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [picking, setPicking] = useState(false);
  const [wheels, setWheels] = useState(false);
  const [hour, setHour] = useState('08');
  const [minute, setMinute] = useState('00');
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Load what is already there, in case the user came back with "Atrás"
  useEffect(() => {
    if (!seniorId) return;
    supabase
      .from('people')
      .select('family_id, medications(id, name, times)')
      .eq('id', seniorId)
      .single()
      .then(({ data, error: e }) => {
        if (e || !data) {
          setError(t.common.loadFailed);
          return;
        }
        setFamilyId(data.family_id);
        const list = (data.medications ?? []) as Medication[];
        setMeds(list.map((m) => ({ ...m, times: m.times.map(hm) })));
        // a family that hasn't added any yet starts with breakfast
        if (!list.length) setFresh(['09:00']);
      });
  }, [seniorId]);

  const groups = (() => {
    const saved = groupMeds(meds);
    const times = [...new Set([...saved.map((g) => g.time), ...fresh])].sort();
    return times.map((time) => ({ time, meds: saved.find((g) => g.time === time)?.meds ?? [] }));
  })();
  const total = meds.length;
  const layout = reduce ? undefined : LinearTransition.springify().damping(16);

  // A pill joins a time: the same name already at another time gets this time too
  const addPill = async (time: string) => {
    const name = (drafts[time] ?? '').trim();
    if (!name || !familyId || saving) return;
    setSaving(time);
    setError(null);
    const known = meds.find((m) => same(m.name, name));
    const { data, error: e } = known
      ? known.times.includes(time) || known.times.length >= MAX_TIMES
        ? { data: known, error: null }
        : await supabase
            .from('medications')
            .update({ times: [...known.times, time].sort() })
            .eq('id', known.id)
            .select('id, name, times')
            .single()
      : await supabase.from('medications').insert({ family_id: familyId, person_id: seniorId, name, times: [time] }).select('id, name, times').single();
    setSaving(null);
    if (e || !data) {
      setError(t.common.saveFailed);
      return;
    }
    const saved = { ...(data as Medication), times: (data as Medication).times.map(hm) };
    setMeds((all) => (known ? all.map((m) => (m.id === saved.id ? saved : m)) : [...all, saved]));
    setFresh((f) => f.filter((x) => x !== time));
    setDrafts((d) => ({ ...d, [time]: '' }));
  };

  // A pill leaves a time; with no time left, it's gone
  const removePill = async (med: Medication, time: string) => {
    setError(null);
    const rest = med.times.filter((x) => x !== time);
    const { error: e } = rest.length
      ? await supabase.from('medications').update({ times: rest }).eq('id', med.id)
      : await supabase.from('medications').delete().eq('id', med.id);
    if (e) {
      setError(t.pillsStep.removeFailed);
      return false;
    }
    setMeds((all) => (rest.length ? all.map((m) => (m.id === med.id ? { ...m, times: rest } : m)) : all.filter((m) => m.id !== med.id)));
    return true;
  };

  // The whole time: every pill comes off it
  const removeGroup = async (time: string, list: Medication[]) => {
    for (const m of list) if (!(await removePill(m, time))) return;
    setFresh((f) => f.filter((x) => x !== time));
  };

  const addTime = (time: string) => {
    if (!groups.some((g) => g.time === time)) setFresh((f) => [...f, time].sort());
    setPicking(false);
    setWheels(false);
  };

  // The last step: their code waits on Hoy ("Bring them into Hilo"), new family members from the + in Charlas
  const next = async () => {
    if (from) return goBack('/family/today');
    const { data } = await supabase.auth.getUser();
    const after = data.user ? await nextFamilyRoute(data.user.id).catch(() => null) : null;
    router.dismissAll();
    router.replace(after ?? '/family/today');
  };

  const usual = USUAL_TIMES.filter((x) => !groups.some((g) => g.time === x));

  return (
    <OnboardingStep
      step={from === 'settings' ? undefined : 7}
      mood={saving ? 'thinking' : 'idle'}
      question={t.pillsStep.question(seniorName)}
      hint={t.pillsStep.hint}
      footer={
        <BigButton
          scale="family"
          variant={total ? 'fill' : 'outline'}
          label={from === 'settings' ? t.common.done : total ? t.common.continue : t.common.later}
          onPress={next}
        />
      }>
      {groups.map(({ time, meds: list }) => {
        const name = groupName(time);
        const draft = drafts[time] ?? '';
        const canAdd = draft.trim().length > 0 && familyId !== null && !saving;
        return (
          <Animated.View key={time} layout={layout} entering={reduce ? undefined : FadeIn.springify().damping(14)} exiting={reduce ? undefined : FadeOut.duration(140)} style={styles.group}>
            <View style={styles.groupHead}>
              <Text style={styles.groupName}>{name}</Text>
              <Text style={styles.groupTime}>{showTime(time)}</Text>
              <PressScale onPress={() => removeGroup(time, list)} accessibilityRole="button" accessibilityLabel={t.pillsStep.removeGroup(name)} hitSlop={10} style={styles.groupX}>
                <Text style={styles.groupXText}>✕</Text>
              </PressScale>
            </View>

            {list.length ? (
              <View style={styles.chips}>
                {list.map((m) => (
                  <Animated.View key={m.id} layout={layout} entering={reduce ? undefined : FadeIn.springify().damping(14)} exiting={reduce ? undefined : FadeOut.duration(120)}>
                    <PressScale onPress={() => removePill(m, time)} accessibilityRole="button" accessibilityLabel={t.pillsStep.removeA11y(m.name)} style={styles.chip}>
                      <Text style={styles.chipText} numberOfLines={1}>
                        {m.name}
                      </Text>
                      <Text style={styles.chipX}>✕</Text>
                    </PressScale>
                  </Animated.View>
                ))}
              </View>
            ) : (
              <Text style={styles.empty}>{t.pillsStep.groupEmpty}</Text>
            )}

            <View style={styles.addRow}>
              <TextInput
                value={draft}
                onChangeText={(v) => {
                  setDrafts((d) => ({ ...d, [time]: v }));
                  setError(null);
                }}
                placeholder={t.pillsStep.pillPlaceholder}
                placeholderTextColor={colors.muted}
                autoCapitalize="sentences"
                maxLength={80}
                returnKeyType="done"
                onSubmitEditing={() => addPill(time)}
                accessibilityLabel={`${t.pillsStep.pillPlaceholder}: ${name}`}
                style={styles.input}
              />
              <PressScale
                onPress={canAdd ? () => addPill(time) : undefined}
                sound={canAdd ? 'pop' : false}
                accessibilityRole="button"
                accessibilityLabel={t.pillsStep.add}
                accessibilityState={{ disabled: !canAdd }}
                style={[styles.round, !canAdd && styles.off]}>
                <Text style={styles.roundText}>{saving === time ? '…' : '+'}</Text>
              </PressScale>
            </View>
          </Animated.View>
        );
      })}

      {/* Another time: the usual meals not used yet, or any time on the wheels */}
      {picking ? (
        <Animated.View entering={reduce ? undefined : FadeIn.springify().damping(14)} style={styles.picker}>
          <Text style={styles.pickTitle}>{t.pillsStep.pickTime}</Text>
          {wheels ? (
            <View style={styles.wheels}>
              <View style={styles.wheel}>
                <WheelPicker options={HOURS} value={hour} onChange={setHour} label={t.visits.hour} />
              </View>
              <Text style={styles.colon}>:</Text>
              <View style={styles.wheel}>
                <WheelPicker options={MINUTES} value={minute} onChange={setMinute} label={t.visits.minute} />
              </View>
              <PressScale onPress={() => addTime(`${hour}:${minute}`)} accessibilityRole="button" accessibilityLabel={`${t.pillsStep.addTime}: ${showTime(`${hour}:${minute}`)}`} style={styles.round}>
                <Text style={styles.roundText}>✓</Text>
              </PressScale>
            </View>
          ) : (
            <View style={styles.chips}>
              {usual.map((x) => (
                <PressScale key={x} onPress={() => addTime(x)} accessibilityRole="button" style={styles.option}>
                  <Text style={styles.optionText}>
                    {groupName(x)} · {showTime(x)}
                  </Text>
                </PressScale>
              ))}
              <PressScale onPress={() => setWheels(true)} accessibilityRole="button" style={styles.option}>
                <Text style={styles.optionText}>{t.pillsStep.otherTime}</Text>
              </PressScale>
            </View>
          )}
        </Animated.View>
      ) : (
        <PressScale onPress={() => setPicking(true)} accessibilityRole="button" style={styles.addTime}>
          <Text style={styles.addTimeText}>{t.pillsStep.addTimeButton}</Text>
        </PressScale>
      )}

      <Text style={styles.note}>{from === 'settings' ? t.pillsStep.everyDay : t.pillsStep.everyDayLater}</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </OnboardingStep>
  );
}

const styles = StyleSheet.create({
  group: { gap: 12, padding: 16, borderRadius: 26, backgroundColor: colors.background },
  groupHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  groupName: { fontSize: 20, fontWeight: fontWeight.heavy, color: colors.ink },
  groupTime: { flex: 1, fontSize: 17, fontWeight: fontWeight.semibold, color: colors.muted },
  groupX: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  groupXText: { fontSize: 12, fontWeight: fontWeight.bold, color: colors.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { height: 40, maxWidth: 240, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 14, paddingRight: 12, borderRadius: 20, backgroundColor: colors.ink },
  chipText: { flexShrink: 1, fontSize: 16, fontWeight: fontWeight.bold, color: colors.onAccent },
  chipX: { fontSize: 11, fontWeight: fontWeight.bold, color: 'rgba(255,255,255,0.55)' },
  empty: { fontSize: family.fontSize.note, color: colors.muted },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { flex: 1, height: 48, paddingHorizontal: 16, borderRadius: 24, backgroundColor: colors.surface, fontSize: 17, color: colors.ink },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  off: { opacity: 0.3 },
  roundText: { fontSize: 24, lineHeight: 26, fontWeight: fontWeight.bold, color: colors.onAccent },
  picker: { gap: 12, padding: 16, borderRadius: 26, backgroundColor: colors.background },
  pickTitle: { fontSize: 17, fontWeight: fontWeight.bold, color: colors.ink },
  option: { height: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 22, backgroundColor: colors.surface },
  optionText: { fontSize: 16, fontWeight: fontWeight.semibold, color: colors.ink },
  wheels: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  wheel: { flex: 1 },
  colon: { fontSize: 26, fontWeight: fontWeight.bold, color: colors.ink, marginBottom: 4 },
  addTime: { height: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 28, borderWidth: 2, borderColor: colors.ink, borderStyle: 'dashed' },
  addTimeText: { fontSize: 17, fontWeight: fontWeight.bold, color: colors.ink },
  note: { fontSize: family.fontSize.note, lineHeight: 21, color: colors.muted },
  error: { fontSize: family.fontSize.note, lineHeight: 21, color: colors.error, fontWeight: '600' },
});
