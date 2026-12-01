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
  return data as string;
}

/** "Mum, Pablo and Ana" */
export function joinNames(names: string[], and: string) {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}`;
}
