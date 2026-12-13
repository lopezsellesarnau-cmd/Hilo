import { BlurMask, Canvas, LinearGradient, Mask, Rect, RoundedRect, vec } from '@shopify/react-native-skia';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

/**
 * The motion of Health (1.4): StackD Finish's rainbow edge, the Rolling status word, and the icons' float.
 * Free of app imports, like the icons, so they can go to StackD as they are.
 */

// Finish's notch: the colours twice round, sliding along the edge, a violet glow, fading towards the bottom
const RAINBOW = ['#5ee7ff', '#a78bfa', '#ff7ab6', '#ffc56b', '#5ee7ff'];
const VIOLET = '#a78bfa';

export function RainbowEdge({ radius }: { radius: number }) {
  const reduce = useReducedMotion();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const clock = useSharedValue(0);
  useEffect(() => {
    if (!reduce) clock.value = withRepeat(withTiming(1, { duration: 2860, easing: Easing.linear }), -1, false);
  }, [reduce, clock]);
  const { w, h } = size;
  // one rainbow spans half the width, so it shows twice round; it slides one span per loop
  const start = useDerivedValue(() => vec(clock.value * (w / 2), 0));
  const end = useDerivedValue(() => vec(clock.value * (w / 2) + w / 2, 0));
  const edge = { x: 0.8, y: 0.8, width: w - 1.6, height: h - 1.6, r: radius - 0.8 };
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {w ? (
        <Canvas style={StyleSheet.absoluteFill}>
          <Mask
            mask={
              <Rect x={0} y={0} width={w} height={h}>
                <LinearGradient start={vec(0, 0)} end={vec(0, h)} colors={['#fff', '#fff', 'rgba(255,255,255,0)']} positions={[0, 0.25, 0.9]} />
              </Rect>
            }>
            <RoundedRect {...edge} style="stroke" strokeWidth={2} color={VIOLET} opacity={0.9}>
              <BlurMask blur={5} style="normal" />
            </RoundedRect>
            <RoundedRect {...edge} style="stroke" strokeWidth={1.6}>
              <LinearGradient start={start} end={end} colors={RAINBOW} mode="repeat" />
            </RoundedRect>
          </Mask>
        </Canvas>
      ) : null}
    </View>
  );
}

/** Which of n things to show, moving on every `ms` */
export function useRoll(n: number, ms = 2800) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (n < 2) return;
    const id = setInterval(() => setI((k) => (k + 1) % n), ms);
    return () => clearInterval(id);
  }, [n, ms]);
  return n ? i % n : 0;
}

const ROLL = { duration: 480, easing: Easing.bezier(0.33, 1, 0.68, 1) };

/** The Rolling status word: the old word goes up, the new one rises letter by letter */
export function RollingWord({ word, style, height = 28 }: { word: string; style?: StyleProp<TextStyle>; height?: number }) {
  const reduce = useReducedMotion();
  const rise = (delay: number) => () => {
    'worklet';
    return { initialValues: { transform: [{ translateY: height }] }, animations: { transform: [{ translateY: withDelay(delay, withTiming(0, ROLL)) }] } };
  };
  const away = () => {
    'worklet';
    return { initialValues: { transform: [{ translateY: 0 }] }, animations: { transform: [{ translateY: withTiming(-height, ROLL) }] } };
  };
  return (
    <View style={{ height, overflow: 'hidden' }}>
      <Animated.View key={word} exiting={reduce ? undefined : away} style={styles.word}>
        {[...word].map((c, i) => (
          <Animated.Text key={i} entering={reduce ? undefined : rise(i * 28)} style={style}>
            {c}
          </Animated.Text>
        ))}
      </Animated.View>
    </View>
  );
}

/** A slow float, 3 points up and down; `phase` 0..1 keeps the icons out of step */
export function Float({ children, phase = 0 }: { children: ReactNode; phase?: number }) {
  const reduce = useReducedMotion();
  const y = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    const half = { duration: 2000, easing: Easing.inOut(Easing.sin) };
    y.value = withDelay(phase * 4000, withRepeat(withSequence(withTiming(-3, half), withTiming(0, half)), -1, false));
  }, [reduce, phase, y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}


const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const FILL = { duration: 1200, easing: Easing.bezier(0.33, 1, 0.68, 1) };

/** 0 → p when it shows (and when p changes); straight to p with Reduce Motion */
export function useFill(p: number) {
  const reduce = useReducedMotion();
  const v = useSharedValue(reduce ? p : 0);
  useEffect(() => {
    v.value = reduce ? p : withTiming(p, FILL);
  }, [p, reduce, v]);
  return v;
}

export function Ring({ p, color, tick, size = 28, label }: { p: number; color: string; tick?: boolean; size?: number; label?: string }) {
  const L = 251.3;
  const fill = useFill(p);
  const arc = useAnimatedProps(() => ({ strokeDashoffset: L * (1 - fill.value) }));
  return (
    <View style={styles.mini}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Circle cx={50} cy={50} r={40} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth={12} />
        <AnimatedCircle cx={50} cy={50} r={40} fill="none" stroke={color} strokeWidth={12} strokeLinecap="round" strokeDasharray={L} animatedProps={arc} transform="rotate(-90 50 50)" />
        {tick ? <Path d="M35 51l10 10 20-22" fill="none" stroke={color} strokeWidth={10} strokeLinecap="round" strokeLinejoin="round" /> : null}
      </Svg>
      {label ? <Text style={styles.miniText}>{label}</Text> : null}
    </View>
  );
}

/** The top of a Health page: its widget's 3D icon, big and floating, next to the title and one line of status */
export function PageHero({ icon, title, status, ink = '#0b0b0a', muted = '#8e8e93' }: { icon: ReactNode; title: string; status?: string; ink?: string; muted?: string }) {
  return (
    <View style={styles.hero}>
      <Float>{icon}</Float>
      <View style={styles.heroText}>
        <Text style={[styles.heroTitle, { color: ink }]} accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
          {title}
        </Text>
        {status ? <Text style={[styles.heroStatus, { color: muted }]}>{status}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  mini: { alignItems: 'center', gap: 3 },
  miniText: { fontSize: 10, fontWeight: '500', color: 'rgba(255,255,255,0.55)' },
  word: { position: 'absolute', left: 0, bottom: 0, flexDirection: 'row' },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, marginBottom: 18 },
  heroText: { flex: 1 },
  heroTitle: { fontSize: 34, fontWeight: '700', letterSpacing: -0.4 },
  heroStatus: { marginTop: 2, fontSize: 15 },
});
