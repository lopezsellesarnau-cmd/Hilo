// Hilo: Stripe tells us a printed album was paid (payment_intent.succeeded) → the order becomes 'paid'.
// Deploy with --no-verify-jwt (Stripe calls it, not a user); the signature is checked instead.
// Secrets: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET (the endpoint's whsec_…).
// Arnau's "new album" notice: Stripe's own email for successful payments (Stripe settings), no code here.

import { createClient } from 'npm:@supabase/supabase-js@2.117.3';
import Stripe from 'npm:stripe@17.7.0';

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!);
const crypto = Stripe.createSubtleCryptoProvider();

Deno.serve(async (req) => {
  const signature = req.headers.get('Stripe-Signature');
  if (!signature) return new Response('No signature', { status: 400 });
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(await req.text(), signature, Deno.env.get('STRIPE_WEBHOOK_SECRET')!, undefined, crypto);
  } catch {
    return new Response('Bad signature', { status: 400 });
  }
  if (event.type === 'payment_intent.succeeded') {
    const pi = event.data.object as Stripe.PaymentIntent;
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { error } = await admin
      .from('print_orders')
      .update({ status: 'paid', price_cents: pi.amount, updated_at: new Date().toISOString() })
      .eq('payment_intent', pi.id)
      .eq('status', 'requested');
    // Stripe retries on a non-2xx
    if (error) return new Response('Retry', { status: 500 });
  }
  return new Response('ok');
});
