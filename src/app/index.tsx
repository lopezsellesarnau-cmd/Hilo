import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';

import { loadHiloShape } from '@/lib/hilo-shape';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BigButton } from '@/components/big-button';
import { DotMorph } from '@/components/dot-morph';
import { LiveBot, useFinger } from '@/components/live-bot';
import { WideSplit } from '@/components/wide-split';
import { t } from '@/i18n';
import { useWide, wideBotSize } from '@/lib/layout';
import { startRoute } from '@/lib/onboarding';
import { toast } from '@/components/toast';
import { firstTime, reminderUrl, takenFromReminder } from '@/lib/reminders';
import { colors, family, fontWeight, spacing } from '@/theme';

/**
 * First screen when nobody is signed in (prototype of 1 Dec 2026): Hilo in ink dots that turns into
 * "Hi!" and "Hilo" and back, the line in big bold, two buttons. All on one screen.
 * "Crear una familia" starts the family onboarding; "Tengo un código" joins a family someone already made
 * (a grandparent's 6-digit code, or an 8-digit invite for anyone else: see pair-code.tsx).
 */
export default function WelcomeScreen() {
  const { width, height } = useWindowDimensions();
  // iPad on its side: the bot alone on the left, name and buttons on the right
  const wide = useWide();
  const logoSize = wide ? wideBotSize(width, height) : Math.min(170, width * 0.42);
  // The bot looks at her finger wherever she touches the screen
  const { finger, handlers } = useFinger();
  // Signed in already? Go straight to the right place instead of showing Welcome
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    startRoute()
      .then((route) => {
        if (!route) return setChecking(false);
        // her Hilo's shape, for every Bot from here on
        loadHiloShape().catch(() => {});
        router.replace(route);
        // Hilo was opened from an alert: "Ya me la he tomado" notes the pill; a tap opens the pills or the photo
        const last = Notifications.getLastNotificationResponse();
        if (!last || !firstTime(last)) return;
        Notifications.clearLastNotificationResponse();
        takenFromReminder(last)
          .catch(() => null)
          .then((saved) => {
            if (saved !== null) return toast(t.reminders.takenSaved(saved));
            const url = reminderUrl(last.notification);
            if (url) router.push(url);
          });
      })
      .catch(() => setChecking(false));
  }, []);

  if (checking) return <View style={styles.safe} />;

  const bot = (
    <Animated.View entering={FadeIn.duration(700)}>
      <LiveBot size={logoSize} look={wide ? 'right' : 'left'} finger={finger} />
    </Animated.View>
  );

  const words = (
    <>
      <Animated.Text entering={FadeInDown.duration(500).delay(150)} style={styles.name} accessibilityRole="header">
        Hilo
      </Animated.Text>
      <Animated.Text entering={FadeInDown.duration(500).delay(250)} style={styles.tagline}>
        {t.welcome.tagline}
      </Animated.Text>
    </>
  );

  const buttons = (
    <Animated.View entering={FadeInDown.duration(500).delay(400)} style={styles.buttons}>
      <BigButton scale="family" label={t.welcome.family} onPress={() => router.push('/onboarding/email')} />
      <BigButton scale="family" variant="soft" label={t.welcome.haveCode} onPress={() => router.push('/pair-code')} />
      <Text style={styles.note}>{t.welcome.codeNote}</Text>
    </Animated.View>
  );

  if (wide) {
    return (
      <SafeAreaView style={styles.safe} {...handlers}>
        <View style={[styles.screen, styles.screenWide]}>
          <WideSplit side={bot}>
            <View style={styles.center}>{words}</View>
            {buttons}
          </WideSplit>
        </View>
      </SafeAreaView>
    );
  }

  // Phone: the dots fill the width at the top, the line under them, the buttons at the bottom
  const dotsW = Math.min(width, spacing.contentMax);
  const dotsH = Math.min(dotsW * 0.84, height * 0.42);
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.screen}>
        <Animated.View entering={FadeIn.duration(600)} style={styles.dots}>
          <DotMorph width={dotsW} height={dotsH} words={[t.welcome.hi, 'Hilo']} />
        </Animated.View>
        <Animated.Text entering={FadeInDown.duration(500).delay(200)} style={styles.big} accessibilityRole="header">
          {t.welcome.tagline}
        </Animated.Text>
        <View style={styles.flex} />
        {buttons}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  screen: {
    width: '100%',
    maxWidth: spacing.contentMax,
    alignSelf: 'center',
    flex: 1,
    paddingHorizontal: spacing.screenX,
    paddingTop: spacing.screenTop,
    paddingBottom: spacing.screenBottom,
  },
  screenWide: {
    maxWidth: spacing.wideMax,
  },
  dots: {
    marginHorizontal: -spacing.screenX,
    alignItems: 'center',
  },
  big: {
    marginTop: 8,
    fontSize: 40,
    lineHeight: 40,
    fontWeight: '700',
    letterSpacing: -1.6,
    color: colors.ink,
  },
  flex: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: {
    fontSize: 48,
    fontWeight: '700',
    color: colors.ink,
    marginTop: 20,
    marginBottom: 6,
  },
  tagline: {
    fontSize: family.fontSize.subtitle,
    lineHeight: 26,
    fontWeight: fontWeight.semibold,
    color: colors.muted,
    textAlign: 'center',
    maxWidth: 320,
  },
  buttons: {
    gap: 12,
  },
  note: {
    fontSize: family.fontSize.note,
    lineHeight: 21,
    color: colors.muted,
    textAlign: 'center',
  },
});
