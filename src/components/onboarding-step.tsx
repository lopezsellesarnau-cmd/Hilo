import { router } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, useAnimatedKeyboard, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { LiveBot, type BotMood } from '@/components/live-bot';
import { OnBubble } from '@/components/on-bubble';
import { WideSplit } from '@/components/wide-split';
import { t } from '@/i18n';
import { useWide, wideBotSize } from '@/lib/layout';
import { colors, family, fontWeight, spacing } from '@/theme';
import { goBack } from '@/lib/nav';

import { Pressable } from '@/components/pressable';
const TOTAL_STEPS = 7;

type Props = {
  /** 1 to 7, shown as progress bars. Left out when the screen is opened from Ajustes to edit */
  step?: number;
  /** How many steps this flow has (default: the family onboarding's) */
  total?: number;
  /** Back inside a flow that lives on one screen (the printed album): instead of leaving the screen */
  onBack?: () => void;
  question: string;
  hint?: ReactNode;
  children?: ReactNode;
  /** Buttons pinned to the bottom (above the keyboard) */
  footer?: ReactNode;
  /** The bot above the question: 'thinking' while something is saving */
  mood?: BotMood;
};

// The bubble lands like a soft blob: squashed, a little too wide, then settles (prototype of 1 Dec 2026).
// Not a Reanimated layout animation: on the web those leave the view absolutely positioned.
function useLanding() {
  const reduceMotion = useReducedMotion();
  const sx = useSharedValue(reduceMotion ? 1 : 0.55);
  const sy = useSharedValue(reduceMotion ? 1 : 0.4);
  const o = useSharedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    if (reduceMotion) return;
    const ease = Easing.out(Easing.quad);
    sx.value = withSequence(withTiming(1.03, { duration: 330, easing: ease }), withTiming(0.985, { duration: 190 }), withTiming(1, { duration: 230 }));
    sy.value = withSequence(withTiming(0.95, { duration: 330, easing: ease }), withTiming(1.02, { duration: 190 }), withTiming(1, { duration: 230 }));
    o.value = withTiming(1, { duration: 250 });
  }, [reduceMotion, sx, sy, o]);
  return useAnimatedStyle(() => ({ opacity: o.value, transform: [{ scaleX: sx.value }, { scaleY: sy.value }] }));
}

/**
 * One question per screen. On a phone (prototype of 1 Dec 2026): Hilo big, sitting right on top of a grey speech
 * bubble anchored at the bottom; the bubble holds the whole step (question, answer, buttons), so nothing scrolls.
 * iPad on its side keeps the two halves.
 */
export function OnboardingStep({ step, total = TOTAL_STEPS, onBack, question, hint, children, footer, mood = 'idle' }: Props) {
  const back = onBack ?? (() => goBack('/'));
  const canBack = Boolean(onBack) || router.canGoBack();
  const { width, height } = useWindowDimensions();
  // iPad on its side: a big bot on the left, the question and its buttons on the right
  const wide = useWide();
  const [room, setRoom] = useState(0);
  const landing = useLanding();
  const bot = Math.min(128, Math.floor(room - 8));

  // The keyboard (phone layout): the bubble rides up with it, frame by frame, instead of the page jumping;
  // Hilo fades and slides away rather than shrinking in steps, and comes back when it closes.
  const insets = useSafeAreaInsets();
  const keyboard = useAnimatedKeyboard();
  const lift = useAnimatedStyle(() => ({ paddingBottom: Math.max(0, keyboard.height.value - insets.bottom) }));
  const away = useAnimatedStyle(() => {
    const p = Math.min(1, keyboard.height.value / 140);
    return { opacity: 1 - p, transform: [{ translateY: -28 * p }, { scale: 1 - 0.12 * p }] };
  });
  // The field being typed in scrolls into view (a pill field in a lower group, for instance)
  const scroll = useRef<ScrollView>(null);
  const inner = useRef<View>(null);
  useEffect(() => {
    const show = () => {
      const input = TextInput.State.currentlyFocusedInput();
      if (!input || !inner.current) return;
      input.measureLayout(inner.current, (_x, y) => scroll.current?.scrollTo({ y: Math.max(0, y - 90), animated: true }), () => {});
    };
    const subs = [Keyboard.addListener('keyboardDidShow', show), Keyboard.addListener('keyboardDidChangeFrame', show)];
    return () => subs.forEach((s) => s.remove());
  }, []);

  const content = (
    <>
      {/* Hidden when the user resumed here after signing in: there is nothing behind */}
      {canBack ? (
        <Pressable
          onPress={back}
          accessibilityRole="button"
          accessibilityLabel={t.common.back}
          hitSlop={12}
          style={styles.back}>
          <Text style={styles.backText}>‹ {t.common.back}</Text>
        </Pressable>
      ) : (
        <View style={styles.backSpace} />
      )}

      {step ? (
        <View style={styles.dots} accessible accessibilityLabel={t.onboarding.stepOf(step, total)}>
          {Array.from({ length: total }, (_, i) => (
            <View key={i} style={[styles.dot, i + 1 === step && styles.dotOn]} />
          ))}
        </View>
      ) : null}

      {wide ? null : (
        <View style={styles.bot} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <LiveBot size={72} mood={mood} />
        </View>
      )}

      <Text style={styles.question} accessibilityRole="header">
        {question}
      </Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}

      <View style={styles.body}>{children}</View>
    </>
  );

  // Outside the scroll: on long steps it would be cut at the bottom edge
  const buttons = footer ? <View style={[styles.footer, wide && styles.footerWide]}>{footer}</View> : null;

  if (wide) {
    return (
      <SafeAreaView style={styles.safe}>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.wide}>
            <WideSplit
              side={
                <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <LiveBot size={wideBotSize(width, height)} mood={mood} />
                </View>
              }>
              <ScrollView contentContainerStyle={styles.sideScroll} keyboardShouldPersistTaps="handled">
                {content}
              </ScrollView>
              {buttons}
            </WideSplit>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <Animated.View style={[styles.flex, lift]}>
        <View style={styles.page}>
          <View style={styles.topBar}>
            {canBack ? (
              <Pressable onPress={back} accessibilityRole="button" accessibilityLabel={t.common.back} hitSlop={10} style={styles.backRound}>
                <Text style={styles.backChevron}>‹</Text>
              </Pressable>
            ) : (
              <View style={styles.backRoundSpace} />
            )}
            {step ? (
              <View style={styles.bars} accessible accessibilityLabel={t.onboarding.stepOf(step, total)}>
                {Array.from({ length: total }, (_, i) => (
                  <View key={i} style={[styles.bar, i < step && styles.barOn]} />
                ))}
              </View>
            ) : null}
          </View>

          {/* Hilo takes whatever room is left above the bubble, up to 128 pt (measured with the keyboard down,
              so he keeps his size); with the keyboard up he fades away and the bubble takes the room */}
          <View
            style={styles.botArea}
            onLayout={(e) => {
              if (!Keyboard.isVisible()) setRoom(e.nativeEvent.layout.height);
            }}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants">
            <Animated.View style={away}>{bot >= 48 ? <LiveBot size={bot} mood={mood} /> : null}</Animated.View>
          </View>

          <Animated.View style={[styles.bubble, landing]}>
            <View style={styles.tail} />
            <OnBubble.Provider value>
              {/* only scrolls if the step can't fit (small phone, large text, keyboard up) */}
              <ScrollView ref={scroll} style={styles.bubbleScroll} contentContainerStyle={styles.bubbleContent} keyboardShouldPersistTaps="handled" bounces={false} showsVerticalScrollIndicator={false}>
                <View ref={inner}>
                  <Text style={styles.bubbleQuestion} accessibilityRole="header">
                    {question}
                  </Text>
                  {hint ? <Text style={styles.bubbleHint}>{hint}</Text> : null}
                  {children ? <View style={styles.bubbleBody}>{children}</View> : null}
                </View>
              </ScrollView>
              {footer ? <View style={styles.bubbleFooter}>{footer}</View> : null}
            </OnBubble.Provider>
          </Animated.View>
        </View>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  wide: {
    flex: 1,
    width: '100%',
    maxWidth: spacing.wideMax,
    alignSelf: 'center',
    paddingHorizontal: spacing.screenX,
  },
  sideScroll: {
    flexGrow: 1,
    paddingTop: 24,
    paddingBottom: 24,
  },
  back: {
    alignSelf: 'flex-start',
    paddingVertical: 8,
    marginTop: -8,
    marginBottom: 10,
  },
  backSpace: {
    height: 37,
  },
  backText: {
    fontSize: family.fontSize.body,
    fontWeight: fontWeight.semibold,
    color: colors.muted,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    marginBottom: 26,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#e4e4e4',
  },
  dotOn: {
    width: 22,
    backgroundColor: colors.accent,
  },
  bot: {
    flexShrink: 0,
    alignSelf: 'flex-start',
    marginBottom: 10,
  },
  question: {
    fontSize: family.fontSize.question,
    lineHeight: 36,
    fontWeight: fontWeight.semibold,
    color: colors.ink,
    marginTop: 6,
    marginBottom: 8,
  },
  hint: {
    fontSize: family.fontSize.body,
    lineHeight: 26,
    fontWeight: '500',
    color: colors.muted,
    marginBottom: 22,
  },
  body: {
    gap: 12,
  },
  footer: {
    width: '100%',
    maxWidth: spacing.contentMax,
    alignSelf: 'center',
    flexShrink: 0,
    paddingHorizontal: spacing.screenX,
    paddingTop: 12,
    // In a browser there is no home bar below: lift the buttons off the edge
    paddingBottom: Platform.OS === 'web' ? 44 : 12,
    gap: 12,
  },
  page: {
    flex: 1,
    width: '100%',
    maxWidth: spacing.contentMax,
    alignSelf: 'center',
    paddingHorizontal: spacing.screenX,
    paddingTop: 8,
    // In a browser there is no home bar below: lift the bubble off the edge
    paddingBottom: Platform.OS === 'web' ? 32 : 8,
  },
  topBar: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  backRound: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  backRoundSpace: {
    width: 44,
  },
  backChevron: {
    fontSize: 26,
    lineHeight: 28,
    marginTop: -2,
    fontWeight: fontWeight.bold,
    color: colors.ink,
  },
  bars: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
  },
  bar: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(17,17,17,0.12)',
  },
  barOn: {
    backgroundColor: colors.accent,
  },
  botArea: {
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
    justifyContent: 'flex-end',
    paddingLeft: 22,
    paddingBottom: 4,
  },
  bubble: {
    flexShrink: 1,
    marginTop: 8,
    borderRadius: 34,
    padding: 24,
    backgroundColor: colors.surface,
    // grows from under Hilo, like a speech bubble
    transformOrigin: '76px 0px',
  },
  tail: {
    position: 'absolute',
    top: -9,
    left: 64,
    width: 22,
    height: 22,
    borderRadius: 5,
    transform: [{ rotate: '45deg' }],
    backgroundColor: colors.surface,
  },
  bubbleScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  bubbleContent: {
    gap: 0,
  },
  bubbleQuestion: {
    fontSize: 30,
    lineHeight: 32,
    fontWeight: fontWeight.bold,
    letterSpacing: -1,
    color: colors.ink,
  },
  bubbleHint: {
    marginTop: 8,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '500',
    color: colors.muted,
  },
  bubbleBody: {
    marginTop: 20,
    gap: 12,
  },
  bubbleFooter: {
    paddingTop: 20,
    gap: 10,
  },
  // Already inside the right half, which has its own side padding
  footerWide: {
    maxWidth: undefined,
    paddingHorizontal: 0,
  },
});
