import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState, type RefObject } from 'react';
import { Modal, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { initialWindowMetrics } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { BigButton } from '@/components/big-button';
import { Pressable } from '@/components/pressable';
import { t } from '@/i18n';
import { isGrandparent, useMe } from '@/lib/me';
import { colors, fontWeight } from '@/theme';

const KEY = 'hilo:guide-seen';
const text = t.guide;
type Rect = { x: number; y: number; w: number; h: number };
type Target = { ref: RefObject<View | null> } | { tab: number };
const PAD = 8;
const CARD_GAP = 14;

/**
 * First time on Hoy (1.3): a spotlight tour. The screen goes dark except a hole around one thing (a tab, the Hilo
 * button, the family's name) and a card next to it, pointing at it. Once per phone; not on a grandparent's phone.
 * Buttons on Hoy are measured; the native tab bar can't be, so its tabs are placed by width (5 tabs, floating bar).
 */
export function FirstGuide({ hilo, family }: { hilo: RefObject<View | null>; family: RefObject<View | null> }) {
  const me = useMe();
  const { width: W, height: H } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);

  // text.steps in order: today, hilo, family, health, photos, book, talks
  const targets: Target[] = [{ tab: 0 }, { ref: hilo }, { ref: family }, { tab: 1 }, { tab: 2 }, { tab: 3 }, { tab: 4 }];

  useEffect(() => {
    if (!me || isGrandparent(me)) return;
    AsyncStorage.getItem(KEY)
      .then((seen) => !seen && setOpen(true))
      .catch(() => {});
  }, [me]);

  // where the hole goes for this step (a step whose button isn't on screen is skipped)
  useEffect(() => {
    if (!open) return;
    // after layout (and not as a synchronous state change in the effect)
    const frame = requestAnimationFrame(() => {
      const target = targets[i];
      if ('tab' in target) {
        // measured on the iPhone 16 simulator (iOS 26): the 5 tabs span the width less 28 a side,
        // and an icon with its label is centred 17 above the safe area
        const side = 28;
        const cx = side + ((W - side * 2) * (target.tab + 0.5)) / 5;
        // the phone's own bottom inset: inside the tabs, useSafeAreaInsets() also counts the tab bar (83, not 34)
        const cy = H - Math.max(initialWindowMetrics?.insets.bottom ?? 0, 12) - 17;
        return setRect({ x: cx - 33, y: cy - 30, w: 66, h: 60 });
      }
      const node = target.ref.current;
      if (!node) return next();
      node.measureInWindow((x, y, w, h) => (w ? setRect({ x: x - PAD, y: y - PAD, w: w + PAD * 2, h: h + PAD * 2 }) : next()));
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, i, W, H]);

  const close = () => {
    setOpen(false);
    AsyncStorage.setItem(KEY, '1').catch(() => {});
  };
  const last = i === text.steps.length - 1;
  function next() {
    setRect(null);
    if (last) close();
    else setI((k) => k + 1);
  }

  if (!open || !rect) return null;
  const card = text.steps[i];
  const below = rect.y + rect.h / 2 < H / 2;
  const r = Math.min(22, rect.h / 2);
  const hole = `M${rect.x + r} ${rect.y}H${rect.x + rect.w - r}A${r} ${r} 0 0 1 ${rect.x + rect.w} ${rect.y + r}V${rect.y + rect.h - r}A${r} ${r} 0 0 1 ${rect.x + rect.w - r} ${rect.y + rect.h}H${rect.x + r}A${r} ${r} 0 0 1 ${rect.x} ${rect.y + rect.h - r}V${rect.y + r}A${r} ${r} 0 0 1 ${rect.x + r} ${rect.y}Z`;
  const arrowX = Math.min(W - 44, Math.max(28, rect.x + rect.w / 2 - 10));

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
        <Path d={`M0 0H${W}V${H}H0Z${hole}`} fill="rgba(0,0,0,0.62)" fillRule="evenodd" />
      </Svg>
      <View style={[styles.card, below ? { top: rect.y + rect.h + CARD_GAP } : { bottom: H - rect.y + CARD_GAP }]}>
        <View style={[styles.arrow, { left: arrowX - 16 }, below ? { top: -9 } : { bottom: -9 }]} />
        <Text style={styles.title}>{card.title}</Text>
        <Text style={styles.text}>{card.text}</Text>
        <View style={styles.row}>
          <View style={styles.dots}>
            {text.steps.map((_, k) => (
              <View key={k} style={[styles.dot, k === i && styles.dotOn]} />
            ))}
          </View>
          {last ? null : (
            <Pressable onPress={close} accessibilityRole="button" hitSlop={8}>
              <Text style={styles.skip}>{text.skip}</Text>
            </Pressable>
          )}
        </View>
        <BigButton scale="family" label={last ? text.done : text.next} onPress={next} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  card: { position: 'absolute', left: 16, right: 16, gap: 10, padding: 22, borderRadius: 30, backgroundColor: colors.background },
  arrow: { position: 'absolute', width: 20, height: 20, borderRadius: 4, transform: [{ rotate: '45deg' }], backgroundColor: colors.background },
  title: { fontSize: 24, fontWeight: fontWeight.heavy, letterSpacing: -0.6, color: colors.ink },
  text: { fontSize: 17, lineHeight: 23, color: colors.muted },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 2 },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.15)' },
  dotOn: { width: 20, backgroundColor: colors.ink },
  skip: { fontSize: 16, fontWeight: fontWeight.semibold, color: colors.muted, textDecorationLine: 'underline' },
});
