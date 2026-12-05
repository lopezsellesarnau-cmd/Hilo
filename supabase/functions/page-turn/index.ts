// Hilo: "it's your turn to write" in an album's book (plan: vault Senior-App/18-una-app-plan, step 4c).
// Called by the writer's phone right after saving a page and passing the pen ("@Carla"). Only someone in that
// family can call it, and each turn is told once (album_turns.pushed_at). To the phones of the person whose turn
// it is: a family member's (push_tokens) or a grandparent's (senior_push_tokens). Tapping it opens the page to write.
// Straight to Apple (APNs) with the team's .p8 key, like photo-added (same code: the dashboard deploys one file).

import { createClient } from 'npm:@supabase/supabase-js@2.117.3';
import { importPKCS8, SignJWT } from 'npm:jose@5.9.6';

type Locale = 'es' | 'en' | 'nl';

// "Ana passed you the pen: it's your turn to write in Sunday lunch"
const turnText = {
  es: (by: string, album: string) => `${by} te pasa el boli: te toca escribir en «${album}».`,
  en: (by: string, album: string) => `${by} passed you the pen: your turn to write in "${album}".`,
  nl: (by: string, album: string) => `${by} geeft je de pen: jij schrijft verder in "${album}".`,
};
const chapter = { es: (n: number) => `Capítulo ${n}`, en: (n: number) => `Chapter ${n}`, nl: (n: number) => `Hoofdstuk ${n}` };
const pick = <T,>(map: Record<Locale, T>, locale: string): T => map[(locale in map ? locale : 'es') as Locale];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** The JWT Apple asks for, signed with the .p8 key */
async function apnsToken() {
  const key = await importPKCS8(Deno.env.get('APNS_KEY')!.replaceAll('\\n', '\n'), 'ES256');
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: Deno.env.get('APNS_KEY_ID')! })
    .setIssuer(Deno.env.get('APNS_TEAM_ID')!)
    .setIssuedAt()
    .sign(key);
}

/** One alert; production first, then sandbox (development builds). 'gone' = dead token, remove it. */
async function sendPush(jwt: string, token: string, body: string, url: string): Promise<'sent' | 'gone' | 'failed'> {
  const payload = JSON.stringify({
    aps: { alert: { title: 'Hilo', body }, sound: 'default' },
    // expo-notifications reads the data from "body"; tapping it opens the photo
    body: { url },
  });
  for (const host of ['api.push.apple.com', 'api.sandbox.push.apple.com']) {
    const res = await fetch(`https://${host}/3/device/${token}`, {
      method: 'POST',
      headers: {
        authorization: `bearer ${jwt}`,
        'apns-topic': Deno.env.get('APNS_TOPIC') ?? 'com.arnolop.hilo',
        'apns-push-type': 'alert',
        'apns-priority': '10',
      },
      body: payload,
    });
    if (res.ok) return 'sent';
    const reason = ((await res.json().catch(() => ({}))) as { reason?: string }).reason;
    if (res.status === 410 || reason === 'Unregistered') return 'gone';
    if (reason === 'BadDeviceToken') continue;
    console.error('apns', host, res.status, reason);
    return 'failed';
  }
  return 'gone';
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'auth' }, 401);
  const url = Deno.env.get('SUPABASE_URL')!;
  const db = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: userData } = await db.auth.getUser(auth.replace('Bearer ', ''));
  const caller = userData.user?.id;
  if (!caller) return json({ error: 'auth' }, 401);

  const { album_id } = (await req.json().catch(() => ({}))) as { album_id?: string };
  if (!album_id) return json({ error: 'album' }, 400);

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: turn } = await admin.from('album_turns').select('album_id, family_id, person_id, asked_by, pushed_at').eq('album_id', album_id).maybeSingle();
  if (!turn) return json({ sent: 0 });
  // only someone in that family, and once per turn
  const { data: inFamily } = await admin.from('people').select('id').eq('family_id', turn.family_id).eq('user_id', caller).maybeSingle();
  if (!inFamily) return json({ error: 'auth' }, 403);
  if (turn.pushed_at) return json({ sent: 0, already: true });
  await admin.from('album_turns').update({ pushed_at: new Date().toISOString() }).eq('album_id', album_id);

  const [{ data: album }, { data: who }, { data: by }] = await Promise.all([
    admin.from('photo_albums').select('number, title').eq('id', album_id).maybeSingle(),
    admin.from('people').select('id, user_id, role').eq('id', turn.person_id).maybeSingle(),
    admin.from('people').select('display_name').eq('id', turn.asked_by).maybeSingle(),
  ]);
  if (!who?.user_id) return json({ sent: 0 });
  const [{ data: memberTokens }, { data: grandTokens }] = await Promise.all([
    admin.from('push_tokens').select('token, locale').eq('user_id', who.user_id),
    admin.from('senior_push_tokens').select('token, locale').eq('senior_id', who.id),
  ]);
  const jwt = await apnsToken();
  const open = `/album/write?id=${album_id}`;
  let sent = 0;
  const send = async (table: 'push_tokens' | 'senior_push_tokens', tokens: { token: string; locale: string }[] | null) => {
    for (const t of tokens ?? []) {
      const name = album?.title ?? pick(chapter, t.locale)(album?.number ?? 1);
      const r = await sendPush(jwt, t.token, pick(turnText, t.locale)(by?.display_name ?? 'Hilo', name), open);
      if (r === 'sent') sent++;
      if (r === 'gone') await admin.from(table).delete().eq('token', t.token);
    }
  };
  await send('push_tokens', memberTokens);
  await send('senior_push_tokens', grandTokens);
  return json({ sent });
});
