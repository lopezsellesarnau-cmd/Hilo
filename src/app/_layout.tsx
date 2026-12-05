import * as Notifications from 'expo-notifications';
import { router, Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { toast, Toaster } from '@/components/toast';
import { t } from '@/i18n';
import { CaptchaHost } from '@/lib/captcha';
import { firstTime, reminderUrl, takenFromReminder } from '@/lib/reminders';
import { colors } from '@/theme';

export default function RootLayout() {
  // Toasts sit above the family's tab bar
  const pathname = usePathname();
  // Tapping a reminder while Hilo is running opens the pills (cold start: see index.tsx).
  // "Ya me la he tomado" on a pill alert notes it and says so; if that fails, the pills screen opens instead.
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener(async (r) => {
      if (!firstTime(r)) return;
      const saved = await takenFromReminder(r).catch(() => null);
      Notifications.clearLastNotificationResponse();
      if (saved !== null) return toast(t.reminders.takenSaved(saved));
      const url = reminderUrl(r.notification);
      if (url) router.push(url);
    });
    return () => sub.remove();
  }, []);

  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
          // Calm page change for older users: the new page fades in while rising a little, no fast slide.
          // The iOS swipe-back gesture still works.
          animation: 'fade_from_bottom',
          animationDuration: 350,
        }}
      />
      <Toaster bottom={pathname.startsWith('/family') ? 64 : 0} />
      <CaptchaHost />
    </>
  );
}
