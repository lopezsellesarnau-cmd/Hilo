import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { useReducedMotion, ZoomIn } from 'react-native-reanimated';

import { NewBookSheet } from '@/components/bubble-sheet';
import { PressScale } from '@/components/press-scale';
import { toast } from '@/components/toast';
import { WideFrame } from '@/components/wide-split';
import { t } from '@/i18n';
import { createBook, loadBooks, type BookCard } from '@/lib/album-book';
import { isGrandparent, useMe } from '@/lib/me';
import { albumItems, PRINT_MIN } from '@/lib/print';
import { loadAlbums, loadPhotos, type PhotoAlbum, type PhotoTile } from '@/lib/photos';
import { selectedSenior, seniorId } from '@/lib/grandparents';
import { colors, fontWeight, spacing } from '@/theme';

const text = t.photos;
const GAP = 8;

/**
 * Fotos: the family's photos (plan: vault Senior-App/17-fotos-plan). Share one, see how many more make the next
 * chapter, and the latest photos in a grid (the new ones marked). Each opens its page with the notes.
 */
export default function PhotosScreen() {
  const grandparent = isGrandparent(useMe());
  const { width } = useWindowDimensions();
  const [tiles, setTiles] = useState<PhotoTile[] | null>(null);
  const [toChapter, setToChapter] = useState(10);
  const [her, setHer] = useState('');
  const [albums, setAlbums] = useState<PhotoAlbum[]>([]);
  const [books, setBooks] = useState<BookCard[]>([]);
  const [naming, setNaming] = useState(false);
  // photos and pages: the printed album unlocks at PRINT_MIN
  const [items, setItems] = useState(0);
  const reduce = useReducedMotion();
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [{ tiles: list, toChapter: left }, { data: senior }, chapters] = await Promise.all([
      loadPhotos(),
      selectedSenior('display_name'),
      loadAlbums().catch(() => []),
    ]);
    setAlbums(chapters);
    setTiles(list);
    loadBooks()
      .then(setBooks)
      .catch(() => setBooks([]));
    albumItems()
      .then(setItems)
      .catch(() => {});
    setToChapter(left);
    setHer(senior?.display_name ?? '');
  }, []);

  // Fresh every time the tab opens: a photo shared from another phone, notes added
  useFocusEffect(
    useCallback(() => {
      load().catch(() => setTiles((x) => x ?? []));
    }, [load]),
  );

  // photos and books together, newest first
  const grid: (PhotoTile | BookCard)[] = [...(tiles ?? []), ...books].sort((a, b) => b.at.localeCompare(a.at));

  // "+ Libro": the book is made for the grandparent shown, and its card appears in the grid
  const makeBook = async (title: string) => {
    const who = await seniorId();
    if (!who) return false;
    try {
      await createBook(who, title);
    } catch {
      toast.error(t.common.saveFailed);
      return false;
    }
    toast(t.albumBook.created);
    setBooks(await loadBooks().catch(() => books));
    return true;
  };

  const refresh = async () => {
    setRefreshing(true);
    await load().catch(() => {});
    setRefreshing(false);
  };

  // two photos a row, filling the column
  const inner = Math.min(width, spacing.contentMax) - spacing.screenX * 2;
  const side = Math.floor((inner - GAP) / 2);
  const filled = 10 - toChapter;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <WideFrame>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={styles.screen}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.ink} />}>
          <Text style={styles.title} accessibilityRole="header">
            {text.tab}
          </Text>

          {/* ten dots: how far the next chapter of photos is */}
          <View style={styles.chapter} accessible accessibilityLabel={`${t.sharePhoto.toChapter(toChapter)}. ${text.every}`}>
            <View style={styles.dots}>
              {Array.from({ length: 10 }, (_, i) => (
                <View key={i} style={[styles.dot, i < filled && styles.dotOn]} />
              ))}
            </View>
            <Text style={styles.chapterText}>{t.sharePhoto.toChapter(toChapter)}</Text>
          </View>

          {/* A grandparent looks and leaves notes; sharing photos is the family's for now (members-only upload) */}
          {/* Two big halves: a photo, or a new book */}
          <View style={styles.actions}>
            {grandparent ? null : (
              <PressScale onPress={() => router.push('/share-photo')} accessibilityRole="button" accessibilityLabel={text.share} style={[styles.action, { height: Math.round(side * 0.62) }]}>
                <Text style={styles.actionPlus}>+</Text>
                <Text style={styles.actionText} numberOfLines={1}>
                  {t.albumBook.photoLabel}
                </Text>
              </PressScale>
            )}
            {/* a new book with its name: it shows in the grid as a card, like the photos */}
            <PressScale onPress={() => setNaming(true)} accessibilityRole="button" style={[styles.action, { height: Math.round(side * 0.62) }]}>
              <Text style={styles.actionPlus}>+</Text>
              <Text style={styles.actionText} numberOfLines={1}>
                {t.albumBook.bookLabel}
              </Text>
            </PressScale>
          </View>
          <NewBookSheet open={naming} onClose={() => setNaming(false)} onCreate={makeBook} />

          {tiles && !tiles.length ? <Text style={styles.empty}>{text.empty(her)}</Text> : null}

          {/* the chapters of 10, newest first, one row that scrolls sideways */}
          {albums.length ? (
            <>
              <Text style={styles.label}>{text.chapters}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.albums} style={styles.albumsRow}>
                {[...albums].reverse().map((a) => (
                  <PressScale key={a.id} onPress={() => router.push({ pathname: '/album/[id]', params: { id: a.id } })} accessibilityRole="button" style={styles.album}>
                    <Image source={{ uri: a.cover, cacheKey: a.coverPath }} style={styles.image} contentFit="cover" transition={200} />
                    <View style={styles.albumLabel}>
                      <Text style={styles.albumTitle} numberOfLines={1}>
                        {a.title ?? text.chapterN(a.number)}
                      </Text>
                      <Text style={styles.albumCount}>{text.count(10)}</Text>
                    </View>
                  </PressScale>
                ))}
              </ScrollView>
            </>
          ) : null}

          <View style={styles.grid}>
            {grid.map((p) =>
              'pages' in p ? (
                // a book, as a paper card among the photos; a new one pops in
                <Animated.View key={p.id} entering={reduce ? undefined : ZoomIn.springify().damping(13)}>
                  <PressScale
                    onPress={() => router.push({ pathname: '/album/[id]', params: { id: p.id, show: 'book' } })}
                    accessibilityRole="button"
                    accessibilityLabel={`${t.albumBook.book}: ${p.title}`}
                    style={[styles.tile, styles.bookTile, { width: side, height: side }]}>
                    <Text style={styles.bookLabel}>{t.albumBook.book.toUpperCase()}</Text>
                    <Text style={styles.bookTitle} numberOfLines={2}>
                      {p.title}
                    </Text>
                    <Text style={styles.bookFirst} numberOfLines={3}>
                      {p.first ?? ''}
                    </Text>
                    <Text style={styles.bookPages}>{t.albumBook.pages(p.pages)}</Text>
                  </PressScale>
                </Animated.View>
              ) : (
              <PressScale
                key={p.id}
                onPress={() => router.push({ pathname: '/photo/[id]', params: { id: p.id } })}
                accessibilityRole="button"
                accessibilityLabel={`${p.fresh ? `${text.fresh}. ` : ''}${text.notes(p.notes)}`}
                style={[styles.tile, { width: side, height: side }]}>
                <Image source={{ uri: p.url, cacheKey: p.path }} style={styles.image} contentFit="cover" transition={200} />
                {p.fresh ? (
                  <View style={styles.fresh}>
                    <Text style={styles.freshText}>{text.fresh}</Text>
                  </View>
                ) : null}
                {p.notes ? (
                  <View style={styles.count}>
                    <Text style={styles.countText}>{text.notes(p.notes)}</Text>
                  </View>
                ) : null}
              </PressScale>
              ),
            )}
          </View>

          {/* The printed album: grey and locked until the family has 30 photos and pages, then black */}
          {grandparent ? null : (
            <PressScale
              onPress={items >= PRINT_MIN ? () => router.push('/print') : undefined}
              accessibilityRole="button"
              accessibilityState={{ disabled: items < PRINT_MIN }}
              accessibilityHint={items < PRINT_MIN ? t.print.lockedHint(PRINT_MIN - items) : undefined}
              style={[styles.print, items < PRINT_MIN && styles.printLocked]}>
              <Text style={[styles.printText, items < PRINT_MIN && styles.printTextLocked]}>{t.print.button}</Text>
              {items < PRINT_MIN ? <Text style={styles.printCount}>🔒 {t.print.locked(items, PRINT_MIN)}</Text> : <Text style={styles.printArrow}>›</Text>}
            </PressScale>
          )}
          {!grandparent && items < PRINT_MIN ? <Text style={styles.printHint}>{t.print.lockedHint(PRINT_MIN - items)}</Text> : null}
        </ScrollView>
      </WideFrame>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  screen: {
    width: '100%',
    maxWidth: spacing.contentMax,
    alignSelf: 'center',
    paddingHorizontal: spacing.screenX,
    paddingTop: spacing.screenTop + spacing.tabsTop,
    paddingBottom: 48,
    gap: 14,
  },
  title: { fontSize: 44, fontWeight: fontWeight.heavy, letterSpacing: -1.4, color: colors.ink },
  chapter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  dots: { flexDirection: 'row', gap: 4 },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2.5, borderColor: 'rgba(17,17,17,0.15)' },
  dotOn: { borderColor: colors.ink, backgroundColor: colors.ink },
  chapterText: { flexShrink: 1, fontSize: 14, fontWeight: fontWeight.bold, color: colors.ink, textAlign: 'right' },
  print: { marginTop: 24, height: 64, borderRadius: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, backgroundColor: colors.ink },
  printLocked: { backgroundColor: colors.surface },
  printText: { fontSize: 19, fontWeight: fontWeight.bold, color: colors.onAccent },
  printTextLocked: { color: colors.muted },
  printCount: { fontSize: 15, fontWeight: fontWeight.bold, color: colors.muted },
  printArrow: { fontSize: 28, lineHeight: 30, fontWeight: fontWeight.bold, color: colors.onAccent },
  printHint: { marginTop: 8, textAlign: 'center', fontSize: 14, color: colors.muted },
  actions: { flexDirection: 'row', gap: GAP },
  action: { flex: 1, borderRadius: 28, padding: 18, justifyContent: 'space-between', backgroundColor: colors.ink },
  actionPlus: { fontSize: 40, lineHeight: 42, fontWeight: fontWeight.bold, color: colors.onAccent },
  actionText: { fontSize: 22, fontWeight: fontWeight.heavy, letterSpacing: -0.4, color: colors.onAccent },
  flex: { flex: 1 },
  bookTile: { padding: 16, backgroundColor: colors.paper, borderWidth: 1, borderColor: 'rgba(0,0,0,0.06)' },
  bookLabel: { fontSize: 11, fontWeight: fontWeight.bold, letterSpacing: 1, color: colors.muted },
  bookTitle: { marginTop: 6, fontSize: 20, lineHeight: 23, fontWeight: fontWeight.heavy, letterSpacing: -0.4, color: colors.ink },
  bookFirst: { flex: 1, marginTop: 6, fontSize: 13, lineHeight: 17, color: colors.muted },
  bookPages: { fontSize: 13, fontWeight: fontWeight.semibold, color: colors.ink },
  share: { height: 60, borderRadius: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: colors.ink },
  shareText: { fontSize: 19, fontWeight: fontWeight.bold, color: colors.onAccent },
  empty: { fontSize: 16, lineHeight: 22, color: colors.muted, paddingHorizontal: 4 },
  label: { marginTop: 4, fontSize: 13, fontWeight: fontWeight.bold, letterSpacing: 0.6, color: colors.muted },
  albumsRow: { marginHorizontal: -spacing.screenX },
  albums: { gap: 10, paddingHorizontal: spacing.screenX },
  album: { width: 150, height: 190, borderRadius: 24, overflow: 'hidden', backgroundColor: colors.ink },
  albumLabel: { position: 'absolute', left: 10, right: 10, bottom: 10, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.94)' },
  albumTitle: { fontSize: 15, fontWeight: fontWeight.bold, color: colors.ink },
  albumCount: { fontSize: 12, color: colors.muted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: { borderRadius: 22, overflow: 'hidden', backgroundColor: colors.surface },
  image: { width: '100%', height: '100%' },
  fresh: { position: 'absolute', top: 10, left: 10, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.ink },
  freshText: { fontSize: 12, fontWeight: fontWeight.bold, color: colors.onAccent },
  count: { position: 'absolute', bottom: 10, left: 10, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.92)' },
  countText: { fontSize: 12, fontWeight: fontWeight.bold, color: colors.ink },
});
