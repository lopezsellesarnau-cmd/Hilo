// Hilo: "Deja que Hilo lo escriba" (plan: vault Senior-App/18-una-app-plan, step 4b). Someone in the family talks
// about an album's photos; the phone writes down what they said (on the phone when it can) and sends the words
// here; Claude turns them into a page of the family's book, in their words and their voice, nothing made up.
// They read it and change what they want before saving: this only returns the text, it doesn't save anything.

import Anthropic from 'npm:@anthropic-ai/sdk@0.133.0';
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';

// The same writer as the life-story chapters (talk/index.ts)
const WRITER_MODEL = 'claude-sonnet-5-5';
const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const WRITER = `You help a family write the book of a photo album together. One person in the family has just said,
out loud, what they remember about these photos. You receive their words exactly as the phone heard them: with
repetitions, false starts, "eh", words the phone got wrong, sentences that run on.

Write their page of the book:
- In their voice and in the first person, as if they had written it with care. Keep their words, their
  expressions and their way of saying things; just tidy what comes from speaking (repetitions, "eh", false starts)
  and fix what the phone clearly misheard.
- Nothing they didn't say: no names, dates, places, feelings or details of your own. If something is unclear,
  leave it out rather than guess.
- In the language they spoke.
- Plain text: one to four short paragraphs separated by a blank line. No title, no quotes around it, no
  "Here is your page", no emojis, no markdown.
- If they said almost nothing about a memory, write only what they said, short.`;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'auth' }, 401);
  const url = Deno.env.get('SUPABASE_URL')!;
  // As the caller: the album must be one their family can see (RLS)
  const db = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: userData } = await db.auth.getUser(auth.replace('Bearer ', ''));
  if (!userData.user) return json({ error: 'auth' }, 401);

  const { album_id, said } = (await req.json().catch(() => ({}))) as { album_id?: string; said?: string };
  const words = (said ?? '').trim();
  if (!album_id || !words) return json({ error: 'input' }, 400);
  if (words.length > 8000) return json({ error: 'too long' }, 413);
  const { data: album } = await db.from('photo_albums').select('id, title').eq('id', album_id).maybeSingle();
  if (!album) return json({ error: 'album' }, 404);

  try {
    const res = await anthropic.messages.create({
      model: WRITER_MODEL,
      max_tokens: 2000,
      system: WRITER,
      messages: [{ role: 'user', content: (album.title ? `The album is called "${album.title}".\n\n` : '') + `What they said:\n${words}` }],
    });
    const page = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim();
    if (res.stop_reason !== 'end_turn' || !page) return json({ error: 'writer' }, 502);
    return json({ page: page.slice(0, 6000) });
  } catch (e) {
    console.error('write-page', String(e));
    return json({ error: 'writer' }, 502);
  }
});
