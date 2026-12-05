import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { BigButton } from '@/components/big-button';
import { OnboardingStep } from '@/components/onboarding-step';
import { TextField } from '@/components/text-field';
import { t } from '@/i18n';
import { chooseGrandparent, MAX_GRANDPARENTS } from '@/lib/grandparents';
import { supabase } from '@/lib/supabase';
import { colors, family, fontWeight } from '@/theme';

/**
 * Adds the family's grandparents (the family was made on the step before, onboarding/family).
 * Coming back with "Atrás", the ones already added are renamed instead of added twice.
 * A grandparent has no user_id until they enter their code on their own phone.
 * With add=1 (from Ajustes): one more grandparent in a family that already has one.
 */
async function saveGrandparents(names: string[], adding: boolean) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const { data: me, error: meError } = await supabase
    .from('people')
    .select('family_id')
    .eq('user_id', user.id)
    .eq('role', 'member')
    .limit(1)
    .single();
  if (meError) throw meError;

  const { data: existing, error: listError } = await supabase
    .from('people')
    .select('id')
    .eq('family_id', me.family_id)
    .eq('role', 'senior')
    .order('created_at');
  if (listError) throw listError;
  if (adding && (existing ?? []).length >= MAX_GRANDPARENTS) throw new Error('full');

  const ids: string[] = [];
  for (const [i, name] of names.entries()) {
    const old = adding ? undefined : existing?.[i];
    if (old) {
      const { error } = await supabase.from('people').update({ display_name: name }).eq('id', old.id);
      if (error) throw error;
      ids.push(old.id);
      continue;
    }
    const { data: added, error } = await supabase
      .from('people')
      .insert({ family_id: me.family_id, role: 'senior', display_name: name })
      .select('id')
      .single();
    if (error) throw error;
    ids.push(added.id);
  }
  return ids;
}

export default function SeniorStep() {
  const { add } = useLocalSearchParams<{ memberName?: string; add?: string }>();
  const adding = add === '1';
  const [names, setNames] = useState<string[]>(['']);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const filled = names.map((n) => n.trim()).filter(Boolean);
  const ready = filled.length > 0 && !saving;
  const text = t.senior;

  const next = async () => {
    if (!ready) return;
    setSaving(true);
    setError(null);
    let ids: string[];
    try {
      ids = await saveGrandparents(filled, adding);
    } catch (e) {
      if (__DEV__) console.warn('saveGrandparents failed', e);
      setSaving(false);
      setError(t.common.saveFailed);
      return;
    }
    setSaving(false);
    // the screens show the first one now; the other's talk, pills and phone come after (lib/onboarding)
    await chooseGrandparent(ids[0]);
    router.push({ pathname: '/onboarding/talk', params: { seniorId: ids[0], seniorName: filled[0] } });
  };

  const set = (i: number, v: string) => {
    setNames((all) => all.map((n, j) => (j === i ? v : n)));
    setError(null);
  };

  return (
    <OnboardingStep
      step={adding ? undefined : 4}
      mood={saving ? 'thinking' : 'idle'}
      question={adding ? text.addQuestion : text.question}
      hint={adding ? text.addHint : text.hint}
      footer={<BigButton scale="family" label={saving ? t.common.saving : t.common.continue} onPress={ready ? next : undefined} />}>
      {names.map((value, i) => (
        <TextField
          key={i}
          label={i ? text.secondLabel : text.label}
          value={value}
          onChangeText={(v) => set(i, v)}
          placeholder={i ? text.secondPlaceholder : text.placeholder}
          autoCapitalize="words"
          autoCorrect={false}
          maxLength={60}
          returnKeyType={i === names.length - 1 ? 'done' : 'next'}
          onSubmitEditing={i === names.length - 1 ? next : undefined}
          autoFocus={i === names.length - 1}
        />
      ))}
      {adding ? null : names.length < MAX_GRANDPARENTS ? (
        <Pressable onPress={() => setNames((all) => [...all, ''])} accessibilityRole="button" hitSlop={8} style={styles.link}>
          <Text style={styles.linkText}>{text.addAnother}</Text>
        </Pressable>
      ) : (
        <Pressable onPress={() => setNames((all) => all.slice(0, 1))} accessibilityRole="button" hitSlop={8} style={styles.link}>
          <Text style={styles.linkMuted}>{text.removeSecond}</Text>
        </Pressable>
      )}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </OnboardingStep>
  );
}

const styles = StyleSheet.create({
  link: { alignSelf: 'flex-start', paddingVertical: 4 },
  linkText: { fontSize: family.fontSize.note, fontWeight: fontWeight.semibold, color: colors.ink },
  linkMuted: { fontSize: family.fontSize.note, fontWeight: fontWeight.semibold, color: colors.muted },
  error: {
    fontSize: family.fontSize.note,
    lineHeight: 21,
    color: colors.error,
    fontWeight: '600',
  },
});
