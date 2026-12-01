// Hilo: a push when someone in the family shares a photo (plan: vault Senior-App/17-fotos-plan, step 5).
// Called by the sharer's phone right after the photo is saved. Only the one who shared it can call it, and it sends
// once (family_photos.pushed_at). To the rest of the family's phones (push_tokens, not the sharer's) and to her phone
// (senior_push_tokens). Tapping it opens the photo.
// Straight to Apple (APNs) with the team's .p8 key, like quiet-alert (same code: the dashboard deploys one file).

import { createClient } from 'npm:@supabase/supabase-js@2.117.3';
import { importPKCS8, SignJWT } from 'npm:jose@5.9.6';

type Locale = 'es' | 'en' | 'nl';

// To the family: "Ana shared a photo: Sunday lunch"
const familyText = {
  es: (name: string, caption: string | null) => `${name} ha compartido una foto` + (caption ? `: ${caption}` : '.'),
  en: (name: string, caption: string | null) => `${name} shared a photo` + (caption ? `: ${caption}` : '.'),
  nl: (name: string, caption: string | null) => `${name} heeft een foto gedeeld` + (caption ? `: ${caption}` : '.'),
};
// To her: warmer, and to her
const seniorText = {
  es: (name: string) => `${name} te ha mandado una foto.`,
  en: (name: string) => `${name} sent you a photo.`,
  nl: (name: string) => `${name} heeft je een foto gestuurd.`,
};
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

  const { photo_id } = (await req.json().catch(() => ({}))) as { photo_id?: string };
  if (!photo_id) return json({ error: 'photo' }, 400);

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: photo } = await admin.from('family_photos').select('id, family_id, caption, added_by, pushed_at').eq('id', photo_id).maybeSingle();
  if (!photo) return json({ error: 'photo' }, 404);
  const { data: sharer } = await admin.from('people').select('user_id, display_name').eq('id', photo.added_by).maybeSingle();
  // only the one who shared it, and only once
  if (sharer?.user_id !== caller) return json({ error: 'auth' }, 403);
  if (photo.pushed_at) return json({ sent: 0, already: true });
  await admin.from('family_photos').update({ pushed_at: new Date().toISOString() }).eq('id', photo.id);

  const [{ data: family }, { data: hers }] = await Promise.all([
    admin.from('push_tokens').select('token, locale').eq('family_id', photo.family_id).neq('user_id', caller),
    admin.from('senior_push_tokens').select('token, locale').eq('family_id', photo.family_id),
  ]);
  const jwt = await apnsToken();
  const open = `/photo/${photo.id}`;
  const name = sharer.display_name as string;
  let sent = 0;
  for (const t of family ?? []) {
    const r = await sendPush(jwt, t.token, pick(familyText, t.locale)(name, photo.caption), open);
    if (r === 'sent') sent++;
    if (r === 'gone') await admin.from('push_tokens').delete().eq('token', t.token);
  }
  for (const t of hers ?? []) {
    const r = await sendPush(jwt, t.token, pick(seniorText, t.locale)(name), open);
    if (r === 'sent') sent++;
    if (r === 'gone') await admin.from('senior_push_tokens').delete().eq('token', t.token);
  }
  return json({ sent });
});
