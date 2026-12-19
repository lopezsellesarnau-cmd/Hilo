import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextStyle } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { BOT_SHAPES, LiveBot, type BotShape } from '@/components/live-bot';
import { supabase } from '@/lib/supabase';

import { reloadStaffSession } from './session';
import { staffColors, staffFont } from './theme';

const display = '"SF Pro Display", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif';
const faint = '#b9b8b4';

/** Set on "Create your organisation", so a signed-in account with no organisation gets this instead of "Not a staff account" */
export const START_KEY = 'hilo:staff-start';
export const wantsToStart = () => typeof localStorage !== 'undefined' && localStorage.getItem(START_KEY) === '1';
export const setWantsToStart = (on: boolean) =>
  typeof localStorage !== 'undefined' &&
  (on ? localStorage.setItem(START_KEY, '1') : localStorage.removeItem(START_KEY));

type Step = 'name' | 'bot' | 'you' | 'welcome';

/**
 * A new organisation in three quiet screens, one thing each, small type: its name, its own Hilo (only the
 * shape is theirs, always ink with the long eyes; ‹ ›, scroll or ← → to change it) and who you are. Then a
 * moment with the bot, and the second sign-in step takes over.
 */
export function CreateOrganisation({ email }: { email: string }) {
  const [step, setStep] = useState<Step>('name');
  const [org, setOrg] = useState('');
  const [shape, setShape] = useState<BotShape>('hexagon');
  const [me, setMe] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const create = async () => {
    if (me.trim().length < 2 || busy) return;
    setBusy(true);
    setProblem(null);
    const { error } = await supabase.rpc('create_my_organisation', {
      org_name: org.trim(),
      my_name: me.trim(),
      shape,
    });
    setBusy(false);
    if (error?.message.includes('Already in an organisation')) {
      // It was made already (a second click, or the page didn't move on): go in
      setWantsToStart(false);
      return reloadStaffSession();
    }
    if (error)
      return setProblem(
        error.message.includes('family app') ? error.message : `Couldn’t create it (${error.message}). Try again.`,
      );
    setWantsToStart(false);
    setStep('welcome');
    setTimeout(reloadStaffSession, 1600);
  };

  const index = { name: 1, bot: 2, you: 3, welcome: 3 }[step];
  const orgOk = org.trim().length >= 2;

  return (
    <View style={styles.page}>
      <View style={styles.top}>
        <Text style={styles.step}>{step === 'welcome' ? '' : `${index} of 3`}</Text>
        {step === 'welcome' ? null : (
          <Pressable onPress={() => supabase.auth.signOut()} accessibilityRole="button">
            <Text style={styles.step}>{email} · Sign out</Text>
          </Pressable>
        )}
      </View>

      {step === 'name' ? (
        <Screen key="name" label="Your organisation">
          <TextInput
            value={org}
            onChangeText={setOrg}
            onSubmitEditing={() => orgOk && setStep('bot')}
            placeholder="Sunrise Home Care"
            placeholderTextColor="#d4d3cf"
            maxLength={60}
            autoFocus
            style={styles.input}
            accessibilityLabel="Your organisation's name"
          />
          <Button on={orgOk} onPress={() => setStep('bot')} />
        </Screen>
      ) : null}

      {step === 'bot' ? (
        <Screen key="bot">
          <BotPicker name={org.trim()} shape={shape} onChange={setShape} onEnter={() => setStep('you')} />
          <View style={styles.row}>
            <Button grey on onPress={() => setStep('name')} label="Back" />
            <Button on onPress={() => setStep('you')} />
          </View>
        </Screen>
      ) : null}

      {step === 'you' ? (
        <Screen key="you" label="And you are">
          <TextInput
            value={me}
            onChangeText={setMe}
            onSubmitEditing={create}
            placeholder="Your name"
            placeholderTextColor="#d4d3cf"
            maxLength={60}
            autoFocus
            style={styles.input}
            accessibilityLabel="Your name"
          />
          {problem ? <Text style={styles.problem}>{problem}</Text> : null}
          <View style={styles.row}>
            <Button grey on onPress={() => setStep('bot')} label="Back" />
            <Button
              on={me.trim().length >= 2 && !busy}
              onPress={create}
              label={busy ? 'Creating…' : `Create ${org.trim()}`}
            />
          </View>
        </Screen>
      ) : null}

      {step === 'welcome' ? (
        <Screen key="welcome">
          <LiveBot size={84} shape={shape} color={staffColors.ink} eyeColor="#fff" cursor />
          <Text style={styles.orgName}>{org.trim()}</Text>
          <Text style={styles.quiet}>Welcome, {me.trim().split(/\s+/)[0]}.</Text>
        </Screen>
      ) : null}
    </View>
  );
}

/** For an organisation Hilo made by hand: its coordinator picks the bot once, the same screen as at sign-up. */
export function PickOrganisationBot({ name }: { name: string }) {
  const [shape, setShape] = useState<BotShape>('hexagon');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    const { error } = await supabase.rpc('staff_set_org_bot', { shape });
    setBusy(false);
    if (error) return setProblem(true);
    reloadStaffSession();
  };
  return (
    <View style={styles.page}>
      <View style={styles.top} />
      <Screen label="Your team’s Hilo">
        <BotPicker name={name} shape={shape} onChange={setShape} onEnter={save} />
        {problem ? <Text style={styles.problem}>Couldn’t save it. Try again.</Text> : null}
        <Button on={!busy} onPress={save} label={busy ? 'Saving…' : 'This one'} />
      </Screen>
    </View>
  );
}

/** The bot in the middle with the name under it. Small ‹ › beside it; scrolling over it or ← → also change it. */
function BotPicker({
  name,
  shape,
  onChange,
  onEnter,
}: {
  name: string;
  shape: BotShape;
  onChange: (s: BotShape) => void;
  onEnter: () => void;
}) {
  const step = (n: number) => {
    const i = BOT_SHAPES.indexOf(shape);
    onChange(BOT_SHAPES[(i + n + BOT_SHAPES.length) % BOT_SHAPES.length]);
  };
  // Latest step/enter for the listeners below, which are added once
  const stepRef = useRef(step);
  const enterRef = useRef(onEnter);
  useEffect(() => {
    stepRef.current = step;
    enterRef.current = onEnter;
  });

  // Keys anywhere on the page
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') stepRef.current(1);
      else if (e.key === 'ArrowLeft') stepRef.current(-1);
      else if (e.key === 'Enter') enterRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Scroll (or trackpad swipe) over the bot; one shape per gesture, not one per wheel tick
  const botRef = useRef<View>(null);
  useEffect(() => {
    const el = botRef.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return;
    let last = 0;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(d) < 6 || Date.now() - last < 220) return;
      last = Date.now();
      stepRef.current(d > 0 ? 1 : -1);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <View style={styles.picker}>
      <View style={styles.pickRow}>
        <Arrow label="Previous shape" glyph="‹" onPress={() => step(-1)} />
        <View ref={botRef} accessibilityLabel={`Shape: ${shape}`}>
          <LiveBot size={72} shape={shape} color={staffColors.ink} eyeColor="#fff" cursor />
        </View>
        <Arrow label="Next shape" glyph="›" onPress={() => step(1)} />
      </View>
      <Text style={styles.orgName} numberOfLines={2}>
        {name}
      </Text>
    </View>
  );
}

function Arrow({ glyph, label, onPress }: { glyph: string; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ hovered }: { hovered?: boolean }) => [styles.arrow, hovered && styles.arrowHover]}>
      {({ hovered }: { hovered?: boolean }) => (
        <Text style={[styles.arrowText, hovered && { color: staffColors.ink }]}>{glyph}</Text>
      )}
    </Pressable>
  );
}

function Screen({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <Animated.View entering={FadeIn.duration(320)} exiting={FadeOut.duration(140)} style={styles.screen}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      {children}
    </Animated.View>
  );
}

function Button({
  on,
  onPress,
  label = 'Continue',
  grey,
}: {
  on: boolean;
  onPress: () => void;
  label?: string;
  grey?: boolean;
}) {
  return (
    <Pressable
      onPress={on ? onPress : undefined}
      style={[styles.btn, grey && styles.btnGrey, !on && styles.btnOff]}
      accessibilityRole="button"
      accessibilityState={{ disabled: !on }}>
      <Text style={[styles.btnText, grey && { color: staffColors.ink }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: staffColors.page },
  top: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 28, paddingTop: 24, minHeight: 50 },
  step: { fontFamily: staffFont, fontSize: 12, color: faint, fontVariant: ['tabular-nums'] },
  quiet: { fontFamily: staffFont, fontSize: 13, color: faint, textAlign: 'center' },
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingHorizontal: 24,
    paddingBottom: 70,
  },
  label: { fontFamily: staffFont, fontSize: 12, color: faint },
  input: {
    width: '100%',
    maxWidth: 520,
    textAlign: 'center',
    fontFamily: display,
    fontSize: 26,
    fontWeight: '600',
    letterSpacing: -0.7,
    color: staffColors.ink,
    paddingVertical: 4,
    outlineWidth: 0,
    // web only: no focus ring around the big centred text
    outlineStyle: 'none',
  } as unknown as TextStyle,
  picker: { alignItems: 'center', gap: 14 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  arrow: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  arrowHover: { backgroundColor: staffColors.block },
  arrowText: { fontFamily: staffFont, fontSize: 17, lineHeight: 20, color: '#c2c1bd' },
  orgName: {
    fontFamily: display,
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '600',
    letterSpacing: -0.4,
    color: staffColors.ink,
    textAlign: 'center',
    maxWidth: 420,
  },
  row: { flexDirection: 'row', gap: 6, alignItems: 'center', marginTop: 4 },
  btn: {
    height: 32,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: staffColors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnGrey: { backgroundColor: staffColors.block },
  btnOff: { opacity: 0.25 },
  btnText: { fontFamily: staffFont, fontSize: 13, fontWeight: '500', color: '#fff' },
  problem: { fontFamily: staffFont, fontSize: 13, color: staffColors.error, textAlign: 'center' },
});
