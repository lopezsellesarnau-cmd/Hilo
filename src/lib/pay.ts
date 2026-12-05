/** Apple Pay only on the iPhone (see pay.ios.ts); elsewhere the album can't be paid yet */
export async function canApplePay(): Promise<boolean> {
  return false;
}

export async function payForPrint(_orderId: string, _label: string): Promise<'paid' | 'cancelled' | 'failed'> {
  return 'failed';
}

/** No Stripe outside the iPhone */
export const stripeInBuild = false;
