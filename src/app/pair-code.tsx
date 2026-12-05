import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BigButton } from '@/components/big-button';
import { LiveBot } from '@/components/live-bot';
import { ScreenHeader } from '@/components/screen-header';
import { CodeBoxes } from '@/components/code-boxes';
import { WideFrame } from '@/components/wide-split';
import { t } from '@/i18n';
import { setPendingInvite } from '@/lib/invite';
import { useWide } from '@/lib/layout';
import { pair, PAIR_MESSAGES } from '@/lib/pairing';
import { colors, fontSize, fontWeight, spacing } from '@/theme';

/**
 * "Tengo un código": one screen for every code someone in the family sends.
 * 6 digits = a grandparent's code: this phone becomes theirs (no email), as before.
 * 8 digits = a family invite: the code is kept and they sign up with their email, then join (onboarding/join).
 * The row starts with 6 boxes and grows to 8 if more digits come.
 */
export default function PairCodeScreen() {
  // iPad on its side: the bot on the left, the code on the right
  const wide = useWide();
  // Filled in when the QR was scanned with the Camera (see pair.tsx)
  const params = useLocalSearchParams<{ code?: string }>();
  const [code, setCode] = useState(() => (params.code ?? '').replace(/\D/g, '').slice(0, 8));
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paired, setPaired] = useState(false);

  // 6 digits could still be the start of an 8-digit invite: wait a moment for more before checking
  const wait = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (wait.current) clearTimeout(wait.current) }, []);

  const submit = async (value: string) => {
    if (checking) return;
    if (wait.current) clearTimeout(wait.current);
    // A family invite: sign up with their email first, then they join with this code
    if (value.length === 8) {
      // (it's checked at the join step, so no "right" black boxes here)
      setPendingInvite(value);
      router.push('/onboarding/email');
      return;
    }
    setChecking(true);
    setError(null);
    let personId: string;
    try {
      personId = await pair(value);
    } catch (e) {
      setChecking(false);
      setError(PAIR_MESSAGES[(e as Error).message] ?? PAIR_MESSAGES.offline);
      return;
    }
    setChecking(false);
    // The boxes turn black first, so she sees it worked
    setPaired(true);
    setTimeout(() => router.replace({ pathname: '/consent', params: { personId } }), 650);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <WideFrame mood={checking ? 'thinking' : 'idle'}>
          <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
            {wide ? null : (
              <View style={styles.bot}>
                <LiveBot size={110} mood={checking ? 'thinking' : 'idle'} />
              </View>
            )}
            <ScreenHeader
              title={t.code.question}
              subtitle={t.pairCode.subtitle}
              backLabel={t.common.back}
            />

            <View style={styles.body}>
              <CodeBoxes
                label={t.code.label}
                length={6}
                grow={8}
                value={code}
                status={paired ? 'success' : checking ? 'checking' : error ? 'error' : 'idle'}
                onChangeText={(digits) => {
                  setCode(digits);
                  setError(null);
                  if (wait.current) clearTimeout(wait.current);
                  if (digits.length === 8) submit(digits);
                  else if (digits.length === 6) wait.current = setTimeout(() => submit(digits), 1400);
                }}
              />
              {error ? <Text style={styles.error}>{error}</Text> : null}
            </View>

            <View style={styles.footer}>
              {/* no camera scan in the browser: the digits are enough */}
              {Platform.OS === 'web' ? null : <BigButton variant="outline" label={t.pairCode.scan} onPress={() => router.push('/pair-scan')} />}
              <BigButton
                label={checking ? t.pairCode.connecting : t.pairCode.connect}
                onPress={(code.length === 6 || code.length === 8) && !checking ? () => submit(code) : undefined}
              />
            </View>
          </ScrollView>
        </WideFrame>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  screen: {
    width: '100%',
    maxWidth: spacing.contentMax,
    alignSelf: 'center',
    flexGrow: 1,
    paddingHorizontal: spacing.screenX,
    paddingTop: spacing.screenTop,
    paddingBottom: spacing.screenBottom,
  },
  bot: {
    flexShrink: 0,
    alignSelf: 'center',
    marginBottom: 20,
  },
  body: {
    marginTop: 28,
    gap: 12,
  },
  error: {
    fontSize: fontSize.label,
    lineHeight: 24,
    fontWeight: fontWeight.semibold,
    color: colors.error,
  },
  footer: {
    marginTop: 'auto',
    paddingTop: 28,
    gap: 14,
  },
});
