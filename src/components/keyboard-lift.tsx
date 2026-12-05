import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedKeyboard, useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Keeps what's inside above the keyboard, moving with it frame by frame (the keyboard's own animation),
 * instead of KeyboardAvoidingView's jump. Use it where a screen has a field and something under it that must
 * stay visible (a send button, the code boxes). The safe area under the screen is already left out.
 * In a sheet, `passThrough` lets a tap on the empty space reach the backdrop (to close it).
 */
export function KeyboardLift({ children, style, passThrough = false }: { children: ReactNode; style?: StyleProp<ViewStyle>; passThrough?: boolean }) {
  const insets = useSafeAreaInsets();
  const keyboard = useAnimatedKeyboard();
  const lift = useAnimatedStyle(() => ({ paddingBottom: Math.max(0, keyboard.height.value - insets.bottom) }));
  // passThrough: taps on its empty space reach what's behind (a sheet's backdrop)
  return (
    <Animated.View style={[{ flex: 1 }, style, lift]} pointerEvents={passThrough ? 'box-none' : 'auto'}>
      {children}
    </Animated.View>
  );
}
