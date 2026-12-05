import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { PressScale } from '@/components/press-scale';
import { toast } from '@/components/toast';
import { WideFrame } from '@/components/wide-split';
import { t } from '@/i18n';
import { openChapterBook, recentPages, type PageTile } from '@/lib/album-book';
import { isGrandparent, useMe } from '@/lib/me';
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
  const [pages, setPages] = useState<PageTile[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [{ tiles: list, toChapter: left }, { data: senior }, chapters] = await Promise.all([
      loadPhotos(),
      selectedSenior('display_name'),
      loadAlbums().catch(() => []),
    ]);
    setAlbums(chapters);
    setTiles(list);
    recentPages()
      .then(setPages)
      .catch(() => setPages([]));
    setToChapter(left);
    setHer(senior?.display_name ?? '');
  }, []);

  // Fresh every time the tab opens: a photo shared from another phone, notes added
  useFocusEffect(
    useCallback(() => {
      load().catch(() => setTiles((x) => x ?? []));
    }, [load]),
  );

  // photos and pages together, newest first
  const grid: (PhotoTile | PageTile)[] = [...(tiles ?? []), ...pages].sort((a, b) => b.at.localeCompare(a.at));

  // "Libro": the book of the chapter in progress for the grandparent shown
  const openBook = async () => {
    const who = await seniorId();
    if (!who) return;
    try {
      const album = await openChapterBook(who);
      router.push({ pathname: '/album/[id]', params: { id: album, show: 'book' } });
    } catch {
      toast.error(t.common.loadFailed);
    }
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
          <View style={styles.actions}>
            {grandparent ? null : (
              <PressScale onPress={() => router.push('/share-photo')} accessibilityRole="button" style={[styles.share, styles.flex]}>
                <Text style={styles.sharePlus}>+</Text>
                <Text style={styles.shareText}>{text.share}</Text>
              </PressScale>
            )}
            {/* The book of the chapter filling up now: it can be written from the first photo */}
            <PressScale onPress={openBook} accessibilityRole="button" style={[styles.bookButton, grandparent && styles.flex]}>
              <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2.2} strokeLinejoin="round">
                <Path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" />
                <Path d="M4 21V5M8 7h7" />
              </Svg>
              <Text style={styles.bookText}>{t.albumBook.book}</Text>
            </PressScale>
          </View>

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
              'body' in p ? (
                // a page of the book, as white paper among the photos
                <PressScale
                  key={p.id}
                  onPress={() => router.push({ pathname: '/album/[id]', params: { id: p.albumId, show: 'book' } })}
                  accessibilityRole="button"
                  accessibilityLabel={`${t.albumBook.book}. ${p.author}`}
                  style={[styles.tile, styles.pageTile, { width: side, height: side }]}>
                  <Text style={styles.pageLabel}>{t.albumBook.book.toUpperCase()}</Text>
                  <Text style={styles.pageText} numberOfLines={5}>
                    {p.body}
                  </Text>
                  <Text style={styles.pageBy} numberOfLines={1}>
                    {p.author}
                  </Text>
                </PressScale>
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
  actions: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  bookButton: { height: 60, paddingHorizontal: 22, borderRadius: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 3, borderColor: colors.ink, backgroundColor: colors.background },
  bookText: { fontSize: 19, fontWeight: fontWeight.bold, color: colors.ink },
  pageTile: { padding: 16, justifyContent: 'space-between', backgroundColor: colors.paper, borderWidth: 1, borderColor: 'rgba(0,0,0,0.06)' },
  pageLabel: { fontSize: 11, fontWeight: fontWeight.bold, letterSpacing: 1, color: colors.muted },
  pageText: { flex: 1, marginTop: 8, fontSize: 15, lineHeight: 20, color: colors.ink },
  pageBy: { fontSize: 13, fontWeight: fontWeight.semibold, color: colors.muted },
  share: { height: 60, borderRadius: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: colors.ink },
  sharePlus: { fontSize: 26, lineHeight: 28, fontWeight: fontWeight.bold, color: colors.onAccent },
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
