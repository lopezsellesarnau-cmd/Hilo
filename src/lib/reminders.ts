import * as Notifications from 'expo-notifications';
import { t } from '@/i18n';
import { loadMe } from '@/lib/me';
import { SNOOZE, toReplace } from '@/lib/reminder-plan';
import { supabase } from '@/lib/supabase';
import { localNow } from '@/lib/time';

/**
 * Local reminders on the grandparent's phone: each pill (the daily talk too, before the one-app change).
 * Scheduled on the phone itself (no server, no push), so they also work without internet.
 * Each pill alert has a button, "Ya me la he tomado", that notes it like her pills screen does.
 */

/** The pill alerts' category: the "taken" button */
const PILL = 'pill';
const TAKEN = 'taken';

/** Once per launch, before scheduling: the button on the pill alerts */
export async function registerPillActions() {
  await Notifications.setNotificationCategoryAsync(PILL, [
    // It opens Hilo for a moment: without that, iOS drops the tap when Hilo was closed
    { identifier: TAKEN, buttonTitle: t.reminders.taken, options: { opensAppToForeground: true } },
  ]);
}

// Shown even when Hilo is open
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Where a tapped reminder (or the family's alert) should open */
export function reminderUrl(n: Notifications.Notification) {
  const url = n.request.content.data?.url;
  if (url === '/talk' || url === '/pills' || url === '/family/today' || url === '/family/talks') return url;
  // a photo the family shared (photo-added)
  return typeof url === 'string' && /^\/photo\/[0-9a-f-]{36}$/.test(url) ? (url as `/photo/${string}`) : null;
}

type Medication = { id: string; name: string; times: string[]; weekdays: number[] };

/** Asks once. Returns whether Hilo can show reminders. */
export async function askForReminders() {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || !current.canAskAgain) return current.granted;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** 'HH:mm' or 'HH:mm:ss' → hour and minute */
const parts = (t: string) => ({ hour: Number(t.slice(0, 2)), minute: Number(t.slice(3, 5)) });

/**
 * Replaces every scheduled reminder with the current schedule.
 * Called on the home, so changes made by the family arrive the next time the senior opens Hilo.
 */
export async function scheduleReminders(talkTime: string | null, meds: Medication[]) {
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  // Not the "remind me later" she may have just asked for: Home calls this every time she comes back
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(toReplace(scheduled).map((id) => Notifications.cancelScheduledNotificationAsync(id)));

  if (talkTime) {
    await Notifications.scheduleNotificationAsync({
      content: { title: 'Hilo', body: t.reminders.talk, data: { url: '/talk' } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, ...parts(talkTime) },
    });
  }

  for (const med of meds) {
    for (const time of med.times) {
      // which pill and which dose, for the "taken" button
      const content = {
        title: 'Hilo',
        body: t.reminders.pill(med.name),
        categoryIdentifier: PILL,
        data: { url: '/pills', medicationId: med.id, time, name: med.name },
      };
      if (med.weekdays.length === 7) {
        await Notifications.scheduleNotificationAsync({
          content,
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, ...parts(time) },
        });
        continue;
      }
      // ISO weekday (1 = Monday) → iOS calendar weekday (1 = Sunday)
      for (const day of med.weekdays) {
        await Notifications.scheduleNotificationAsync({
          content,
          trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: (day % 7) + 1, ...parts(time) },
        });
      }
    }
  }
}

/** "Recuérdamelo en un rato": one extra reminder for this pill */
export async function remindLater(name: string, minutes: number) {
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  await Notifications.scheduleNotificationAsync({
    content: { title: 'Hilo', body: t.reminders.later(name), data: { url: '/pills', kind: SNOOZE } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: minutes * 60 },
  });
}

/**
 * "Ya me la he tomado" on a pill alert: notes that dose as taken, the same row her pills screen writes.
 * Returns the pill's name when it was saved (for a toast), null when it wasn't that button or it failed.
 */
// Taps already handled: on a cold start both the listener and Welcome can get the same one
const seen = new Set<string>();
/** True the first time this tap is seen, false after (so it isn't handled twice) */
export function firstTime(response: Notifications.NotificationResponse) {
  const id = `${response.notification.request.identifier}:${response.notification.date}:${response.actionIdentifier}`;
  if (seen.has(id)) return false;
  seen.add(id);
  return true;
}

export async function takenFromReminder(response: Notifications.NotificationResponse): Promise<string | null> {
  if (response.actionIdentifier !== TAKEN) return null;
  const data = response.notification.request.content.data ?? {};
  const medicationId = typeof data.medicationId === 'string' ? data.medicationId : null;
  const time = typeof data.time === 'string' ? data.time : null;
  if (!medicationId || !time) return null;
  const me = await loadMe();
  if (!me) return null;
  const { error } = await supabase.from('medication_events').upsert(
    {
      family_id: me.familyId,
      medication_id: medicationId,
      scheduled_date: localNow(me.timezone).date,
      scheduled_time: time,
      status: 'taken',
      confirmed_at: new Date().toISOString(),
      confirmed_by: me.personId,
      source: 'app',
    },
    { onConflict: 'medication_id,scheduled_date,scheduled_time' },
  );
  return error ? null : typeof data.name === 'string' ? data.name : '';
}
