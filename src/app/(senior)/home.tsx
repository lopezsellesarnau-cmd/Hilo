import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOut } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LiveBot, useFinger } from '@/components/live-bot';
import { MicIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { TiltPhoto } from '@/components/tilt-photo';
import { WideSplit } from '@/components/wide-split';
import { t } from '@/i18n';
import { useWide, wideBotSize } from '@/lib/layout';
import { askForReminders, scheduleReminders } from '@/lib/reminders';
import { loadBook } from '@/lib/book';
import { registerSeniorCalls, ringForTest } from '@/lib/call';
import { loadLatestPhoto, type LatestPhoto } from '@/lib/photos';
import { registerSeniorPush } from '@/lib/push';
import { loadSeniorDay, saveFeeling, type Feeling } from '@/lib/senior-day';
import { colors, fontSize, fontWeight, lineHeight, seniorScreen } from '@/theme';

/** When the app opens: greeting, bot and buttons appear one after another, gently.
 * Skipped automatically when "Reduce Motion" is on. */
const enter = (order: number) => FadeInDown.duration(500).delay(order === 0 ? 0 : 250 + order * 90);

export default function HomeScreen() {
  const { width, height } = useWindowDimensions();
  // The bot looks at her finger wherever she touches the screen
  const { finger, handlers } = useFinger();
  // iPad on its side: bot on the left, greeting and buttons on the right (Figma IPAD MINI / DUO 2)
  const wide = useWide();
  // Never a fixed 265: on short screens a fixed bot overlaps the greeting (prototype bug)
  const botSize = wide ? wideBotSize(width, height) : Math.min(250, width * 0.64, height * 0.3);

  // Name and today's pills, refreshed every time the senior comes back to the home
  const [name, setName] = useState<string | null>(null);
  const [pills, setPills] = useState<{ taken: number; total: number } | null>(null);
  // Her answer to "How are you?" today: she says it, Hilo never guesses it from the talk
  const [feeling, setFeeling] = useState<Feeling | null>(null);
  // No connection (or this phone is no longer hers): said under the greeting, like on Pills
  const [error, setError] = useState<string | null>(null);
  // A photo from the family she hasn't seen: its card takes the bot's place until she looks
  const [photo, setPhoto] = useState<LatestPhoto | null>(null);
  // So the family can make Hilo ring on this phone, and she hears when they share a photo
  useEffect(() => {
    registerSeniorCalls();
    registerSeniorPush();
  }, []);
  useFocusEffect(
    useCallback(() => {
      // Ready before she taps Mi libro
      loadBook();
      loadLatestPhoto()
        .then((p) => setPhoto(p?.fresh ? p : null))
        .catch(() => {});
      loadSeniorDay().then((day) => {
        if (!day.me) return setError(day.error);
        setError(null);
        setName(day.me.display_name);
        setFeeling(day.feeling);
        setPills({
          taken: day.doses.filter((d) => d.takenAt).length,
          total: day.doses.length,
        });
        // Picks up any change the family made to the talk time or the pills.
        // Asks first on phones paired before reminders existed (iOS only ever asks once).
        askForReminders().then((ok) => {
          if (ok) scheduleReminders(day.me.talk_time, day.meds);
        });
      });
    }, []),
  );

  const header = (
    <Animated.View entering={enter(0)} accessibilityRole="header" style={styles.header}>
      <Text style={styles.title}>{t.home.hello(name)}</Text>
      <Text style={styles.subtitle}>{t.home.howAreYou}</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {/* Once a day: after she answers the buttons go away, and they come back tomorrow */}
      {name && !feeling ? (
        <Animated.View
          exiting={FadeOut.duration(400)}
          style={styles.feelings}
          accessibilityRole="radiogroup"
          accessibilityLabel={t.home.howAreYou}>
          {t.home.feelings.map((label, i) => (
            <PressScale
              key={label}
              onPress={() => feel((i + 1) as Feeling)}
              accessibilityRole="button"
              containerStyle={styles.feelingSlot}
              style={styles.feeling}>
              <Text style={styles.feelingText} numberOfLines={1}>
                {label}
              </Text>
            </PressScale>
          ))}
        </Animated.View>
      ) : null}
    </Animated.View>
  );

  // The buttons go at once; they come back if it couldn't be saved
  const feel = (value: Feeling) => {
    const before = feeling;
    setFeeling(value);
    saveFeeling(value).then((ok) => {
      if (!ok) setFeeling(before);
    });
  };

  const talk = () => router.push('/talk');

  // The bot itself opens the talk too: it's the biggest thing on the screen
  const stage = (
    <Animated.View entering={FadeIn.duration(700).delay(150)} style={styles.stage}>
      <PressScale
        onPress={talk}
        accessibilityRole="button"
        accessibilityLabel={t.home.tapToTalk}
        accessibilityHint={t.home.talkHint}>
        <LiveBot size={botSize} finger={finger} />
      </PressScale>
    </Animated.View>
  );

  // The family's new photo, big and simple: the print swaying, who sent it, one big button
  const photoSide = Math.round(Math.min(botSize, 200));
  const photoCard = photo ? (
    <Animated.View entering={FadeIn.duration(700).delay(150)} style={styles.photoCard}>
      <View style={styles.photoPrint} pointerEvents="none">
        <TiltPhoto uri={photo.url} cacheKey={photo.path} size={photoSide} radius={20} max={12} touch={false} shadow={0.2} />
      </View>
      <Text style={styles.photoTitle}>{t.photo.sentYou(photo.by)}</Text>
      <PressScale onPress={() => router.push({ pathname: '/photo/[id]', params: { id: photo.id } })} accessibilityRole="button" containerStyle={styles.photoButtonSlot} style={styles.photoButton}>
        <Text style={styles.photoButtonText}>{t.photo.seeIt}</Text>
      </PressScale>
    </Animated.View>
  ) : null;

  const buttons = (
    <View style={styles.buttons}>
      <Animated.View entering={enter(1)} style={styles.talkWrap}>
        <PressScale onPress={talk} accessibilityRole="button" accessibilityHint={t.home.talkHint} style={styles.talk}>
          <MicIcon />
          <Text style={styles.talkText}>{t.home.tapToTalk}</Text>
        </PressScale>
      </Animated.View>
      {/* Pills and book in one black bar: the pills half is white, the one she needs most */}
      <Animated.View entering={enter(2)} style={styles.bar}>
        <PressScale
          onPress={() => router.push('/pills')}
          accessibilityRole="button"
          accessibilityLabel={pills?.total ? `${t.home.pills}, ${t.home.pillsCount(pills.taken, pills.total)}` : t.home.pills}
          containerStyle={styles.barSlot}
          style={[styles.barItem, styles.barItemOn]}>
          <Text style={styles.barText} numberOfLines={1}>
            {t.home.pills}
          </Text>
          {pills?.total ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{`${pills.taken}/${pills.total}`}</Text>
            </View>
          ) : null}
        </PressScale>
        <PressScale
          onPress={() => router.push('/book')}
          accessibilityRole="button"
          containerStyle={styles.barSlot}
          style={styles.barItem}>
          <Text style={[styles.barText, styles.barTextOff]} numberOfLines={1}>
            {t.home.book}
          </Text>
        </PressScale>
      </Animated.View>
      {__DEV__ ? (
        <Text onPress={ringForTest} style={styles.devRing}>
          Test call (5 s)
        </Text>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={seniorScreen.safe} {...handlers}>
      <ScrollView contentContainerStyle={[seniorScreen.screen, wide && seniorScreen.screenWide]} bounces={false}>
        {wide ? (
          <WideSplit side={photoCard ?? stage}>
            <View style={styles.side}>
              {header}
              {buttons}
            </View>
          </WideSplit>
        ) : (
          <>
            {header}
            {photoCard ?? stage}
            {buttons}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  photoCard: { marginTop: 18, alignItems: 'center', gap: 16, paddingTop: 26, paddingBottom: 20, paddingHorizontal: 20, borderRadius: 34, backgroundColor: colors.surface },
  photoPrint: { transform: [{ rotate: '-4deg' }] },
  photoTitle: { fontSize: fontSize.subtitle + 2, lineHeight: 30, fontWeight: fontWeight.bold, letterSpacing: -0.4, color: colors.ink, textAlign: 'center' },
  photoButtonSlot: { alignSelf: 'stretch' },
  photoButton: { height: 66, borderRadius: 33, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  photoButtonText: { fontSize: fontSize.button, fontWeight: fontWeight.semibold, color: colors.onAccent },
  devRing: {
    marginTop: 16,
    textAlign: 'center',
    color: colors.muted,
  },
  // Right column on a wide screen: greeting at the top, buttons at the bottom
  side: {
    flex: 1,
    justifyContent: 'space-between',
  },
  header: {
    alignItems: 'center',
  },
  title: {
    fontSize: fontSize.title,
    fontWeight: fontWeight.bold,
    letterSpacing: -0.5,
    color: colors.ink,
    textAlign: 'center',
  },
  subtitle: {
    marginTop: 4,
    fontSize: fontSize.subtitle,
    lineHeight: lineHeight.subtitle,
    fontWeight: fontWeight.regular,
    color: colors.muted,
    textAlign: 'center',
  },
  error: {
    marginTop: 12,
    fontSize: fontSize.label,
    lineHeight: 24,
    fontWeight: fontWeight.semibold,
    color: colors.error,
    textAlign: 'center',
  },
  feelings: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 16,
    alignSelf: 'stretch',
  },
  // Three the same width, like the pills/book bar
  feelingSlot: {
    flex: 1,
    flexBasis: 0,
  },
  feeling: {
    flexGrow: 1,
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRadius: 999,
    backgroundColor: colors.surface,
  },
  feelingText: {
    flexShrink: 1,
    fontSize: 21,
    fontWeight: fontWeight.bold,
    color: colors.ink,
  },
  stage: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 20,
  },
  buttons: {
    // Air between "Toca para charlar" and the bar, so one isn't tapped for the other
    gap: 44,
  },
  talkWrap: {
    alignItems: 'center',
  },
  talk: {
    minWidth: 287,
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 30,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: colors.accent,
  },
  talkText: {
    flexShrink: 1,
    fontSize: 25,
    fontWeight: fontWeight.bold,
    color: colors.onAccent,
    textAlign: 'center',
  },
  bar: {
    flexDirection: 'row',
    gap: 6,
    padding: 6,
    borderRadius: 999,
    backgroundColor: colors.accent,
  },
  // Both halves the same width whatever the text
  barSlot: {
    flex: 1,
    flexBasis: 0,
  },
  barItem: {
    flexGrow: 1,
    minHeight: 74,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  barItemOn: {
    backgroundColor: colors.background,
  },
  barText: {
    flexShrink: 1,
    fontSize: 22,
    fontWeight: fontWeight.bold,
    color: colors.ink,
  },
  barTextOff: {
    color: colors.onAccent,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: colors.accent,
  },
  badgeText: {
    fontSize: 16,
    fontWeight: fontWeight.bold,
    color: colors.onAccent,
  },
});
