import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { BigButton } from '@/components/big-button';
import { PencilIcon } from '@/components/icons';
import { LiveBot } from '@/components/live-bot';
import { PressScale } from '@/components/press-scale';
import { t } from '@/i18n';
import { chooseFamily, isGrandparent, myFamilies, useMe } from '@/lib/me';
import { familyPlan } from '@/lib/purchases';
import { colors, family, fontWeight } from '@/theme';

const text = t.familySwitch;

/** A row of the sheet: it pops in after the bubble has landed, one after another */
function PopIn({ index, children }: { index: number; children: React.ReactNode }) {
  const reduceMotion = useReducedMotion();
  const s = useSharedValue(reduceMotion ? 1 : 0.86);
  const o = useSharedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    if (reduceMotion) return;
    const wait = 260 + index * 70;
    s.value = withDelay(wait, withSpring(1, { damping: 11, stiffness: 220, mass: 0.7 }));
    o.value = withDelay(wait, withTiming(1, { duration: 180 }));
  }, [index, reduceMotion, s, o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value, transform: [{ scale: s.value }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/**
 * The family shown, on Hoy: its name and a round ▾. Opens a sheet with this person's families (a family is one
 * side, with its grandparents), "+ Añadir una familia" (Familia plan; on Básico it says so and shows the plan) and
 * joining another family with a code someone sent. The sheet is the onboarding's grey bubble with Hilo on top:
 * it lands like a soft blob, then its rows pop in. Not on a grandparent's own phone.
 */
export function FamilySwitcher() {
  const me = useMe();
  const reduceMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [families, setFamilies] = useState<{ id: string; name: string }[]>([]);
  const [plan, setPlan] = useState<string | null>(null);

  // the bubble's landing (as in onboarding-step), the backdrop, and the way out
  const sx = useSharedValue(1);
  const sy = useSharedValue(1);
  const o = useSharedValue(0);
  const shade = useSharedValue(0);

  useEffect(() => {
    if (!open || !me) return;
    myFamilies().then(setFamilies).catch(() => {});
    familyPlan(me.familyId).then(setPlan).catch(() => setPlan(null));
  }, [open, me]);

  const show = () => {
    setOpen(true);
    if (reduceMotion) {
      sx.value = 1;
      sy.value = 1;
      o.value = 1;
      shade.value = 1;
      return;
    }
    const ease = Easing.out(Easing.quad);
    sx.value = 0.55;
    sy.value = 0.4;
    o.value = 0;
    shade.value = withTiming(1, { duration: 220 });
    sx.value = withSequence(withTiming(1.03, { duration: 330, easing: ease }), withTiming(0.985, { duration: 190 }), withTiming(1, { duration: 230 }));
    sy.value = withSequence(withTiming(0.95, { duration: 330, easing: ease }), withTiming(1.02, { duration: 190 }), withTiming(1, { duration: 230 }));
    o.value = withTiming(1, { duration: 250 });
  };

  // Closing: the bubble sinks back down small and fades, then whatever was tapped happens
  const hide = (then?: () => void) => {
    const done = () => {
      setOpen(false);
      then?.();
    };
    if (reduceMotion) return done();
    shade.value = withTiming(0, { duration: 200 });
    sx.value = withTiming(0.8, { duration: 200 });
    sy.value = withTiming(0.7, { duration: 200 });
    o.value = withTiming(0, { duration: 200 }, (finished) => {
      if (finished) runOnJS(done)();
    });
  };

  const bubble = useAnimatedStyle(() => ({ opacity: o.value, transform: [{ scaleX: sx.value }, { scaleY: sy.value }] }));
  const backdrop = useAnimatedStyle(() => ({ opacity: shade.value }));

  if (!me || isGrandparent(me)) return null;

  const pick = (id: string) => hide(() => (id !== me.familyId ? chooseFamily(id) : undefined));

  let row = 0;
  return (
    <>
      <PressScale onPress={show} accessibilityRole="button" accessibilityHint={text.title} hitSlop={8} style={styles.trigger}>
        <Text style={styles.triggerText} numberOfLines={1}>
          {me.familyName}
        </Text>
        <View style={styles.chevron}>
          <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M6 9l6 6 6-6" />
          </Svg>
        </View>
      </PressScale>

      <Modal visible={open} transparent animationType="none" onRequestClose={() => hide()}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdrop]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => hide()} accessibilityLabel={text.close} />
        </Animated.View>
        <SafeAreaView edges={['bottom']} style={styles.area} pointerEvents="box-none">
          <Animated.View style={[styles.wrap, bubble]}>
            {/* Hilo sits on the bubble, as in onboarding */}
            <View style={styles.bot} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <LiveBot size={64} />
            </View>
            <View style={styles.bubble}>
              <View style={styles.tail} />
              <Text style={styles.title} accessibilityRole="header">
                {text.title}
              </Text>
              <View style={styles.rows}>
                {families.map((f) => {
                  const on = f.id === me.familyId;
                  return (
                    <PopIn key={f.id} index={row++}>
                      <PressScale onPress={() => pick(f.id)} accessibilityRole="radio" accessibilityState={{ selected: on }} style={[styles.row, on && styles.rowOn]}>
                        <Text style={[styles.rowText, on && styles.rowTextOn]} numberOfLines={1}>
                          {f.name}
                        </Text>
                        {on ? (
                          <View style={styles.onEnd}>
                            {/* Rename the family shown: the family-name step, filled in */}
                            <Pressable
                              onPress={() => hide(() => router.push({ pathname: '/onboarding/family', params: { rename: f.id, current: f.name } }))}
                              accessibilityRole="button"
                              accessibilityLabel={text.rename}
                              hitSlop={8}
                              style={styles.edit}>
                              <PencilIcon size={16} color={colors.ink} />
                            </Pressable>
                            <Text style={styles.check}>✓</Text>
                          </View>
                        ) : null}
                      </PressScale>
                    </PopIn>
                  );
                })}

                {/* A second family (the other side) comes with the Familia plan */}
                {plan === 'family' ? (
                  <PopIn index={row++}>
                    <PressScale
                      onPress={() => hide(() => router.push({ pathname: '/onboarding/family', params: { memberName: me.name, extra: '1' } }))}
                      accessibilityRole="button"
                      style={[styles.row, styles.rowAdd]}>
                      <Text style={styles.rowText}>{text.add}</Text>
                    </PressScale>
                  </PopIn>
                ) : (
                  <PopIn index={row++}>
                    <View style={styles.upsell}>
                      <Text style={styles.upsellText}>{text.addHint}</Text>
                      <BigButton scale="family" label={text.seePlan} onPress={() => hide(() => router.push('/paywall'))} />
                    </View>
                  </PopIn>
                )}
              </View>

              <Pressable
                onPress={() => hide(() => router.push({ pathname: '/onboarding/join', params: { memberName: me.name } }))}
                accessibilityRole="button"
                hitSlop={8}
                style={styles.join}>
                <Text style={styles.joinText}>{text.join}</Text>
              </Pressable>
            </View>
          </Animated.View>
        </SafeAreaView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  // marginTop: room between the family's name and the buttons above it (1.3)
  trigger: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', maxWidth: '100%', paddingVertical: 2, marginTop: 14 },
  triggerText: { fontSize: 22, fontWeight: fontWeight.heavy, letterSpacing: -0.4, color: colors.ink, flexShrink: 1 },
  chevron: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.28)' },
  area: { flex: 1, justifyContent: 'flex-end' },
  // grows from under Hilo, like the onboarding's speech bubble
  wrap: { marginHorizontal: 12, marginBottom: 12, transformOrigin: '60px 100%' },
  bot: { paddingLeft: 22, marginBottom: 8 },
  bubble: { borderRadius: 34, padding: 24, backgroundColor: colors.surface },
  tail: { position: 'absolute', top: -9, left: 44, width: 22, height: 22, borderRadius: 5, transform: [{ rotate: '45deg' }], backgroundColor: colors.surface },
  title: { fontSize: family.fontSize.question, fontWeight: fontWeight.heavy, letterSpacing: -0.6, color: colors.ink, marginBottom: 14 },
  rows: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 60, paddingHorizontal: 20, borderRadius: 30, backgroundColor: colors.background },
  rowOn: { backgroundColor: colors.ink },
  rowAdd: { backgroundColor: 'transparent', borderWidth: 2, borderColor: colors.ink, borderStyle: 'dashed' },
  rowText: { fontSize: family.fontSize.body, fontWeight: fontWeight.bold, color: colors.ink, flexShrink: 1 },
  rowTextOn: { color: colors.onAccent },
  onEnd: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  edit: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.onAccent },
  check: { fontSize: 18, fontWeight: fontWeight.bold, color: colors.onAccent },
  upsell: { gap: 12, paddingTop: 4 },
  upsellText: { fontSize: family.fontSize.note, lineHeight: 21, color: colors.muted },
  join: { alignSelf: 'center', paddingTop: 16, paddingBottom: 2 },
  joinText: { fontSize: family.fontSize.note, fontWeight: fontWeight.semibold, color: colors.ink, textDecorationLine: 'underline' },
});
