import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming, ZoomIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { PressScale } from '@/components/press-scale';
import { toast } from '@/components/toast';
import { TiltPhoto } from '@/components/tilt-photo';
import { t } from '@/i18n';
import { goBack } from '@/lib/nav';
import { deletePhoto, loadPhoto, markPhotosSeen, setPhotoNote, type FamilyPhoto, type PhotoNote } from '@/lib/photos';
import { playSound } from '@/lib/sounds';
import { colors, fontSize, fontWeight } from '@/theme';

import { Pressable } from '@/components/pressable';
const text = t.photo;
const initial = (name: string) => name.trim().charAt(0).toUpperCase();

// Where the notes float: three over the photo, three under it, hugging the edges (left %, top pt)
const TOP = [
  { l: 4, t: 6 },
  { l: 40, t: 44 },
  { l: 12, t: 82 },
];
const BOTTOM = [
  { l: 28, t: 8 },
  { l: 2, t: 46 },
  { l: 46, t: 84 },
];

/** A note: a small rounded bubble with a face, drifting gently in place */
function Bubble({ note, slot, i }: { note: PhotoNote; slot: { l: number; t: number }; i: number }) {
  const reduce = useReducedMotion();
  const y = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    const d = 2100 + (i % 4) * 450;
    y.set(withRepeat(withSequence(withTiming(-4, { duration: d }), withTiming(3, { duration: d })), -1, true));
  }, [reduce, i, y]);
  const drift = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  return (
    <Animated.View entering={reduce ? undefined : ZoomIn.springify().damping(13).delay(120 + i * 90)} style={[styles.bubbleSlot, { left: `${slot.l}%`, top: slot.t }]}>
      <Animated.View style={[styles.bubble, note.mine && styles.bubbleMine, drift]}>
        <View style={[styles.face, note.senior && styles.faceSenior]}>
          <Text style={styles.faceText}>{initial(note.name)}</Text>
        </View>
        <Text style={[styles.bubbleText, note.mine && styles.bubbleTextMine]} numberOfLines={1}>
          {note.body}
        </Text>
      </Animated.View>
    </Animated.View>
  );
}

/** The newest six notes: the first three over the photo, the next three under it */
function Notes({ notes, place }: { notes: PhotoNote[]; place: 'top' | 'bottom' }) {
  const last = notes.slice(-6);
  const mine = place === 'top' ? last.slice(0, 3) : last.slice(3, 6);
  const slots = place === 'top' ? TOP : BOTTOM;
  return (
    <View style={styles.band}>
      {mine.map((n, k) => (
        <Bubble key={`${n.authorId}-${n.body}`} note={n} slot={slots[k]} i={place === 'top' ? k : k + 3} />
      ))}
    </View>
  );
}

/**
 * Her three answers (prototype ?moments, frame 5): a native reaction bar, big round icons with a word under each.
 * One tap; the one she picked rises and turns white, the others fade. No typing.
 */
function SeniorAnswers({ mine, onPick }: { mine: string | null; onPick: (text: string) => void }) {
  return (
    <View style={styles.answers} accessibilityRole="radiogroup">
      {text.hers.map((h) => {
        const on = mine === h.text;
        return (
          <PressScale
            key={h.text}
            sound={false}
            onPress={() => onPick(h.text)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={h.text}
            containerStyle={styles.answerSlot}
            style={[styles.answer, mine && !on && styles.answerFaded, on && styles.answerOn]}>
            <View style={[styles.answerIcon, on && styles.answerIconOn]}>
              <Text style={styles.answerEmoji}>{h.icon}</Text>
            </View>
            <Text style={styles.answerText} numberOfLines={1} adjustsFontSizeToFit>
              {on ? `${text.sent} ✓` : h.text}
            </Text>
          </PressScale>
        );
      })}
    </View>
  );
}

/**
 * A shared photo (prototype ?moments, frame 3): black, the photo in 3D that leans with your finger, the family's
 * notes floating above and below it, and one short note of your own (tap a quick one or type it; a new one replaces it).
 * On her phone (frame 5): bigger, "From Laura", the others' notes above, and her three big answers instead of typing.
 */
export default function PhotoScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const { width, height } = useWindowDimensions();
  const [photo, setPhoto] = useState<FamilyPhoto | null>(null);
  const [missing, setMissing] = useState(false);
  const [draft, setDraft] = useState('');
  // Deleting (only whoever shared it): asked on the page itself, where the note bar was
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(false);
  const remove = async () => {
    if (!photo || deleting) return;
    setDeleting(true);
    setDeleteError(false);
    const ok = await deletePhoto(photo.id).catch(() => false);
    setDeleting(false);
    if (!ok) return setDeleteError(true);
    playSound('pop');
    toast(text.deleted);
    goBack('/family/photos');
  };

  useEffect(() => {
    loadPhoto(id)
      .then((p) => (p ? setPhoto(p) : setMissing(true)))
      .catch(() => setMissing(true));
    markPhotosSeen().catch(() => {});
  }, [id]);

  const send = async (body: string) => {
    const note = body.trim();
    if (!photo || !note) return;
    if (photo.seniorView) {
      playSound('pop');
      setTimeout(() => playSound('success'), 420);
    } else playSound('send');
    setDraft('');
    // shown at once (yours replaces yours), saved behind
    setPhoto((p) => (p ? { ...p, notes: [...p.notes.filter((n) => !n.mine), { authorId: 'me', name: text.you, senior: false, mine: true, body: note.slice(0, 40), at: new Date().toISOString() }] } : p));
    try {
      await setPhotoNote(photo.id, note);
    } catch {
      loadPhoto(photo.id).then((p) => p && setPhoto(p));
    }
  };

  const senior = photo?.seniorView ?? false;
  const side = Math.round(Math.min(width * (senior ? 0.8 : 0.74), height * (senior ? 0.4 : 0.36), 380));
  const herNote = photo?.notes.find((n) => n.mine)?.body ?? null;

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.top}>
          <Pressable
            onPress={() => goBack(senior ? '/home' : '/family/today')}
            accessibilityRole="button"
            accessibilityLabel={t.common.back}
            hitSlop={10}
            style={senior ? styles.backBig : styles.back}>
            <Text style={senior ? styles.backBigText : styles.backText}>{senior ? `‹ ${t.common.back}` : '‹'}</Text>
          </Pressable>
          {photo && !senior ? (
            <View style={styles.who}>
              <View style={styles.face}>
                <Text style={styles.faceText}>{initial(photo.by)}</Text>
              </View>
              <Text style={styles.whoText} numberOfLines={1}>
                {photo.mine ? text.you : photo.by}
                {photo.caption ? ` · ${photo.caption}` : ''}
              </Text>
            </View>
          ) : null}
          {photo?.mine && !senior ? (
            <PressScale onPress={() => setAsking(true)} accessibilityRole="button" accessibilityLabel={text.delete} hitSlop={10} style={styles.back}>
              <Svg width={18} height={18} viewBox="0 0 24 24">
                <Path d="M9 3h6a1 1 0 0 1 1 1v1h4a1 1 0 1 1 0 2h-1l-1 12.2A3 3 0 0 1 15 22H9a3 3 0 0 1-3-2.8L5 7H4a1 1 0 0 1 0-2h4V4a1 1 0 0 1 1-1Zm-1.9 4 .9 12a1 1 0 0 0 1 .9h6a1 1 0 0 0 1-.9l.9-12H7.1Z" fill="#FFFFFF" />
              </Svg>
            </PressScale>
          ) : (
            <View style={styles.backSpace} />
          )}
        </View>

        {missing ? <Text style={styles.missing}>{text.notFound}</Text> : null}

        {photo && senior ? (
          <>
            <Text style={styles.from}>{text.fromName(photo.by)}</Text>
            {/* the family's notes above (hers shows as picked below), the photo bigger, then her answers */}
            <Notes notes={photo.notes.filter((n) => !n.mine)} place="top" />
            <TiltPhoto uri={photo.url} cacheKey={photo.path} size={side} style={styles.stage} />
            <SeniorAnswers mine={herNote} onPick={send} />
          </>
        ) : null}

        {photo && !senior ? (
          <>
            <Notes notes={photo.notes} place="top" />
            <TiltPhoto uri={photo.url} cacheKey={photo.path} size={side} style={styles.stage} />
            {/* the question to delete is taller than the note bar: the notes under the photo make room */}
            {asking ? null : <Notes notes={photo.notes} place="bottom" />}

            {asking ? (
              <View style={styles.ask}>
                <Text style={styles.askTitle}>{text.deleteAsk}</Text>
                <Text style={styles.askHint}>{text.deleteHint}</Text>
                {deleteError ? <Text style={styles.askError}>{text.deleteFailed}</Text> : null}
                <PressScale onPress={remove} accessibilityRole="button" style={styles.askYes}>
                  <Text style={styles.askYesText}>{deleting ? '…' : text.deleteYes}</Text>
                </PressScale>
                <PressScale onPress={() => setAsking(false)} accessibilityRole="button" style={styles.askNo}>
                  <Text style={styles.askNoText}>{text.deleteNo}</Text>
                </PressScale>
              </View>
            ) : null}

            {/* say something short: one tap, or type it */}
            <View style={[styles.say, asking && styles.hidden]}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
                {text.quick.map((q) => (
                  <PressScale key={q} sound={false} onPress={() => send(q)} accessibilityRole="button" style={styles.chip}>
                    <Text style={styles.chipText}>{q}</Text>
                  </PressScale>
                ))}
              </ScrollView>
              <View style={styles.inputRow}>
                <TextInput
                  value={draft}
                  onChangeText={setDraft}
                  placeholder={text.saySomething}
                  placeholderTextColor="rgba(255,255,255,0.4)"
                  maxLength={40}
                  returnKeyType="send"
                  onSubmitEditing={() => send(draft)}
                  style={styles.input}
                  accessibilityLabel={text.saySomething}
                />
                <PressScale onPress={() => send(draft)} sound={false} accessibilityRole="button" accessibilityLabel={text.send} style={[styles.sendButton, !draft.trim() && styles.off]}>
                  <Svg width={18} height={18} viewBox="0 0 24 24">
                    <Path d="M12 4.5c.4 0 .7.1 1 .4l6 6a1.3 1.3 0 0 1-1.9 1.9l-3.8-3.8V19a1.3 1.3 0 0 1-2.6 0V9l-3.8 3.8a1.3 1.3 0 0 1-1.9-1.9l6-6c.3-.3.6-.4 1-.4Z" fill={colors.ink} />
                  </Svg>
                </PressScale>
              </View>
            </View>
          </>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#000000' },
  flex: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingTop: 6, gap: 10 },
  back: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  backText: { fontSize: 26, lineHeight: 28, marginTop: -2, fontWeight: fontWeight.bold, color: '#FFFFFF' },
  backSpace: { width: 44 },
  who: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  whoText: { flexShrink: 1, fontSize: 15, fontWeight: fontWeight.semibold, color: '#FFFFFF' },
  missing: { marginTop: 40, textAlign: 'center', fontSize: 17, color: 'rgba(255,255,255,0.6)' },
  band: { height: 120, marginHorizontal: 14 },
  stage: { flex: 1, minHeight: 0 },
  bubbleSlot: { position: 'absolute' },
  bubble: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, paddingLeft: 6, paddingRight: 14, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.13)', maxWidth: 240 },
  bubbleMine: { backgroundColor: '#FFFFFF' },
  bubbleText: { flexShrink: 1, fontSize: 14, fontWeight: fontWeight.semibold, color: '#FFFFFF' },
  bubbleTextMine: { color: colors.ink },
  face: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E9E7E2' },
  faceSenior: { backgroundColor: '#FFFFFF' },
  faceText: { fontSize: 12, fontWeight: fontWeight.bold, color: colors.ink },
  say: { paddingBottom: Platform.OS === 'web' ? 28 : 8, gap: 10 },
  chips: { gap: 8, paddingHorizontal: 18 },
  chip: { height: 40, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.12)' },
  chipText: { fontSize: 15, fontWeight: fontWeight.semibold, color: '#FFFFFF' },
  inputRow: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 18, height: 52, paddingLeft: 20, paddingRight: 6, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.12)' },
  input: { flex: 1, fontSize: 16, fontWeight: '500', color: '#FFFFFF' },
  sendButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  off: { opacity: 0.3 },
  hidden: { display: 'none' },
  ask: { marginHorizontal: 18, marginBottom: Platform.OS === 'web' ? 28 : 10, padding: 20, gap: 10, borderRadius: 30, backgroundColor: 'rgba(255,255,255,0.1)' },
  askTitle: { fontSize: 22, fontWeight: fontWeight.bold, letterSpacing: -0.4, color: '#FFFFFF' },
  askHint: { fontSize: 15, lineHeight: 21, color: 'rgba(255,255,255,0.65)' },
  askError: { fontSize: 15, fontWeight: fontWeight.semibold, color: '#ff8a80' },
  askYes: { marginTop: 4, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.error },
  askYesText: { fontSize: 18, fontWeight: fontWeight.bold, color: '#FFFFFF' },
  askNo: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  askNoText: { fontSize: 17, fontWeight: fontWeight.semibold, color: '#FFFFFF' },
  // her side
  backBig: { height: 52, paddingHorizontal: 22, borderRadius: 26, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  backBigText: { fontSize: fontSize.label + 2, fontWeight: fontWeight.semibold, color: '#FFFFFF' },
  from: { marginTop: 14, textAlign: 'center', fontSize: fontSize.subtitle + 4, fontWeight: fontWeight.bold, letterSpacing: -0.4, color: '#FFFFFF' },
  answers: { flexDirection: 'row', justifyContent: 'space-around', marginHorizontal: 18, marginBottom: Platform.OS === 'web' ? 28 : 10, paddingTop: 18, paddingBottom: 14, borderRadius: 34, backgroundColor: 'rgba(255,255,255,0.1)' },
  answerSlot: { flex: 1 },
  answer: { alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  answerFaded: { opacity: 0.3 },
  answerOn: { transform: [{ translateY: -6 }, { scale: 1.08 }] },
  answerIcon: { width: 78, height: 78, borderRadius: 39, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  answerIconOn: { backgroundColor: '#FFFFFF' },
  answerEmoji: { fontSize: 38 },
  answerText: { fontSize: 18, fontWeight: fontWeight.semibold, color: '#FFFFFF' },
});
