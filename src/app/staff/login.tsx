import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { CodeBoxes } from '@/components/code-boxes';
import { BotMark } from '@/staff/icons';
import { setWantsToStart } from '@/staff/onboarding';
import { getCaptchaToken } from '@/lib/captcha';
import { supabase } from '@/lib/supabase';
import { staffColors, staffFont, staffText } from '@/staff/theme';

const looksLikeEmail = (v: string) => /^\S+@\S+\.\S+$/.test(v.trim());

/**
 * Staff sign-in with a 6-digit code by email, like the family app. Signing in never creates an account
 * (shouldCreateUser: false): coordinators add their team. With ?new=1 ("Create your organisation") it does,
 * and the layout then shows the sign-up screens (name, bot, you) before the second step.
 */
export default function StaffLogin() {
  const creating = useLocalSearchParams<{ new?: string }>().new === '1';
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const send = async () => {
    if (!looksLikeEmail(email)) return setMessage('Type your work email.');
    setBusy(true);
    setMessage(null);
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { shouldCreateUser: creating, captchaToken: await getCaptchaToken() },
    });
    setWantsToStart(creating);
    setBusy(false);
    if (error?.status === 429) return setMessage('Too many tries. Wait a minute and try again.');
    // In development, say why no email went out (rate limit, unknown email…); users still get the same answer
    if (error && __DEV__) return setMessage(`No code was sent (${error.message}).`);
    // Unknown emails get the same answer, so the page doesn't tell who works where
    setStep('code');
  };

  const verify = async (token: string) => {
    setBusy(true);
    setMessage(null);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: 'email' });
    setBusy(false);
    // On success the layout sees the new session and opens /staff
    // In development, Supabase's own reason, to tell an expired code from a wrong one
    if (error)
      setMessage(
        __DEV__
          ? `That code didn't work (${error.message}).`
          : "That code didn't work. Check it, or ask for a new one.",
      );
  };

  return (
    <View style={styles.page}>
      <View style={styles.box}>
        <BotMark size={56} />
        <Text style={[staffText.label, styles.kicker]}>Hilo for organisations</Text>
        <Text style={staffText.title}>
          {step === 'code' ? 'Check your email' : creating ? 'Create your organisation' : 'Sign in'}
        </Text>
        <Text style={[staffText.body, styles.hint]}>
          {step === 'email'
            ? creating
              ? 'Start with your work email. Try it with up to 5 people, free.'
              : "We'll send a 6-digit code to your work email."
            : creating
              ? `A 6-digit code is on its way to ${email.trim().toLowerCase()}.`
              : `If ${email.trim().toLowerCase()} is a staff account, a 6-digit code is on its way.`}
        </Text>

        {step === 'email' ? (
          <TextInput
            value={email}
            onChangeText={(v) => {
              setEmail(v);
              setMessage(null);
            }}
            onSubmitEditing={send}
            placeholder="name@organisation.org"
            placeholderTextColor={staffColors.muted}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            autoFocus
            style={styles.input}
          />
        ) : (
          <CodeBoxes
            label="Code from your email"
            hideLabel
            length={6}
            value={code}
            status={busy ? 'checking' : message ? 'error' : 'idle'}
            onChangeText={(digits) => {
              setCode(digits);
              setMessage(null);
              if (digits.length === 6) verify(digits);
            }}
            fontFamily={staffFont}
            fill={staffColors.block}
            style={styles.boxes}
            autoFocus
          />
        )}

        {message ? <Text style={styles.error}>{message}</Text> : null}

        <Pressable
          onPress={busy ? undefined : step === 'email' ? send : () => code.length === 6 && verify(code)}
          style={[styles.button, busy && styles.busy]}
          accessibilityRole="button">
          <Text style={styles.buttonText}>{busy ? 'One moment…' : step === 'email' ? 'Send code' : 'Sign in'}</Text>
        </Pressable>

        {step === 'code' ? (
          <Pressable
            onPress={() => {
              setStep('email');
              setCode('');
              setMessage(null);
            }}
            accessibilityRole="button">
            <Text style={styles.link}>Use another email</Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={() => {
              setMessage(null);
              router.setParams({ new: creating ? undefined : '1' });
            }}
            accessibilityRole="button">
            <Text style={styles.link}>
              {creating ? 'Already on Hilo? Sign in' : 'New to Hilo? Create your organisation'}
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: staffColors.page, alignItems: 'center', justifyContent: 'center', padding: 16 },
  box: { width: '100%', maxWidth: 400 },
  kicker: { marginTop: 28, marginBottom: 10 },
  hint: { marginTop: 12, color: staffColors.soft },
  input: {
    marginTop: 28,
    backgroundColor: staffColors.block,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontFamily: staffFont,
    fontSize: 16,
    color: staffColors.ink,
  },
  boxes: { marginTop: 24 },
  error: { marginTop: 12, fontFamily: staffFont, fontSize: 14, color: staffColors.error },
  button: {
    marginTop: 20,
    backgroundColor: staffColors.ink,
    borderRadius: 999,
    paddingVertical: 14,
    alignItems: 'center',
  },
  busy: { opacity: 0.6 },
  buttonText: { fontFamily: staffFont, fontSize: 15, fontWeight: '500', color: '#fff' },
  link: {
    marginTop: 16,
    textAlign: 'center',
    fontFamily: staffFont,
    fontSize: 14,
    color: staffColors.muted,
    textDecorationLine: 'underline',
  },
});
