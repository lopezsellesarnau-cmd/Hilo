/** Paying only on the iPhone (see pay.ios.ts); elsewhere the album can't be paid yet */
export async function canPay(): Promise<boolean> {
  return false;
}

export async function payForPrint(_orderId: string, _name: string): Promise<'paid' | 'cancelled' | 'failed'> {
  return 'failed';
}

/** No Stripe outside the iPhone */
export const stripeInBuild = false;

/** Why the last payment failed (iPhone only) */
export const payError = '';
