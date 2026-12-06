// Hilo: "Talk to Hilo" for the family (plan: vault Senior-App/18-una-app-plan, step 6). By voice, like the daily
// talk, from a small bubble on Hoy: Hilo says hi, asks how they're doing, and can tell them how the grandparent's day
// is going. Nothing is stored: the app sends the conversation each turn (last 20) and gets Hilo's next sentence back
// with its audio. `start: true` (no messages) = Hilo's hello. Runs as the caller (RLS).
// Secrets: ANTHROPIC_API_KEY, and the talk's voice (VOICE_PROVIDER, AZURE_SPEECH_*, ELEVENLABS_*), same as talk.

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
Here you talk out loud with one member of the family (not the grandparent), from a small bubble in the app.
Your words are read aloud by a voice, and theirs come from the microphone.

How you talk:
- Warm, light and short: one or two spoken sentences. One question at a time at most.
- Ask how they and the family are doing; listen; be curious about their day.
- If they ask about the grandparent, answer only from "Today" below. If it isn't there, say you don't know.
  Never invent health facts. For anything medical or urgent, tell them to call the grandparent or a doctor.
- You may gently suggest small things the app does (adding a photo or a page to the book, sharing the pen), at most
  once, never pushy.
- If the conversation starts with "(start)", greet them by their first name and ask how they're doing, in one sentence.
- Speak in the language given ("Language"). Plain text only: no markdown, no emojis, no lists (it is read aloud).`;

type Msg = { role: 'user' | 'assistant'; content: string };
type Lang = 'es' | 'en' | 'nl';

// ── Voice: the daily talk's (supabase/functions/talk), copied because the dashboard deploys one file ──
const VOICE_LANG: Record<Lang, string> = { es: 'es-ES', en: 'en-GB', nl: 'nl-NL' };
const AZURE_VOICE: Record<Lang, () => string> = {
  es: () => Deno.env.get('AZURE_SPEECH_VOICE') ?? 'es-ES-ElviraNeural',
  nl: () => Deno.env.get('AZURE_SPEECH_VOICE_NL') ?? 'nl-NL-FennaNeural',
  en: () => Deno.env.get('AZURE_SPEECH_VOICE_EN') ?? 'en-GB-SoniaNeural',
};
const escapeXml = (t: string) =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

async function azureSpeech(text: string, l: Lang): Promise<ArrayBuffer> {
  const xmlLang = VOICE_LANG[l];
  const ssml =
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${xmlLang}">` +
    `<voice name="${AZURE_VOICE[l]()}"><lang xml:lang="${xmlLang}">${escapeXml(text)}</lang></voice></speak>`;
  const res = await fetch(`https://${Deno.env.get('AZURE_SPEECH_REGION')}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': Deno.env.get('AZURE_SPEECH_KEY')!,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
      'User-Agent': 'hilo-family-talk',
    },
    body: ssml,
  });
  if (!res.ok) throw new Error(`azure ${res.status} ${await res.text()}`);
  return res.arrayBuffer();
}

async function elevenLabsSpeech(text: string, l: Lang): Promise<ArrayBuffer> {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${Deno.env.get('ELEVENLABS_VOICE_ID')}?output_format=mp3_44100_64`, {
    method: 'POST',
    headers: { 'xi-api-key': Deno.env.get('ELEVENLABS_API_KEY')!, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: 'eleven_flash_v2_5', language_code: l }),
  });
  if (!res.ok) throw new Error(`elevenlabs ${res.status} ${await res.text()}`);
  return res.arrayBuffer();
}

/** The sentence as mp3 in base64, or null if the voice fails (the bubble then shows it as text) */
async function speak(text: string, l: Lang): Promise<string | null> {
  try {
    const audio = await (Deno.env.get('VOICE_PROVIDER') === 'elevenlabs' ? elevenLabsSpeech(text, l) : azureSpeech(text, l));
    const bytes = new Uint8Array(audio);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  } catch (e) {
    console.error('voice', e);
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'auth' }, 401);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: userData } = await db.auth.getUser(auth.replace('Bearer ', ''));
  if (!userData.user) return json({ error: 'auth' }, 401);

  const body = (await req.json().catch(() => ({}))) as { senior_id?: string; messages?: Msg[]; today?: string; lang?: string; start?: boolean };
  const { senior_id, today } = body;
  const messages: Msg[] = body.start ? [{ role: 'user', content: '(start)' }] : (body.messages ?? []);
  if (!senior_id || !Array.isArray(messages) || !messages.length) return json({ error: 'input' }, 400);
  // the grandparent, read as the caller: only their own family's
  const { data: senior } = await db.from('people').select('id, display_name, locale').eq('id', senior_id).maybeSingle();
  if (!senior) return json({ error: 'senior' }, 404);
  // Hilo speaks the language chosen for the grandparent in onboarding, not the phone's
  const pick = senior.locale ?? body.lang;
  const l: Lang = pick === 'en' || pick === 'nl' ? pick : 'es';
  const { data: me } = await db.from('people').select('display_name').eq('user_id', userData.user.id).limit(1).maybeSingle();

  const chat = messages
    .slice(-MAX_MESSAGES)
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_TEXT) }));
  // Claude's turns alternate starting with the user: the context opens it
  const intro = `Language: ${l}. Talking with: ${me?.display_name ?? 'a family member'}. The grandparent: ${senior.display_name}.\nToday: ${(today ?? '').slice(0, 800) || 'nothing known'}`;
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
    const said = reply.slice(0, 800);
    return json({ reply: said, audio: await speak(said, l), lang: l });
  } catch (e) {
    console.error('family-talk', String(e));
    return json({ error: 'model' }, 502);
  }
});
