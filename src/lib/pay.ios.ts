import { confirmPlatformPayPayment, initStripe, isPlatformPaySupported, PlatformPay } from '@stripe/stripe-react-native';

import { supabase } from '@/lib/supabase';

/**
 * Paying for the printed album with Apple Pay (Stripe, Arnau's NL account). The server sets the price and makes the
 * payment (create-print-payment); Apple's sheet confirms it; Stripe's webhook marks the order paid.
 */

let ready: Promise<void> | null = null;
const init = () =>
  (ready ??= initStripe({ publishableKey: process.env.EXPO_PUBLIC_STRIPE_KEY!, merchantIdentifier: 'merchant.com.arnolop.hilo' }));

export async function canApplePay(): Promise<boolean> {
  await init();
  return isPlatformPaySupported();
}

/** 'paid', 'cancelled' (sheet closed) or 'failed' */
export async function payForPrint(orderId: string, label: string): Promise<'paid' | 'cancelled' | 'failed'> {
  await init();
  const { data, error } = await supabase.functions.invoke('create-print-payment', { body: { order_id: orderId } });
  if (error || !data?.client_secret) return 'failed';
  const amount = (data.amount / 100).toFixed(2);
  const res = await confirmPlatformPayPayment(data.client_secret, {
    applePay: {
      cartItems: [{ label, amount, paymentType: PlatformPay.PaymentType.Immediate }],
      merchantCountryCode: 'NL',
      currencyCode: 'EUR',
    },
  });
  if (!res.error) return 'paid';
  return res.error.code === 'Canceled' ? 'cancelled' : 'failed';
}
