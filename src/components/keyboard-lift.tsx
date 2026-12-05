import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedKeyboard, useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Keeps what's inside above the keyboard, moving with it frame by frame (the keyboard's own animation),
 * instead of KeyboardAvoidingView's jump. Use it where a screen has a field and something under it that must
 * stay visible (a send button, the code boxes). The safe area under the screen is already left out.
 */
export function KeyboardLift({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const insets = useSafeAreaInsets();
  const keyboard = useAnimatedKeyboard();
  const lift = useAnimatedStyle(() => ({ paddingBottom: Math.max(0, keyboard.height.value - insets.bottom) }));
  return <Animated.View style={[{ flex: 1 }, style, lift]}>{children}</Animated.View>;
}
