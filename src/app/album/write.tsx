import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BigButton } from '@/components/big-button';
import { BubbleSheet } from '@/components/bubble-sheet';
import { KeyboardLift } from '@/components/keyboard-lift';
import { PressScale } from '@/components/press-scale';
import { toast } from '@/components/toast';
import { t } from '@/i18n';
import { cachedAlbumBook, deletePage, editPage, loadAlbumBook, writePage, type AlbumPage, type Writer } from '@/lib/album-book';
import { loadMe } from '@/lib/me';
import { goBack } from '@/lib/nav';
import { colors, fontWeight } from '@/theme';

import { Pressable } from '@/components/pressable';
const text = t.albumBook;
/** the ruled lines of the note, and the text sitting on them */
const LINE = 34;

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

/**
 * A page of an album's book (plan step 4). New: a flat paper note to write on ("Deja que Hilo lo escriba" was
 * removed in 1.3: dictation missed words and didn't save), then who writes next ("@Carla", or nobody for now) and Guardar. Their own page opens to edit; someone else's,
 * to read.
 */
export default function WritePage() {
  const { id = '', page: pageId } = useLocalSearchParams<{ id: string; page?: string }>();
  const landing = useLanding();
  // the book the album screen just loaded, so the page shows at once
  const [cached] = useState(() => cachedAlbumBook(id));
  const cachedPage = pageId ? cached?.pages.find((x) => x.id === pageId) ?? null : null;
  const [body, setBody] = useState(cachedPage?.body ?? '');
  const [existing, setExisting] = useState<AlbumPage | null>(cachedPage);
  const [writers, setWriters] = useState<Writer[]>(cached?.writers ?? []);
  // once they type, the fresh load no longer replaces the text
  const typed = useRef(false);
  const [passing, setPassing] = useState(false);
  const [saving, setSaving] = useState(false);
  // Borrar página (only their own): asked in the bubble first
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // the album's people (and the page, if it's one already written)
  useEffect(() => {
    loadMe()
      .then((me) => (me ? loadAlbumBook(id, me.familyId) : null))
      .then((b) => {
        if (!b) return;
        setWriters(b.writers);
        const p = pageId ? b.pages.find((x) => x.id === pageId) ?? null : null;
        setExisting(p);
        if (p && !typed.current) setBody(p.body);
      })
      .catch(() => setError(t.common.loadFailed));
  }, [id, pageId]);

  const readOnly = Boolean(existing && !existing.mine);
  const editing = Boolean(existing?.mine);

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
      else await writePage(id, body.trim(), false, next);
    } catch {
      setSaving(false);
      return setError(t.common.saveFailed);
    }
    const who = writers.find((w) => w.id === next);
    setPassing(false);
    toast(who && !editing ? text.savedNext(who.name) : text.saved);
    goBack({ pathname: '/album/[id]', params: { id, show: 'book' } });
  };

  const remove = async () => {
    if (!existing || deleting) return;
    setDeleting(true);
    try {
      await deletePage(existing.id);
    } catch {
      setDeleting(false);
      setAsking(false);
      return setError(text.deleteFailed);
    }
    setAsking(false);
    toast(text.deleted);
    goBack({ pathname: '/album/[id]', params: { id, show: 'book' } });
  };

  const others = writers.filter((w) => !w.me);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <KeyboardLift>
        <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => goBack({ pathname: '/album/[id]', params: { id, show: 'book' } })} accessibilityRole="button" hitSlop={12} style={styles.back}>
            <Text style={styles.backText}>‹ {text.book}</Text>
          </Pressable>
          <Text style={styles.label}>{(readOnly && existing ? existing.author : text.writeTitle).toUpperCase()}</Text>

          {/* The note: flat paper with ruled lines, square */}
          <Animated.View style={[styles.note, landing]}>
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              {Array.from({ length: 14 }, (_, i) => (
                <View key={i} style={[styles.rule, { top: 22 + LINE * (i + 1) }]} />
              ))}
            </View>
            <TextInput
              value={body}
              onChangeText={(v) => {
                typed.current = true;
                setBody(v);
                setError(null);
              }}
              editable={!readOnly}
              multiline
              placeholder={readOnly ? undefined : text.placeholder}
              placeholderTextColor="rgba(0,0,0,0.35)"
              maxLength={6000}
              scrollEnabled={false}
              style={styles.input}
            />
          </Animated.View>

          {error ? <Text style={styles.error}>{error}</Text> : null}

          {editing ? (
            <Pressable onPress={() => setAsking(true)} accessibilityRole="button" hitSlop={12} style={styles.delete}>
              <Text style={styles.deleteText}>{text.deletePage}</Text>
            </Pressable>
          ) : null}
        </ScrollView>

        {readOnly ? null : (
          <View style={styles.footer}>
            <BigButton scale="family" label={saving ? t.common.saving : text.save} onPress={body.trim() && !saving ? save : undefined} />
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
      {/* Borrar página: are you sure? */}
      <BubbleSheet open={asking} onClose={() => setAsking(false)} title={text.deleteAsk} hint={text.deleteHint} busy={deleting}>
        <BigButton scale="family" label={deleting ? '…' : text.deleteYes} onPress={deleting ? undefined : remove} />
        <BigButton scale="family" variant="outline" label={text.deleteNo} onPress={() => setAsking(false)} />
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
  note: { aspectRatio: 1, borderRadius: 28, backgroundColor: colors.paper, padding: 22, paddingTop: 22, overflow: 'hidden' },
  rule: { position: 'absolute', left: 22, right: 22, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(0,0,0,0.12)' },
  input: { flex: 1, fontSize: 20, lineHeight: LINE, color: colors.ink, textAlignVertical: 'top', paddingTop: 6 },
  people: { gap: 10 },
  person: { height: 60, borderRadius: 30, justifyContent: 'center', paddingHorizontal: 22, backgroundColor: colors.ink },
  personSoft: { backgroundColor: colors.background },
  personText: { fontSize: 19, fontWeight: fontWeight.bold, color: colors.onAccent },
  personTextSoft: { color: colors.ink },
  delete: { alignSelf: 'center', paddingVertical: 8 },
  deleteText: { fontSize: 17, fontWeight: fontWeight.semibold, color: colors.error },
  error: { fontSize: 15, fontWeight: '600', color: colors.error },
  footer: { paddingHorizontal: 20, paddingBottom: 16, paddingTop: 8 },
});
