import { forwardRef } from 'react';
import { Pressable as RNPressable, type PressableProps, type View } from 'react-native';

import { playSound, type SoundName } from '@/lib/sounds';

/**
 * React Native's Pressable with Hilo's tap, for the plain ones (back buttons, links, rows in the book).
 * PressScale has its own. Only something you can press makes a sound; `sound={false}` for none.
 * Added on 2 Dec 2026: the back buttons and the book's rows were silent.
 */
export const Pressable = forwardRef<View, PressableProps & { sound?: SoundName | false }>(function Pressable(
  { sound = 'tap', onPressIn, ...props },
  ref,
) {
  return (
    <RNPressable
      ref={ref}
      {...props}
      onPressIn={(e) => {
        if (sound && (props.onPress || props.onLongPress)) playSound(sound);
        onPressIn?.(e);
      }}
    />
  );
});
