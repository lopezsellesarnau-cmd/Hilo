import { BlurMask, Canvas, LinearGradient, Mask, Rect, RoundedRect, vec } from '@shopify/react-native-skia';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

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

const styles = StyleSheet.create({ word: { position: 'absolute', left: 0, bottom: 0, flexDirection: 'row' } });
