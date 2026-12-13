import { useEffect } from 'react';
import Animated, { Easing, useAnimatedProps, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { ClipPath, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop, Text as SvgText } from 'react-native-svg';

/**
 * The 3D isometric icons of Health (1.4, sketch ~/hilo/sketches/health-widgets.html): skeuomorphic objects in
 * StackD Finish's palette, each with Hilo's eyes and a soft glow of its colour under it. Drawn in a 100 box.
 * Kept free of app imports so they can go to StackD as they are.
 */

export const HEALTH_COLORS = { cyan: '#5ee7ff', violet: '#a78bfa', pink: '#ff7ab6', amber: '#ffc56b', green: '#3ddc6a', red: '#ff5a4f' };
const INK = '#0d0d0e';
type Props = { size?: number };

const AnimatedRect = Animated.createAnimatedComponent(Rect);

/** Hilo's eyes: two capsules that blink every few seconds */
function Eyes({ x, y, gap, w = 4, h = 9, color = INK }: { x: number; y: number; gap: number; w?: number; h?: number; color?: string }) {
  const reduce = useReducedMotion();
  const open = useSharedValue(1);
  useEffect(() => {
    if (reduce) return;
    const shut = { duration: 90, easing: Easing.out(Easing.quad) };
    // a little different for each icon, so they don't blink together
    open.value = withRepeat(withSequence(withDelay(3600 + Math.random() * 1600, withTiming(0.1, shut)), withTiming(1, shut)), -1, false);
  }, [reduce, open]);
  const props = useAnimatedProps(() => ({ height: h * open.value, y: y + (h * (1 - open.value)) / 2 }));
  return (
    <>
      <AnimatedRect x={x} y={y} width={w} height={h} rx={w / 2} fill={color} animatedProps={props} />
      <AnimatedRect x={x + gap} y={y} width={w} height={h} rx={w / 2} fill={color} animatedProps={props} />
    </>
  );
}

function Glow({ id, color, cy = 85, rx = 33 }: { id: string; color: string; cy?: number; rx?: number }) {
  return (
    <>
      <Defs>
        <RadialGradient id={id} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={color} stopOpacity={0.5} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Ellipse cx={50} cy={cy} rx={rx} ry={7} fill={`url(#${id})`} />
    </>
  );
}

/** The health profile: an ID card, Hilo's face as the photo, a red cross */
export function IdCardIcon({ size = 72 }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id="idcard-card" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#ffa3cf" />
          <Stop offset="0.55" stopColor="#ff7ab6" />
          <Stop offset="1" stopColor="#a78bfa" />
        </LinearGradient>
        <LinearGradient id="idcard-side" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#b0478a" />
          <Stop offset="1" stopColor="#6a4bc4" />
        </LinearGradient>
      </Defs>
      <Glow id="idcard-g" color={HEALTH_COLORS.pink} cy={84} rx={34} />
      <G rotation={-10} origin="50, 50">
        <Rect x={15} y={30} width={72} height={48} rx={9} fill="url(#idcard-side)" />
        <Rect x={13} y={25} width={72} height={48} rx={9} fill="url(#idcard-card)" />
        <Path d="M22 26h54a9 9 0 0 1 9 9v2H13v-2a9 9 0 0 1 9-9Z" fill="#fff" opacity={0.22} />
        <Ellipse cx={33} cy={50} rx={12} ry={12} fill={INK} />
        <Eyes x={28} y={45} gap={7} color="#fff" />
        <Rect x={51} y={42} width={26} height={4.5} rx={2.2} fill="#fff" opacity={0.95} />
        <Rect x={51} y={51} width={18} height={4} rx={2} fill="#fff" opacity={0.6} />
        <Rect x={51} y={59} width={22} height={4} rx={2} fill="#fff" opacity={0.6} />
        <Ellipse cx={70} cy={18} rx={8} ry={8} fill="#fff" />
        <Path d="M68.4 13.5h3.2v3h3v3.2h-3v3h-3.2v-3h-3v-3.2h3z" fill={HEALTH_COLORS.red} />
      </G>
    </Svg>
  );
}

/** Pills: a two-tone capsule, pink and white */
export function CapsuleIcon({ size = 72 }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id="capsule-pink" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#ffb3d6" />
          <Stop offset="0.45" stopColor="#ff7ab6" />
          <Stop offset="1" stopColor="#c94a8a" />
        </LinearGradient>
        <LinearGradient id="capsule-white" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#ffffff" />
          <Stop offset="0.5" stopColor="#ecebf2" />
          <Stop offset="1" stopColor="#b9b8c4" />
        </LinearGradient>
        <ClipPath id="capsule-l">
          <Rect x={14} y={36} width={36} height={28} />
        </ClipPath>
        <ClipPath id="capsule-r">
          <Rect x={50} y={36} width={38} height={28} />
        </ClipPath>
      </Defs>
      <Glow id="capsule-g" color={HEALTH_COLORS.pink} cy={84} rx={30} />
      <G rotation={-32} origin="50, 50">
        <Rect x={16} y={37} width={70} height={26} rx={13} fill="url(#capsule-pink)" clipPath="url(#capsule-l)" />
        <Rect x={16} y={37} width={70} height={26} rx={13} fill="url(#capsule-white)" clipPath="url(#capsule-r)" />
        <Rect x={49} y={37} width={2} height={26} fill="#000" opacity={0.15} />
        <Rect x={22} y={40.5} width={58} height={5} rx={2.5} fill="#fff" opacity={0.55} />
        <Eyes x={27} y={45} gap={8} />
      </G>
    </Svg>
  );
}

/** Weight: an isometric scale with a dial */
export function ScaleIcon({ size = 72 }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id="scale-top" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#d6fbff" />
          <Stop offset="1" stopColor="#7eeeff" />
        </LinearGradient>
      </Defs>
      <Glow id="scale-g" color={HEALTH_COLORS.cyan} cy={86} rx={34} />
      <Path d="M14 52 L50 70 L50 80 L14 62 Z" fill="#2fb8d4" />
      <Path d="M50 70 L86 52 L86 62 L50 80 Z" fill="#1d8fa8" />
      <Path d="M50 34 L86 52 L50 70 L14 52 Z" fill="url(#scale-top)" />
      <Path d="M50 37 L80 52 L50 67 L20 52 Z" fill="#fff" opacity={0.35} />
      <Ellipse cx={50} cy={50} rx={15} ry={7.5} fill={INK} />
      <Ellipse cx={50} cy={50} rx={12} ry={6} fill="#141416" />
      <Path d="M50 50 L57 46" stroke={HEALTH_COLORS.cyan} strokeWidth={2.2} strokeLinecap="round" />
      <Ellipse cx={50} cy={50} rx={1.6} ry={1.6} fill={HEALTH_COLORS.cyan} />
      {/* the eyes on the front left face, skewed with it */}
      <G transform="matrix(1 0.5 0 1 0 0)">
        <Eyes x={26} y={45} gap={7} w={3.5} h={7} />
      </G>
    </Svg>
  );
}

/** Documents: a violet folder with papers sticking out */
export function FolderIcon({ size = 72 }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id="folder-back" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#8f6ff0" />
          <Stop offset="1" stopColor="#5b3fc0" />
        </LinearGradient>
        <LinearGradient id="folder-front" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#d3c5ff" />
          <Stop offset="0.5" stopColor="#a78bfa" />
          <Stop offset="1" stopColor="#7a5ce6" />
        </LinearGradient>
      </Defs>
      <Glow id="folder-g" color={HEALTH_COLORS.violet} cy={86} rx={34} />
      <Path d="M18 30 Q18 26 22 26 L40 26 L46 32 L78 32 Q82 32 82 36 L82 74 Q82 78 78 78 L22 78 Q18 78 18 74 Z" fill="url(#folder-back)" />
      <G rotation={-6} origin="50, 50">
        <Rect x={26} y={22} width={42} height={40} rx={4} fill="#f4f3f8" />
        <Rect x={31} y={29} width={22} height={3.5} rx={1.7} fill={INK} />
        <Rect x={31} y={36} width={31} height={3} rx={1.5} fill="#c9c8d2" />
        <Rect x={31} y={42} width={27} height={3} rx={1.5} fill="#c9c8d2" />
      </G>
      <G rotation={5} origin="50, 50">
        <Rect x={32} y={26} width={40} height={38} rx={4} fill="#fff" />
        <Rect x={37} y={33} width={20} height={3.5} rx={1.7} fill={INK} />
        <Rect x={37} y={40} width={29} height={3} rx={1.5} fill="#d6d5de" />
      </G>
      <Path d="M15 48 Q14.5 44 18.5 44 L81.5 44 Q85.5 44 85 48 L82 75 Q81.5 79 77.5 79 L22.5 79 Q18.5 79 18 75 Z" fill="url(#folder-front)" />
      <Path d="M18 46 L82 46" stroke="#fff" strokeOpacity={0.5} strokeWidth={1.4} />
      <Eyes x={42} y={56} gap={11} />
    </Svg>
  );
}

/** The next visit: a desk calendar with its weekday and day */
export function CalendarIcon({ size = 72, weekday = 'FRI', day = '19' }: Props & { weekday?: string; day?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id="calendar-top" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#ffd896" />
          <Stop offset="1" stopColor="#f0a83a" />
        </LinearGradient>
        <LinearGradient id="calendar-page" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#ffffff" />
          <Stop offset="1" stopColor="#e3e2ea" />
        </LinearGradient>
      </Defs>
      <Glow id="calendar-g" color={HEALTH_COLORS.amber} cy={86} rx={32} />
      <G rotation={-6} origin="50, 52">
        <Rect x={24} y={26} width={56} height={56} rx={11} fill="#9a9aa6" />
        <Rect x={20} y={22} width={56} height={56} rx={11} fill="url(#calendar-page)" />
        <Path d="M31 22 H65 A11 11 0 0 1 76 33 V38 H20 V33 A11 11 0 0 1 31 22 Z" fill="url(#calendar-top)" />
        <SvgText x={48} y={34.5} textAnchor="middle" fontSize={9} fontWeight="700" fill="#fff" letterSpacing={0.5}>
          {weekday}
        </SvgText>
        <SvgText x={48} y={62} textAnchor="middle" fontSize={22} fontWeight="600" fill={INK}>
          {day}
        </SvgText>
        <Eyes x={41} y={66} gap={10} w={3.5} h={7} />
        <Rect x={32} y={18} width={4} height={9} rx={2} fill="#3a3a40" />
        <Rect x={60} y={18} width={4} height={9} rx={2} fill="#3a3a40" />
      </G>
    </Svg>
  );
}
