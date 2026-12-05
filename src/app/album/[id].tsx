import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressScale } from '@/components/press-scale';
import { RecordFlow, TRAY, type FlowItem } from '@/components/record-flow';
import { dateLocale, t } from '@/i18n';
import { loadAlbumBook, type AlbumPage, type Writer } from '@/lib/album-book';
import { goBack } from '@/lib/nav';
import { loadAlbum, type AlbumPhoto, type PhotoAlbum } from '@/lib/photos';
import { colors, fontWeight } from '@/theme';

import { Pressable } from '@/components/pressable';
const text = t.photos;
const book = t.albumBook;

/** A page of the book as a white square card: its words, as on paper */
function PageCard({ page }: { page: AlbumPage }) {
  return (
    <View style={[StyleSheet.absoluteFill, styles.page]}>
      <Text style={styles.pageText} numberOfLines={11}>
        {page.body}
      </Text>
    </View>
  );
}

/**
 * A chapter of photos (prototype ?moments, frame 6): its photos as records on the dark tray, each with the newest
 * note under it; tap the middle one to open it with all its notes. Since Dec 2026 it has a book too (Fotos | Libro):
 * the pages the family wrote, as white square cards in the same 3D flow, whose turn it is, and Escribir.
 * The family's phones and the grandparents'.
 */
export default function AlbumScreen() {
  const { id = '', show } = useLocalSearchParams<{ id: string; show?: 'book' }>();
  const reduce = useReducedMotion();
  const [album, setAlbum] = useState<PhotoAlbum | null>(null);
  const [photos, setPhotos] = useState<AlbumPhoto[]>([]);
  const [tab, setTab] = useState<'photos' | 'book'>(show === 'book' ? 'book' : 'photos');
  const [pages, setPages] = useState<AlbumPage[] | null>(null);
  const [writers, setWriters] = useState<Writer[]>([]);
  const [turn, setTurn] = useState<string | null>(null);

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

  // The book again when coming back from writing a page
  const familyId = album?.familyId;
  useFocusEffect(
    useCallback(() => {
      if (!familyId) return;
      loadAlbumBook(id, familyId)
        .then((b) => {
          setPages(b.pages);
          setWriters(b.writers);
          setTurn(b.turn);
        })
        .catch(() => setPages([]));
    }, [id, familyId]),
  );

  const items: FlowItem[] = photos.map((p) => ({
    id: p.id,
    title: p.note ? `“${p.note.body}”` : (p.caption ?? p.by),
    // the name once: under the note or the caption, or alone as the title
    sub: p.note ? p.note.name : p.caption ? p.by : undefined,
    cover: <Image source={{ uri: p.url, cacheKey: p.path }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />,
  }));

  const pageItems: FlowItem[] = (pages ?? []).map((p) => ({
    id: p.id,
    title: p.author,
    sub: [new Date(p.at).toLocaleDateString(dateLocale, { day: 'numeric', month: 'long' }), p.byHilo ? book.byHilo : null].filter(Boolean).join(' · '),
    cover: <PageCard page={p} />,
  }));

  const turnWriter = writers.find((w) => w.id === turn);
  const write = (page?: string) => router.push({ pathname: '/album/write', params: { id, ...(page ? { page } : {}) } });

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={styles.head}>
        <Pressable onPress={() => goBack('/family/photos')} accessibilityRole="button" hitSlop={12} style={styles.back}>
          <Text style={styles.backText}>‹ {t.common.back}</Text>
        </Pressable>
        {album ? (
          <>
            <Text style={styles.label}>{(tab === 'book' ? book.pages(pages?.length ?? 0) : text.count(photos.length)).toUpperCase()}</Text>
            <Text style={styles.title} accessibilityRole="header">
              {album.title ?? text.chapterN(album.number)}.
            </Text>
          </>
        ) : null}
        {/* Photos | Book */}
        <View style={styles.tabs} accessibilityRole="tablist">
          {(['photos', 'book'] as const).map((k) => (
            <PressScale key={k} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: tab === k }} style={[styles.tab, tab === k && styles.tabOn]}>
              <Text style={[styles.tabText, tab === k && styles.tabTextOn]}>{k === 'photos' ? book.photos : book.book}</Text>
            </PressScale>
          ))}
        </View>
      </View>

      {tab === 'photos' ? (
        items.length ? (
          <View style={styles.flow}>
            <RecordFlow items={items} start={0} onOpen={(i) => router.push({ pathname: '/photo/[id]', params: { id: photos[i].id } })} label={album?.title ?? text.chapterN(album?.number ?? 1)} />
          </View>
        ) : null
      ) : (
        <>
          {pageItems.length ? (
            // the pages pop in as white cards, the newest in front
            <Animated.View key={pageItems.length} entering={reduce ? undefined : FadeIn.duration(260)} style={styles.flow}>
              <RecordFlow items={pageItems} start={pageItems.length - 1} onOpen={(i) => write(pages![i].id)} label={book.book} />
            </Animated.View>
          ) : (
            <View style={styles.emptyWrap}>{pages ? <Text style={styles.empty}>{book.empty}</Text> : null}</View>
          )}
          {pages ? (
            <Animated.View entering={reduce ? undefined : FadeInDown.delay(180).springify().damping(15)} style={styles.foot}>
              {turnWriter ? <Text style={styles.turn}>{turnWriter.me ? book.turnMine : book.turnOther(turnWriter.name)}</Text> : null}
              <PressScale onPress={() => write()} accessibilityRole="button" style={styles.write}>
                <Text style={styles.writeText}>{book.write}</Text>
              </PressScale>
            </Animated.View>
          ) : null}
        </>
      )}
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
  tabs: { flexDirection: 'row', alignSelf: 'flex-start', marginTop: 16, padding: 4, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.1)' },
  tab: { height: 40, paddingHorizontal: 20, borderRadius: 20, justifyContent: 'center' },
  tabOn: { backgroundColor: colors.onAccent },
  tabText: { fontSize: 16, fontWeight: fontWeight.bold, color: 'rgba(255,255,255,0.7)' },
  tabTextOn: { color: colors.ink },
  flow: { flex: 1, marginTop: 8, marginBottom: 12 },
  page: { padding: 18, backgroundColor: colors.background },
  pageText: { fontSize: 15, lineHeight: 21, color: colors.ink },
  emptyWrap: { flex: 1, justifyContent: 'center', paddingHorizontal: 32 },
  empty: { fontSize: 22, lineHeight: 28, fontWeight: fontWeight.bold, textAlign: 'center', color: 'rgba(255,255,255,0.8)' },
  foot: { paddingHorizontal: 24, paddingBottom: 24, gap: 12 },
  turn: { textAlign: 'center', fontSize: 16, fontWeight: fontWeight.semibold, color: 'rgba(255,255,255,0.7)' },
  write: { height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.onAccent },
  writeText: { fontSize: 20, fontWeight: fontWeight.bold, color: colors.ink },
});
