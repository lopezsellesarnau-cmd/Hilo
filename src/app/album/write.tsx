import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { Easing, FadeIn, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path, Rect } from 'react-native-svg';

import { BigButton } from '@/components/big-button';
import { KeyboardLift } from '@/components/keyboard-lift';
import { LiveBot } from '@/components/live-bot';
import { PressScale } from '@/components/press-scale';
import { toast } from '@/components/toast';
import { lang, t } from '@/i18n';
import { editPage, hiloWrites, loadAlbumBook, writePage, type AlbumPage, type Writer } from '@/lib/album-book';
import { loadMe } from '@/lib/me';
import { goBack } from '@/lib/nav';
import { colors, fontWeight } from '@/theme';

import { Pressable } from '@/components/pressable';
const text = t.albumBook;
/** what iOS listens for, in the app's language */
const LISTEN = { es: 'es-ES', en: 'en-GB', nl: 'nl-NL' }[lang];
/** the ruled lines of the note, and the text sitting on them */
const LINE = 34;

type Mode = 'idle' | 'listening' | 'writing';

/** The paper note lands softly, like the onboarding bubble (no 3D: it's a sheet to write on) */
function useLanding() {
  const reduce = useReducedMotion();
  const sx = useSharedValue(reduce ? 1 : 0.6);
  const sy = useSharedValue(reduce ? 1 : 0.5);
  const o = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    if (reduce) return;
    const ease = Easing.out(Easing.quad);
    sx.value = withSequence(withTiming(1.03, { duration: 330, easing: ease }), withTiming(0.985, { duration: 190 }), withTiming(1, { duration: 230 }));
    sy.value = withSequence(withTiming(0.95, { duration: 330, easing: ease }), withTiming(1.02, { duration: 190 }), withTiming(1, { duration: 230 }));
    o.value = withTiming(1, { duration: 250 });
  }, [reduce, sx, sy, o]);
  return useAnimatedStyle(() => ({ opacity: o.value, transform: [{ scaleX: sx.value }, { scaleY: sy.value }] }));
}

/** While Hilo listens: the button breathes */
function useBreathing(on: boolean) {
  const s = useSharedValue(1);
  useEffect(() => {
    s.value = on ? withRepeat(withSequence(withTiming(1.04, { duration: 600 }), withTiming(1, { duration: 600 })), -1) : withTiming(1, { duration: 200 });
  }, [on, s]);
  return useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
}

/**
 * A page of an album's book (plan step 4). New: a flat paper note to write on, with "Deja que Hilo lo escriba"
 * at the top (they talk, the phone listens, Hilo writes it as a page in their words; they read and change it),
 * then who writes next ("@Carla", or nobody for now) and Guardar. Their own page opens to edit; someone else's,
 * to read.
 */
export default function WritePage() {
  const { id = '', page: pageId } = useLocalSearchParams<{ id: string; page?: string }>();
  const landing = useLanding();
  const [body, setBody] = useState('');
  const [byHilo, setByHilo] = useState(false);
  const [existing, setExisting] = useState<AlbumPage | null>(null);
  const [writers, setWriters] = useState<Writer[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('idle');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const breathing = useBreathing(mode === 'listening');

  // the album's people (and the page, if it's one already written)
  useEffect(() => {
    loadMe()
      .then((me) => (me ? loadAlbumBook(id, me.familyId) : null))
      .then((b) => {
        if (!b) return;
        setWriters(b.writers);
        const p = pageId ? b.pages.find((x) => x.id === pageId) ?? null : null;
        setExisting(p);
        if (p) setBody(p.body);
      })
      .catch(() => setError(t.common.loadFailed));
  }, [id, pageId]);

  const readOnly = Boolean(existing && !existing.mine);
  const editing = Boolean(existing?.mine);

  // ── "Deja que Hilo lo escriba": listen, then Hilo writes it ──
  const said = useRef('');
  const earlier = useRef('');
  const listening = useRef(false);
  const [heard, setHeard] = useState('');

  const listen = async () => {
    setError(null);
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) return setError(text.micDenied);
    said.current = '';
    earlier.current = '';
    setHeard('');
    listening.current = true;
    setMode('listening');
    ExpoSpeechRecognitionModule.start({
      lang: LISTEN,
      interimResults: true,
      continuous: true,
      addsPunctuation: true,
      // what they say stays on the phone when it can
      requiresOnDeviceRecognition: ExpoSpeechRecognitionModule.supportsOnDeviceRecognition(),
      iosTaskHint: 'dictation',
    });
  };
  const stop = () => {
    if (!listening.current) return;
    listening.current = false;
    ExpoSpeechRecognitionModule.stop();
  };
  useSpeechRecognitionEvent('result', (e) => {
    const part = (e.results[0]?.transcript ?? '').trim();
    if (!part && said.current) return;
    if (e.isFinal && earlier.current.endsWith(part)) return;
    const all = [earlier.current, part].filter(Boolean).join(' ');
    said.current = all;
    setHeard(all);
    // iOS closes a piece on a short pause and starts the next from empty: keep the closed piece
    if (e.isFinal) earlier.current = all;
  });
  useSpeechRecognitionEvent('end', async () => {
    // iOS ended a piece by itself while they're still talking: listen on
    if (listening.current) {
      earlier.current = said.current;
      ExpoSpeechRecognitionModule.start({ lang: LISTEN, interimResults: true, continuous: true, addsPunctuation: true, iosTaskHint: 'dictation' });
      return;
    }
    const words = said.current.trim();
    if (!words) return setMode('idle');
    setMode('writing');
    const written = await hiloWrites(id, words);
    // after what they had already written, if anything
    setBody((b) => [b.trim(), written.page].filter(Boolean).join('\n\n'));
    setByHilo(written.byHilo || byHilo);
    setMode('idle');
  });

  const save = async () => {
    if (!body.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      if (editing && existing) await editPage(existing.id, body.trim());
      else await writePage(id, body.trim(), byHilo, next);
    } catch {
      setSaving(false);
      return setError(t.common.saveFailed);
    }
    const who = writers.find((w) => w.id === next);
    toast(who && !editing ? text.savedNext(who.name) : text.saved);
    goBack({ pathname: '/album/[id]', params: { id, show: 'book' } });
  };

  const others = writers.filter((w) => !w.me);
  const busy = mode !== 'idle';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <KeyboardLift>
        <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => goBack({ pathname: '/album/[id]', params: { id, show: 'book' } })} accessibilityRole="button" hitSlop={12} style={styles.back}>
            <Text style={styles.backText}>‹ {text.book}</Text>
          </Pressable>
          <Text style={styles.label}>{(readOnly && existing ? existing.author : text.writeTitle).toUpperCase()}</Text>

          {/* Hilo writes it from what they say */}
          {readOnly ? null : (
            <Animated.View style={breathing}>
              <PressScale
                onPress={mode === 'listening' ? stop : mode === 'idle' ? listen : undefined}
                accessibilityRole="button"
                style={[styles.hilo, mode === 'listening' && styles.hiloOn]}>
                {mode === 'writing' ? (
                  <LiveBot size={30} mood="thinking" color={colors.onAccent} eyeColor={colors.ink} />
                ) : (
                  <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={mode === 'listening' ? colors.ink : colors.onAccent} strokeWidth={2.2} strokeLinecap="round">
                    <Rect x={9} y={3} width={6} height={11} rx={3} />
                    <Path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                  </Svg>
                )}
                <Text style={[styles.hiloText, mode === 'listening' && styles.hiloTextOn]}>
                  {mode === 'listening' ? text.listening : mode === 'writing' ? text.hiloWriting : text.hiloWrite}
                </Text>
              </PressScale>
            </Animated.View>
          )}

          {/* The note: flat paper with ruled lines, square */}
          <Animated.View style={[styles.note, landing]}>
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              {Array.from({ length: 14 }, (_, i) => (
                <View key={i} style={[styles.rule, { top: 22 + LINE * (i + 1) }]} />
              ))}
            </View>
            {mode === 'listening' ? (
              <Text style={[styles.input, styles.heard]}>{[body.trim(), heard].filter(Boolean).join('\n\n') || '…'}</Text>
            ) : (
              <TextInput
                value={body}
                onChangeText={(v) => {
                  setBody(v);
                  setError(null);
                }}
                editable={!readOnly && !busy}
                multiline
                placeholder={readOnly ? undefined : text.placeholder}
                placeholderTextColor="rgba(0,0,0,0.35)"
                maxLength={6000}
                scrollEnabled={false}
                style={styles.input}
              />
            )}
          </Animated.View>

          {/* Who writes next: the pen passes to them */}
          {readOnly || editing || !others.length ? null : (
            <Animated.View entering={FadeIn.delay(300)} style={styles.nextWrap}>
              <Text style={styles.nextTitle}>{text.next}</Text>
              <View style={styles.chips}>
                {others.map((w) => (
                  <PressScale key={w.id} onPress={() => setNext(next === w.id ? null : w.id)} accessibilityRole="radio" accessibilityState={{ selected: next === w.id }} style={[styles.chip, next === w.id && styles.chipOn]}>
                    <Text style={[styles.chipText, next === w.id && styles.chipTextOn]}>@{w.name}</Text>
                  </PressScale>
                ))}
                <PressScale onPress={() => setNext(null)} accessibilityRole="radio" accessibilityState={{ selected: next === null }} style={[styles.chip, next === null && styles.chipOn]}>
                  <Text style={[styles.chipText, next === null && styles.chipTextOn]}>{text.nobody}</Text>
                </PressScale>
              </View>
            </Animated.View>
          )}

          {error ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>

        {readOnly ? null : (
          <View style={styles.footer}>
            <BigButton scale="family" label={saving ? t.common.saving : text.save} onPress={body.trim() && !busy && !saving ? save : undefined} />
          </View>
        )}
      </KeyboardLift>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  screen: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 16 },
  back: { alignSelf: 'flex-start', paddingVertical: 6 },
  backText: { fontSize: 17, fontWeight: fontWeight.semibold, color: colors.muted },
  label: { fontSize: 13, fontWeight: fontWeight.bold, letterSpacing: 1, color: colors.muted },
  hilo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 56, paddingHorizontal: 20, borderRadius: 28, backgroundColor: colors.ink },
  hiloOn: { backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.ink },
  hiloText: { fontSize: 17, fontWeight: fontWeight.bold, color: colors.onAccent },
  hiloTextOn: { color: colors.ink },
  note: { aspectRatio: 1, borderRadius: 28, backgroundColor: colors.paper, padding: 22, paddingTop: 22, overflow: 'hidden' },
  rule: { position: 'absolute', left: 22, right: 22, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(0,0,0,0.12)' },
  input: { flex: 1, fontSize: 20, lineHeight: LINE, color: colors.ink, textAlignVertical: 'top', paddingTop: 6 },
  heard: { color: 'rgba(0,0,0,0.5)' },
  nextWrap: { gap: 10 },
  nextTitle: { fontSize: 19, fontWeight: fontWeight.heavy, color: colors.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { height: 44, paddingHorizontal: 16, borderRadius: 22, justifyContent: 'center', backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.ink },
  chipText: { fontSize: 16, fontWeight: fontWeight.bold, color: colors.ink },
  chipTextOn: { color: colors.onAccent },
  error: { fontSize: 15, fontWeight: '600', color: colors.error },
  footer: { paddingHorizontal: 20, paddingBottom: 16, paddingTop: 8 },
});
