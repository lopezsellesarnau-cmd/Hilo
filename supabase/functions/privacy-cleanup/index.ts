// Hilo: deletes what must not be kept. Run every hour by Supabase Cron (same secret as quiet-alert).
// Today: the recordings of "Escuchar mi historia" whose chapter was discarded, taken back to draft or
// deleted with the account. Within an hour of the family deleting something, its audio is gone too.
// The same for the photos on her stories (family app v2): a discarded story, a photo taken off, a deleted account.
// And her documents (locked on the family's phones): a deleted document, a deleted account, a half-finished upload.
// And the family's shared photos the same way: a deleted photo, a deleted account, a half-finished upload.
// Also the anonymous accounts of pairings that never finished (wrong code), after 7 days, and her talks word
// for word 90 days after each talk.

import { createClient } from 'npm:@supabase/supabase-js@2.117.3';

const BUCKET = 'chapter-audio';
const PHOTOS = 'chapter-photos';
const DOCS = 'family-docs';
const FAMILY_PHOTOS = 'family-photos';
/** Storage removes at most this many files per call */
const BATCH = 100;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Compares secrets in constant time (hashing first hides the length too). False if either is empty. */
async function sameSecret(given: string | null | undefined, expected: string | null | undefined) {
  if (!given || !expected) return false;
  const digest = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  // Only Supabase Cron (or Arnau testing) knows this secret
  if (!(await sameSecret(req.headers.get('x-cron-secret'), Deno.env.get('CRON_SECRET')))) return json({ error: 'auth' }, 401);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: paths, error } = await admin.rpc('orphan_chapter_audio');
  if (error) {
    console.error('list', error.message);
    return json({ error: 'list' }, 500);
  }

  const files = (paths ?? []) as string[];
  let deleted = 0;
  for (let i = 0; i < files.length; i += BATCH) {
    const { data, error: e } = await admin.storage.from(BUCKET).remove(files.slice(i, i + BATCH));
    if (e) console.error('remove', e.message);
    else deleted += data?.length ?? 0;
  }

  // Story photos with no story (or no longer on it)
  const { data: photoPaths, error: pe } = await admin.rpc('orphan_chapter_photos');
  if (pe) console.error('photos list', pe.message);
  const photos = (photoPaths ?? []) as string[];
  let photosDeleted = 0;
  for (let i = 0; i < photos.length; i += BATCH) {
    const { data, error: e } = await admin.storage.from(PHOTOS).remove(photos.slice(i, i + BATCH));
    if (e) console.error('photos remove', e.message);
    else photosDeleted += data?.length ?? 0;
  }

  // Locked documents with no row
  const { data: docPaths, error: de } = await admin.rpc('orphan_family_docs');
  if (de) console.error('docs list', de.message);
  const docs = (docPaths ?? []) as string[];
  let docsDeleted = 0;
  for (let i = 0; i < docs.length; i += BATCH) {
    const { data, error: e } = await admin.storage.from(DOCS).remove(docs.slice(i, i + BATCH));
    if (e) console.error('docs remove', e.message);
    else docsDeleted += data?.length ?? 0;
  }

  // The family's shared photos with no row
  const { data: sharedPaths, error: se } = await admin.rpc('orphan_family_photos');
  if (se) console.error('family photos list', se.message);
  const shared = (sharedPaths ?? []) as string[];
  let sharedDeleted = 0;
  for (let i = 0; i < shared.length; i += BATCH) {
    const { data, error: e } = await admin.storage.from(FAMILY_PHOTOS).remove(shared.slice(i, i + BATCH));
    if (e) console.error('family photos remove', e.message);
    else sharedDeleted += data?.length ?? 0;
  }

  const { data: users, error: u } = await admin.rpc('delete_orphan_anonymous_users');
  if (u) console.error('anonymous', u.message);
  const { data: turns, error: t } = await admin.rpc('delete_old_turns');
  if (t) console.error('turns', t.message);
  return json({ found: files.length, deleted, photos: photos.length, photosDeleted, docs: docs.length, docsDeleted, shared: shared.length, sharedDeleted, anonymous: users ?? null, turns: turns ?? null });
});
