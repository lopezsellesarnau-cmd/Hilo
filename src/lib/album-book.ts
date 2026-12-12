import { t } from '@/i18n';
import { seniorId } from '@/lib/grandparents';
import { loadMe } from '@/lib/me';
import { signedUrls } from '@/lib/signed';
import { supabase } from '@/lib/supabase';

/**
 * The book of a photo album, written by the whole family (Dec 2026, plan step 4): pages one after another,
 * typed or written by Hilo from what someone said, and whose turn it is to write next ("@Carla").
 * Tables album_pages and album_turns (migration 20261206120000_album_books); writes go through functions.
 */

export type AlbumPage = {
  id: string;
  body: string;
  byHilo: boolean;
  at: string;
  authorId: string;
  author: string;
  mine: boolean;
};
export type Writer = { id: string; name: string; me: boolean; grandparent: boolean };

export type AlbumBook = { pages: AlbumPage[]; writers: Writer[]; turn: string | null };

/** The last book loaded per album: opening a page shows it at once, without waiting for the network */
const lastBook = new Map<string, AlbumBook>();
export const cachedAlbumBook = (albumId: string) => lastBook.get(albumId) ?? null;

export async function loadAlbumBook(albumId: string, familyId: string): Promise<AlbumBook> {
  const me = await loadMe();
  const [{ data: pages, error: e1 }, { data: people, error: e2 }, { data: turn }] = await Promise.all([
    supabase.from('album_pages').select('id, body, written, created_at, author_id').eq('album_id', albumId).order('created_at'),
    supabase.from('people').select('id, display_name, role, user_id').eq('family_id', familyId).order('created_at'),
    supabase.from('album_turns').select('person_id').eq('album_id', albumId).maybeSingle(),
  ]);
  if (e1 || e2) throw e1 ?? e2;
  const name = (id: string) => people?.find((p) => p.id === id)?.display_name ?? '';
  const book: AlbumBook = {
    pages: (pages ?? []).map((p) => ({
      id: p.id,
      body: p.body,
      byHilo: p.written === 'hilo',
      at: p.created_at,
      authorId: p.author_id,
      author: name(p.author_id),
      mine: p.author_id === me?.personId,
    })),
    // who can write: anyone in the family with Hilo on their phone (a grandparent too)
    writers: (people ?? [])
      .filter((p) => p.user_id)
      .map((p) => ({ id: p.id, name: p.display_name, me: p.id === me?.personId, grandparent: p.role === 'senior' })),
    turn: turn?.person_id ?? null,
  };
  lastBook.set(albumId, book);
  return book;
}

/** Saves a page and passes the pen (null: nobody for now). Returns the page's id. */
export async function writePage(albumId: string, body: string, byHilo: boolean, next: string | null): Promise<string> {
  const { data, error } = await supabase.rpc('write_album_page', { album: albumId, page: body, by_hilo: byHilo, next_person: next });
  if (error || !data) throw error ?? new Error('write_album_page');
  lastBook.delete(albumId);
  // the one whose turn it is now hears about it (step 4c; quiet if the server doesn't have it yet)
  if (next) supabase.functions.invoke('page-turn', { body: { album_id: albumId } }).catch(() => {});
  return data as string;
}

/** Its author changes it (an empty text deletes it) */
export async function editPage(id: string, body: string) {
  const { error } = await supabase.rpc('edit_album_page', { page_id: id, page: body });
  if (error) throw error;
  // the copy in memory too, or reopening the page shows the old text
  for (const book of lastBook.values()) {
    const page = book.pages.find((p) => p.id === id);
    if (page) page.body = body;
  }
}

/** Its author deletes it (the server deletes a page saved empty) */
export async function deletePage(id: string) {
  await editPage(id, '');
  for (const book of lastBook.values()) book.pages = book.pages.filter((p) => p.id !== id);
}

/** Albums where it's my turn to write, in the family shown (for Hoy) */
export async function myTurns(): Promise<{ albumId: string; title: string }[]> {
  const me = await loadMe();
  if (!me) return [];
  // two plain reads (no embed: the album's key is composite, and a failed embed hid the card)
  const { data, error } = await supabase.from('album_turns').select('album_id, asked_at').eq('person_id', me.personId).order('asked_at', { ascending: false });
  if (error) {
    if (__DEV__) console.warn('myTurns', error.message);
    return [];
  }
  if (!data?.length) return [];
  const { data: albums } = await supabase.from('photo_albums').select('id, number, title').in('id', data.map((r) => r.album_id));
  const byId = new Map((albums ?? []).map((a) => [a.id, a]));
  return data.map((r) => {
    const a = byId.get(r.album_id);
    return { albumId: r.album_id, title: a?.title ?? t.photos.chapterN(a?.number ?? 1) };
  });
}

/** "+ Libro": a new book with its name, for this grandparent. Returns its id. */
export async function createBook(seniorId: string, title: string): Promise<string> {
  const { data, error } = await supabase.rpc('create_book', { senior: seniorId, book_title: title });
  if (error || !data) throw error ?? new Error('create_book');
  return data as string;
}

export type BookCard = { id: string; title: string; pages: number; first: string | null; at: string };

/**
 * The family's books for the Fotos grid: the ones made with "+ Libro" (no photos yet) and any album whose book
 * has pages, newest first.
 */
export async function loadBooks(): Promise<BookCard[]> {
  const me = await loadMe();
  if (!me) return [];
  const [{ data: albums, error }, { data: pages }, { data: photos }] = await Promise.all([
    supabase.from('photo_albums').select('id, number, title, created_at').eq('family_id', me.familyId),
    supabase.from('album_pages').select('album_id, body, created_at').eq('family_id', me.familyId).order('created_at'),
    supabase.from('family_photos').select('album_id').eq('family_id', me.familyId).not('album_id', 'is', null),
  ]);
  if (error) throw error;
  return (albums ?? [])
    .map((a) => {
      const mine = (pages ?? []).filter((p) => p.album_id === a.id);
      const last = mine[mine.length - 1];
      return {
        id: a.id,
        title: a.title ?? t.photos.chapterN(a.number),
        pages: mine.length,
        first: mine[0]?.body ?? null,
        // where it sits in the grid: its newest page, or when it was made
        at: last?.created_at ?? a.created_at,
        photos: (photos ?? []).filter((p) => p.album_id === a.id).length,
      };
    })
    .filter((b) => b.pages > 0 || b.photos === 0)
    .map(({ photos: _photos, ...b }) => b);
}

/** A book holds 30 things (photos + written pages); then it closes and can be printed */
export const BOOK_SIZE = 30;

export type CurrentBook = { id: string; title: string; count: number; familyId: string };

/** The book in progress for the grandparent shown (null: none yet, "+ Libro" first) */
export async function currentBook(): Promise<CurrentBook | null> {
  const who = await seniorId();
  if (!who) return null;
  const { data: id, error } = await supabase.rpc('current_book', { senior: who });
  if (error) throw error;
  if (!id) return null;
  const [{ data: album }, { count: photos }, { count: pages }] = await Promise.all([
    supabase.from('photo_albums').select('id, number, title, family_id').eq('id', id).single(),
    supabase.from('family_photos').select('id', { count: 'exact', head: true }).eq('album_id', id),
    supabase.from('album_pages').select('id', { count: 'exact', head: true }).eq('album_id', id),
  ]);
  if (!album) return null;
  return { id: album.id, title: album.title ?? t.photos.chapterN(album.number), count: (photos ?? 0) + (pages ?? 0), familyId: album.family_id };
}

/** The book's cover: a photo they chose, uploaded to the family's folder */
export async function setBookCover(bookId: string, familyId: string, uri: string, mime: string): Promise<string | null> {
  const body = await (await fetch(uri)).arrayBuffer();
  const ext = mime === 'image/png' ? 'png' : mime === 'image/heic' ? 'heic' : mime === 'image/webp' ? 'webp' : 'jpg';
  const path = `${familyId}/cover-${Date.now()}.${ext}`;
  const { error: upload } = await supabase.storage.from('family-photos').upload(path, body, { contentType: mime });
  if (upload) return null;
  const { error } = await supabase.rpc('set_book_cover', { book: bookId, cover: path });
  if (error) {
    await supabase.storage.from('family-photos').remove([path]);
    return null;
  }
  return path;
}

/** The newest closed book with its 30, ready to print (null: none yet) */
export async function bookToPrint(): Promise<{ id: string; title: string } | null> {
  const me = await loadMe();
  if (!me) return null;
  const { data: closed } = await supabase
    .from('photo_albums')
    .select('id, number, title')
    .eq('family_id', me.familyId)
    .not('closed_at', 'is', null)
    .order('closed_at', { ascending: false })
    .limit(3);
  for (const b of closed ?? []) {
    const [{ count: photos }, { count: pages }] = await Promise.all([
      supabase.from('family_photos').select('id', { count: 'exact', head: true }).eq('album_id', b.id),
      supabase.from('album_pages').select('id', { count: 'exact', head: true }).eq('album_id', b.id),
    ]);
    if ((photos ?? 0) + (pages ?? 0) >= BOOK_SIZE) return { id: b.id, title: b.title ?? t.photos.chapterN(b.number) };
  }
  return null;
}

/** A photo book for the Libro tab: how full it is and its cover (the one chosen, or its first photo) */
export type PhotoBookCard = { id: string; title: string; count: number; cover: string | null; coverPath: string | null };

/**
 * The grandparent shown's photo books that aren't ordered yet (the one in progress and full ones), oldest first,
 * for the Libro tab (1.3): each opens a preview of how it will be printed. Ordered ones show as printed albums.
 */
export async function loadPhotoBooks(): Promise<PhotoBookCard[]> {
  const who = await seniorId();
  if (!who) return [];
  const [{ data: albums, error }, { data: orders }] = await Promise.all([
    supabase.from('photo_albums').select('id, number, title, cover_path, family_id').eq('senior_id', who).order('number'),
    supabase.from('print_orders').select('book_ids').neq('status', 'cancelled'),
  ]);
  if (error) throw error;
  const ordered = new Set((orders ?? []).flatMap((o) => (o.book_ids ?? []) as string[]));
  const books = (albums ?? []).filter((a) => !ordered.has(a.id));
  if (!books.length) return [];
  const ids = books.map((b) => b.id);
  const [{ data: photos }, { data: pages }] = await Promise.all([
    supabase.from('family_photos').select('album_id, path, created_at').in('album_id', ids).order('created_at'),
    supabase.from('album_pages').select('album_id').in('album_id', ids),
  ]);
  const coverOf = (b: (typeof books)[number]) => (b.cover_path as string | null) ?? photos?.find((p) => p.album_id === b.id)?.path ?? null;
  const paths = books.map(coverOf).filter((p): p is string => Boolean(p));
  const links = paths.length ? await signedUrls('family-photos', paths).catch(() => ({}) as Record<string, string>) : {};
  return books
    .map((b) => {
      const path = coverOf(b);
      const count = (photos ?? []).filter((p) => p.album_id === b.id).length + (pages ?? []).filter((p) => p.album_id === b.id).length;
      return { id: b.id, title: b.title ?? t.photos.chapterN(b.number), count, cover: path ? (links[path] ?? null) : null, coverPath: path };
    })
    // an empty book made by mistake has nothing to look at yet
    .filter((b) => b.count > 0);
}
