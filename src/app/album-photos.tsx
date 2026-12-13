import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { useReducedMotion, ZoomIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { NewBookSheet } from '@/components/bubble-sheet';
import { PressScale } from '@/components/press-scale';
import { toast } from '@/components/toast';
import { WideFrame } from '@/components/wide-split';
import { t } from '@/i18n';
import { BOOK_SIZE, bookToPrint, createBook, currentBook, loadAlbumBook, type AlbumPage, type CurrentBook } from '@/lib/album-book';
import { seniorId } from '@/lib/grandparents';
import { isGrandparent, useMe } from '@/lib/me';
import { loadAlbum, type AlbumPhoto } from '@/lib/photos';
import { colors, fontWeight, spacing } from '@/theme';
import { goBack } from '@/lib/nav';
import { Pressable } from '@/components/pressable';

const text = t.photos;
const book = t.albumBook;
const GAP = 8;

type Item = { kind: 'photo'; photo: AlbumPhoto } | { kind: 'page'; page: AlbumPage };

/**
 * The album in progress (1.4: Fotos is no longer a tab; it opens from its card in Libro, or "+" there for a new one).
 * Fotos (Dec 2026, Arnau): the book in progress. A book comes first ("+ Nuevo libro", with a name); then every
 * photo ("+ Foto") and written page ("+ Texto") goes into it, together in the grid. At 30 it closes, this page
 * empties for the next one, and the closed one waits in Libro to be printed ("Imprimir" at the bottom).
 */
export default function PhotosScreen() {
  const grandparent = isGrandparent(useMe());
  const reduce = useReducedMotion();
  const { width } = useWindowDimensions();
  const [current, setCurrent] = useState<CurrentBook | null | undefined>(undefined);
  const [items, setItems] = useState<Item[]>([]);
  const [printable, setPrintable] = useState<{ id: string; title: string } | null>(null);
  const [naming, setNaming] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [b, ready] = await Promise.all([currentBook(), bookToPrint().catch(() => null)]);
    setCurrent(b);
    setPrintable(ready);
    if (!b) return setItems([]);
    const [{ photos }, { pages }] = await Promise.all([loadAlbum(b.id), loadAlbumBook(b.id, b.familyId)]);
    // photos and pages together, newest first
    const all: (Item & { at: string })[] = [
      ...photos.map((p) => ({ kind: 'photo' as const, photo: p, at: p.at })),
      ...pages.map((p) => ({ kind: 'page' as const, page: p, at: p.at })),
    ];
    setItems(all.sort((x, y) => y.at.localeCompare(x.at)));
  }, []);

  // Fresh every time the tab opens: a photo or a page added from another phone
  useFocusEffect(
    useCallback(() => {
      load().catch(() => setCurrent(null));
    }, [load]),
  );
  const refresh = async () => {
    setRefreshing(true);
    await load().catch(() => {});
    setRefreshing(false);
  };

  // "+ Nuevo libro": named, it becomes the book in progress
  const makeBook = async (title: string) => {
    const who = await seniorId();
    if (!who) return false;
    try {
      await createBook(who, title);
    } catch {
      toast.error(t.common.saveFailed);
      return false;
    }
    toast(book.created);
    await load().catch(() => {});
    return true;
  };

  // two tiles a row, filling the column
  const inner = Math.min(width, spacing.contentMax) - spacing.screenX * 2;
  const side = Math.floor((inner - GAP) / 2);
  const count = current?.count ?? 0;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <WideFrame>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={styles.screen}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.ink} />}>
          <Pressable onPress={() => goBack('/family/book')} accessibilityRole="button" hitSlop={12} style={styles.back}>
            <Text style={styles.backText}>‹ {t.familyBook.tab}</Text>
          </Pressable>

          {current ? (
            <>
              {/* the book in progress: its name and how full it is */}
              <View style={styles.head} accessible accessibilityLabel={book.inBook(current.title, count, BOOK_SIZE)}>
                <Text style={styles.label}>{book.inProgress}</Text>
                <Text style={styles.bookName} numberOfLines={2}>
                  {current.title}
                </Text>
                <View style={styles.progress}>
                  <View style={styles.bar}>
                    <View style={[styles.barOn, { width: `${Math.min(100, (count / BOOK_SIZE) * 100)}%` }]} />
                  </View>
                  <Text style={styles.count}>
                    {count} / {BOOK_SIZE}
                  </Text>
                </View>
              </View>

              {/* Two big halves: a photo, or a written page, into this book */}
              <View style={styles.actions}>
                {grandparent ? null : (
                  <PressScale onPress={() => router.push('/share-photo')} accessibilityRole="button" accessibilityLabel={text.share} style={[styles.action, { height: Math.round(side * 0.62) }]}>
                    <Text style={styles.actionPlus}>+</Text>
                    <Text style={styles.actionText}>{book.photoLabel}</Text>
                  </PressScale>
                )}
                <PressScale onPress={() => router.push({ pathname: '/album/write', params: { id: current.id } })} accessibilityRole="button" style={[styles.action, { height: Math.round(side * 0.62) }]}>
                  <Text style={styles.actionPlus}>+</Text>
                  <Text style={styles.actionText}>{book.textLabel}</Text>
                </PressScale>
              </View>

              <View style={styles.grid}>
                {items.map((it) =>
                  it.kind === 'photo' ? (
                    <Animated.View key={it.photo.id} entering={reduce ? undefined : ZoomIn.springify().damping(13)}>
                      <PressScale onPress={() => router.push({ pathname: '/photo/[id]', params: { id: it.photo.id } })} accessibilityRole="button" accessibilityLabel={it.photo.caption ?? it.photo.by} style={[styles.tile, { width: side, height: side }]}>
                        <Image source={{ uri: it.photo.url, cacheKey: it.photo.path }} style={styles.image} contentFit="cover" transition={200} />
                      </PressScale>
                    </Animated.View>
                  ) : (
                    // a written page, as paper among the photos
                    <Animated.View key={it.page.id} entering={reduce ? undefined : ZoomIn.springify().damping(13)}>
                      <PressScale onPress={() => router.push({ pathname: '/album/[id]', params: { id: current.id, show: 'book' } })} accessibilityRole="button" accessibilityLabel={`${book.book}. ${it.page.author}`} style={[styles.tile, styles.pageTile, { width: side, height: side }]}>
                        <Text style={styles.pageText} numberOfLines={6}>
                          {it.page.body}
                        </Text>
                        <Text style={styles.pageBy} numberOfLines={1}>
                          {it.page.author}
                        </Text>
                      </PressScale>
                    </Animated.View>
                  ),
                )}
              </View>
            </>
          ) : current === null && !grandparent ? (
            // no book in progress: the first step is its name
            <PressScale onPress={() => setNaming(true)} accessibilityRole="button" style={[styles.action, styles.newBook]}>
              <Text style={styles.actionPlus}>+</Text>
              <View style={styles.newBookText}>
                <Text style={styles.actionText}>{book.newBookCard}</Text>
                <Text style={styles.newBookHint}>{book.newBookHint}</Text>
              </View>
            </PressScale>
          ) : null}

          {/* The printed album: black for a full book (30) waiting to be printed, grey and locked otherwise */}
          {grandparent ? null : printable ? (
            <PressScale onPress={() => router.push({ pathname: '/print', params: { book: printable.id } })} accessibilityRole="button" style={styles.print}>
              <Text style={styles.printText} numberOfLines={1}>
                {book.printBook(printable.title)}
              </Text>
              <Text style={styles.printArrow}>›</Text>
            </PressScale>
          ) : current ? (
            <>
              <View style={[styles.print, styles.printLocked]} accessible accessibilityLabel={t.print.lockedHint(BOOK_SIZE - count)}>
                <Text style={[styles.printText, styles.printTextLocked]}>{t.print.button}</Text>
                <Text style={styles.printCount}>🔒 {t.print.locked(count, BOOK_SIZE)}</Text>
              </View>
              <Text style={styles.printHint}>{t.print.lockedHint(BOOK_SIZE - count)}</Text>
            </>
          ) : null}
        </ScrollView>
      </WideFrame>
      <NewBookSheet open={naming} onClose={() => setNaming(false)} onCreate={makeBook} />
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
    paddingTop: 8,
    paddingBottom: 48,
    gap: 14,
  },
  back: { alignSelf: 'flex-start', paddingVertical: 4 },
  backText: { fontSize: 17, fontWeight: fontWeight.semibold, color: colors.muted },
  head: { gap: 6 },
  label: { fontSize: 12, fontWeight: fontWeight.bold, letterSpacing: 1, color: colors.muted },
  bookName: { fontSize: 28, lineHeight: 31, fontWeight: fontWeight.heavy, letterSpacing: -0.8, color: colors.ink },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  bar: { flex: 1, height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: colors.surface },
  barOn: { height: 10, borderRadius: 5, backgroundColor: colors.ink },
  count: { fontSize: 15, fontWeight: fontWeight.bold, color: colors.ink, fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', gap: GAP },
  action: { flex: 1, borderRadius: 28, padding: 18, justifyContent: 'space-between', backgroundColor: colors.ink },
  actionPlus: { fontSize: 40, lineHeight: 42, fontWeight: fontWeight.bold, color: colors.onAccent },
  actionText: { fontSize: 22, fontWeight: fontWeight.heavy, letterSpacing: -0.4, color: colors.onAccent },
  newBook: { minHeight: 190 },
  newBookText: { gap: 6 },
  newBookHint: { fontSize: 15, lineHeight: 21, color: 'rgba(255,255,255,0.7)' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: { borderRadius: 22, overflow: 'hidden', backgroundColor: colors.surface },
  image: { width: '100%', height: '100%' },
  pageTile: { padding: 16, justifyContent: 'space-between', backgroundColor: colors.paper, borderWidth: 1, borderColor: 'rgba(0,0,0,0.06)' },
  pageText: { flex: 1, fontSize: 14, lineHeight: 19, color: colors.ink },
  pageBy: { fontSize: 12, fontWeight: fontWeight.semibold, color: colors.muted },
  print: { marginTop: 24, height: 64, borderRadius: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 24, backgroundColor: colors.ink },
  printLocked: { backgroundColor: colors.surface },
  printText: { flexShrink: 1, fontSize: 19, fontWeight: fontWeight.bold, color: colors.onAccent },
  printTextLocked: { color: colors.muted },
  printCount: { fontSize: 15, fontWeight: fontWeight.bold, color: colors.muted },
  printArrow: { fontSize: 28, lineHeight: 30, fontWeight: fontWeight.bold, color: colors.onAccent },
  printHint: { marginTop: -4, textAlign: 'center', fontSize: 14, color: colors.muted },
});
