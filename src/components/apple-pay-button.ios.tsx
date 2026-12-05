import { stripeInBuild } from '@/lib/pay';

type StripeSdk = typeof import('@stripe/stripe-react-native');

/** Apple's own Apple Pay button (App Review asks for it), black and round like Hilo's big buttons */
export function ApplePayButton({ onPress, disabled }: { onPress: () => void; disabled?: boolean }) {
  if (!stripeInBuild) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- only when the build has Stripe
  const { PlatformPay, PlatformPayButton } = require('@stripe/stripe-react-native') as StripeSdk;
  return (
    <PlatformPayButton
      type={PlatformPay.ButtonType.Buy}
      appearance={PlatformPay.ButtonStyle.Black}
      borderRadius={32}
      disabled={disabled}
      onPress={onPress}
      style={{ width: '100%', height: 64 }}
    />
  );
}
