import { router, useFocusEffect } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BubbleSheet, NewBookSheet } from '@/components/bubble-sheet';
import { toast } from '@/components/toast';
import { AlbumCover } from '@/components/album-cover';
import { ChapterCover } from '@/components/chapter-cover';
import { RecordFlow, TRAY, type FlowItem } from '@/components/record-flow';
import { dateLocale, t } from '@/i18n';
import { BOOK_SIZE, createBook, loadPhotoBooks, type PhotoBookCard } from '@/lib/album-book';
import { seniorId } from '@/lib/grandparents';
import { isGrandparent, useMe } from '@/lib/me';
import { loadFamilyBooks, photoLinks, type LifeBook } from '@/lib/book';
import { myPrints, type PrintOrder } from '@/lib/print';
import { colors, fontWeight } from '@/theme';

const text = t.familyBook;

/**
 * 1.4: Fotos lives here too. The album in progress is one more card (it opens the album: photos and pages, + Foto,
 * + Texto); a full one opens how it will be printed. With no album in progress, the last card is "+" for a new one.
 *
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
  // the family's photo books not printed yet (the one filling up too): each opens its preview
  const [photoBooks, setPhotoBooks] = useState<PhotoBookCard[]>([]);
  // "+": naming a new album
  const [naming, setNaming] = useState(false);
  const grandparent = isGrandparent(useMe());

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
    router.push('/album-photos');
    return true;
  };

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
      loadPhotoBooks()
        .then(setPhotoBooks)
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
  const sample = __DEV__ && book !== null && 'books' in book && !chapters.length && !photoBooks.length && !prints.length;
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
  // Their photo books (from Fotos), then their printed albums, in the same flow after her books
  if (!sample) {
    for (const b of photoBooks) {
      items.push({
        id: `photo-book-${b.id}`,
        title: b.title,
        sub: b.count >= BOOK_SIZE ? t.bookPreview.ready : t.bookPreview.progress(b.count, BOOK_SIZE),
        cover: <AlbumCover uri={b.cover} cacheKey={b.coverPath ?? undefined} title={b.title} subtitle={String(new Date().getFullYear())} />,
      });
    }
    for (const p of prints) {
      items.push({
        id: `print-${p.id}`,
        title: p.title,
        sub: `${t.print.printed} · ${t.print.status[p.status]}`,
        cover: <AlbumCover uri={p.cover} cacheKey={p.coverPath ?? undefined} title={p.title} subtitle={p.subtitle} />,
      });
    }
  }

  // no album in progress: the last card makes one (a grandparent doesn't start albums, as in Fotos)
  const plus = book !== null && !sample && !grandparent && !photoBooks.some((b) => b.count < BOOK_SIZE);
  if (plus)
    items.push({
      id: 'new-album',
      title: t.albumBook.newBookCard,
      sub: t.albumBook.newBookHint,
      cover: (
        <View style={styles.plus}>
          <Text style={styles.plusText}>+</Text>
        </View>
      ),
    });
  // it opens on a story waiting for the family, else the album in progress, else the last book
  const filling = sample ? -1 : photoBooks.findIndex((b) => b.count < BOOK_SIZE);
  const last = filling >= 0 ? books.length + filling : plus && items.length > 1 ? items.length - 2 : items.length - 1;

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

      <BubbleSheet open={open !== null} onClose={() => setOpen(null)} title={open?.title ?? ''} hint={open ? `${t.print.status[open.status]} · ${new Date(open.at).toLocaleDateString(dateLocale, { day: 'numeric', month: 'long' })}` : undefined}>
        <Text style={styles.sheetText}>{t.print.confirmHint}</Text>
      </BubbleSheet>

      {book && 'books' in book && !chapters.length && !prints.length && !photoBooks.length && !sample ? (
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
            start={firstNew >= 0 ? firstNew : last}
            onOpen={(i) =>
              sample
                ? router.push({ pathname: '/review/[id]', params: { id: items[i].id } })
                : i < books.length
                  ? router.push({ pathname: '/her-book/[id]', params: { id: books[i].id } })
                  : i < books.length + photoBooks.length
                    ? // the album in progress opens to add to it; a full one, how it will be printed
                      photoBooks[i - books.length].count < BOOK_SIZE
                      ? router.push('/album-photos')
                      : router.push({ pathname: '/book-preview', params: { id: photoBooks[i - books.length].id } })
                    : i < books.length + photoBooks.length + prints.length
                      ? setOpen(prints[i - books.length - photoBooks.length])
                      : setNaming(true)
            }
            label={text.herBook}
          />
        </View>
      ) : null}
      <NewBookSheet open={naming} onClose={() => setNaming(false)} onCreate={makeBook} />
    </SafeAreaView>
  );
}

/** A book's cover: the first photo in any of its stories */
const firstPhoto = (b: LifeBook) => b.chapters.flatMap((c) => c.stories).find((s) => s.photos[0])?.photos[0];

const styles = StyleSheet.create({
  plus: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f2f2f4' },
  plusText: { fontSize: 72, lineHeight: 80, fontWeight: '300', color: '#0d0d0e' },
  safe: { flex: 1, backgroundColor: TRAY },
  head: { paddingHorizontal: 24, paddingTop: 16 },
  title: { fontSize: 56, lineHeight: 58, fontWeight: fontWeight.bold, letterSpacing: -2.6, color: colors.onAccent },
  count: { marginTop: 8, fontSize: 17, fontWeight: fontWeight.semibold, color: 'rgba(255,255,255,0.45)' },
  empty: { paddingHorizontal: 24, paddingTop: 40 },
  emptyTitle: { fontSize: 28, fontWeight: fontWeight.bold, color: colors.onAccent },
  flow: { flex: 1, marginTop: 8, marginBottom: 84 },
  sheetText: { fontSize: 16, lineHeight: 22, color: colors.muted },
});
