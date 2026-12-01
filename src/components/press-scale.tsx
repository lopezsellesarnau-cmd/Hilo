import type { ReactNode } from 'react';
import type { PressableProps, StyleProp, ViewStyle } from 'react-native';
import { Pressable } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { playSound, type SoundName } from '@/lib/sounds';

type Props = Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  /** Style of the outer touch area, e.g. flex: 1 to share a row */
  containerStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
  /** Also fade the background colour when the style changes (e.g. white → black) */
  animateColor?: boolean;
  /** The sound when pressed. Default 'tap'; false for none. */
  sound?: SoundName | false;
};

/**
 * Pressable that shrinks a little while pressed and springs back.
 * One feel (and one sound) for every button in the app. Respects "Reduce Motion".
 */
export function PressScale({ style, containerStyle, children, animateColor = false, sound = 'tap', onPressIn, ...props }: Props) {
  const reduceMotion = useReducedMotion();
  return (
    <Pressable
      {...props}
      // on press-in, not on press: the sound lands with the finger
      onPressIn={(e) => {
        if (sound) playSound(sound);
        onPressIn?.(e);
      }}
      style={containerStyle}>
      {({ pressed }) => (
        <Animated.View
          style={[
            style,
            !reduceMotion && pressed && { transform: [{ scale: 0.97 }] },
            animateColor
              ? {
                  transitionProperty: ['transform', 'backgroundColor'],
                  transitionDuration: ['150ms', '300ms'],
                  transitionTimingFunction: 'ease-out',
                }
              : { transitionProperty: 'transform', transitionDuration: '150ms', transitionTimingFunction: 'ease-out' },
          ]}>
          {children}
        </Animated.View>
      )}
    </Pressable>
  );
}
