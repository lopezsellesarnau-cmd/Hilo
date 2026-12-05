// Hilo: the printed album's payment (plan: vault Senior-App/18-una-app-plan, step 5). Called by the app right after
// ordering (print_orders, 'requested'), by a member of that family. The price is set here, never by the app. Makes a
// Stripe PaymentIntent for the payment sheet (Apple Pay, card, iDEAL) and returns its client secret; stripe-webhook marks the order paid.
// Secrets: STRIPE_SECRET_KEY and STRIPE_PUBLISHABLE_KEY (the app uses the one it gets back here, so going live
// is only a change of secrets, never a new build).

import { createClient } from 'npm:@supabase/supabase-js@2.117.3';
import Stripe from 'npm:stripe@17.7.0';

/** The album, shipping included (to check against Prodigi's price) */
const PRICE_CENTS = 4900;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const auth = req.headers.get('Authorization') ?? '';
  const url = Deno.env.get('SUPABASE_URL')!;
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const { data: user } = await asUser.auth.getUser();
  if (!user.user) return json({ error: 'Signed out' }, 401);
  const { order_id } = await req.json().catch(() => ({}));
  if (typeof order_id !== 'string') return json({ error: 'order_id' }, 400);

  // the order, read as the user: RLS lets only their family see it
  const { data: order } = await asUser.from('print_orders').select('id, family_id, status, title, payment_intent').eq('id', order_id).maybeSingle();
  if (!order) return json({ error: 'Not found' }, 404);
  if (order.status !== 'requested') return json({ error: 'Already paid' }, 409);

  const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!);
  // asked again (Apple Pay closed and opened): the same payment
  if (order.payment_intent) {
    const pi = await stripe.paymentIntents.retrieve(order.payment_intent);
    if (pi.status !== 'canceled') return json({ client_secret: pi.client_secret, amount: PRICE_CENTS, publishable_key: Deno.env.get('STRIPE_PUBLISHABLE_KEY') ?? null });
  }
  const pi = await stripe.paymentIntents.create(
    {
      amount: PRICE_CENTS,
      currency: 'eur',
      // Apple Pay, cards and iDEAL: whatever is on in Stripe's payment methods
      automatic_payment_methods: { enabled: true },
      description: `Hilo album: ${order.title}`,
      metadata: { order_id: order.id, family_id: order.family_id },
    },
    { idempotencyKey: `print-${order.id}` },
  );
  await admin.from('print_orders').update({ payment_intent: pi.id, price_cents: PRICE_CENTS, updated_at: new Date().toISOString() }).eq('id', order.id);
  return json({ client_secret: pi.client_secret, amount: PRICE_CENTS, publishable_key: Deno.env.get('STRIPE_PUBLISHABLE_KEY') ?? null });
});
