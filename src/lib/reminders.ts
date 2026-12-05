import * as Notifications from 'expo-notifications';
import { t } from '@/i18n';
import { loadMe } from '@/lib/me';
import { groupName, listNames } from '@/lib/pill-groups';
import { SNOOZE, toReplace } from '@/lib/reminder-plan';
import { supabase } from '@/lib/supabase';
import { localNow } from '@/lib/time';

/**
 * Local reminders on the grandparent's phone: each pill (the daily talk too, before the one-app change).
 * Scheduled on the phone itself (no server, no push), so they also work without internet.
 * Each pill alert has a button, "Ya me la he tomado", that notes it like her pills screen does.
 */

/** The pill alerts' categories: the "taken" button, for one pill or for the whole group */
const PILL = 'pill';
const PILLS = 'pills';
const TAKEN = 'taken';

/** Once per launch, before scheduling: the button on the pill alerts */
export async function registerPillActions() {
  // It opens Hilo for a moment: without that, iOS drops the tap when Hilo was closed
  const opens = { opensAppToForeground: true };
  await Notifications.setNotificationCategoryAsync(PILL, [{ identifier: TAKEN, buttonTitle: t.reminders.taken, options: opens }]);
  await Notifications.setNotificationCategoryAsync(PILLS, [{ identifier: TAKEN, buttonTitle: t.reminders.takenAll, options: opens }]);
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
  if (url === '/talk' || url === '/pills' || url === '/her-pills' || url === '/family/today' || url === '/family/talks') return url;
  if (typeof url !== 'string') return null;
  // a photo the family shared (photo-added)
  if (/^\/photo\/[0-9a-f-]{36}$/.test(url)) return url as `/photo/${string}`;
  // your turn to write in an album's book (page-turn)
  if (/^\/album\/write\?id=[0-9a-f-]{36}$/.test(url)) return url as `/album/write?id=${string}`;
  return null;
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

  // One alarm per group (a time of day with every pill taken then), Dec 2026: "Desayuno: Sintrom, Omeprazol y Adiro"
  const times = [...new Set(meds.flatMap((m) => m.times.map((x) => x.slice(0, 5))))].sort();
  for (const time of times) {
    // the pills of this time on each weekday (ISO 1 = Monday); some are only taken on some days
    const byDay = [1, 2, 3, 4, 5, 6, 7].map((day) => meds.filter((m) => m.weekdays.includes(day) && m.times.some((x) => x.slice(0, 5) === time)));
    const content = (list: Medication[]) => ({
      title: 'Hilo',
      body: list.length === 1 ? t.reminders.pill(list[0].name) : t.reminders.group(groupName(time), listNames(list.map((m) => m.name))),
      categoryIdentifier: list.length === 1 ? PILL : PILLS,
      // a tap opens her pills by time of day (the family's screen, which is hers too since Dec 2026)
      data: { url: '/her-pills', time, medicationIds: list.map((m) => m.id), name: listNames(list.map((m) => m.name)) },
    });
    const key = (list: Medication[]) => list.map((m) => m.id).sort().join(',');
    // the same pills every day: one daily alarm
    if (byDay.every((list) => list.length && key(list) === key(byDay[0]))) {
      await Notifications.scheduleNotificationAsync({
        content: content(byDay[0]),
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, ...parts(time) },
      });
      continue;
    }
    // otherwise one per weekday that has any; ISO weekday → iOS calendar weekday (1 = Sunday)
    for (const [i, list] of byDay.entries()) {
      if (!list.length) continue;
      await Notifications.scheduleNotificationAsync({
        content: content(list),
        trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: ((i + 1) % 7) + 1, ...parts(time) },
      });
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
  // a group's alert carries every pill of that time; alerts set before Dec 2026 carry one
  const ids = Array.isArray(data.medicationIds)
    ? data.medicationIds.filter((x): x is string => typeof x === 'string')
    : typeof data.medicationId === 'string'
      ? [data.medicationId]
      : [];
  const time = typeof data.time === 'string' ? data.time : null;
  if (!ids.length || !time) return null;
  const me = await loadMe();
  if (!me) return null;
  const at = new Date().toISOString();
  const date = localNow(me.timezone).date;
  const { error } = await supabase.from('medication_events').upsert(
    ids.map((id) => ({
      family_id: me.familyId,
      medication_id: id,
      scheduled_date: date,
      scheduled_time: time,
      status: 'taken',
      confirmed_at: at,
      confirmed_by: me.personId,
      source: 'app',
    })),
    { onConflict: 'medication_id,scheduled_date,scheduled_time' },
  );
  return error ? null : typeof data.name === 'string' ? data.name : '';
}
