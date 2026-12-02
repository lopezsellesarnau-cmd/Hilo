import { supabase } from '@/lib/supabase';

/**
 * Short-lived links to private photos, reused while they're still good (2 Dec 2026: photos and covers loaded slowly,
 * because each screen asked for new links and the image cache, keyed by link, never matched).
 * Links last an hour; one with less than 10 minutes left is asked again. Show them with `cacheKey: path`, so the
 * image cache keeps the photo by its path, which never changes, across links and across days.
 */
const LIFE = 3600;
const MARGIN = 600_000;
const known = new Map<string, { url: string; until: number }>();

export async function signedUrls(bucket: string, paths: string[]): Promise<Record<string, string>> {
  const now = Date.now();
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const p of new Set(paths)) {
    const hit = known.get(`${bucket}/${p}`);
    if (hit && hit.until - now > MARGIN) out[p] = hit.url;
    else missing.push(p);
  }
  if (missing.length) {
    const { data } = await supabase.storage.from(bucket).createSignedUrls(missing, LIFE);
    for (const d of data ?? []) {
      if (!d.signedUrl || !d.path) continue;
      known.set(`${bucket}/${d.path}`, { url: d.signedUrl, until: now + LIFE * 1000 });
      out[d.path] = d.signedUrl;
    }
  }
  return out;
}
