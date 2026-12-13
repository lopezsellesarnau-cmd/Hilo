import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { DotBot } from '@/components/dot-bot';
import { colors, fontWeight } from '@/theme';

/**
 * A printed album's cover: their own photo (or ink), the title and subtitle, and Hilo's bot small in the lower right
 * as a watermark. Fills its parent; type and bot scale with its width. Used by the print flow and the Libro tab.
 * `bare`: the photo and the bot only, where the title is already written under the card (Libro's flow).
 */
export function AlbumCover({ uri, cacheKey, title, subtitle, bare }: { uri: string | null; cacheKey?: string; title: string; subtitle?: string | null; bare?: boolean }) {
  const [w, setW] = useState(0);
  const k = w / 300;
  return (
    <View style={[StyleSheet.absoluteFill, styles.cover, { padding: Math.round(22 * k) }]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {uri ? <Image source={{ uri, cacheKey }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} /> : null}
      {w ? (
        <>
          {bare ? null : (
            <Text style={[styles.title, { fontSize: Math.round(34 * k), lineHeight: Math.round(36 * k), paddingRight: Math.round(30 * k) }]} numberOfLines={2}>
              {title}
            </Text>
          )}
          {!bare && subtitle ? <Text style={[styles.sub, { fontSize: Math.round(16 * k), marginTop: Math.round(6 * k) }]}>{subtitle}</Text> : null}
          <View style={[styles.watermark, { right: Math.round(12 * k), bottom: Math.round(12 * k) }]} accessible={false}>
            <DotBot shape="circle" size={Math.max(12, Math.round(w * 0.07))} />
          </View>
        </>
      ) : null}
    </View>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.35)', textShadowOffset: { width: 0, height: 1 } };
const styles = StyleSheet.create({
  cover: { justifyContent: 'flex-end', backgroundColor: colors.ink },
  title: { fontWeight: fontWeight.heavy, letterSpacing: -1, color: colors.onAccent, ...shadow, textShadowRadius: 8 },
  sub: { fontWeight: fontWeight.semibold, color: colors.onAccent, ...shadow, textShadowRadius: 6 },
  watermark: { position: 'absolute', opacity: 0.9 },
});
