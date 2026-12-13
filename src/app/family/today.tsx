import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DayDot } from '@/components/day-dot';
import { FamilySwitcher } from '@/components/family-switcher';
import { FirstGuide } from '@/components/first-guide';
import { GrandparentRow } from '@/components/grandparent-row';
import { TurnCard } from '@/components/turn-card';
import { LiveBot, useFinger } from '@/components/live-bot';
import { DotBot } from '@/components/dot-bot';
import { HiloChat } from '@/components/hilo-chat';
import { GearIcon } from '@/components/icons';
import { CalendarIcon, CapsuleIcon } from '@/components/health-icons';
import { Widget } from '@/components/widget';
import { ListRow } from '@/components/list-row';
import { PressScale } from '@/components/press-scale';
import { TiltPhoto } from '@/components/tilt-photo';
import { loadTodayDoses } from '@/components/today-pills';
import { WideFrame } from '@/components/wide-split';
import { dateLocale, t } from '@/i18n';
import { iCalled, iVisited, loadCalls, loadMonth, type Call, type MemberCalls } from '@/lib/calls';
import { useMe } from '@/lib/me';
import { currentBook } from '@/lib/album-book';
import { loadLatestPhoto, type LatestPhoto } from '@/lib/photos';
import { registerFamilyPush } from '@/lib/push';
import { onGrandparentChange, selectedSenior } from '@/lib/grandparents';
import { loadHiloShape } from '@/lib/hilo-shape';
import { supabase } from '@/lib/supabase';
import { localNow, showTime } from '@/lib/time';
import { loadVisits, visitWhen, type Visit } from '@/lib/visits';
import { colors, family, fontWeight, spacing } from '@/theme';

import { toast } from '@/components/toast';
type Senior = {
  id: string;
  display_name: string;
  talk_time: string | null;
  user_id: string | null;
  timezone: string;
};

type Talk = {
  started_at: string;
  ended_at: string | null;
  family_note: string | null;
};

/** "De qué hablar con ella" is fresh for this long, then it's old news (as it was in Charlas) */
/** Days without a call or visit before Hoy says so (the evening nudge uses the same) */
const NUDGE_DAYS = 3;
const NOTE_MS = 3 * 86_400_000;

const text = t.today;
/** Same as quiet-alert: after this, "llama" becomes one of the things to do */

/** Her talks today, in her time zone. The latest one first */
const talkedToday = (talks: Talk[], timeZone: string) => {
  const today = localNow(timeZone).date;
  return talks.filter((t) => localNow(timeZone, new Date(t.started_at)).date === today);
};

/**
 * Hoy (1.4, sketch ~/hilo/sketches/today.html, variant A): easy to read at a glance. Hilo's bot and one sentence,
 * the book's newest photo as a big card that sways in 3D, and at most one widget: whatever needs you most
 * (their phone, a visit within 2 days, the pills, the next visit, stories to read). The rest lives in its tab.
 */
const DAY = 86_400_000;
export default function TodayScreen() {
  const [senior, setSenior] = useState<Senior | null>(null);
  // Her Bot looks at your finger anywhere on the screen
  const { finger, handlers } = useFinger();
  const [talks, setTalks] = useState<Talk[]>([]);
  // Stories from her talks waiting for the family, newest first
  const [drafts, setDrafts] = useState<{ id: string; title: string; created_at: string }[]>([]);
  // For the sentence at the top: who is reading, her pills today, and what to talk about with her
  const [, setMe] = useState('');
  const [pills, setPills] = useState<{
    taken: number;
    total: number;
    next: string | null;
  } | null>(null);
  // Tapping the pills widget opens today's list under it
  const [stepsOpen, setStepsOpen] = useState(false);
  const [cardW, setCardW] = useState(0);
  const [, setMonth] = useState<MemberCalls[]>([]);
  const [note, setNote] = useState<string | null>(null);
  // The family's newest photo: the first card, above the pills
  const [photo, setPhoto] = useState<LatestPhoto | null>(null);
  // Her next medical visit, if it's within two weeks: the split-flap board
  const [visit, setVisit] = useState<Visit | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The last time someone in the family called or visited (null: never)
  const [lastCall, setLastCall] = useState<Call | null | undefined>(undefined);
  const [quiet, setQuiet] = useState(0);
  // Talk to Hilo, open
  const [chatOpen, setChatOpen] = useState(false);

  // So the server can tell this phone when she hasn't talked in 2 days
  useEffect(() => {
    registerFamilyPush();
  }, []);

  // Until her first talk: a short checklist instead of empty screens (null once she has talked)
  const [firstDay, setFirstDay] = useState<{
    pills: boolean;
    family: boolean;
  } | null>(null);
  // Pull to refresh; the key also reloads the week and the pills, which load on their own
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const { data, error: e } = await selectedSenior('id, family_id, display_name, talk_time, user_id, timezone, created_at');
    if (e) return setError(t.common.loadFailed);
    setError(null);
    setSenior(data as Senior | null);
    if (!data) return;
    const { data: session } = await supabase.auth.getSession();
    const [{ data: rows }, { data: stories }, calls, { count: everTalked }, { count: meds }, { count: members }, { data: mine }, doses, monthCalls] =
      await Promise.all([
        // Enough to cover today even with several talks
        supabase.from('talk_sessions').select('started_at, ended_at, family_note').eq('person_id', data.id).order('started_at', { ascending: false }).limit(10),
        supabase.from('chapters').select('id, title, created_at').eq('person_id', data.id).eq('status', 'draft').order('created_at', { ascending: false }),
        loadCalls(data.id, 1).catch(() => null),
        supabase.from('talk_sessions').select('id', { count: 'exact', head: true }).eq('person_id', data.id),
        supabase.from('medications').select('id', { count: 'exact', head: true }).eq('person_id', data.id).eq('active', true),
        supabase.from('people').select('id', { count: 'exact', head: true }).eq('role', 'member').eq('family_id', data.family_id),
        supabase
          .from('people')
          .select('display_name')
          .eq('user_id', session.session?.user.id ?? '')
          .eq('family_id', data.family_id)
          .maybeSingle(),
        loadTodayDoses(data.id, data.timezone).catch(() => null),
        loadMonth(data.id, data.timezone).catch(() => []),
      ]);
    setTalks(talkedToday(rows ?? [], data.timezone));
    // the newest photo of the book in progress, the same one Fotos shows (none yet: no photo card)
    currentBook()
      .then((b) => (b ? loadLatestPhoto(b.id) : null))
      .then(setPhoto)
      .catch(() => {});
    loadVisits(data.id)
      .then((v) => setVisit(v.find((x) => Date.parse(x.startsAt) > Date.now() && Date.parse(x.startsAt) - Date.now() < 14 * 86_400_000) ?? null))
      .catch(() => {});
    setMe(mine?.display_name ?? '');
    setPills(
      doses?.length
        ? {
            taken: doses.filter((d) => d.takenAt).length,
            total: doses.length,
            next: doses.find((d) => !d.takenAt)?.time ?? null,
          }
        : null,
    );
    setMonth(monthCalls);
    setNote((rows ?? []).find((r) => r.family_note && Date.now() - Date.parse(r.started_at) < NOTE_MS)?.family_note ?? null);
    setDrafts(stories ?? []);
    setLastCall(calls ? (calls[0] ?? null) : undefined);
    // whole days since someone called or visited (never: as many as the nudge)
    setQuiet(!calls ? 0 : calls[0] ? Math.floor((Date.now() - Date.parse(calls[0].at)) / 86_400_000) : NUDGE_DAYS);
    // Same rule as the evening nudge: 3 days since the last call (or since her phone was connected)
    // only on the first day: a grandparent without a phone, or a family of one, would keep it there for good
    const firstDayOver = Date.now() - Date.parse(data.created_at) > DAY;
    setFirstDay(everTalked || firstDayOver ? null : { pills: Boolean(meds), family: (members ?? 0) > 1 });
  }, []);

  // Reload when coming back to the tab, e.g. after pairing their phone
  // Another grandparent picked in the row: their day, and their Hilo's shape
  useEffect(
    () =>
      onGrandparentChange(() => {
        load();
        loadHiloShape().catch(() => {});
      }),
    [load],
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const pair = () =>
    senior &&
    router.push({
      pathname: '/onboarding/pair',
      params: { seniorId: senior.id, seniorName: senior.display_name },
    });

  const lastTalk = talks[0];
  // The day in one sentence: talked (or not yet), pills, new stories, joined like a person would say it
  const now = new Date();
  const weekday = now.toLocaleDateString(dateLocale, { weekday: 'short' }).replace('.', '');
  const addPills = () =>
    senior &&
    router.push({
      pathname: '/onboarding/pills',
      params: {
        seniorId: senior.id,
        seniorName: senior.display_name,
        from: 'today',
      },
    });

  const talkedAt = lastTalk ? localNow(senior?.timezone ?? 'UTC', new Date(lastTalk.started_at)).time.replace(/^0/, '') : null;
  // The grandparent on their own phone: no "call her" for themselves
  const me = useMe();
  // for the first-time guide: where the Hilo button and the family's name are
  const hiloRef = useRef<View>(null);
  const familyRef = useRef<View>(null);
  const self = Boolean(senior && me && me.personId === senior.id);

  // The title says what matters in the family today, in this order: a new photo; nobody has called or visited
  // for days (mark it here); then their chat with Hilo
  const quietDays = firstDay ? 0 : quiet;
  const head: { big: string; sub: string | null; mark: boolean } = photo?.fresh
    ? {
        big: text.headPhoto(photo.by),
        sub: photo.caption ?? text.subPhoto,
        mark: false,
      }
    : senior && !self && quietDays >= NUDGE_DAYS
      ? {
          big: text.headQuiet(quietDays),
          sub: text.subQuiet(senior.display_name),
          mark: true,
        }
      : talkedAt
        ? { big: text.headTalked(talkedAt), sub: null, mark: false }
        : lastCall && quietDays === 0
          ? {
              big: text.headCalled(lastCall.mine ? t.photo.you : lastCall.name),
              sub: null,
              mark: false,
            }
          : { big: text.headNotYet, sub: null, mark: false };

  // the one widget: their phone, a visit within 2 days, the pills (red when late), the next visit, stories to read
  const tz = senior?.timezone ?? 'UTC';
  const herNow = localNow(tz);
  const late = Boolean(pills?.next && pills.next < herNow.time);
  const visitIn = visit
    ? Math.round(
        (Date.parse(
          new Date(visit.startsAt).toLocaleDateString('en-CA', {
            timeZone: tz,
          }),
        ) -
          Date.parse(herNow.date)) /
          DAY,
      )
    : null;
  const visitDate = visit ? new Date(visit.startsAt) : null;
  const visitWidget = () =>
    visit && visitDate ? (
      <Widget
        icon={
          <CalendarIcon
            weekday={visitDate
              .toLocaleDateString(dateLocale, {
                weekday: 'short',
                timeZone: tz,
              })
              .replace('.', '')
              .slice(0, 3)
              .toUpperCase()}
            day={visitDate.toLocaleDateString('en-GB', {
              day: 'numeric',
              timeZone: tz,
            })}
          />
        }
        label={t.health.nextVisit}
        value={visit.title}
        sub={`${visitWhen(visit.startsAt, tz)} · ${t.health.inDays(visitIn ?? 0)}`}
        onPress={() => router.push('/visits')}
        a11y={`${t.health.nextVisit}: ${visit.title}, ${visitWhen(visit.startsAt, tz)}`}
      />
    ) : null;
  const one = () => {
    if (!senior) return null;
    if (visit && visitIn !== null && visitIn <= 2) return visitWidget();
    if (pills)
      return (
        <Widget
          icon={<CapsuleIcon />}
          tone={late ? 'alert' : undefined}
          label={late && pills.next ? text.pillsLate(showTime(pills.next)) : t.health.pillsToday}
          value={t.health.ofTotal(pills.taken, pills.total)}
          unit={t.health.takenLower}
          sub={pills.next ? t.health.nextAt(showTime(pills.next)) : t.health.allTaken}
          onPress={() => router.push('/her-pills')}
          a11y={t.todayPills.summary(pills.taken, pills.total)}
        />
      );
    if (visit) return visitWidget();
    if (drafts.length)
      return (
        <PressScale
          onPress={() => router.push('/family/book')}
          accessibilityRole="button"
          accessibilityLabel={`${text.bookWidget}, ${text.toReview(drafts.length)}`}
          style={v2.thin}>
          <Text style={v2.thinText}>
            {text.bookWidget}
            <Text style={v2.thinSub}>{`  ${text.toReview(drafts.length)}`}</Text>
          </Text>
          <Text style={v2.thinGo}>›</Text>
        </PressScale>
      );
    return (
      <PressScale onPress={addPills} accessibilityRole="button" style={v2.thin}>
        <Text style={v2.thinText}>{t.todayPills.add}</Text>
        <Text style={v2.thinGo}>+</Text>
      </PressScale>
    );
  };

  // their phone not joined: under the one widget too (some grandparents have no phone, it mustn't hide the pills)
  const phone = () => {
    if (!senior || senior.user_id || firstDay) return null;
    return (
      <PressScale onPress={pair} accessibilityRole="button" accessibilityLabel={`${text.phoneMissing}. ${text.connect}`} style={v2.thin}>
        <Text style={v2.thinText} numberOfLines={1}>
          {text.phoneMissing}
        </Text>
        <View style={v2.thinBtn}>
          <Text style={v2.thinBtnText}>{text.connect}</Text>
        </View>
      </PressScale>
    );
  };

  const steps = () => {
    if (!senior || !firstDay) return null;
    const done = 1 + Number(Boolean(senior.user_id)) + Number(firstDay.pills) + Number(firstDay.family);
    return (
      <PressScale onPress={() => setStepsOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: stepsOpen }} style={v2.thin}>
        <Text style={v2.thinText}>
          {text.firstDay}
          <Text style={v2.thinSub}>{`  ${text.stepsDone(done, 4)}`}</Text>
        </Text>
        <Text style={v2.thinGo}>{stepsOpen ? '−' : '+'}</Text>
      </PressScale>
    );
  };

  const mark = async (kind: 'call' | 'visit') => {
    if (!senior) return;
    try {
      await (kind === 'call' ? iCalled(senior.id) : iVisited(senior.id));
      toast(t.talks.calledNoted);
    } catch {
      toast.error(t.common.saveFailed);
    }
    load();
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']} {...handlers}>
      {/* iPad on its side: the bot on the left, this column on the right */}
      <WideFrame>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={v2.screen}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.ink} />}>
          {/* v2: the day, her name, Call and Ajustes on one line */}
          <View style={v2.top}>
            <Text
              style={v2.day}
              accessibilityRole="header"
              accessibilityLabel={now.toLocaleDateString(dateLocale, {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}>
              {weekday.charAt(0).toUpperCase() + weekday.slice(1)} {now.getDate()}
            </Text>
            <View style={v2.topRight}>
              {senior ? (
                <View style={v2.name}>
                  <Text style={v2.nameText} numberOfLines={1}>
                    {senior.display_name}
                  </Text>
                </View>
              ) : null}
              {/* Talk to Hilo: a small bubble opens from here (the family's own call is gone) */}
              {senior && !self ? (
                <View ref={hiloRef} collapsable={false}>
                  <PressScale onPress={() => setChatOpen(true)} accessibilityRole="button" accessibilityLabel={t.hiloChat.hint} style={v2.call}>
                    <DotBot shape="circle" size={22} color={colors.onAccent} eyes={colors.ink} />
                    <Text style={v2.callText}>{t.hiloChat.button}</Text>
                  </PressScale>
                </View>
              ) : null}
              <PressScale
                onPress={() => router.push('/settings')}
                accessibilityRole="button"
                accessibilityLabel={t.settings.title}
                hitSlop={8}
                style={styles.gear}>
                <GearIcon size={22} color={colors.ink} />
              </PressScale>
            </View>
          </View>
          {/* The family shown (one side, with its grandparents): its name opens the others and "+ Añadir una familia" */}
          <View ref={familyRef} collapsable={false} style={styles.familyWrap}>
            <FamilySwitcher />
          </View>
          {/* First time here: a spotlight tour of the tabs and these buttons */}
          <FirstGuide hilo={hiloRef} family={familyRef} />
          {/* Two grandparents or more: which one Hoy (and every tab) is about */}
          <GrandparentRow />

          {/* Hilo's bot and the day in one sentence (its eyes follow your finger) */}
          {senior ? (
            <View style={v2.status}>
              <LiveBot size={58} finger={finger} />
              <View style={v2.statusText}>
                <Text style={v2.big} accessibilityRole="header">
                  {head.big.replace(/\n/g, ' ')}
                </Text>
                {head.sub || note ? (
                  <Text style={v2.sub} numberOfLines={2}>
                    {head.sub ?? note}
                  </Text>
                ) : null}
              </View>
            </View>
          ) : null}
          {/* Nobody called or visited lately: mark it here once you have */}
          {senior && head.mark ? (
            <View style={v2.marks}>
              <PressScale onPress={() => mark('call')} accessibilityRole="button" style={v2.mark}>
                <Text style={v2.markText}>{t.talks.iCalled}</Text>
              </PressScale>
              <PressScale onPress={() => mark('visit')} accessibilityRole="button" style={v2.mark}>
                <Text style={v2.markText}>{t.talks.iVisited}</Text>
              </PressScale>
            </View>
          ) : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}

          {/* The book's newest photo, big: the card sways in 3D with the light sliding across; tap to open it */}
          {senior && photo ? (
            <View style={v2.photoWrap} onLayout={(e) => setCardW(e.nativeEvent.layout.width)}>
              {cardW ? (
                <TiltPhoto
                  size={cardW}
                  radius={30}
                  max={8}
                  shadow={0.35}
                  onPress={() =>
                    router.push({
                      pathname: '/photo/[id]',
                      params: { id: photo.id },
                    })
                  }
                  accessibilityLabel={`${photo.fresh ? t.photos.newFrom(photo.by) : t.photos.from(photo.by)}. ${photo.caption ?? ''}`}>
                  <Image source={{ uri: photo.url, cacheKey: photo.path }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />
                  <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.72)']} style={v2.shade} />
                  {photo.fresh ? (
                    <View style={v2.tag}>
                      <Text style={v2.tagText}>{text.newInBook}</Text>
                    </View>
                  ) : null}
                  <View style={v2.caption}>
                    <Text style={v2.captionText} numberOfLines={2}>
                      {photo.caption ?? t.photos.untitled(photo.by)}
                    </Text>
                    <Text style={v2.captionSub}>{[t.photos.from(photo.by), photo.notes ? t.photos.notes(photo.notes) : null].filter(Boolean).join(' · ')}</Text>
                  </View>
                </TiltPhoto>
              ) : null}
            </View>
          ) : null}

          {/* No photo in the book yet: the card asks for the first one */}
          {senior && !photo ? (
            <PressScale onPress={() => router.push('/family/photos')} accessibilityRole="button" style={v2.noPhoto}>
              <Text style={v2.noPhotoPlus}>+</Text>
              <Text style={v2.noPhotoText}>{text.firstPhoto}</Text>
              <Text style={v2.noPhotoSub}>{text.firstPhotoSub}</Text>
            </PressScale>
          ) : null}

          {/* Someone passed you the pen: your turn to go on with the book */}
          <TurnCard />

          {/* One widget: what needs you most */}
          {senior ? <View style={v2.one}>{one()}</View> : null}

          {senior && !senior.user_id && !firstDay ? <View style={v2.one}>{phone()}</View> : null}

          {/* Getting started, under it so it never hides the pills; only on the first day */}
          {senior && firstDay ? <View style={v2.one}>{steps()}</View> : null}

          {/* Before their first talk: the steps that make Hilo work, behind the thin widget */}
          {senior && firstDay && stepsOpen ? (
            <View style={[styles.list, v2.steps]}>
              <ListRow left={<DayDot state="done" size={40} />} title={text.stepAccount} />
              <ListRow
                left={<DayDot state={senior.user_id ? 'done' : 'now'} size={40} />}
                title={text.stepPhone(senior.display_name)}
                onPress={senior.user_id ? undefined : pair}
              />
              <ListRow
                left={<DayDot state={firstDay.pills ? 'done' : 'later'} size={40} />}
                title={text.stepPills}
                detail={firstDay.pills ? undefined : text.optional}
                onPress={firstDay.pills ? undefined : addPills}
              />
              <ListRow
                left={<DayDot state={firstDay.family ? 'done' : 'later'} size={40} />}
                title={text.stepFamily}
                detail={firstDay.family ? undefined : text.optional}
                onPress={firstDay.family ? undefined : () => router.push('/invite')}
              />
              <Text style={styles.note}>{text.firstDayHint(senior.display_name)}</Text>
            </View>
          ) : null}
        </ScrollView>
      </WideFrame>
      {senior && !self ? (
        <HiloChat
          open={chatOpen}
          onClose={() => setChatOpen(false)}
          seniorId={senior.id}
          today={[
            talks.length ? `${senior.display_name} talked with Hilo today.` : `${senior.display_name} hasn't talked with Hilo yet today.`,
            note ? `Hilo's note from the talk: ${note}` : '',
            pills ? `Pills today: ${pills.taken} of ${pills.total} taken${pills.next ? `, next at ${pills.next}` : ''}.` : '',
          ]
            .filter(Boolean)
            .join(' ')}
        />
      ) : null}
    </SafeAreaView>
  );
}

/** 1.4: light Apple type, the photo big, black widgets like Health */
const v2 = StyleSheet.create({
  screen: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 120, gap: 0 },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
  },
  day: { fontSize: 15, color: colors.muted },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: {
    height: 38,
    borderRadius: 19,
    paddingHorizontal: 14,
    justifyContent: 'center',
    backgroundColor: colors.surface,
    maxWidth: 140,
  },
  nameText: {
    fontSize: 15,
    fontWeight: fontWeight.semibold,
    color: colors.ink,
  },
  call: {
    height: 38,
    borderRadius: 19,
    paddingLeft: 8,
    paddingRight: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#0d0d0e',
  },
  callText: { fontSize: 15, fontWeight: fontWeight.semibold, color: '#fff' },
  status: {
    marginTop: 18,
    marginBottom: 18,
    paddingHorizontal: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  statusText: { flex: 1 },
  big: {
    fontSize: 24,
    lineHeight: 29,
    fontWeight: fontWeight.semibold,
    letterSpacing: -0.4,
    color: colors.ink,
  },
  sub: { marginTop: 3, fontSize: 14, lineHeight: 19, color: colors.muted },
  marks: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
    paddingHorizontal: 4,
  },
  mark: {
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 19,
    justifyContent: 'center',
    backgroundColor: '#0d0d0e',
  },
  markText: { fontSize: 14, fontWeight: fontWeight.semibold, color: '#fff' },
  photoWrap: { marginBottom: 4 },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '45%' },
  tag: {
    position: 'absolute',
    top: 14,
    left: 14,
    paddingHorizontal: 10,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  tagText: { fontSize: 12, fontWeight: fontWeight.semibold, color: '#fff' },
  caption: { position: 'absolute', left: 18, right: 18, bottom: 16 },
  captionText: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: fontWeight.semibold,
    color: '#fff',
  },
  captionSub: { marginTop: 2, fontSize: 13, color: 'rgba(255,255,255,0.75)' },
  noPhoto: {
    height: 220,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: colors.surface,
  },
  noPhotoPlus: {
    fontSize: 34,
    lineHeight: 38,
    fontWeight: fontWeight.regular,
    color: colors.ink,
  },
  noPhotoText: {
    fontSize: 17,
    fontWeight: fontWeight.semibold,
    color: colors.ink,
  },
  noPhotoSub: { fontSize: 14, color: colors.muted },
  one: { marginTop: 10 },
  thin: {
    height: 50,
    borderRadius: 25,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 18,
    paddingRight: 8,
    backgroundColor: '#0d0d0e',
  },
  thinText: {
    flex: 1,
    fontSize: 15,
    fontWeight: fontWeight.semibold,
    color: '#fff',
  },
  thinSub: { fontWeight: fontWeight.regular, color: 'rgba(255,255,255,0.55)' },
  thinGo: {
    width: 34,
    textAlign: 'center',
    fontSize: 20,
    color: 'rgba(255,255,255,0.7)',
  },
  thinBtn: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  thinBtnText: { fontSize: 14, fontWeight: fontWeight.semibold, color: '#000' },
  steps: { marginTop: 16 },
});

const styles = StyleSheet.create({
  familyWrap: { alignSelf: 'flex-start' },
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  screen: {
    width: '100%',
    maxWidth: spacing.contentMax,
    alignSelf: 'center',
    paddingHorizontal: spacing.screenX,
    paddingTop: spacing.screenTop + spacing.tabsTop,
    paddingBottom: 48,
    gap: 28,
  },
  headRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  gear: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
  },
  dayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  weekday: {
    fontSize: 44,
    fontWeight: fontWeight.heavy,
    letterSpacing: -1,
    color: colors.ink,
  },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.nudge,
  },
  date: {
    marginTop: 6,
    textAlign: 'right',
    fontSize: 17,
    lineHeight: 21,
    fontWeight: fontWeight.semibold,
    color: colors.muted,
  },
  summary: {
    marginTop: -12,
    paddingHorizontal: 8,
    fontSize: 25,
    lineHeight: 34,
    fontWeight: fontWeight.semibold,
    letterSpacing: -0.3,
    color: colors.muted,
  },
  strong: {
    color: colors.ink,
  },
  talkCard: {
    gap: 14,
    padding: 20,
    borderRadius: 28,
    backgroundColor: colors.ink,
  },
  talkLabel: {
    fontSize: 14,
    fontWeight: fontWeight.bold,
    color: '#b3b3b3',
  },
  talkNote: {
    fontSize: 24,
    lineHeight: 31,
    fontWeight: fontWeight.bold,
    letterSpacing: -0.3,
    color: colors.onAccent,
  },
  ringButton: {
    minHeight: 54,
    borderRadius: 27,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 20,
    backgroundColor: colors.background,
  },
  talkPlain: {
    gap: 8,
  },
  ringButtonPlain: {
    minHeight: family.size.buttonHeight,
    borderRadius: family.size.buttonRadius,
    backgroundColor: colors.ink,
  },
  ringLabelPlain: {
    color: colors.onAccent,
  },
  ringStatePlain: {
    minHeight: family.size.buttonHeight,
    borderRadius: family.size.buttonRadius,
    backgroundColor: colors.surface,
  },
  ringStateTextPlain: {
    color: colors.ink,
  },
  callDue: {
    paddingHorizontal: 8,
    fontSize: 16,
    fontWeight: fontWeight.bold,
    color: colors.nudge,
  },
  callDueOnInk: {
    paddingHorizontal: 0,
    color: '#ff9f8a',
  },
  phoneCard: {
    gap: 8,
    padding: 20,
    borderRadius: 28,
    backgroundColor: colors.surface,
  },
  phoneTitle: {
    fontSize: 22,
    lineHeight: 27,
    fontWeight: fontWeight.heavy,
    color: colors.ink,
  },
  phoneBody: {
    marginBottom: 6,
    fontSize: family.fontSize.note,
    lineHeight: 21,
    color: colors.muted,
  },
  ringLabel: {
    fontSize: 18,
    fontWeight: fontWeight.bold,
    color: colors.ink,
  },
  ringState: {
    minHeight: 54,
    borderRadius: 27,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 16,
    backgroundColor: '#2c2c2e',
  },
  ringStateText: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: fontWeight.bold,
    color: '#e5e5ea',
  },
  ringFailed: {
    textAlign: 'center',
    fontSize: family.fontSize.note,
    fontWeight: fontWeight.semibold,
    color: '#ff9f8a',
  },
  widgets: {
    flexDirection: 'row',
    gap: 14,
  },
  // Same width each, whatever their text
  widgetSlot: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: 0,
  },
  widget: {
    height: 196,
    padding: 18,
    borderRadius: 28,
    overflow: 'hidden',
  },
  widgetGrey: {
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
  },
  widgetBlack: {
    backgroundColor: colors.ink,
  },
  widgetLabel: {
    fontSize: 14,
    fontWeight: fontWeight.bold,
    color: '#555555',
  },
  widgetLabelOnInk: {
    color: '#b3b3b3',
  },
  widgetLine: {
    fontSize: 15,
    lineHeight: 19,
    fontWeight: fontWeight.semibold,
    color: colors.ink,
  },
  badge: {
    alignSelf: 'flex-start',
    marginTop: 8,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 13,
    justifyContent: 'center',
    backgroundColor: '#ff6a3d',
  },
  badgeText: {
    fontSize: 13,
    fontWeight: fontWeight.heavy,
    color: colors.ink,
  },
  widgetBot: {
    position: 'absolute',
    left: 20,
    bottom: -58,
  },
  podiumCard: {
    gap: 16,
    padding: 20,
    borderRadius: 28,
    backgroundColor: colors.surface,
  },
  podiumHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  podium: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 10,
  },
  place: {
    width: 92,
    alignItems: 'center',
    gap: 8,
  },
  podiumAvatar: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  podiumInitial: {
    fontSize: 17,
    fontWeight: fontWeight.heavy,
    color: colors.ink,
  },
  podiumBar: {
    width: '100%',
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  podiumRank: {
    fontSize: 18,
    fontWeight: fontWeight.heavy,
    color: colors.ink,
  },
  onInk: {
    color: colors.onAccent,
  },
  podiumLeader: {
    fontSize: 15,
    fontWeight: fontWeight.semibold,
    color: '#3a3a3c',
  },
  list: {
    gap: 10,
  },
  note: {
    fontSize: family.fontSize.note,
    lineHeight: 21,
    color: colors.muted,
  },
  ring: {
    marginVertical: 8,
    gap: 8,
  },
  center: {
    textAlign: 'center',
  },
  failed: {
    color: colors.error,
  },
  label: {
    fontSize: 13,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.8,
    color: colors.muted,
  },
  error: {
    fontSize: family.fontSize.note,
    color: colors.error,
    fontWeight: '600',
    textAlign: 'center',
  },
});
