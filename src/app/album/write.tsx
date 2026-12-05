import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { Easing, LinearTransition, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BigButton } from '@/components/big-button';
import { BubbleSheet } from '@/components/bubble-sheet';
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

type Mode = 'idle' | 'listening' | 'writing' | 'typing';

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
  const [mode, setMode] = useState<Mode>('idle');
  const [passing, setPassing] = useState(false);
  // the page typing itself (Hilo's), and where the bot is: the end of the words
  const [typed, setTyped] = useState('');
  const [pen, setPen] = useState({ x: 0, y: 0 });
  const [noteW, setNoteW] = useState(0);
  const typer = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  // A real failure (no mic, no network…): stop listening and write what was heard so far.
  // "no-speech" is only a quiet moment: the restart on 'end' keeps listening.
  useSpeechRecognitionEvent('error', (e) => {
    if (e.error === 'no-speech' || e.error === 'aborted') return;
    listening.current = false;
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
    setByHilo(written.byHilo || byHilo);
    // the page types itself, word by word, after what they had already written; the bot follows the words
    const base = body.trim();
    const list = written.page.split(/(\s+)/);
    setMode('typing');
    let n = 0;
    const step = () => {
      n += 2;
      const shown = list.slice(0, n).join('');
      setTyped([base, shown].filter(Boolean).join('\n\n'));
      if (n < list.length) typer.current = setTimeout(step, 55);
      else {
        setBody([base, written.page].filter(Boolean).join('\n\n'));
        setTyped('');
        setMode('idle');
      }
    };
    step();
  });
  useEffect(() => () => { if (typer.current) clearTimeout(typer.current) }, []);

  // Guardar: a new page asks who writes next (the sheet); their own page, edited, just saves
  const save = () => {
    if (!body.trim() || saving) return;
    if (editing) return commit(null);
    setPassing(true);
  };
  const commit = async (next: string | null) => {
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
    setPassing(false);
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
            <Animated.View style={[breathing, mode !== 'idle' && styles.right]}>
              <PressScale
                onPress={mode === 'listening' ? stop : mode === 'idle' ? listen : undefined}
                accessibilityRole="button"
                accessibilityLabel={mode === 'listening' ? text.listening : mode === 'idle' ? text.hiloWrite : text.hiloWriting}
                style={mode === 'idle' ? styles.hilo : styles.hiloBot}>
                {/* the bot is the button: listening, then thinking while Hilo writes; words only when it's waiting */}
                <LiveBot
                  size={mode === 'idle' ? 32 : 44}
                  mood={mode === 'listening' ? 'listening' : mode === 'idle' ? 'idle' : 'thinking'}
                  color={mode === 'idle' ? colors.onAccent : colors.ink}
                  eyeColor={mode === 'idle' ? colors.ink : colors.onAccent}
                />
                {mode === 'idle' ? <Text style={styles.hiloText}>{text.hiloWrite}</Text> : null}
              </PressScale>
            </Animated.View>
          )}

          {/* The note: flat paper with ruled lines, square */}
          <Animated.View style={[styles.note, landing]} onLayout={(e) => setNoteW(e.nativeEvent.layout.width)}>
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              {Array.from({ length: 14 }, (_, i) => (
                <View key={i} style={[styles.rule, { top: 22 + LINE * (i + 1) }]} />
              ))}
            </View>
            {mode === 'listening' ? (
              <Text style={[styles.input, styles.heard]}>{[body.trim(), heard].filter(Boolean).join('\n\n') || '…'}</Text>
            ) : mode === 'typing' ? (
              <View style={styles.flex}>
                <Text
                  style={styles.input}
                  onTextLayout={(e) => {
                    const last = e.nativeEvent.lines[e.nativeEvent.lines.length - 1];
                    if (last) setPen({ x: last.x + last.width + 6, y: last.y });
                  }}>
                  {typed}
                </Text>
                {/* the bot walks along the words as they appear */}
                <Animated.View layout={LinearTransition.springify().damping(18)} style={[styles.pen, { left: Math.min(pen.x, noteW - 60), top: pen.y }]} pointerEvents="none">
                  <LiveBot size={26} mood="speaking" look="left" />
                </Animated.View>
              </View>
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

          {error ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>

        {readOnly ? null : (
          <View style={styles.footer}>
            {/* While listening, the one thing to do is say you're done: then Hilo writes it on the page */}
            {mode === 'listening' ? (
              <BigButton scale="family" label={text.doneTalking} onPress={stop} />
            ) : (
              <BigButton scale="family" label={saving ? t.common.saving : text.save} onPress={body.trim() && !busy && !saving ? save : undefined} />
            )}
          </View>
        )}
      </KeyboardLift>

      {/* After Guardar: who writes next. Alone in the family: invite someone, or save without passing it */}
      <BubbleSheet open={passing} onClose={() => setPassing(false)} title={text.next} hint={others.length ? text.nextHint : text.alone} busy={saving}>
        {others.length ? (
          <View style={styles.people}>
            {others.map((w) => (
              <PressScale key={w.id} onPress={() => commit(w.id)} accessibilityRole="button" style={styles.person}>
                <Text style={styles.personText} numberOfLines={1}>
                  @{w.name}
                </Text>
              </PressScale>
            ))}
            <PressScale onPress={() => commit(null)} accessibilityRole="button" style={[styles.person, styles.personSoft]}>
              <Text style={[styles.personText, styles.personTextSoft]}>{text.nobody}</Text>
            </PressScale>
          </View>
        ) : (
          <>
            <BigButton scale="family" label={text.invite} onPress={() => { setPassing(false); router.push('/invite'); }} />
            <BigButton scale="family" variant="outline" label={saving ? t.common.saving : text.saveAlone} onPress={() => commit(null)} />
          </>
        )}
      </BubbleSheet>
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
  // listening or writing: just the bot, on the right, no pill
  hiloBot: { padding: 4 },
  right: { alignSelf: 'flex-end' },
  hiloText: { fontSize: 17, fontWeight: fontWeight.bold, color: colors.onAccent },
  note: { aspectRatio: 1, borderRadius: 28, backgroundColor: colors.paper, padding: 22, paddingTop: 22, overflow: 'hidden' },
  rule: { position: 'absolute', left: 22, right: 22, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(0,0,0,0.12)' },
  input: { flex: 1, fontSize: 20, lineHeight: LINE, color: colors.ink, textAlignVertical: 'top', paddingTop: 6 },
  heard: { color: 'rgba(0,0,0,0.5)' },
  flex: { flex: 1 },
  pen: { position: 'absolute' },
  people: { gap: 10 },
  person: { height: 60, borderRadius: 30, justifyContent: 'center', paddingHorizontal: 22, backgroundColor: colors.ink },
  personSoft: { backgroundColor: colors.background },
  personText: { fontSize: 19, fontWeight: fontWeight.bold, color: colors.onAccent },
  personTextSoft: { color: colors.ink },
  error: { fontSize: 15, fontWeight: '600', color: colors.error },
  footer: { paddingHorizontal: 20, paddingBottom: 16, paddingTop: 8 },
});
