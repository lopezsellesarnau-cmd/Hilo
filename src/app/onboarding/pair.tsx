import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { BigButton } from '@/components/big-button';
import { OnboardingStep } from '@/components/onboarding-step';
import { t } from '@/i18n';
import { pairingLink } from '@/lib/pairing';
import { nextFamilyRoute } from '@/lib/onboarding';
import { supabase } from '@/lib/supabase';
import { colors, family, fontWeight } from '@/theme';

import { Pressable } from '@/components/pressable';
export default function PairStep() {
  const { seniorId = '', seniorName = '' } = useLocalSearchParams<{ seniorId: string; seniorName: string }>();
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const newCode = useCallback(() => {
    supabase.rpc('create_pairing_code', { senior_id: seniorId }).then(({ data, error: e }) => {
      if (e || !data) {
        setError(t.pair.createFailed);
        return;
      }
      setError(null);
      setCode(data as string);
    });
  }, [seniorId]);

  useEffect(newCode, [newCode]);

  const done = async () => {
    // The other grandparent still to set up (talk, pills, phone)? Then theirs; otherwise the family app.
    // Cleared first either way, so "Atrás" cannot go back into this one's steps.
    const { data } = await supabase.auth.getUser();
    const next = data.user ? await nextFamilyRoute(data.user.id).catch(() => null) : null;
    router.dismissAll();
    router.replace(next ?? '/family/today');
  };

  return (
    <OnboardingStep
      step={8}
      question={t.pair.question(seniorName)}
      hint={t.pair.hint}
      footer={
        <>
          <BigButton scale="family" label={t.pair.done} onPress={done} />
          <BigButton scale="family" variant="outline" label={t.common.later} onPress={done} />
        </>
      }>
      {/* The QR and the code side by side (prototype of 1 Dec 2026), so the step fits one screen */}
      <View style={styles.row}>
        <View style={styles.qr} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {code ? <QRCode value={pairingLink(code)} size={QR} color={colors.ink} backgroundColor="#FFFFFF" /> : null}
        </View>
        <View style={styles.side}>
          <View accessible accessibilityLabel={code ? t.pair.codeA11y(code.split('').join(' ')) : t.pair.creating}>
            <Text style={styles.code}>{code ? code.slice(0, 3) : '···'}</Text>
            <Text style={styles.code}>{code ? code.slice(3) : '···'}</Text>
          </View>
          <Text style={styles.note}>{t.pair.expires}</Text>
          <Pressable onPress={newCode} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.againText}>{t.pair.again}</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.steps}>
        <Text style={styles.step}>{t.pair.step1}</Text>
        <Text style={styles.step}>{t.pair.step2}</Text>
        <Text style={styles.step}>{t.pair.step3}</Text>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </OnboardingStep>
  );
}

const QR = 132;

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  // White card, fixed size also while the code is being created, so nothing jumps
  qr: {
    flexShrink: 0,
    width: QR + 20,
    height: QR + 20,
    padding: 10,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
  },
  side: {
    flex: 1,
    gap: 6,
  },
  code: {
    fontSize: 38,
    lineHeight: 40,
    fontWeight: fontWeight.heavy,
    letterSpacing: 4,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  note: {
    fontSize: 13,
    lineHeight: 17,
    color: colors.muted,
  },
  againText: {
    fontSize: 14,
    fontWeight: fontWeight.semibold,
    color: colors.ink,
    textDecorationLine: 'underline',
  },
  steps: {
    marginTop: 6,
    gap: 4,
  },
  step: {
    fontSize: 15,
    lineHeight: 20,
    color: colors.ink,
  },
  error: {
    fontSize: family.fontSize.note,
    lineHeight: 21,
    color: colors.error,
    fontWeight: '600',
  },
});
