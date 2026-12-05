import { NativeModules } from 'react-native';

import { supabase } from '@/lib/supabase';

/**
 * Paying for the printed album with Apple Pay (Stripe, Arnau's NL account). The server sets the price and makes the
 * payment (create-print-payment); Apple's sheet confirms it; Stripe's webhook marks the order paid.
 * Stripe is loaded only when its native code is in the build (older dev builds don't have it: no Apple Pay there).
 */

type StripeSdk = typeof import('@stripe/stripe-react-native');
export const stripeInBuild = Boolean(NativeModules.StripeSdk);
// eslint-disable-next-line @typescript-eslint/no-require-imports -- only when the build has Stripe
const sdk = (): StripeSdk | null => (stripeInBuild ? (require('@stripe/stripe-react-native') as StripeSdk) : null);

/** Why the last payment failed (shown in development builds) */
export let payError = '';

/** The key the server gives (test or live, set in Supabase); the build's own only as a fallback */
let initedWith: string | null = null;
const init = async (s: StripeSdk, key?: string | null) => {
  const publishableKey = key || initedWith || process.env.EXPO_PUBLIC_STRIPE_KEY!;
  if (publishableKey === initedWith) return;
  await s.initStripe({ publishableKey, merchantIdentifier: 'merchant.com.arnolop.hilo' });
  initedWith = publishableKey;
};

/** The payment sheet works whenever Stripe is in the build (cards always; Apple Pay if the iPhone has it) */
export async function canPay(): Promise<boolean> {
  return stripeInBuild;
}

/**
 * Stripe's payment sheet in Hilo's style: Apple Pay first, then a card typed by hand, or iDEAL.
 * 'paid', 'cancelled' (sheet closed) or 'failed'
 */
export async function payForPrint(orderId: string, name: string): Promise<'paid' | 'cancelled' | 'failed'> {
  const s = sdk();
  if (!s) return 'failed';
  await init(s);
  const { data, error } = await supabase.functions.invoke('create-print-payment', { body: { order_id: orderId } });
  if (error || !data?.client_secret) {
    // the function's own answer, e.g. {"error":"…"}
    const body = await (error as { context?: Response } | null)?.context?.text?.().catch(() => '');
    payError = `server: ${error?.message ?? 'no client secret'} ${body ?? ''}`;
    return 'failed';
  }
  await init(s, data.publishable_key as string | null);
  const { error: initError } = await s.initPaymentSheet({
    merchantDisplayName: 'Hilo',
    paymentIntentClientSecret: data.client_secret,
    applePay: { merchantCountryCode: 'NL' },
    returnURL: 'hilo://stripe-redirect',
    defaultBillingDetails: { name },
    appearance: {
      font: { scale: 1.05 },
      shapes: { borderRadius: 18, borderWidth: 0 },
      colors: { primary: '#111111', background: '#FFFFFF', componentBackground: '#F2F1EE', componentText: '#111111', primaryText: '#111111', secondaryText: '#8A8A8A', placeholderText: '#A8A8A8', icon: '#111111' },
      primaryButton: { shapes: { borderRadius: 32, height: 60 }, colors: { background: '#111111', text: '#FFFFFF' } },
    },
  });
  if (initError) {
    payError = `sheet: ${initError.code} ${initError.message}`;
    return 'failed';
  }
  const res = await s.presentPaymentSheet();
  if (!res.error) return 'paid';
  payError = `pay: ${res.error.code} ${res.error.message}`;
  return res.error.code === 'Canceled' ? 'cancelled' : 'failed';
}
