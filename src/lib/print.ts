import { loadMe } from '@/lib/me';
import { signedUrls } from '@/lib/signed';
import { supabase } from '@/lib/supabase';

/**
 * The printed album (Dec 2026, plan step 5): unlocked with 30 things in Hilo (photos and written pages; Prodigi's
 * square hardcover starts at 24 pages), ordered in a few onboarding-style steps. Payment (Apple Pay through Stripe)
 * comes later; for now an order is 'requested' and Arnau makes and sends it by hand.
 */

export const PRINT_MIN = 30;
/** Shown on the confirm step, shipping included (to check against Prodigi's price) */
export const PRINT_PRICE = '49 €';

export type Address = { name: string; street: string; city: string; postcode: string; country: string; phone: string };
/** `cover`: a short-lived link to the cover photo they chose (null: an ink cover) */
export type PrintOrder = { id: string; title: string; subtitle: string | null; status: 'requested' | 'paid' | 'printing' | 'sent' | 'cancelled'; at: string; cover: string | null; coverPath: string | null };

/** How many things the family shown has for an album (photos + written pages) */
export async function albumItems(): Promise<number> {
  const me = await loadMe();
  if (!me) return 0;
  const { data, error } = await supabase.rpc('album_items', { fid: me.familyId });
  if (error) throw error;
  return (data as number) ?? 0;
}

/** The album being made, kept between its steps (one at a time) */
export type PrintDraft = { title: string; subtitle: string; books: string[]; photos: boolean; address: Address };
export const emptyAddress: Address = { name: '', street: '', city: '', postcode: '', country: '', phone: '' };

export async function orderPrint(d: PrintDraft): Promise<string> {
  const me = await loadMe();
  if (!me) throw new Error('signed out');
  const { data, error } = await supabase.rpc('order_print', {
    fid: me.familyId,
    album_title: d.title,
    album_subtitle: d.subtitle,
    books: d.books,
    with_photos: d.photos,
    ship_to: d.address,
  });
  if (error || !data) throw error ?? new Error('order_print');
  return data as string;
}

/** The family's printed albums, newest first (for the Libro tab), each with its cover */
export async function myPrints(): Promise<PrintOrder[]> {
  const me = await loadMe();
  if (!me) return [];
  const { data } = await supabase.from('print_orders').select('id, title, subtitle, status, created_at, book_ids').eq('family_id', me.familyId).order('created_at', { ascending: false });
  const orders = data ?? [];
  const bookIds = orders.map((o) => o.book_ids?.[0]).filter(Boolean);
  const { data: books } = bookIds.length ? await supabase.from('photo_albums').select('id, cover_path').in('id', bookIds) : { data: [] };
  const coverOf = new Map((books ?? []).map((b) => [b.id, b.cover_path as string | null]));
  const paths = [...coverOf.values()].filter((p): p is string => Boolean(p));
  const links = paths.length ? await signedUrls('family-photos', paths).catch(() => ({}) as Record<string, string>) : {};
  return orders.map((o) => {
    const path = coverOf.get(o.book_ids?.[0]) ?? null;
    return { id: o.id, title: o.title, subtitle: o.subtitle, status: o.status, at: o.created_at, coverPath: path, cover: path ? (links[path] ?? null) : null };
  });
}

/** Orders the print of a full book (30); the cover is the one the family chose */
export async function orderBookPrint(bookId: string, d: Pick<PrintDraft, 'title' | 'subtitle' | 'address'>): Promise<string> {
  const { data, error } = await supabase.rpc('order_book_print', { book: bookId, album_title: d.title, album_subtitle: d.subtitle, ship_to: d.address });
  if (error || !data) throw error ?? new Error('order_book_print');
  return data as string;
}

/** An order whose payment was closed or failed: removed again by whoever made it */
export async function dropUnpaid(orderId: string) {
  await supabase.rpc('drop_unpaid_print', { order_id: orderId });
}

/** Printing on? (app_settings.print_enabled, switched on by Arnau once Stripe is live) */
export async function printEnabled(): Promise<boolean> {
  const { data } = await supabase.from('app_settings').select('value').eq('key', 'print_enabled').maybeSingle();
  return data?.value === true;
}
