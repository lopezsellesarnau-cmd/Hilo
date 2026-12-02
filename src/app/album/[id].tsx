import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RecordFlow, TRAY, type FlowItem } from '@/components/record-flow';
import { t } from '@/i18n';
import { goBack } from '@/lib/nav';
import { loadAlbum, type AlbumPhoto, type PhotoAlbum } from '@/lib/photos';
import { colors, fontWeight } from '@/theme';

import { Pressable } from '@/components/pressable';
const text = t.photos;

/**
 * A chapter of photos (prototype ?moments, frame 6): its 10 photos as records on the dark tray, like her book,
 * each with the newest note under it. Tap the middle one to open it with all its notes. The family's phones and hers.
 */
export default function AlbumScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const [album, setAlbum] = useState<PhotoAlbum | null>(null);
  const [photos, setPhotos] = useState<AlbumPhoto[]>([]);

  useEffect(() => {
    loadAlbum(id)
      .then((a) => {
        setAlbum(a.album);
        setPhotos(a.photos);
      })
      .catch(() => {});
    setStatusBarStyle('light');
    return () => setStatusBarStyle('dark');
  }, [id]);

  const items: FlowItem[] = photos.map((p) => ({
    id: p.id,
    title: p.note ? `“${p.note.body}”` : (p.caption ?? p.by),
    // the name once: under the note or the caption, or alone as the title
    sub: p.note ? p.note.name : p.caption ? p.by : undefined,
    cover: <Image source={{ uri: p.url, cacheKey: p.path }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />,
  }));

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={styles.head}>
        <Pressable onPress={() => goBack('/family/photos')} accessibilityRole="button" hitSlop={12} style={styles.back}>
          <Text style={styles.backText}>‹ {t.common.back}</Text>
        </Pressable>
        {album ? (
          <>
            <Text style={styles.label}>{text.count(photos.length).toUpperCase()}</Text>
            <Text style={styles.title} accessibilityRole="header">
              {album.title ?? text.chapterN(album.number)}.
            </Text>
          </>
        ) : null}
      </View>
      {items.length ? (
        <View style={styles.flow}>
          <RecordFlow items={items} start={0} onOpen={(i) => router.push({ pathname: '/photo/[id]', params: { id: photos[i].id } })} label={album?.title ?? text.chapterN(album?.number ?? 1)} />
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
  label: { marginTop: 12, fontSize: 13, fontWeight: fontWeight.semibold, letterSpacing: 1, color: 'rgba(255,255,255,0.45)' },
  title: { marginTop: 6, fontSize: 52, lineHeight: 54, fontWeight: fontWeight.bold, letterSpacing: -2.4, color: colors.onAccent },
  flow: { flex: 1, marginTop: 8, marginBottom: 24 },
});
