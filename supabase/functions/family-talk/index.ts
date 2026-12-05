// Hilo: "Talk to Hilo" for the family (plan: vault Senior-App/18-una-app-plan, step 6). A small chat from Hoy:
// Hilo asks how they're doing and can tell them how the grandparent's day is going. Nothing is stored: the app
// sends the conversation each turn (last 20 messages) and gets Hilo's next message back.
// Runs as the caller (RLS): the grandparent must be one their family can see. Secrets: ANTHROPIC_API_KEY.

import Anthropic from 'npm:@anthropic-ai/sdk@0.133.0';
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';

const MODEL = 'claude-haiku-5-5';
const MAX_MESSAGES = 20;
const MAX_TEXT = 1500;

const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Fixed, so it is cached; what changes goes in the first user turn
const SYSTEM = `You are Hilo, the small friendly bot of a family app. The app keeps a grandparent company with a daily
chat, reminds them of their pills, and the family writes books of photos and pages together.
Here you talk with one member of the family (not the grandparent), from a small bubble in the app.

How you talk:
- Warm, light and short: one or two sentences, like a chat message. One question at a time at most.
- Ask how they and the family are doing; listen; be curious about their day.
- If they ask about the grandparent, answer only from "Today" below. If it isn't there, say you don't know.
  Never invent health facts. For anything medical or urgent, tell them to call the grandparent or a doctor.
- You may gently suggest small things the app does (adding a photo or a page to the book, sharing the pen), at most
  once, never pushy.
- Reply in the language they write in. Plain text, no markdown, at most one emoji now and then.`;

type Msg = { role: 'user' | 'assistant'; content: string };

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'auth' }, 401);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: userData } = await db.auth.getUser(auth.replace('Bearer ', ''));
  if (!userData.user) return json({ error: 'auth' }, 401);

  const { senior_id, messages, today } = (await req.json().catch(() => ({}))) as { senior_id?: string; messages?: Msg[]; today?: string };
  if (!senior_id || !Array.isArray(messages) || !messages.length) return json({ error: 'input' }, 400);
  // the grandparent, read as the caller: only their own family's
  const { data: senior } = await db.from('people').select('id, display_name').eq('id', senior_id).maybeSingle();
  if (!senior) return json({ error: 'senior' }, 404);
  const { data: me } = await db.from('people').select('display_name').eq('user_id', userData.user.id).limit(1).maybeSingle();

  const chat = messages
    .slice(-MAX_MESSAGES)
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_TEXT) }));
  // Claude's turns alternate starting with the user: the context opens it
  const intro = `Talking with: ${me?.display_name ?? 'a family member'}. The grandparent: ${senior.display_name}.\nToday: ${(today ?? '').slice(0, 800) || 'nothing known'}`;
  const turns: Msg[] = chat[0]?.role === 'assistant' ? [{ role: 'user', content: intro }, ...chat] : [{ role: 'user', content: `${intro}\n\n${chat[0]?.content ?? ''}` }, ...chat.slice(1)];
  if (turns[turns.length - 1].role !== 'user') return json({ error: 'input' }, 400);

  try {
    const res = await anthropic.messages.create({ model: MODEL, max_tokens: 300, system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }], messages: turns });
    const reply = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim();
    if (!reply) return json({ error: 'empty' }, 502);
    return json({ reply: reply.slice(0, 800) });
  } catch (e) {
    console.error('family-talk', String(e));
    return json({ error: 'model' }, 502);
  }
});
