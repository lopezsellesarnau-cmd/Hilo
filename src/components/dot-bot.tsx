import { useId } from 'react';
import { View } from 'react-native';
import Animated, { ZoomIn, ZoomOut } from 'react-native-reanimated';
import Svg, { Circle, Defs, Path, Pattern, Rect } from 'react-native-svg';

import { BOT_BODIES, FACES, type BotShape } from '@/components/live-bot';
import { colors } from '@/theme';

/**
 * Hilo drawn in ink dots, like the StackD paywall's bot: a hex grid of dots filling the body, the two eyes left empty.
 * A new shape springs in over the old one.
 */
export function DotBot({ shape, size }: { shape: BotShape; size: number }) {
  return (
    <View style={{ width: size, height: size }} accessible={false}>
      <Animated.View key={shape} entering={ZoomIn.springify().damping(12)} exiting={ZoomOut.duration(160)} style={{ position: 'absolute', inset: 0 }}>
        <Dots shape={shape} size={size} />
      </Animated.View>
    </View>
  );
}

function Dots({ shape, size }: { shape: BotShape; size: number }) {
  const id = `dots${useId().replace(/:/g, '')}`;
  const body = BOT_BODIES[shape];
  const { w, h, spacing } = FACES.stackd;
  // two dots per tile make a hex grid: 4.4 units apart, radius 1.55
  const G = 4.4;
  const T = G * Math.sqrt(3);
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <Pattern id={id} patternUnits="userSpaceOnUse" width={G} height={T}>
          <Circle cx={G / 2} cy={T / 4} r={1.55} fill={colors.ink} />
          <Circle cx={0} cy={(T * 3) / 4} r={1.55} fill={colors.ink} />
          <Circle cx={G} cy={(T * 3) / 4} r={1.55} fill={colors.ink} />
        </Pattern>
      </Defs>
      <Path d={body.d} fill={`url(#${id})`} />
      {[-1, 1].map((side) => (
        <Rect key={side} x={body.cx + side * spacing - w / 2} y={body.cy - h / 2} width={w} height={h} rx={w / 2} fill={colors.background} />
      ))}
    </Svg>
  );
}
