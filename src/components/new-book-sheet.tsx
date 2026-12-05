import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { Easing, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BigButton } from '@/components/big-button';
import { KeyboardLift } from '@/components/keyboard-lift';
import { LiveBot } from '@/components/live-bot';
import { t } from '@/i18n';
import { colors, family, fontWeight } from '@/theme';

const text = t.albumBook;

/**
 * "+ Libro": the onboarding's grey bubble with Hilo on top, asking the book's name. It lands like a soft blob,
 * rides up with the keyboard, and sinks back down when closed. `onCreate` makes the book; while it runs the
 * button says so, and the sheet closes when it's done.
 */
export function NewBookSheet({ open, onClose, onCreate }: { open: boolean; onClose: () => void; onCreate: (title: string) => Promise<boolean> }) {
  const reduce = useReducedMotion();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const sx = useSharedValue(1);
  const sy = useSharedValue(1);
  const o = useSharedValue(0);
  const shade = useSharedValue(0);

  // when it opens: empty, and it lands
  const show = () => {
    setName('');
    setBusy(false);
    if (reduce) {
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

  const hide = () => {
    if (reduce) return onClose();
    shade.value = withTiming(0, { duration: 200 });
    sx.value = withTiming(0.8, { duration: 200 });
    sy.value = withTiming(0.7, { duration: 200 });
    o.value = withTiming(0, { duration: 200 }, (done) => {
      if (done) runOnJS(onClose)();
    });
  };

  const create = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    if (await onCreate(name.trim())) hide();
    else setBusy(false);
  };

  const bubble = useAnimatedStyle(() => ({ opacity: o.value, transform: [{ scaleX: sx.value }, { scaleY: sy.value }] }));
  const backdrop = useAnimatedStyle(() => ({ opacity: shade.value }));

  return (
    <Modal visible={open} transparent animationType="none" onShow={show} onRequestClose={hide}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdrop]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={hide} accessibilityLabel={t.common.back} />
      </Animated.View>
      <SafeAreaView edges={['bottom']} style={styles.flex} pointerEvents="box-none">
        <KeyboardLift style={styles.area} passThrough>
          <Animated.View style={[styles.wrap, bubble]}>
            <View style={styles.bot} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <LiveBot size={64} mood={busy ? 'thinking' : 'idle'} />
            </View>
            <View style={styles.bubble}>
              <View style={styles.tail} />
              <Pressable onPress={hide} accessibilityRole="button" accessibilityLabel={t.familySwitch.close} hitSlop={10} style={styles.close}>
                <Text style={styles.closeText}>✕</Text>
              </Pressable>
              <Text style={styles.title} accessibilityRole="header">
                {text.nameTitle}
              </Text>
              <Text style={styles.hint}>{text.nameHint}</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder={text.namePlaceholder}
                placeholderTextColor={colors.muted}
                autoFocus
                autoCapitalize="sentences"
                maxLength={120}
                returnKeyType="done"
                onSubmitEditing={create}
                style={styles.input}
              />
              <BigButton scale="family" label={busy ? t.common.saving : text.create} onPress={name.trim() && !busy ? create : undefined} />
            </View>
          </Animated.View>
        </KeyboardLift>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  area: { justifyContent: 'flex-end' },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.28)' },
  wrap: { marginHorizontal: 12, marginBottom: 12, transformOrigin: '60px 100%' },
  bot: { paddingLeft: 22, marginBottom: 8 },
  bubble: { gap: 14, borderRadius: 34, padding: 24, backgroundColor: colors.surface },
  tail: { position: 'absolute', top: -9, left: 44, width: 22, height: 22, borderRadius: 5, transform: [{ rotate: '45deg' }], backgroundColor: colors.surface },
  close: { position: 'absolute', top: 16, right: 16, zIndex: 1, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  closeText: { fontSize: 14, fontWeight: fontWeight.bold, color: colors.muted },
  title: { paddingRight: 40, fontSize: family.fontSize.question, fontWeight: fontWeight.heavy, letterSpacing: -0.6, color: colors.ink },
  hint: { fontSize: family.fontSize.note, lineHeight: 21, color: colors.muted },
  input: { height: 60, paddingHorizontal: 20, borderRadius: 30, backgroundColor: colors.background, fontSize: 19, color: colors.ink },
});
