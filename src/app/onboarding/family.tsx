import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { BigButton } from '@/components/big-button';
import { OnboardingStep } from '@/components/onboarding-step';
import { toast } from '@/components/toast';
import { TextField } from '@/components/text-field';
import { t } from '@/i18n';
import { TERMS_VERSION } from '@/lib/legal';
import { chooseFamily, loadMe } from '@/lib/me';
import { goBack } from '@/lib/nav';
import { supabase } from '@/lib/supabase';
import { colors, family } from '@/theme';

const text = t.familyStep;

/**
 * Creates the family with its name (or renames it if they came back with "Atrás"), with this person in it,
 * and records the terms they accepted on the email step. The grandparents come next (onboarding/senior).
 */
async function saveFamily(memberName: string, familyName: string, extra: boolean) {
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
    .maybeSingle();
  if (meError) throw meError;
  // "+ Añadir una familia" (Familia plan): another family, covered by their plan; it's the one shown from now on
  if (extra) {
    const { data: newId, error } = await supabase.rpc('create_extra_family', { family_name: familyName, member_name: memberName });
    if (error) throw error;
    await chooseFamily(newId as string);
    const me = await loadMe();
    if (me) await supabase.from('consents').insert({ family_id: newId, person_id: me.personId, kind: 'terms', version: TERMS_VERSION });
    return;
  }
  if (me) {
    const { error } = await supabase.from('families').update({ name: familyName }).eq('id', me.family_id);
    if (error) throw error;
    return;
  }

  const { data: familyId, error } = await supabase.rpc('create_family', { family_name: familyName, member_name: memberName });
  if (error) throw error;
  const { data: member, error: memberError } = await supabase
    .from('people')
    .select('id')
    .eq('family_id', familyId as string)
    .eq('user_id', user.id)
    .single();
  if (memberError) throw memberError;
  const { error: termsError } = await supabase
    .from('consents')
    .insert({ family_id: familyId, person_id: member.id, kind: 'terms', version: TERMS_VERSION });
  if (termsError) throw termsError;
}

export default function FamilyStep() {
  const { memberName = '', extra, rename, current = '' } = useLocalSearchParams<{
    memberName: string;
    extra?: string;
    /** a family's id: from the families sheet on Hoy, to change its name (filled in with `current`) */
    rename?: string;
    current?: string;
  }>();
  const [name, setName] = useState(rename ? current : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = name.trim().length > 0 && !saving;

  const next = async () => {
    if (!ready) return;
    setSaving(true);
    setError(null);
    try {
      if (rename) {
        const { error: e } = await supabase.from('families').update({ name: name.trim() }).eq('id', rename);
        if (e) throw e;
        await chooseFamily(rename); // every screen picks up the new name
        setSaving(false);
        goBack('/family/today');
        toast(t.common.saved);
        return;
      }
      await saveFamily(memberName, name.trim(), extra === '1');
    } catch (e) {
      if (__DEV__) console.warn('saveFamily failed', e);
      setSaving(false);
      setError(t.common.saveFailed);
      return;
    }
    setSaving(false);
    // a new family is made once: no way back to this step to make it twice
    if (extra === '1') router.replace({ pathname: '/onboarding/senior', params: { memberName } });
    else router.push({ pathname: '/onboarding/senior', params: { memberName } });
  };

  return (
    <OnboardingStep
      step={extra === '1' || rename ? undefined : 3}
      mood={saving ? 'thinking' : 'idle'}
      question={text.question}
      hint={text.hint}
      footer={<BigButton scale="family" label={saving ? t.common.saving : rename ? t.common.save : t.common.continue} onPress={ready ? next : undefined} />}>
      <TextField
        label={text.label}
        value={name}
        onChangeText={(v) => {
          setName(v);
          setError(null);
        }}
        placeholder={text.placeholder}
        autoCapitalize="words"
        autoCorrect={false}
        maxLength={80}
        returnKeyType="next"
        onSubmitEditing={next}
        autoFocus
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </OnboardingStep>
  );
}

const styles = StyleSheet.create({
  error: {
    fontSize: family.fontSize.note,
    lineHeight: 21,
    color: colors.error,
    fontWeight: '600',
  },
});
