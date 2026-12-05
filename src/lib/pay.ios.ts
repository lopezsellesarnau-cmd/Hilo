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

let ready: Promise<void> | null = null;
const init = (s: StripeSdk) =>
  (ready ??= s.initStripe({ publishableKey: process.env.EXPO_PUBLIC_STRIPE_KEY!, merchantIdentifier: 'merchant.com.arnolop.hilo' }));

export async function canApplePay(): Promise<boolean> {
  const s = sdk();
  if (!s) return false;
  await init(s);
  return s.isPlatformPaySupported();
}

/** 'paid', 'cancelled' (sheet closed) or 'failed' */
export async function payForPrint(orderId: string, label: string): Promise<'paid' | 'cancelled' | 'failed'> {
  const s = sdk();
  if (!s) return 'failed';
  await init(s);
  const { data, error } = await supabase.functions.invoke('create-print-payment', { body: { order_id: orderId } });
  if (error || !data?.client_secret) return 'failed';
  const amount = (data.amount / 100).toFixed(2);
  const res = await s.confirmPlatformPayPayment(data.client_secret, {
    applePay: {
      cartItems: [{ label, amount, paymentType: s.PlatformPay.PaymentType.Immediate }],
      merchantCountryCode: 'NL',
      currencyCode: 'EUR',
    },
  });
  if (!res.error) return 'paid';
  return res.error.code === 'Canceled' ? 'cancelled' : 'failed';
}
