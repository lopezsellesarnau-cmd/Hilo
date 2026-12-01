import { View } from 'react-native';

import { LiveBot } from '@/components/live-bot';

/**
 * The web gets the plain Hilo instead of the dots: Skia on the web needs its own WebAssembly setup,
 * not worth it for one screen (the native one is dot-morph.tsx).
 */
export function DotMorph({ width, height }: { width: number; height: number; words: [string, string] }) {
  return (
    <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }}>
      <LiveBot size={Math.min(width, height) * 0.72} cursor />
    </View>
  );
}
