import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRef, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import Animated, { useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

/**
 * A photo that leans towards your finger, like a record cover you hold (prototype ?moments, made calmer after
 * Arnau's note of 1 Dec 2026): real perspective, a spring that barely overshoots, light that slides across it
 * and a shadow that moves the other way. Left alone it sways a little, so it never looks flat.
 * The whole area around it listens to the finger, not just the photo.
 * With `touch={false}` it only sways (the print on Today's card: a finger there opens the photo).
 */
const SPRING = { damping: 16, stiffness: 140, mass: 1 };
const web = Platform.OS === 'web';

export function TiltPhoto({
  uri,
  size,
  max = 18,
  radius = 22,
  touch = true,
  shadow = 0.55,
  cacheKey,
  style,
  children,
  fill,
  onPress,
  accessibilityLabel,
}: {
  /** a short tap without moving (the tilt still follows the finger) */
  onPress?: () => void;
  accessibilityLabel?: string;
  /** the photo; or leave it out and put anything inside (a page of the album's book) */
  uri?: string;
  children?: ReactNode;
  /** what's behind the content (default: dark, for photos) */
  fill?: string;
  /** The photo's storage path: cached by it, not by its short-lived link */
  cacheKey?: string;
  size: number;
  max?: number;
  radius?: number;
  touch?: boolean;
  /** How dark the shadow is: strong on black pages, lighter on white or grey */
  shadow?: number;
  style?: object;
}) {
  const reduce = useReducedMotion();
  const rx = useSharedValue(0);
  const ry = useSharedValue(0);
  const lift = useSharedValue(1);
  const touching = useSharedValue(0);
  const clock = useSharedValue(0);
  const [area, setArea] = useState({ w: 0, h: 0 });
  // where and when the finger came down, to tell a tap from a drag
  const down = useRef({ x: 0, y: 0, at: 0 });

  useFrameCallback((f) => {
    clock.set(f.timeSinceFirstFrame / 1000);
  }, !reduce);

  const aim = (e: GestureResponderEvent) => {
    if (reduce) return;
    // where the finger is from the photo's centre, -1..1 (beyond the photo it keeps going a little)
    const nx = Math.max(-1.3, Math.min(1.3, (e.nativeEvent.locationX - area.w / 2) / (size / 2)));
    const ny = Math.max(-1.3, Math.min(1.3, (e.nativeEvent.locationY - area.h / 2) / (size / 2)));
    rx.set(withSpring(-ny * max, SPRING));
    ry.set(withSpring(nx * max, SPRING));
  };
  const letGo = () => {
    rx.set(withSpring(0, SPRING));
    ry.set(withSpring(0, SPRING));
    lift.set(withSpring(1, SPRING));
    touching.set(withTiming(0, { duration: 600 }));
  };

  // without the finger it sways more, so the motion shows
  const swayX = touch ? 4 : 7;
  const swayY = touch ? 6 : 10;
  const card = useAnimatedStyle(() => {
    const t = clock.get();
    const calm = 1 - touching.get();
    const x = rx.get() + Math.sin(t * 0.8) * swayX * calm;
    const y = ry.get() + Math.sin(t * 0.55 + 1) * swayY * calm;
    return {
      transform: [{ perspective: size * 2.2 }, { rotateX: `${x}deg` }, { rotateY: `${y}deg` }, { scale: lift.get() }],
      // the shadow moves the other way; not on the web, where an animated shadow comes out hard, without blur
      ...(web ? {} : { shadowOffset: { width: -y * 0.9, height: 18 + x * 0.9 } }),
    };
  });
  const glare = useAnimatedStyle(() => {
    // the light follows the sway too
    const t = clock.get();
    const calm = 1 - touching.get();
    const x = rx.get() + Math.sin(t * 0.8) * swayX * calm;
    const y = ry.get() + Math.sin(t * 0.55 + 1) * swayY * calm;
    const amount = Math.min(1, Math.hypot(x, y) / max);
    return {
      opacity: 0.08 + amount * 0.3,
      transform: [{ translateX: (y / max) * size * 0.35 }, { translateY: (-x / max) * size * 0.35 }],
    };
  });

  return (
    <View
      style={[styles.area, style]}
      onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      pointerEvents={touch ? 'auto' : 'none'}
      onStartShouldSetResponder={() => touch}
      onMoveShouldSetResponder={() => touch}
      accessible={onPress ? true : undefined}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={accessibilityLabel}
      onAccessibilityTap={onPress}
      onResponderGrant={(e) => {
        down.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, at: Date.now() };
        touching.set(withTiming(1, { duration: 150 }));
        lift.set(withSpring(1.03, SPRING));
        aim(e);
      }}
      onResponderMove={aim}
      onResponderRelease={(e) => {
        letGo();
        const d = down.current;
        if (onPress && Date.now() - d.at < 400 && Math.hypot(e.nativeEvent.pageX - d.x, e.nativeEvent.pageY - d.y) < 10) onPress();
      }}
      onResponderTerminate={letGo}>
      <Animated.View style={[styles.card, { width: size, height: size, borderRadius: radius, shadowOpacity: shadow }, card]}>
        <View style={[styles.clip, { borderRadius: radius }, fill ? { backgroundColor: fill } : null]}>
          {uri ? <Image source={{ uri, cacheKey }} style={styles.image} contentFit="cover" transition={250} /> : children}
          {/* the light: a soft white band that slides the other way from the tilt */}
          <Animated.View pointerEvents="none" style={[styles.glare, { width: size * 2, height: size * 2, left: -size / 2, top: -size / 2 }, glare]}>
            <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.9)', 'rgba(255,255,255,0)']} start={{ x: 0.2, y: 0.2 }} end={{ x: 0.8, y: 0.8 }} style={StyleSheet.absoluteFill} />
          </Animated.View>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  area: { alignItems: 'center', justifyContent: 'center' },
  card: { shadowColor: '#000', shadowRadius: 32 },
  clip: { flex: 1, overflow: 'hidden', backgroundColor: '#1c1c1c', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.14)' },
  image: { width: '100%', height: '100%' },
  glare: { position: 'absolute' },
});
