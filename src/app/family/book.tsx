import { router, useFocusEffect } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BubbleSheet } from '@/components/bubble-sheet';
import { ChapterCover } from '@/components/chapter-cover';
import { PressScale } from '@/components/press-scale';
import { RecordFlow, TRAY, type FlowItem } from '@/components/record-flow';
import { dateLocale, t } from '@/i18n';
import { loadFamilyBooks, photoLinks, type LifeBook } from '@/lib/book';
import { myPrints, type PrintOrder } from '@/lib/print';
import { colors, fontWeight } from '@/theme';

const text = t.familyBook;

/**
 * Libro (v2, frame "7 · Her book"): black, her books as records (the StackD Record flow, vertical), oldest first.
 * Each book is up to 3 chapters of her stories (vault Senior-App/13-libro-en-libros-plan). It opens on the first
 * book with a story waiting for the family, or the last one. Tap the middle card to open the book.
 */
export default function FamilyBookScreen() {
  const [book, setBook] = useState<Awaited<ReturnType<typeof loadFamilyBooks>> | null>(null);
  // Short-lived links to each story's first photo (private bucket), for the covers
  const [covers, setCovers] = useState<Record<string, string>>({});
  // the family's printed albums, and the one whose order is open
  const [prints, setPrints] = useState<PrintOrder[]>([]);
  const [open, setOpen] = useState<PrintOrder | null>(null);

  useEffect(() => {
    if (!book || !('books' in book)) return;
    const firsts = book.books.map((b) => firstPhoto(b)).filter((p): p is string => Boolean(p));
    let live = true;
    photoLinks(firsts)
      .then((links) => live && setCovers(links))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [book]);

  useEffect(() => {
    loadFamilyBooks().then(setBook);
  }, []);
  useFocusEffect(
    useCallback(() => {
      loadFamilyBooks().then(setBook);
      myPrints()
        .then(setPrints)
        .catch(() => {});
      // a black page: white status bar while it's open
      setStatusBarStyle('light');
      return () => setStatusBarStyle('dark');
    }, []),
  );

  const books = book && 'books' in book ? book.books : [];
  const chapters = book && 'books' in book ? book.stories : [];
  const waiting = chapters.filter((c) => c.status === 'draft').length;
  const firstNew = books.findIndex((b) => b.waiting > 0);
  // Development only: with no stories yet, sample covers so the Record flow can be tried in the simulator
  const sample = __DEV__ && book !== null && 'books' in book && !chapters.length;
  const items: FlowItem[] = sample
    ? ['Growing up', 'School years', 'Meeting Vicente', 'The house in Altea', 'The children', 'Recipes'].map((title, i) => ({
        id: `sample-${i}`,
        title,
        sub: 'Sample (dev only)',
        badge: i === 5 ? t.familyBook.newBadge : undefined,
        cover: <ChapterCover index={i} />,
      }))
    : books.map((b) => {
        const photo = firstPhoto(b);
        return {
          id: b.id,
          title: b.title ?? text.bookN(b.number),
          sub: [text.chapters(b.chapters.length), text.stories(b.stories), b.years].filter(Boolean).join(' · '),
          badge: b.waiting ? t.familyBook.newBadge : undefined,
          cover: <ChapterCover index={b.number - 1} photo={photo ? covers[photo] : undefined} cacheKey={photo} />,
        };
      });

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={styles.head}>
        <Text style={styles.title} accessibilityRole="header">
          {text.herBook}
        </Text>
        {book && 'books' in book ? (
          <Text style={styles.count}>
            {t.book.count(chapters.length - waiting)}
            {waiting ? ` · ${text.waiting(waiting)}` : ''}
          </Text>
        ) : null}
        {book && 'error' in book ? <Text style={styles.count}>{book.error}</Text> : null}
      </View>

      {/* Their printed albums: a cover each, outside the flow; a tap shows how the order is going */}
      {prints.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.prints} style={styles.printsRow}>
          {prints.map((p) => (
            <PressScale key={p.id} onPress={() => setOpen(p)} accessibilityRole="button" accessibilityLabel={`${t.print.printed}: ${p.title}`} style={styles.printCover}>
              <Text style={styles.printLabel}>{t.print.printed.toUpperCase()}</Text>
              <Text style={styles.printTitle} numberOfLines={2}>
                {p.title}
              </Text>
              {p.subtitle ? <Text style={styles.printSub}>{p.subtitle}</Text> : null}
              <View style={styles.printStatus}>
                <Text style={styles.printStatusText}>{t.print.status[p.status]}</Text>
              </View>
            </PressScale>
          ))}
        </ScrollView>
      ) : null}
      <BubbleSheet open={open !== null} onClose={() => setOpen(null)} title={open?.title ?? ''} hint={open ? `${t.print.status[open.status]} · ${new Date(open.at).toLocaleDateString(dateLocale, { day: 'numeric', month: 'long' })}` : undefined}>
        <Text style={styles.sheetText}>{t.print.confirmHint}</Text>
      </BubbleSheet>

      {book && 'books' in book && !chapters.length && !sample ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>{text.emptyTitle}</Text>
          <Text style={styles.count}>{text.emptyText}</Text>
        </View>
      ) : null}

      {items.length ? (
        <View style={styles.flow}>
          <RecordFlow
            key={items.length}
            items={items}
            start={firstNew >= 0 ? firstNew : items.length - 1}
            onOpen={(i) =>
              sample ? router.push({ pathname: '/review/[id]', params: { id: items[i].id } }) : router.push({ pathname: '/her-book/[id]', params: { id: books[i].id } })
            }
            label={text.herBook}
          />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

/** A book's cover: the first photo in any of its stories */
const firstPhoto = (b: LifeBook) => b.chapters.flatMap((c) => c.stories).find((s) => s.photos[0])?.photos[0];

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: TRAY },
  head: { paddingHorizontal: 24, paddingTop: 16 },
  title: { fontSize: 56, lineHeight: 58, fontWeight: fontWeight.bold, letterSpacing: -2.6, color: colors.onAccent },
  count: { marginTop: 8, fontSize: 17, fontWeight: fontWeight.semibold, color: 'rgba(255,255,255,0.45)' },
  empty: { paddingHorizontal: 24, paddingTop: 40 },
  emptyTitle: { fontSize: 28, fontWeight: fontWeight.bold, color: colors.onAccent },
  flow: { flex: 1, marginTop: 8, marginBottom: 84 },
  printsRow: { flexGrow: 0, marginTop: 16 },
  prints: { gap: 12, paddingHorizontal: 24 },
  printCover: { width: 150, height: 150, padding: 16, borderRadius: 22, backgroundColor: colors.background, justifyContent: 'space-between' },
  printLabel: { fontSize: 10, fontWeight: fontWeight.bold, letterSpacing: 1, color: colors.muted },
  printTitle: { fontSize: 19, lineHeight: 21, fontWeight: fontWeight.heavy, letterSpacing: -0.4, color: colors.ink },
  printSub: { fontSize: 13, fontWeight: fontWeight.semibold, color: colors.muted },
  printStatus: { alignSelf: 'flex-start', paddingHorizontal: 10, height: 26, borderRadius: 13, justifyContent: 'center', backgroundColor: colors.ink },
  printStatusText: { fontSize: 12, fontWeight: fontWeight.bold, color: colors.onAccent },
  sheetText: { fontSize: 16, lineHeight: 22, color: colors.muted },
});
