import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { KeyboardLift } from '@/components/keyboard-lift';
import { BigButton } from '@/components/big-button';
import { PressScale } from '@/components/press-scale';
import { TextField } from '@/components/text-field';
import { t } from '@/i18n';
import { goBack } from '@/lib/nav';
import { BOOK_SIZE } from '@/lib/album-book';
import { joinNames, loadShareContext, sharePhoto, type ShareContext } from '@/lib/photos';
import { playSound } from '@/lib/sounds';
import { colors, family, fontWeight, spacing } from '@/theme';

import { Pressable } from '@/components/pressable';
const text = t.sharePhoto;

/**
 * Share a photo with the whole family (prototype ?moments, frame 2): pick it, a short caption, who it goes to,
 * how many more make a chapter, Share. One screen, nothing scrolls.
 */
export default function SharePhotoScreen() {
  const { width, height } = useWindowDimensions();
  const [context, setContext] = useState<ShareContext | null>(null);
  const [photo, setPhoto] = useState<{ uri: string; mime: string } | null>(null);
  const [caption, setCaption] = useState('');
  const [state, setState] = useState<'idle' | 'sharing' | 'shared'>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadShareContext()
      .then((c) => {
        if (!c) return setError(t.common.loadFailed);
        setContext(c);
        // no book in progress: it starts on Fotos, with its name
        if (!c.bookId) setError(t.albumBook.newBookHint);
      })
      .catch(() => setError(t.common.loadFailed));
  }, []);

  const pick = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
    if (res.canceled || !res.assets.length) return;
    playSound('pop');
    setError(null);
    setPhoto({ uri: res.assets[0].uri, mime: res.assets[0].mimeType ?? 'image/jpeg' });
  };

  const share = async () => {
    if (!context?.bookId || !photo || state !== 'idle') return;
    setState('sharing');
    setError(null);
    playSound('send');
    const id = await sharePhoto(context.familyId, context.bookId, photo.uri, photo.mime, caption);
    if (!id || id === 'tooMany') {
      setState('idle');
      setError(id === 'tooMany' ? text.tooMany : t.common.saveFailed);
      return;
    }
    setState('shared');
    playSound('success');
    // straight to the photo, where the family's notes will float in
    setTimeout(() => router.replace({ pathname: '/photo/[id]', params: { id } }), 700);
  };

  // The photo takes what's left of the screen, up to 260 pt
  const side = Math.round(Math.min(width - spacing.screenX * 2 - 60, height * 0.3, 260));
  // the dot for this photo fills too once it's shared
  const filled = context ? BOOK_SIZE - context.left + (state === 'shared' ? 1 : 0) : 0;

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardLift style={styles.flex}>
        <View style={styles.page}>
          <Pressable onPress={() => goBack('/family/today')} accessibilityRole="button" accessibilityLabel={t.common.back} hitSlop={10} style={styles.back}>
            <Text style={styles.backText}>‹</Text>
          </Pressable>
          <Text style={styles.title} accessibilityRole="header">
            {text.title}
          </Text>

          {/* The photo, tilted like a print on a table; tap it to choose another */}
          <View style={styles.photoArea}>
            {photo ? (
              <Animated.View key={photo.uri} entering={ZoomIn.springify().damping(13)}>
                <PressScale onPress={pick} sound={false} accessibilityRole="button" accessibilityLabel={text.change} style={[styles.print, { width: side, height: side }]}>
                  <Image source={{ uri: photo.uri }} style={styles.image} contentFit="cover" />
                </PressScale>
                <View style={styles.change} pointerEvents="none">
                  <Text style={styles.changeText}>{text.change}</Text>
                </View>
              </Animated.View>
            ) : (
              <PressScale onPress={pick} accessibilityRole="button" style={[styles.empty, { width: side, height: side }]}>
                <Text style={styles.plus}>+</Text>
                <Text style={styles.emptyTitle}>{text.choose}</Text>
                <Text style={styles.emptyHint}>{text.chooseHint}</Text>
              </PressScale>
            )}
          </View>

          <View style={styles.bottom}>
            <TextField label={text.captionLabel} value={caption} onChangeText={setCaption} placeholder={text.captionPlaceholder} maxLength={60} returnKeyType="done" />
            {context?.others.length ? <Text style={styles.note}>{text.goesTo(joinNames(context.others, text.and))}</Text> : null}

            {/* the book it goes into, and how full it is (30) */}
            {context?.bookId ? (
              <View style={styles.dotsRow} accessible accessibilityLabel={t.albumBook.inBook(context.bookTitle, filled, BOOK_SIZE)}>
                <View style={styles.bar}>
                  <View style={[styles.barOn, { width: `${Math.min(100, (filled / BOOK_SIZE) * 100)}%` }]} />
                </View>
                <Text style={styles.dotsText}>{t.albumBook.inBook(context.bookTitle, filled, BOOK_SIZE)}</Text>
              </View>
            ) : null}

            {error ? <Text style={styles.error}>{error}</Text> : null}
            <BigButton
              scale="family"
              label={state === 'shared' ? text.shared : state === 'sharing' ? text.sharing : text.share}
              onPress={photo && context && state === 'idle' ? share : undefined}
            />
          </View>
        </View>
      </KeyboardLift>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  bar: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.accentSoft },
  barOn: { height: 8, borderRadius: 4, backgroundColor: colors.ink },
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  page: {
    flex: 1,
    width: '100%',
    maxWidth: spacing.contentMax,
    alignSelf: 'center',
    paddingHorizontal: spacing.screenX,
    paddingTop: 8,
    paddingBottom: Platform.OS === 'web' ? 32 : 12,
  },
  back: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  backText: { fontSize: 26, lineHeight: 28, marginTop: -2, fontWeight: fontWeight.bold, color: colors.ink },
  title: { marginTop: 14, fontSize: 40, lineHeight: 40, fontWeight: fontWeight.bold, letterSpacing: -1.6, color: colors.ink },
  photoArea: { flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center', paddingVertical: 12 },
  print: {
    borderRadius: 22,
    overflow: 'hidden',
    transform: [{ rotate: '-3deg' }],
    backgroundColor: colors.surface,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 14 },
  },
  image: { width: '100%', height: '100%' },
  change: {
    position: 'absolute',
    bottom: -12,
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.background,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 4 },
  },
  changeText: { fontSize: 13, fontWeight: fontWeight.bold, color: colors.ink },
  empty: { borderRadius: 28, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 20, backgroundColor: colors.surface },
  plus: { fontSize: 44, lineHeight: 46, fontWeight: fontWeight.bold, color: colors.ink },
  emptyTitle: { fontSize: 19, fontWeight: fontWeight.bold, color: colors.ink },
  emptyHint: { fontSize: 14, lineHeight: 19, color: colors.muted, textAlign: 'center' },
  bottom: { gap: 12 },
  note: { fontSize: family.fontSize.note, color: colors.muted, paddingHorizontal: 4 },
  dotsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  dots: { flexDirection: 'row', gap: 4 },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2.5, borderColor: 'rgba(17,17,17,0.15)' },
  dotOn: { borderColor: colors.ink, backgroundColor: colors.ink },
  dotsText: { flexShrink: 1, fontSize: 14, fontWeight: fontWeight.bold, color: colors.ink, textAlign: 'right' },
  error: { fontSize: family.fontSize.note, lineHeight: 21, color: colors.error, fontWeight: '600' },
});
