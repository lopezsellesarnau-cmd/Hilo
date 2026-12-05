import { PlatformPay, PlatformPayButton } from '@stripe/stripe-react-native';

/** Apple's own Apple Pay button (App Review asks for it), black and round like Hilo's big buttons */
export function ApplePayButton({ onPress, disabled }: { onPress: () => void; disabled?: boolean }) {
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
