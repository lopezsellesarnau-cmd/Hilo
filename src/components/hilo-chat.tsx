import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LiveBot, type BotMood } from '@/components/live-bot';
import { PressScale } from '@/components/press-scale';
import { dateLocale, lang, t } from '@/i18n';
import { supabase } from '@/lib/supabase';
import { colors, fontWeight } from '@/theme';

const text = t.hiloChat;
type Msg = { role: 'user' | 'assistant'; content: string };
/** Their turn ends after this much quiet */
const PAUSE_MS = 2200;
const FIRST_WORDS_MS = 7000;

/**
 * "Talk to Hilo" (plan step 6): a small bubble from the top right of Hoy with only Hilo in it, talking out loud like
 * the daily talk. Hilo says hi; a tap and they answer by voice; Hilo answers back. It knows the grandparent's day
 * (`today`). Nothing is kept: closing it ends the talk.
 */
export function HiloChat({ open, onClose, seniorId, today }: { open: boolean; onClose: () => void; seniorId: string; today: string }) {
  const insets = useSafeAreaInsets();
  const player = useAudioPlayer();
  const [mood, setMood] = useState<BotMood>('thinking');
  // what Hilo just said (shown small, in case the sound is off), or what they're saying
  const [line, setLine] = useState('');
  const [heard, setHeard] = useState('');
  const [failed, setFailed] = useState(false);
  // development only: why the last turn failed
  const [why, setWhy] = useState('');
  const history = useRef<Msg[]>([]);
  const listening = useRef(false);
  const talkLang = useRef(dateLocale); // the grandparent's language, from family-talk
  const heardRef = useRef('');
  const earlier = useRef('');
  const pause = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speakTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(false);
  const pop = useSharedValue(0);

  // Fades and drops in, never scaled: an SVG drawn while scaled down stays blurry until it redraws
  const bubble = useAnimatedStyle(() => ({ opacity: Math.min(1, pop.value * 1.5), transform: [{ translateY: -16 * (1 - pop.value) }] }));

  // When the voice ends, it's their turn
  useEffect(() => {
    const sub = player.addListener('playbackStatusUpdate', (s) => {
      if (s.didJustFinish) {
        if (speakTimer.current) clearTimeout(speakTimer.current);
        setMood('idle');
      }
    });
    return () => sub.remove();
  }, [player]);

  const say = async (reply: string, audio: string | null) => {
    if (!alive.current) return;
    history.current = [...history.current, { role: 'assistant', content: reply }];
    setLine(reply);
    setHeard('');
    setMood('speaking');
    if (speakTimer.current) clearTimeout(speakTimer.current);
    speakTimer.current = setTimeout(() => setMood('idle'), Math.max(2400, reply.length * (audio ? 120 : 55)));
    if (!audio) return;
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, interruptionMode: 'duckOthers' });
    if (!alive.current) return;
    player.replace({ uri: `data:audio/mpeg;base64,${audio}` });
    player.play();
  };

  const ask = async (body: Record<string, unknown>) => {
    setMood('thinking');
    setFailed(false);
    const { data, error } = await supabase.functions.invoke('family-talk', { body: { senior_id: seniorId, today, lang, ...body } });
    if (!alive.current) return;
    if (error || !data?.reply) {
      const why = __DEV__ ? await (error as { context?: Response } | null)?.context?.text?.().catch(() => '') : '';
      setMood('idle');
      setFailed(true);
      if (__DEV__) setWhy(`server: ${error?.message ?? 'no reply'} ${why ?? ''}`);
      return;
    }
    if (data.lang) talkLang.current = ({ es: 'es-ES', en: 'en-GB', nl: 'nl-NL' } as Record<string, string>)[data.lang] ?? dateLocale;
    say(data.reply as string, (data.audio as string | null) ?? null);
  };

  const onShow = () => {
    alive.current = true;
    history.current = [];
    setLine('');
    setHeard('');
    pop.value = 0;
    pop.value = withSpring(1, { damping: 12, stiffness: 190 });
    ask({ start: true });
  };

  const stopAll = () => {
    alive.current = false;
    if (pause.current) clearTimeout(pause.current);
    if (speakTimer.current) clearTimeout(speakTimer.current);
    if (listening.current) ExpoSpeechRecognitionModule.abort();
    listening.current = false;
    player.pause();
  };
  const close = () => {
    stopAll();
    pop.value = withTiming(0, { duration: 140 });
    setTimeout(onClose, 140);
  };

  // ── Their turn, by voice ──
  const finish = () => {
    if (!listening.current) return;
    listening.current = false;
    if (pause.current) clearTimeout(pause.current);
    ExpoSpeechRecognitionModule.stop();
  };
  const waitForPause = (ms: number) => {
    if (pause.current) clearTimeout(pause.current);
    pause.current = setTimeout(finish, ms);
  };
  const listen = async () => {
    if (mood === 'listening') return finish();
    if (mood !== 'idle') return;
    const { granted } = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!granted) return setLine(text.noMic);
    player.pause();
    listening.current = true;
    earlier.current = '';
    heardRef.current = '';
    setHeard('');
    setFailed(false);
    setWhy('');
    setMood('listening');
    ExpoSpeechRecognitionModule.start({
      lang: talkLang.current,
      interimResults: true,
      continuous: true,
      addsPunctuation: true,
      requiresOnDeviceRecognition: ExpoSpeechRecognitionModule.supportsOnDeviceRecognition(),
      iosTaskHint: 'dictation',
      iosCategory: { category: 'playAndRecord', categoryOptions: ['defaultToSpeaker', 'allowBluetooth'], mode: 'default' },
    });
    waitForPause(FIRST_WORDS_MS);
  };

  useSpeechRecognitionEvent('result', (e) => {
    if (!listening.current) return;
    const part = (e.results[0]?.transcript ?? '').trim();
    if (!part && heardRef.current) return;
    if (e.isFinal && earlier.current.endsWith(part)) return;
    const said = [earlier.current, part].filter(Boolean).join(' ');
    heardRef.current = said;
    setHeard(said);
    if (e.isFinal) earlier.current = said;
    waitForPause(said ? PAUSE_MS : FIRST_WORDS_MS);
  });
  useSpeechRecognitionEvent('end', () => {
    if (!alive.current || mood !== 'listening') return;
    listening.current = false;
    const said = heardRef.current.trim();
    if (!said) {
      setMood('idle');
      return;
    }
    history.current = [...history.current, { role: 'user', content: said }];
    ask({ messages: history.current });
  });
  useSpeechRecognitionEvent('error', (e) => {
    if (e.error === 'no-speech' || e.error === 'aborted') return;
    listening.current = false;
    setMood('idle');
    if (e.error === 'not-allowed') setLine(text.noMic);
    else if (__DEV__) setWhy(`mic: ${e.error} ${e.message}`);
  });

  const cta = mood === 'listening' ? text.done : mood === 'idle' ? text.talk : null;

  return (
    <Modal visible={open} transparent animationType="none" onShow={onShow} onRequestClose={close} statusBarTranslucent>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityRole="button" accessibilityLabel={t.common.close} />
      <Animated.View style={[styles.bubble, { top: insets.top + 62 }, bubble]} accessibilityViewIsModal>
        {/* Hilo itself: tap it to talk, like the daily talk */}
        <Pressable onPress={listen} accessibilityRole="button" accessibilityLabel={cta ?? text.hint}>
          <LiveBot size={104} mood={mood} />
        </Pressable>
        <Text style={[styles.line, mood === 'listening' && styles.heard]} numberOfLines={4} accessibilityLiveRegion="polite">
          {failed ? text.failed : mood === 'listening' ? heard || text.listening : line}
        </Text>
        {why ? <Text style={styles.why}>{why}</Text> : null}
        <View style={styles.row}>
          {cta ? (
            <PressScale onPress={listen} accessibilityRole="button" style={[styles.talk, mood === 'listening' && styles.talkOn]}>
              <Text style={[styles.talkText, mood === 'listening' && styles.talkTextOn]}>{cta}</Text>
            </PressScale>
          ) : (
            <View style={styles.talkSpace} />
          )}
          <PressScale onPress={close} accessibilityRole="button" accessibilityLabel={t.common.close} hitSlop={8} style={styles.x}>
            <Text style={styles.xText}>✕</Text>
          </PressScale>
        </View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bubble: {
    position: 'absolute',
    right: 16,
    width: 230,
    alignItems: 'center',
    gap: 10,
    paddingTop: 16,
    paddingBottom: 16,
    paddingHorizontal: 16,
    borderRadius: 32,
    backgroundColor: colors.surface,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'stretch' },
  x: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  xText: { fontSize: 15, fontWeight: fontWeight.bold, color: colors.ink },
  line: { minHeight: 44, fontSize: 15, lineHeight: 20, textAlign: 'center', color: colors.muted },
  heard: { color: colors.ink },
  why: { fontSize: 11, color: colors.error, textAlign: 'center' },
  talk: { flex: 1, height: 46, paddingHorizontal: 18, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  talkOn: { backgroundColor: colors.background },
  talkText: { fontSize: 16, fontWeight: fontWeight.bold, color: colors.onAccent },
  talkTextOn: { color: colors.ink },
  talkSpace: { flex: 1, height: 46 },
});
