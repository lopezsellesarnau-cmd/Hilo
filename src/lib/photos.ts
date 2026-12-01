import { supabase } from '@/lib/supabase';

/**
 * Family photos (plan: vault Senior-App/17-fotos-plan). A family member shares one; the whole family sees it,
 * her too. Files in the private bucket 'family-photos' at '<family_id>/…'; rows in public.family_photos.
 */

const BUCKET = 'family-photos';

/** Who it goes to and how many more make a chapter: what the Share screen says */
export type ShareContext = { familyId: string; others: string[]; toChapter: number };

export async function loadShareContext(): Promise<ShareContext | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return null;
  const { data: me } = await supabase.from('people').select('id, family_id').eq('user_id', session.user.id).eq('role', 'member').limit(1).maybeSingle();
  if (!me) return null;
  const [{ data: people }, { count }] = await Promise.all([
    supabase.from('people').select('id, display_name, role').eq('family_id', me.family_id),
    supabase.from('family_photos').select('id', { count: 'exact', head: true }).eq('family_id', me.family_id).is('album_id', null),
  ]);
  // her first, then the rest of the family (not you)
  const others = (people ?? [])
    .filter((p) => p.id !== me.id)
    .sort((a, b) => (a.role === 'senior' ? -1 : b.role === 'senior' ? 1 : 0))
    .map((p) => p.display_name);
  return { familyId: me.family_id, others, toChapter: 10 - ((count ?? 0) % 10) };
}

/**
 * Uploads the photo and shares it. Returns the photo's id, 'tooMany' after 30 in a day, or null if it failed
 * (then the file is removed again, so nothing is left without its row).
 */
export async function sharePhoto(familyId: string, uri: string, mime: string, caption: string): Promise<string | 'tooMany' | null> {
  const body = await (await fetch(uri)).arrayBuffer();
  const ext = mime === 'image/png' ? 'png' : mime === 'image/heic' ? 'heic' : mime === 'image/webp' ? 'webp' : 'jpg';
  const path = `${familyId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error: upload } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: mime });
  if (upload) return null;
  const { data, error } = await supabase.rpc('add_family_photo', { photo_path: path, photo_caption: caption });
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
export type FamilyPhoto = { id: string; url: string; caption: string | null; by: string; mine: boolean; at: string; albumId: string | null; notes: PhotoNote[]; /** she is the one looking (her phone) */ seniorView: boolean };

export async function loadPhoto(id: string): Promise<FamilyPhoto | null> {
  const [{ data: photo }, { data: notes }, { data: session }] = await Promise.all([
    supabase.from('family_photos').select('id, family_id, path, caption, added_by, album_id, created_at').eq('id', id).maybeSingle(),
    supabase.from('photo_notes').select('author_id, body, created_at').eq('photo_id', id).order('created_at'),
    supabase.auth.getSession(),
  ]);
  if (!photo) return null;
  const [{ data: people }, { data: link }] = await Promise.all([
    supabase.from('people').select('id, display_name, role, user_id').eq('family_id', photo.family_id),
    supabase.storage.from(BUCKET).createSignedUrl(photo.path, 3600),
  ]);
  if (!link?.signedUrl) return null;
  const me = session.session?.user.id;
  const person = (pid: string) => people?.find((p) => p.id === pid);
  return {
    id: photo.id,
    url: link.signedUrl,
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
export type PhotoTile = { id: string; url: string; notes: number; fresh: boolean };

/** The family's latest photos, newest first, and how many more make the next chapter */
export async function loadPhotos(limit = 30): Promise<{ tiles: PhotoTile[]; toChapter: number }> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const { data: me } = await supabase.from('people').select('id, family_id, photos_seen_at').eq('user_id', session?.user.id ?? '').limit(1).maybeSingle();
  if (!me) return { tiles: [], toChapter: 10 };
  const [{ data: rows }, { count }] = await Promise.all([
    supabase.from('family_photos').select('id, path, added_by, created_at, photo_notes(count)').eq('family_id', me.family_id).order('created_at', { ascending: false }).limit(limit),
    supabase.from('family_photos').select('id', { count: 'exact', head: true }).eq('family_id', me.family_id).is('album_id', null),
  ]);
  const paths = (rows ?? []).map((r) => r.path);
  const { data: links } = paths.length ? await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600) : { data: [] };
  const url = (path: string) => links?.find((l) => l.path === path)?.signedUrl ?? '';
  const seen = me.photos_seen_at ? Date.parse(me.photos_seen_at) : 0;
  return {
    tiles: (rows ?? [])
      .map((r) => ({
        id: r.id,
        url: url(r.path),
        notes: (r.photo_notes as unknown as { count: number }[])?.[0]?.count ?? 0,
        fresh: r.added_by !== me.id && Date.parse(r.created_at) > seen,
      }))
      .filter((r) => r.url),
    toChapter: 10 - ((count ?? 0) % 10),
  };
}

/** For the tab's badge: photos others shared since you last looked */
export async function unseenPhotos(): Promise<number> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const { data: me } = await supabase.from('people').select('id, family_id, photos_seen_at').eq('user_id', session?.user.id ?? '').limit(1).maybeSingle();
  if (!me) return 0;
  let q = supabase.from('family_photos').select('id', { count: 'exact', head: true }).eq('family_id', me.family_id).neq('added_by', me.id);
  if (me.photos_seen_at) q = q.gt('created_at', me.photos_seen_at);
  const { count } = await q;
  return count ?? 0;
}

/** The newest photo, for the card on Today: who shared it, the caption, the notes, and whether it's new to you */
export type LatestPhoto = { id: string; url: string; caption: string | null; by: string; notes: number; fresh: boolean };

export async function loadLatestPhoto(): Promise<LatestPhoto | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const { data: me } = await supabase.from('people').select('id, family_id, photos_seen_at').eq('user_id', session?.user.id ?? '').limit(1).maybeSingle();
  if (!me) return null;
  const { data: row } = await supabase
    .from('family_photos')
    .select('id, path, caption, added_by, created_at, photo_notes(count)')
    .eq('family_id', me.family_id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!row) return null;
  const [{ data: by }, { data: link }] = await Promise.all([
    supabase.from('people').select('display_name').eq('id', row.added_by).maybeSingle(),
    supabase.storage.from(BUCKET).createSignedUrl(row.path, 3600),
  ]);
  if (!link?.signedUrl) return null;
  return {
    id: row.id,
    url: link.signedUrl,
    caption: row.caption,
    by: by?.display_name ?? '',
    notes: (row.photo_notes as unknown as { count: number }[])?.[0]?.count ?? 0,
    fresh: row.added_by !== me.id && (!me.photos_seen_at || Date.parse(row.created_at) > Date.parse(me.photos_seen_at)),
  };
}

/** A chapter of photos: its number, name (null = "Chapter N"), its first photo as the cover, when it was made */
export type PhotoAlbum = { id: string; number: number; title: string | null; cover: string; at: string };

/** The family's chapters of photos, oldest first (her phone or a family member's: RLS shows only that family) */
export async function loadAlbums(): Promise<PhotoAlbum[]> {
  const { data: albums } = await supabase.from('photo_albums').select('id, number, title, created_at').order('number');
  if (!albums?.length) return [];
  const { data: firsts } = await supabase
    .from('family_photos')
    .select('album_id, path, created_at')
    .in('album_id', albums.map((a) => a.id))
    .order('created_at');
  const coverPath = (id: string) => firsts?.find((f) => f.album_id === id)?.path;
  const paths = albums.map((a) => coverPath(a.id)).filter((p): p is string => Boolean(p));
  const { data: links } = paths.length ? await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600) : { data: [] };
  return albums.map((a) => ({
    id: a.id,
    number: a.number,
    title: a.title,
    cover: links?.find((l) => l.path === coverPath(a.id))?.signedUrl ?? '',
    at: a.created_at,
  }));
}

/** One photo of a chapter: its link, who shared it, and the newest note on it (the line under it in the flow) */
export type AlbumPhoto = { id: string; url: string; by: string; caption: string | null; note: { name: string; body: string } | null };

export async function loadAlbum(id: string): Promise<{ album: PhotoAlbum | null; photos: AlbumPhoto[] }> {
  const [{ data: album }, { data: rows }] = await Promise.all([
    supabase.from('photo_albums').select('id, number, title, created_at, family_id').eq('id', id).maybeSingle(),
    supabase.from('family_photos').select('id, path, caption, added_by, created_at, photo_notes(author_id, body, created_at)').eq('album_id', id).order('created_at'),
  ]);
  if (!album) return { album: null, photos: [] };
  const [{ data: people }, { data: links }] = await Promise.all([
    supabase.from('people').select('id, display_name').eq('family_id', album.family_id),
    supabase.storage.from(BUCKET).createSignedUrls((rows ?? []).map((r) => r.path), 3600),
  ]);
  const name = (pid: string) => people?.find((p) => p.id === pid)?.display_name ?? '';
  const photos = (rows ?? []).map((r) => {
    const notes = ((r.photo_notes ?? []) as { author_id: string; body: string; created_at: string }[]).sort((a, b) => b.created_at.localeCompare(a.created_at));
    return {
      id: r.id,
      url: links?.find((l) => l.path === r.path)?.signedUrl ?? '',
      by: name(r.added_by),
      caption: r.caption,
      note: notes[0] ? { name: name(notes[0].author_id), body: notes[0].body } : null,
    };
  });
  return { album: { id: album.id, number: album.number, title: album.title, cover: photos[0]?.url ?? '', at: album.created_at }, photos: photos.filter((p) => p.url) };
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
