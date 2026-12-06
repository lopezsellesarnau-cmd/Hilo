import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { BigButton } from '@/components/big-button';
import { BookPages } from '@/components/book-pages';
import { OnboardingStep } from '@/components/onboarding-step';
import { t } from '@/i18n';
import { BOOK_SIZE, loadAlbumBook } from '@/lib/album-book';
import { goBack } from '@/lib/nav';
import { loadAlbum, type AlbumPhoto } from '@/lib/photos';
import { signedUrls } from '@/lib/signed';
import { supabase } from '@/lib/supabase';
import { colors, family } from '@/theme';

const text = t.bookPreview;

/**
 * A photo book from Libro (1.3): how it will look printed, page by page in order (as in the print flow's
 * preview), even before it has its 30. Full: a button to print it.
 */
export default function BookPreview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [title, setTitle] = useState('');
  const [photos, setPhotos] = useState<AlbumPhoto[]>([]);
  const [texts, setTexts] = useState<{ body: string; by: string }[]>([]);
  const [cover, setCover] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { album, photos: p } = await loadAlbum(id);
      if (!album?.familyId) throw new Error('album');
      const [{ pages }, { data: row }] = await Promise.all([
        loadAlbumBook(id, album.familyId),
        supabase.from('photo_albums').select('cover_path').eq('id', id).maybeSingle(),
      ]);
      const chosen = (row?.cover_path as string | null) ?? null;
      const link = chosen ? ((await signedUrls('family-photos', [chosen]).catch(() => ({}) as Record<string, string>))[chosen] ?? null) : null;
      setTitle(album.title ?? t.photos.chapterN(album.number));
      setPhotos(p);
      setTexts(pages.map((x) => ({ body: x.body, by: x.author })));
      setCover(link ?? p[0]?.url ?? null);
    })().catch(() => setError(t.common.loadFailed));
  }, [id]);

  const count = photos.length + texts.length;
  const full = count >= BOOK_SIZE;
  return (
    <OnboardingStep
      onBack={() => goBack('/family/book')}
      question={title}
      hint={full ? text.full : text.filling(count, BOOK_SIZE)}
      footer={
        full ? (
          <BigButton scale="family" label={t.print.button} onPress={() => router.push({ pathname: '/print', params: { book: id } })} />
        ) : (
          <BigButton scale="family" variant="outline" label={t.common.close} onPress={() => goBack('/family/book')} />
        )
      }>
      {title ? <BookPages photos={photos} texts={texts} cover={cover} title={title} subtitle={String(new Date().getFullYear())} /> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </OnboardingStep>
  );
}

const styles = StyleSheet.create({
  error: { fontSize: family.fontSize.note, lineHeight: 21, color: colors.error, fontWeight: '600' },
});
