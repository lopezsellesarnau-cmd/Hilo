import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { playSound } from '@/lib/sounds';
import type { ContactDay } from '@/lib/calls';
import { colors, fontWeight } from '@/theme';

import { Pressable } from '@/components/pressable';
/** From nobody to three or more of the family: Hilo's greys, darker = more of you (the StackD Hex performance, in grey) */
const TONES = { none: 'rgba(17,17,17,0.06)', hilo: '#ECEBE8', one: '#CFCBC2', two: '#8E8A80', many: colors.ink };
export const toneOf = (d: ContactDay) => (d.family >= 3 ? TONES.many : d.family === 2 ? TONES.two : d.family === 1 ? TONES.one : d.hilo ? TONES.hilo : TONES.none);
export const HEX_TONES = TONES;

/** A pointy-top hexagon with rounded corners, centred on (x, y) */
function hex(x: number, y: number, r: number) {
  const pts = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    return [x + r * Math.cos(a), y + r * Math.sin(a)];
  });
  const k = 0.22; // how much of each side the corner rounds off
  let d = '';
  pts.forEach((p, i) => {
    const prev = pts[(i + 5) % 6];
    const next = pts[(i + 1) % 6];
    const a = [p[0] + (prev[0] - p[0]) * k, p[1] + (prev[1] - p[1]) * k];
    const b = [p[0] + (next[0] - p[0]) * k, p[1] + (next[1] - p[1]) * k];
    d += `${i ? 'L' : 'M'}${a[0].toFixed(1)} ${a[1].toFixed(1)}Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${b[0].toFixed(1)} ${b[1].toFixed(1)}`;
  });
  return `${d}Z`;
}

/**
 * The days as a honeycomb, oldest top left, today bottom right; odd rows shifted half a hexagon.
 * Tap a day and it gets an outline and `onPick` says which. One Pressable for the whole honeycomb, the nearest
 * hexagon wins: onPress on each Path would hand touch props to the HTML element on the web (React warnings).
 */
export function HexDays({ days, columns, width, onPick }: { days: ContactDay[]; columns: number; width: number; onPick?: (d: ContactDay | null) => void }) {
  const reduce = useReducedMotion();
  const [picked, setPicked] = useState<number | null>(null);
  const w = width / (columns + 0.5); // one hexagon's width, with room for the half shift
  const r = w / Math.sqrt(3); // its radius
  const rows = Math.ceil(days.length / columns);
  const height = r * 1.5 * (rows - 1) + r * 2 + 2;
  const gap = 0.9; // a little air between hexagons
  const centre = (i: number) => {
    const row = Math.floor(i / columns);
    return { x: w / 2 + (i % columns) * w + (row % 2) * (w / 2), y: r + 1 + row * r * 1.5 };
  };
  const pick = (x: number, y: number) => {
    let best = -1;
    let dist = Infinity;
    days.forEach((_, i) => {
      const c = centre(i);
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < dist) {
        dist = d;
        best = i;
      }
    });
    if (best < 0 || dist > r) return;
    playSound('tick');
    const next = picked === best ? null : best;
    setPicked(next);
    onPick?.(next === null ? null : days[next]);
  };

  return (
    <Animated.View key={`${columns}-${days.length}`} entering={reduce ? undefined : FadeIn.duration(400)}>
      <Pressable sound={false} onPress={(e) => pick(e.nativeEvent.locationX, e.nativeEvent.locationY)} accessibilityRole="image">
        <Svg width={width} height={height} pointerEvents="none">
          {days.map((d, i) => {
            const c = centre(i);
            const on = picked === i;
            return <Path key={d.date} d={hex(c.x, c.y, r * gap)} fill={toneOf(d)} stroke={on ? colors.ink : 'transparent'} strokeWidth={on ? 2.5 : 0} />;
          })}
        </Svg>
      </Pressable>
    </Animated.View>
  );
}

/** The key under the honeycomb: three swatches with how many days each */
export function HexLegend({ items }: { items: { tone: string; label: string; value: string }[] }) {
  return (
    <View style={styles.legend}>
      {items.map((it) => (
        <View key={it.label} style={styles.item}>
          <View style={styles.itemTop}>
            <View style={[styles.dot, { backgroundColor: it.tone }]} />
            <Text style={styles.itemLabel} numberOfLines={1}>
              {it.label}
            </Text>
          </View>
          <Text style={styles.itemValue}>{it.value}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  legend: { flexDirection: 'row', padding: 4, borderRadius: 18, backgroundColor: colors.surface },
  item: { flex: 1, paddingVertical: 8, paddingHorizontal: 10, gap: 2 },
  itemTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  itemLabel: { flexShrink: 1, fontSize: 12, color: colors.muted },
  itemValue: { fontSize: 18, fontWeight: fontWeight.semibold, color: colors.ink, fontVariant: ['tabular-nums'], letterSpacing: -0.3 },
});
