import { router } from 'expo-router';
import { useEffect } from 'react';

/** Back from the bank (iDEAL): Stripe's sheet takes over again, so just go back to where the payment was */
export default function StripeRedirect() {
  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, []);
  return null;
}
