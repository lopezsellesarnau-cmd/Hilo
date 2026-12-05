import { t } from '@/i18n';
import { loadMe } from '@/lib/me';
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

export async function loadAlbumBook(albumId: string, familyId: string): Promise<{ pages: AlbumPage[]; writers: Writer[]; turn: string | null }> {
  const me = await loadMe();
  const [{ data: pages, error: e1 }, { data: people, error: e2 }, { data: turn }] = await Promise.all([
    supabase.from('album_pages').select('id, body, written, created_at, author_id').eq('album_id', albumId).order('created_at'),
    supabase.from('people').select('id, display_name, role, user_id').eq('family_id', familyId).order('created_at'),
    supabase.from('album_turns').select('person_id').eq('album_id', albumId).maybeSingle(),
  ]);
  if (e1 || e2) throw e1 ?? e2;
  const name = (id: string) => people?.find((p) => p.id === id)?.display_name ?? '';
  return {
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
}

/** Saves a page and passes the pen (null: nobody for now). Returns the page's id. */
export async function writePage(albumId: string, body: string, byHilo: boolean, next: string | null): Promise<string> {
  const { data, error } = await supabase.rpc('write_album_page', { album: albumId, page: body, by_hilo: byHilo, next_person: next });
  if (error || !data) throw error ?? new Error('write_album_page');
  // the one whose turn it is now hears about it (step 4c; quiet if the server doesn't have it yet)
  if (next) supabase.functions.invoke('page-turn', { body: { album_id: albumId } }).catch(() => {});
  return data as string;
}

/** Its author changes it (an empty text deletes it) */
export async function editPage(id: string, body: string) {
  const { error } = await supabase.rpc('edit_album_page', { page_id: id, page: body });
  if (error) throw error;
}

/**
 * "Let Hilo write it": what they said, as a page of the book (in their words, tidied). Falls back to what
 * they said as it is when the server can't (no connection, or the function isn't there yet).
 */
export async function hiloWrites(albumId: string, said: string): Promise<{ page: string; byHilo: boolean }> {
  try {
    const { data, error } = await supabase.functions.invoke('write-page', { body: { album_id: albumId, said } });
    const page = (data as { page?: string } | null)?.page?.trim();
    if (!error && page) return { page, byHilo: true };
  } catch {
    // below
  }
  return { page: said.trim(), byHilo: false };
}

/** Albums where it's my turn to write, in the family shown (for Hoy) */
export async function myTurns(): Promise<{ albumId: string; title: string }[]> {
  const me = await loadMe();
  if (!me) return [];
  const { data } = await supabase
    .from('album_turns')
    .select('album_id, photo_albums(number, title)')
    .eq('person_id', me.personId)
    .order('asked_at', { ascending: false });
  return (data ?? []).map((r) => {
    const a = r.photo_albums as unknown as { number: number; title: string | null } | null;
    return { albumId: r.album_id, title: a?.title ?? t.photos.chapterN(a?.number ?? 1) };
  });
}

/** The book of the chapter still filling up for this grandparent: its album, made if it isn't there yet */
export async function openChapterBook(seniorId: string): Promise<string> {
  const { data, error } = await supabase.rpc('open_chapter_album', { senior: seniorId });
  if (error || !data) throw error ?? new Error('open_chapter_album');
  return data as string;
}

export type PageTile = { id: string; albumId: string; body: string; author: string; at: string };

/** The family's latest pages, for the Fotos grid next to the photos */
export async function recentPages(limit = 12): Promise<PageTile[]> {
  const me = await loadMe();
  if (!me) return [];
  const [{ data: pages }, { data: people }] = await Promise.all([
    supabase.from('album_pages').select('id, album_id, body, author_id, created_at').eq('family_id', me.familyId).order('created_at', { ascending: false }).limit(limit),
    supabase.from('people').select('id, display_name').eq('family_id', me.familyId),
  ]);
  return (pages ?? []).map((p) => ({
    id: p.id,
    albumId: p.album_id,
    body: p.body,
    author: people?.find((x) => x.id === p.author_id)?.display_name ?? '',
    at: p.created_at,
  }));
}
