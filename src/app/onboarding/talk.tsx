import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { OnboardingStep } from '@/components/onboarding-step';
import { toast } from '@/components/toast';
import { WheelPicker } from '@/components/wheel-picker';
import { t } from '@/i18n';
import { supabase } from '@/lib/supabase';
import { colors, family, fontWeight } from '@/theme';
import { goBack } from '@/lib/nav';

const TIMES = [
  { value: '09:00', label: '9:00' },
  { value: '10:00', label: '10:00' },
  { value: '11:00', label: '11:00' },
  { value: '12:00', label: '12:00' },
  { value: '17:00', label: '17:00' },
  { value: '18:00', label: '18:00' },
  { value: '19:00', label: '19:00' },
] as const;

type Time = (typeof TIMES)[number]['value'];

// The family member's phone is usually in the same time zone as the senior.
// It can be changed later in Ajustes.
const deviceTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid';

export default function TalkStep() {
  const { seniorId = '', seniorName = '', from = '' } = useLocalSearchParams<{
    seniorId: string;
    seniorName: string;
    /** 'settings' when opened from Ajustes to change it: load what is saved and go back after */
    from?: string;
  }>();
  const editing = from === 'settings';
  const [time, setTime] = useState<Time>('10:00');
  // Hilo rings her at this time, like a call (on unless the family turned it off)
  const [calls, setCalls] = useState(true);

  useEffect(() => {
    if (!editing) return;
    supabase
      .from('people')
      .select('talk_time, hilo_calls')
      .eq('id', seniorId)
      .single()
      .then(({ data }) => {
        const saved = TIMES.find((t) => t.value === data?.talk_time?.slice(0, 5));
        if (saved) setTime(saved.value);
        if (data && data.hilo_calls === false) setCalls(false);
      });
  }, [editing, seniorId]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const next = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    // When editing, the time zone stays: the family member may live somewhere else
    const { error: e } = await supabase
      .from('people')
      .update(
        editing
          ? { talk_time: time, hilo_calls: calls }
          : { talk_time: time, hilo_calls: calls, timezone: deviceTimezone },
      )
      .eq('id', seniorId);
    setSaving(false);
    if (e) {
      setError(t.common.saveFailed);
      return;
    }
    if (editing) {
      goBack('/family/today');
      toast(t.common.saved);
      return;
    }
    router.push({ pathname: '/onboarding/place', params: { seniorId, seniorName } });
  };

  return (
    <OnboardingStep
      step={editing ? undefined : 4}
      mood={saving ? 'thinking' : 'idle'}
      question={t.talkStep.question(seniorName)}
      hint={t.talkStep.hint}
      footer={
        <BigButton
          scale="family"
          label={saving ? t.common.saving : editing ? t.common.save : t.common.continue}
          onPress={saving ? undefined : next}
        />
      }>
      <Text style={styles.label}>{t.talkStep.timeLabel}</Text>
      <WheelPicker label={t.talkStep.timeA11y} options={TIMES} value={time} onChange={setTime} />
      {editing ? null : <Text style={styles.note}>{t.talkStep.timezone(deviceTimezone)}</Text>}
      {/* At that time Hilo rings her like a phone call; no answer: once more 10 min later, then the family hears */}
      <View style={styles.callRow}>
        <View style={styles.callText}>
          <Text style={styles.callTitle}>{t.talkStep.callsTitle(time.replace(/^0/, ''))}</Text>
          <Text style={styles.note}>{t.talkStep.callsHint}</Text>
        </View>
        <Switch value={calls} onValueChange={setCalls} trackColor={{ true: colors.ink }} accessibilityLabel={t.talkStep.callsTitle(time.replace(/^0/, ''))} />
      </View>


      {error ? <Text style={styles.error}>{error}</Text> : null}
    </OnboardingStep>
  );
}

const styles = StyleSheet.create({
  label: {
    fontSize: family.fontSize.note,
    fontWeight: fontWeight.semibold,
    color: colors.muted,
    letterSpacing: 0.5,
  },
  // white: it sits on the onboarding's grey bubble
  callRow: { marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 24, backgroundColor: '#FFFFFF' },
  callText: { flex: 1, gap: 4 },
  callTitle: { fontSize: 17, fontWeight: fontWeight.bold, color: colors.ink },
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
