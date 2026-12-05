import { router } from 'expo-router';
import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';

import { t } from '@/i18n';
import { registerSeniorCalls } from '@/lib/call';
import { loadCalls } from '@/lib/calls';
import { isGrandparent, loadMe } from '@/lib/me';
import { unreadMessages } from '@/lib/messages';
import { unseenPhotos } from '@/lib/photos';
import { familyHasAccess, myFamilyId } from '@/lib/purchases';
import { registerSeniorPush } from '@/lib/push';
import { askForReminders, registerPillActions, scheduleReminders } from '@/lib/reminders';
import { loadSeniorDay } from '@/lib/senior-day';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

/** Same as quiet-alert and Hoy */
const CALL_DAYS = 3;

/** What the tab badges show: new photos in Fotos; stories waiting in Libro; her new messages, or a call that is due, in Familia */
async function loadBadges(): Promise<{ stories: number; callDue: boolean; messages: number; photos: number }> {
  const { data: senior } = await supabase.from('people').select('id, user_id').eq('role', 'senior').limit(1).maybeSingle();
  if (!senior) return { stories: 0, callDue: false, messages: 0, photos: 0 };
  const [{ count }, calls, messages, photos] = await Promise.all([
    supabase.from('chapters').select('id', { count: 'exact', head: true }).eq('person_id', senior.id).eq('status', 'draft'),
    senior.user_id ? loadCalls(senior.id, 1) : Promise.resolve(null),
    unreadMessages(senior.id).catch(() => 0),
    unseenPhotos().catch(() => 0),
  ]);
  const callDue = Boolean(calls && (!calls.length || Date.now() - Date.parse(calls[0].at) >= CALL_DAYS * 86_400_000));
  return { stories: count ?? 0, callDue, messages, photos };
}

/** The family app: Hoy, Salud, Fotos, Libro and Charlas (Ajustes is a button on Hoy). Only with a trial or a subscription: otherwise, the paywall. */
export default function FamilyLayout() {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    myFamilyId()
      .then(async (id) => {
        if (id && !(await familyHasAccess(id))) return router.replace('/paywall');
        setAllowed(true);
      })
      .catch(() => setAllowed(true));
  }, []);

  // Again on every tab change, so a story approved or a call noted clears its badge
  const [badges, setBadges] = useState({ stories: 0, callDue: false, messages: 0, photos: 0 });
  const refreshBadges = useCallback(() => {
    loadBadges()
      .then(setBadges)
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (allowed) refreshBadges();
  }, [allowed, refreshBadges]);

  // A grandparent on their own phone: the family can ring it and share photos to it, and their pill alarms
  // ("Ya me la he tomado" on each) are set from here now that their old Home is gone.
  // They don't see the Familia tab: it's about calling them.
  const [grandparent, setGrandparent] = useState(false);
  useEffect(() => {
    if (!allowed) return;
    loadMe()
      .then(async (me) => {
        if (!isGrandparent(me)) return;
        setGrandparent(true);
        registerSeniorCalls();
        registerSeniorPush();
        await registerPillActions();
        if (!(await askForReminders())) return;
        const day = await loadSeniorDay();
        // No daily-talk alarm any more: only the pills
        if (day.me) await scheduleReminders(null, day.meds);
      })
      .catch(() => {});
  }, [allowed]);

  if (!allowed) return <View style={{ flex: 1, backgroundColor: colors.background }} />;

  // The system tab bar: Liquid Glass on iPhone, Material on Android. SF Symbols on iPhone, Material icons elsewhere.
  return (
    <NativeTabs
      screenListeners={{ focus: refreshBadges }}
      tintColor={colors.ink}
      iconColor={colors.muted}
      badgeBackgroundColor={colors.ink}
      labelStyle={{ fontWeight: '600' }}
      // The web has no system bar: a black pill with white labels, the open tab white
      {...(Platform.OS === 'web'
        ? {
            backgroundColor: colors.ink,
            indicatorColor: colors.background,
            labelStyle: { fontWeight: '600', color: colors.onAccent },
            badgeBackgroundColor: colors.onAccent,
            badgeTextColor: colors.ink,
          }
        : {})}>
      <NativeTabs.Trigger name="today">
        <NativeTabs.Trigger.Label>{t.today.title}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="sun.max" md="light_mode" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="health">
        <NativeTabs.Trigger.Label>{t.health.tab}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="heart" md="favorite" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="photos">
        <NativeTabs.Trigger.Label>{t.photos.tab}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="photo.on.rectangle" md="photo_library" />
        {badges.photos ? <NativeTabs.Trigger.Badge>{String(badges.photos)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="book">
        <NativeTabs.Trigger.Label>{t.familyBook.tab}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="book.closed" md="menu_book" />
        {/* `hidden` showed a "0" on iOS: no badge at all when nothing waits */}
        {badges.stories ? <NativeTabs.Trigger.Badge>{String(badges.stories)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="talks" hidden={grandparent}>
        <NativeTabs.Trigger.Label>{t.talks.tab}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="person.2" md="group" />
        <NativeTabs.Trigger.Badge hidden={!badges.messages && !badges.callDue}>
          {badges.messages ? String(badges.messages) : '!'}
        </NativeTabs.Trigger.Badge>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
