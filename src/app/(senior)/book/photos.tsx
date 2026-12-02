import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RecordFlow, TRAY, type FlowItem } from '@/components/record-flow';
import { t } from '@/i18n';
import { goBack } from '@/lib/nav';
import { loadAlbums, type PhotoAlbum } from '@/lib/photos';
import { colors, fontSize, fontWeight } from '@/theme';

import { Pressable } from '@/components/pressable';
const text = t.photos;

/** Her shelf of the family's photos, in her book: the chapters of 10 as records, the newest in the middle. */
export default function HerPhotosScreen() {
  const [albums, setAlbums] = useState<PhotoAlbum[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      loadAlbums()
        .then(setAlbums)
        .catch(() => setAlbums([]));
      setStatusBarStyle('light');
      return () => setStatusBarStyle('dark');
    }, []),
  );

  const items: FlowItem[] = (albums ?? []).map((a) => ({
    id: a.id,
    title: a.title ?? text.chapterN(a.number),
    sub: text.count(10),
    cover: <Image source={{ uri: a.cover, cacheKey: a.coverPath }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />,
  }));

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={styles.head}>
        <Pressable onPress={() => goBack('/book')} accessibilityRole="button" hitSlop={12} style={styles.back}>
          <Text style={styles.backText}>‹ {t.book.back}</Text>
        </Pressable>
        <Text style={styles.title} accessibilityRole="header">
          {text.shelf}.
        </Text>
        <Text style={styles.count}>{text.shelfHint}</Text>
      </View>
      {albums && !albums.length ? <Text style={styles.note}>{text.noChapters}</Text> : null}
      {items.length ? (
        <View style={styles.flow}>
          <RecordFlow key={items.length} items={items} start={items.length - 1} onOpen={(i) => router.push({ pathname: '/album/[id]', params: { id: items[i].id } })} label={text.shelf} />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: TRAY },
  head: { paddingHorizontal: 24, paddingTop: 8 },
  back: { alignSelf: 'flex-start', paddingVertical: 8 },
  backText: { fontSize: 20, fontWeight: fontWeight.semibold, color: 'rgba(255,255,255,0.55)' },
  title: { marginTop: 12, fontSize: 48, lineHeight: 50, fontWeight: fontWeight.bold, letterSpacing: -2, color: colors.onAccent },
  count: { marginTop: 8, fontSize: 20, lineHeight: 26, fontWeight: fontWeight.semibold, color: 'rgba(255,255,255,0.55)' },
  note: { marginTop: 40, paddingHorizontal: 24, fontSize: fontSize.talk, lineHeight: 30, fontWeight: fontWeight.semibold, color: 'rgba(255,255,255,0.7)' },
  flow: { flex: 1, marginTop: 8, marginBottom: 24 },
});
