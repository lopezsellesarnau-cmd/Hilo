import { Image } from 'expo-image';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { AlbumCover } from '@/components/album-cover';
import type { AlbumPhoto } from '@/lib/photos';
import { colors, fontWeight } from '@/theme';

type Page = { kind: 'cover' } | { kind: 'photo'; photo: AlbumPhoto } | { kind: 'text'; body: string; by: string };

/**
 * A book's square pages as they will be printed, swiped sideways: the cover, then its photos and written pages in
 * turn (photo, page, photo, page…). Used by the print flow's preview step and the book preview from Libro (1.3).
 */
export function BookPages({ photos, texts, cover, title, subtitle }: { photos: AlbumPhoto[]; texts: { body: string; by: string }[]; cover: string | null; title: string; subtitle: string }) {
  const [side, setSide] = useState(0);
  const pages: Page[] = [{ kind: 'cover' }];
  for (let i = 0; i < Math.max(photos.length, texts.length) && pages.length < 31; i++) {
    if (photos[i]) pages.push({ kind: 'photo', photo: photos[i] });
    if (texts[i]) pages.push({ kind: 'text', ...texts[i] });
  }
  return (
    <View onLayout={(e) => setSide(e.nativeEvent.layout.width)}>
      {side ? (
        <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={{ width: side }}>
          {pages.map((p, i) => (
            <View key={i} style={[styles.page, { width: side, height: side }]}>
              {p.kind === 'cover' ? (
                <View style={[styles.sheet, { width: side - 8, height: side - 8, flex: 0 }]}>
                  <AlbumCover uri={cover} title={title} subtitle={subtitle} />
                </View>
              ) : p.kind === 'photo' ? (
                <View style={[styles.sheet, styles.photoSheet]}>
                  <Image source={{ uri: p.photo.url, cacheKey: p.photo.path }} style={styles.photo} contentFit="cover" />
                </View>
              ) : (
                <View style={[styles.sheet, styles.textSheet]}>
                  <Text style={styles.textBody} numberOfLines={11}>
                    {p.body}
                  </Text>
                  <Text style={styles.textTitle}>{p.by}</Text>
                </View>
              )}
            </View>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 4 },
  sheet: { flex: 1, borderRadius: 20, overflow: 'hidden' },
  photoSheet: { padding: 18, backgroundColor: colors.background },
  photo: { flex: 1, borderRadius: 6 },
  textSheet: { padding: 24, gap: 10, justifyContent: 'space-between', backgroundColor: colors.paper },
  textTitle: { fontSize: 13, fontWeight: fontWeight.bold, letterSpacing: 1, color: colors.muted },
  textBody: { fontSize: 16, lineHeight: 23, color: colors.ink },
});
