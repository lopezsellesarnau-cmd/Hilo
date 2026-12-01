import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition, useReducedMotion } from 'react-native-reanimated';

import { BigButton } from '@/components/big-button';
import { MultiChoiceChips } from '@/components/choice-chips';
import { OnboardingStep } from '@/components/onboarding-step';
import { PressScale } from '@/components/press-scale';
import { TextField } from '@/components/text-field';
import { WheelPicker } from '@/components/wheel-picker';
import { t } from '@/i18n';
import { supabase } from '@/lib/supabase';
import { colors, family, fontWeight } from '@/theme';
import { goBack } from '@/lib/nav';

// The wheels: any hour of her day, in quarters
const HOURS = Array.from({ length: 19 }, (_, i) => String(i + 5).padStart(2, '0')).map((h) => ({ value: h, label: h }));
const MINUTES = ['00', '15', '30', '45'].map((m) => ({ value: m, label: m }));
// Most pills are taken at one of these; anything else through "Other time" and the wheels
const USUAL = ['09:00', '14:00', '21:00'];

/** medications.times allows up to 8 */
const MAX_TIMES = 8;
type Medication = { id: string; name: string; times: string[] };

// Postgres returns '09:00:00'; show '9:00'
const showTime = (t: string) => t.slice(0, 5).replace(/^0/, '');

export default function PillsStep() {
  const { seniorId = '', seniorName = '', from = '' } = useLocalSearchParams<{
    seniorId: string;
    seniorName: string;
    /** 'today' or 'settings' when opened from Hoy or Ajustes: go back there instead of on to pairing */
    from?: string;
  }>();
  const [familyId, setFamilyId] = useState<string | null>(null);
  const [pills, setPills] = useState<Medication[]>([]);
  const [name, setName] = useState('');
  const reduce = useReducedMotion();
  const [times, setTimes] = useState<string[]>(['09:00']);
  // The wheels: the time to add next
  const [hour, setHour] = useState('21');
  const [minute, setMinute] = useState('00');
  // the wheels only open for "Other time", so the step fits one screen
  const [other, setOther] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canAdd = name.trim().length > 0 && times.length > 0 && familyId !== null && !saving;

  // Load what is already there, in case the user came back with "Atrás"
  useEffect(() => {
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
        setPills((data.medications ?? []) as Medication[]);
      });
  }, [seniorId]);

  const add = async () => {
    if (!canAdd) return;
    setSaving(true);
    setError(null);
    const { data, error: e } = await supabase
      .from('medications')
      .insert({ family_id: familyId, person_id: seniorId, name: name.trim(), times })
      .select('id, name, times')
      .single();
    setSaving(false);
    if (e || !data) {
      setError(t.common.saveFailed);
      return;
    }
    setPills((p) => [...p, data as Medication]);
    setName('');
    setTimes(['09:00']);
  };

  // The time on the wheels joins the list (in order, once)
  const addTime = () => {
    const v = `${hour}:${minute}`;
    setTimes((ts) => (ts.includes(v) || ts.length >= MAX_TIMES ? ts : [...ts, v].sort()));
    setOther(false);
  };
  // the chips: the usual times plus any other one already picked, in order
  const timeOptions = [...new Set([...USUAL, ...times])].sort().map((v) => ({ value: v, label: showTime(v) }));
  const layout = reduce ? undefined : LinearTransition.springify().damping(16);

  const remove = async (id: string) => {
    setError(null);
    const { error: e } = await supabase.from('medications').delete().eq('id', id);
    if (e) {
      setError(t.pillsStep.removeFailed);
      return;
    }
    setPills((p) => p.filter((x) => x.id !== id));
  };

  const next = () => {
    if (from) return goBack('/family/today');
    router.push({ pathname: '/onboarding/pair', params: { seniorId, seniorName } });
  };

  return (
    <OnboardingStep
      step={from === 'settings' ? undefined : 6}
      mood={saving ? 'thinking' : 'idle'}
      question={t.pillsStep.question(seniorName)}
      hint={t.pillsStep.hint}
      footer={
        <BigButton
          scale="family"
          variant={pills.length ? 'fill' : 'outline'}
          label={from === 'settings' ? t.common.done : pills.length ? t.common.continue : t.common.later}
          onPress={next}
        />
      }>
      {/* The pills so far: one row that scrolls sideways, so the step doesn't grow. Tap one to take it off */}
      {pills.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pills} style={styles.pillsRow}>
          {pills.map((p) => (
            <Animated.View key={p.id} layout={layout} entering={reduce ? undefined : FadeIn.springify().damping(14)} exiting={reduce ? undefined : FadeOut.duration(140)}>
              <PressScale onPress={() => remove(p.id)} accessibilityRole="button" accessibilityLabel={t.pillsStep.removeA11y(p.name)} style={styles.pill}>
                <Text style={styles.pillText} numberOfLines={1}>
                  {p.name} · {p.times.map(showTime).join(' · ')}
                </Text>
                <Text style={styles.capX}>✕</Text>
              </PressScale>
            </Animated.View>
          ))}
        </ScrollView>
      ) : null}

      {/* The name, and the round + that adds the pill */}
      <View style={styles.nameRow}>
        <View style={styles.flex}>
          <TextField
            label={t.pillsStep.nameLabel}
            value={name}
            onChangeText={(v) => {
              setName(v);
              setError(null);
            }}
            placeholder={t.pillsStep.namePlaceholder}
            autoCapitalize="sentences"
            maxLength={80}
            returnKeyType="done"
            onSubmitEditing={add}
          />
        </View>
        <PressScale
          onPress={canAdd ? add : undefined}
          sound={canAdd ? 'pop' : false}
          accessibilityRole="button"
          accessibilityLabel={t.pillsStep.add}
          accessibilityState={{ disabled: !canAdd }}
          style={[styles.round, !canAdd && styles.off]}>
          <Text style={styles.roundText}>{saving ? '…' : '+'}</Text>
        </PressScale>
      </View>

      <Text style={styles.label}>{t.pillsStep.timeLabel}</Text>
      <MultiChoiceChips label={t.pillsStep.timesA11y} options={timeOptions} value={times} onChange={setTimes} />
      {other ? (
        <View style={styles.wheels}>
          <View style={styles.wheel}>
            <WheelPicker options={HOURS} value={hour} onChange={setHour} label={t.visits.hour} />
          </View>
          <Text style={styles.colon}>:</Text>
          <View style={styles.wheel}>
            <WheelPicker options={MINUTES} value={minute} onChange={setMinute} label={t.visits.minute} />
          </View>
          <PressScale onPress={addTime} accessibilityRole="button" accessibilityLabel={`${t.pillsStep.addTime}: ${showTime(`${hour}:${minute}`)}`} style={[styles.round, times.length >= MAX_TIMES && styles.off]}>
            <Text style={styles.roundText}>✓</Text>
          </PressScale>
        </View>
      ) : (
        <View style={styles.otherRow}>
          <PressScale onPress={() => setOther(true)} accessibilityRole="button" style={styles.other}>
            <Text style={styles.otherText}>{t.pillsStep.otherTime}</Text>
          </PressScale>
          <Text style={[styles.note, styles.flex]}>{from === 'settings' ? t.pillsStep.everyDay : t.pillsStep.everyDayLater}</Text>
        </View>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}
    </OnboardingStep>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pillsRow: { flexGrow: 0, marginHorizontal: -24 },
  pills: { gap: 8, paddingHorizontal: 24 },
  pill: { height: 44, maxWidth: 260, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, paddingRight: 14, borderRadius: 22, backgroundColor: colors.ink },
  pillText: { flexShrink: 1, fontSize: 16, fontWeight: fontWeight.bold, color: colors.onAccent },
  capX: { fontSize: 12, fontWeight: fontWeight.bold, color: 'rgba(255,255,255,0.55)' },
  nameRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  round: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  off: { opacity: 0.3 },
  roundText: { fontSize: 28, lineHeight: 30, fontWeight: fontWeight.bold, color: colors.onAccent },
  wheels: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  wheel: { flex: 1 },
  colon: { fontSize: 26, fontWeight: fontWeight.bold, color: colors.ink, marginBottom: 4 },
  otherRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  other: { height: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 22, backgroundColor: '#FFFFFF' },
  otherText: { fontSize: 16, fontWeight: fontWeight.semibold, color: colors.ink },
  label: {
    fontSize: family.fontSize.note,
    fontWeight: fontWeight.semibold,
    color: colors.muted,
    letterSpacing: 0.5,
    marginTop: 6,
  },
  note: {
    fontSize: family.fontSize.note,
    lineHeight: 21,
    color: colors.muted,
  },
  error: {
    fontSize: family.fontSize.note,
    lineHeight: 21,
    color: colors.error,
    fontWeight: '600',
  },
});
