import { signedUrls } from '@/lib/signed';
import { BOOK_SIZE, currentBook } from '@/lib/album-book';
import { loadMe, myRow } from '@/lib/me';
import { supabase } from '@/lib/supabase';

/**
 * Family photos (plan: vault Senior-App/17-fotos-plan). A family member shares one; the whole family sees it,
 * her too. Files in the private bucket 'family-photos' at '<family_id>/…'; rows in public.family_photos.
 */

const BUCKET = 'family-photos';

/** Who it goes to and how many more make a chapter: what the Share screen says */
/** Who it goes to, and the book in progress it goes into (how many more until its 30) */
export type ShareContext = { familyId: string; others: string[]; bookId: string | null; bookTitle: string; left: number };

export async function loadShareContext(): Promise<ShareContext | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return null;
  const { data: me } = await myRow('id, family_id, role');
  if (!me || me.role !== 'member') return null;
  const [{ data: people }, book] = await Promise.all([
    supabase.from('people').select('id, display_name, role').eq('family_id', me.family_id),
    currentBook(),
  ]);
  // her first, then the rest of the family (not you)
  const others = (people ?? [])
    .filter((p) => p.id !== me.id)
    .sort((a, b) => (a.role === 'senior' ? -1 : b.role === 'senior' ? 1 : 0))
    .map((p) => p.display_name);
  return { familyId: me.family_id, others, bookId: book?.id ?? null, bookTitle: book?.title ?? '', left: book ? Math.max(0, BOOK_SIZE - book.count) : BOOK_SIZE };
}

/**
 * Uploads the photo and shares it. Returns the photo's id, 'tooMany' after 30 in a day, or null if it failed
 * (then the file is removed again, so nothing is left without its row).
 */
export async function sharePhoto(familyId: string, bookId: string, uri: string, mime: string, caption: string): Promise<string | 'tooMany' | null> {
  const body = await (await fetch(uri)).arrayBuffer();
  const ext = mime === 'image/png' ? 'png' : mime === 'image/heic' ? 'heic' : mime === 'image/webp' ? 'webp' : 'jpg';
  const path = `${familyId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error: upload } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: mime });
  if (upload) return null;
  // into the book in progress (it closes itself at 30)
  const { data, error } = await supabase.rpc('add_book_photo', { book: bookId, photo_path: path, photo_caption: caption });
  if (error || !data) {
    await supabase.storage.from(BUCKET).remove([path]);
    return error?.message.includes('Too many') ? 'tooMany' : null;
  }
  // the push to the rest of the family and to her; the photo is shared even if this fails
  supabase.functions.invoke('photo-added', { body: { photo_id: data } }).catch(() => {});
  return data as string;
}

/** "Mum, Pablo and Ana" */
export function joinNames(names: string[], and: string) {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}`;
}

/** One short note on a photo: who, and whether it's yours */
export type PhotoNote = { authorId: string; name: string; senior: boolean; mine: boolean; body: string; at: string };
/** A shared photo with its link (an hour), who shared it and the notes, oldest first */
export type FamilyPhoto = { id: string; url: string; path: string; caption: string | null; by: string; mine: boolean; at: string; albumId: string | null; notes: PhotoNote[]; /** she is the one looking (her phone) */ seniorView: boolean };

export async function loadPhoto(id: string): Promise<FamilyPhoto | null> {
  const [{ data: photo }, { data: notes }, { data: session }] = await Promise.all([
    supabase.from('family_photos').select('id, family_id, path, caption, added_by, album_id, created_at').eq('id', id).maybeSingle(),
    supabase.from('photo_notes').select('author_id, body, created_at').eq('photo_id', id).order('created_at'),
    supabase.auth.getSession(),
  ]);
  if (!photo) return null;
  const [{ data: people }, link] = await Promise.all([
    supabase.from('people').select('id, display_name, role, user_id').eq('family_id', photo.family_id),
    signedUrls(BUCKET, [photo.path]),
  ]);
  const url = link[photo.path];
  if (!url) return null;
  const me = session.session?.user.id;
  const person = (pid: string) => people?.find((p) => p.id === pid);
  return {
    id: photo.id,
    url,
    path: photo.path,
    caption: photo.caption,
    by: person(photo.added_by)?.display_name ?? '',
    mine: person(photo.added_by)?.user_id === me,
    at: photo.created_at,
    albumId: photo.album_id,
    seniorView: people?.some((p) => p.user_id === me && p.role === 'senior') ?? false,
    notes: (notes ?? []).map((n) => {
      const p = person(n.author_id);
      return { authorId: n.author_id, name: p?.display_name ?? '', senior: p?.role === 'senior', mine: p?.user_id === me, body: n.body, at: n.created_at };
    }),
  };
}

/** Your note on a photo (one each: a new one replaces yours) */
export async function setPhotoNote(photoId: string, body: string) {
  const { error } = await supabase.rpc('set_photo_note', { photo: photoId, note: body.trim().slice(0, 40) });
  if (error) throw error;
}

/** You've seen the photos up to now (the card on Today goes away) */
export async function markPhotosSeen() {
  await supabase.rpc('mark_photos_seen');
}

/** A photo in the grid: its link, how many notes, and whether it's new to you (shared by someone else after you last looked) */
export type PhotoTile = { id: string; url: string; path: string; notes: number; fresh: boolean; at: string };

/** The family's latest photos, newest first, and how many more make the next chapter */
export async function loadPhotos(limit = 30): Promise<{ tiles: PhotoTile[]; toChapter: number }> {
  const { data: me } = await myRow('id, family_id, photos_seen_at');
  if (!me) return { tiles: [], toChapter: 10 };
  const [{ data: rows }, { count }] = await Promise.all([
    supabase.from('family_photos').select('id, path, added_by, created_at, photo_notes(count)').eq('family_id', me.family_id).order('created_at', { ascending: false }).limit(limit),
    supabase.from('family_photos').select('id', { count: 'exact', head: true }).eq('family_id', me.family_id).is('album_id', null),
  ]);
  const links = await signedUrls(BUCKET, (rows ?? []).map((r) => r.path));
  const url = (path: string) => links[path] ?? '';
  const seen = me.photos_seen_at ? Date.parse(me.photos_seen_at) : 0;
  return {
    tiles: (rows ?? [])
      .map((r) => ({
        id: r.id,
        url: url(r.path),
        path: r.path,
        notes: (r.photo_notes as unknown as { count: number }[])?.[0]?.count ?? 0,
        fresh: r.added_by !== me.id && Date.parse(r.created_at) > seen,
        at: r.created_at,
      }))
      .filter((r) => r.url),
    toChapter: 10 - ((count ?? 0) % 10),
  };
}

/** For the tab's badge: photos others shared since you last looked */
export async function unseenPhotos(): Promise<number> {
  const { data: me } = await myRow('id, family_id, photos_seen_at');
  if (!me) return 0;
  let q = supabase.from('family_photos').select('id', { count: 'exact', head: true }).eq('family_id', me.family_id).neq('added_by', me.id);
  if (me.photos_seen_at) q = q.gt('created_at', me.photos_seen_at);
  const { count } = await q;
  return count ?? 0;
}

/** The newest photo, for the card on Today: who shared it, the caption, the notes, and whether it's new to you */
export type LatestPhoto = { id: string; url: string; path: string; caption: string | null; by: string; notes: number; fresh: boolean };

/** The newest photo of the family, or only of one book (Today: the book in progress, like Fotos) */
export async function loadLatestPhoto(albumId?: string): Promise<LatestPhoto | null> {
  const { data: me } = await myRow('id, family_id, photos_seen_at');
  if (!me) return null;
  let query = supabase.from('family_photos').select('id, path, caption, added_by, created_at, photo_notes(count)').eq('family_id', me.family_id);
  if (albumId) query = query.eq('album_id', albumId);
  const { data: row } = await query
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!row) return null;
  const [{ data: by }, link] = await Promise.all([
    supabase.from('people').select('display_name').eq('id', row.added_by).maybeSingle(),
    signedUrls(BUCKET, [row.path]),
  ]);
  if (!link[row.path]) return null;
  return {
    id: row.id,
    url: link[row.path],
    path: row.path,
    caption: row.caption,
    by: by?.display_name ?? '',
    notes: (row.photo_notes as unknown as { count: number }[])?.[0]?.count ?? 0,
    fresh: row.added_by !== me.id && (!me.photos_seen_at || Date.parse(row.created_at) > Date.parse(me.photos_seen_at)),
  };
}

/** A chapter of photos: its number, name (null = "Chapter N"), its first photo as the cover, when it was made */
export type PhotoAlbum = { id: string; number: number; title: string | null; cover: string; coverPath: string; at: string; familyId?: string };

/** The family's chapters of photos, oldest first (her phone or a family member's: RLS shows only that family) */
export async function loadAlbums(): Promise<PhotoAlbum[]> {
  // the family shown (someone in two families sees each one's chapters on its own)
  const me = await loadMe();
  const { data: albums } = await supabase.from('photo_albums').select('id, number, title, created_at').eq('family_id', me?.familyId ?? '').order('number');
  if (!albums?.length) return [];
  const { data: firsts } = await supabase
    .from('family_photos')
    .select('album_id, path, created_at')
    .in('album_id', albums.map((a) => a.id))
    .order('created_at');
  const coverPath = (id: string) => firsts?.find((f) => f.album_id === id)?.path;
  const paths = albums.map((a) => coverPath(a.id)).filter((p): p is string => Boolean(p));
  const links = await signedUrls(BUCKET, paths);
  return albums.map((a) => ({
    id: a.id,
    number: a.number,
    title: a.title,
    cover: links[coverPath(a.id) ?? ''] ?? '',
    coverPath: coverPath(a.id) ?? '',
    at: a.created_at,
  }))
    // a chapter still filling up has its album once its book is started, but no photos yet: not a chapter here
    .filter((a) => a.cover);
}

/** One photo of a chapter: its link, who shared it, and the newest note on it (the line under it in the flow) */
export type AlbumPhoto = { id: string; url: string; path: string; by: string; caption: string | null; note: { name: string; body: string } | null; at: string };

export async function loadAlbum(id: string): Promise<{ album: PhotoAlbum | null; photos: AlbumPhoto[] }> {
  const [{ data: album }, { data: rows }] = await Promise.all([
    supabase.from('photo_albums').select('id, number, title, created_at, family_id').eq('id', id).maybeSingle(),
    supabase.from('family_photos').select('id, path, caption, added_by, created_at, photo_notes(author_id, body, created_at)').eq('album_id', id).order('created_at'),
  ]);
  if (!album) return { album: null, photos: [] };
  const [{ data: people }, links] = await Promise.all([
    supabase.from('people').select('id, display_name').eq('family_id', album.family_id),
    signedUrls(BUCKET, (rows ?? []).map((r) => r.path)),
  ]);
  const name = (pid: string) => people?.find((p) => p.id === pid)?.display_name ?? '';
  const photos = (rows ?? []).map((r) => {
    const notes = ((r.photo_notes ?? []) as { author_id: string; body: string; created_at: string }[]).sort((a, b) => b.created_at.localeCompare(a.created_at));
    return {
      id: r.id,
      url: links[r.path] ?? '',
      path: r.path,
      by: name(r.added_by),
      caption: r.caption,
      note: notes[0] ? { name: name(notes[0].author_id), body: notes[0].body } : null,
      at: r.created_at,
    };
  });
  return { album: { id: album.id, number: album.number, title: album.title, cover: photos[0]?.url ?? '', coverPath: photos[0]?.path ?? '', at: album.created_at, familyId: album.family_id }, photos: photos.filter((p) => p.url) };
}

/** Deletes a photo you shared, for everyone (its notes go with it). Only yours: the database refuses the rest. */
export async function deletePhoto(id: string): Promise<boolean> {
  const { data: row } = await supabase.from('family_photos').select('path').eq('id', id).maybeSingle();
  if (!row) return false;
  const { data: gone, error } = await supabase.from('family_photos').delete().eq('id', id).select('id');
  if (error || !gone?.length) return false;
  // the file too; if this fails, privacy-cleanup takes it within the hour
  await supabase.storage.from(BUCKET).remove([row.path]);
  return true;
}
