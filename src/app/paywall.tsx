import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import type { PurchasesPackage } from 'react-native-purchases';
import Animated, { interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { BigButton } from '@/components/big-button';
import { DotBot } from '@/components/dot-bot';
import { PressScale } from '@/components/press-scale';
import { dateLocale, t } from '@/i18n';
import { PRIVACY_URL, TERMS_URL } from '@/lib/legal';
import { buy, loadPackages, myFamilyId, packageId, restore, type Period, type Plan } from '@/lib/purchases';
import { playSound } from '@/lib/sounds';
import { colors, family, fontWeight } from '@/theme';

import { Pressable } from '@/components/pressable';
const text = t.paywall;

// Left to right as the cards sit; the family one starts in the middle. Each plan has its own Hilo
const PLANS: { id: Plan; name: string; points: string; tone: string; shape: 'circle' | 'hexagon' }[] = [
  { id: 'basic', name: text.basic, points: text.basicPoints, tone: '#E9E7E2', shape: 'circle' },
  { id: 'family', name: text.family, points: text.familyPoints, tone: colors.ink, shape: 'hexagon' },
];
const START = 1;
const GREEN = '#34C759';
const GAP = 16;

/**
 * After the onboarding, before Hoy: the family starts the 14-day trial.
 * The StackD Bot paywall, approved in the prototype (1 Dec 2026): a dotted Hilo, Monthly / Yearly, square plan
 * cards you swipe sideways, what the plan gives, one button. Everything on one screen.
 * Prices come from the App Store, in the family's currency. The card shows what is charged (Apple asks that the
 * billed amount be the most visible price); yearly also shows about how much a month, smaller.
 */
export default function PaywallScreen() {
  const { width, height } = useWindowDimensions();
  const [familyId, setFamilyId] = useState<string | null>(null);
  const [packages, setPackages] = useState<Record<string, PurchasesPackage> | null>(null);
  const [period, setPeriod] = useState<Period>('annual');
  const [index, setIndex] = useState(START);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const plan = PLANS[index];

  useEffect(() => {
    myFamilyId()
      .then(async (id) => {
        if (!id) return router.replace('/');
        setFamilyId(id);
        setPackages(await loadPackages(id));
      })
      .catch(() => setError(text.loadFailed));
  }, []);

  // Sizes follow the screen so it all fits, from an iPhone SE to a Pro Max
  const card = Math.round(Math.min(width * 0.56, height * 0.24, 260));
  const bot = Math.round(Math.min(height * 0.12, 120));

  const chosen = packages?.[packageId(plan.id, period)];
  const billed = (p: PurchasesPackage | undefined) =>
    p ? (period === 'monthly' ? text.perMonth(p.product.priceString) : text.perYear(p.product.priceString)) : '';
  const trial = Boolean(chosen?.product.introPrice);
  // Yearly against 12 months, from the App Store prices (never a fixed "2 months free"): the % and the full price
  const saving = (id: Plan) => {
    const m = packages?.[packageId(id, 'monthly')]?.product;
    const a = packages?.[packageId(id, 'annual')]?.product;
    if (!m || !a || a.price >= m.price * 12) return null;
    const full = new Intl.NumberFormat(dateLocale, { style: 'currency', currency: a.currencyCode }).format(m.price * 12);
    return { pct: Math.round((1 - a.price / (m.price * 12)) * 100), full };
  };

  const done = () => {
    router.dismissAll();
    router.replace('/family/today');
  };

  const start = async () => {
    if (!familyId || !chosen || busy) return;
    setBusy(true);
    setError(null);
    const result = await buy(familyId, chosen);
    setBusy(false);
    if (result === 'ok') {
      playSound('success');
      return done();
    }
    if (result === 'failed') setError(text.failed);
  };

  const restoreNow = async () => {
    if (!familyId || busy) return;
    setBusy(true);
    setError(null);
    const ok = await restore(familyId);
    setBusy(false);
    if (ok) return done();
    setError(text.restoreNone);
  };

  const pickPeriod = (p: Period) => {
    if (p === period) return;
    playSound(p === 'annual' ? 'toggleOn' : 'toggleOff');
    setPeriod(p);
  };

  // The cards: a sideways scroll that snaps one card at a time; the one in the middle is full size
  const x = useSharedValue(START * (card + GAP));
  const onScroll = useAnimatedScrollHandler((e) => {
    x.value = e.contentOffset.x;
  });
  const list = useRef<Animated.ScrollView>(null);
  // the web ignores contentOffset: start on the family card by hand, once the cards are on the page
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const id = setTimeout(() => list.current?.scrollTo({ x: START * (card + GAP), animated: false }), 50);
    return () => clearTimeout(id);
  }, [card]);
  const settle = (offset: number) => {
    const i = Math.max(0, Math.min(PLANS.length - 1, Math.round(offset / (card + GAP))));
    if (i !== index) {
      playSound('tick');
      setIndex(i);
    }
  };
  // a tap picks the plan right away (a scroll started by code doesn't always say when it ends)
  const goTo = (i: number) => {
    list.current?.scrollTo({ x: i * (card + GAP), animated: true });
    if (i !== index) {
      playSound('tick');
      setIndex(i);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      {/* Only scrolls if it truly can't fit (an iPhone SE with very large text) */}
      <ScrollView contentContainerStyle={styles.page} bounces={false} showsVerticalScrollIndicator={false}>
        <View style={styles.top}>
          <DotBot shape={plan.shape} size={bot} />
          <Text style={styles.title} accessibilityRole="header">
            {text.question}
          </Text>
          <Text style={styles.hint}>{text.hint}</Text>
          <Switch period={period} onChange={pickPeriod} save={saving(plan.id)?.pct ?? null} />
        </View>

        <Animated.ScrollView
          ref={list}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={card + GAP}
          decelerationRate="fast"
          contentOffset={{ x: START * (card + GAP), y: 0 }}
          contentContainerStyle={{ paddingHorizontal: (width - card) / 2, gap: GAP, paddingVertical: 18 }}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onMomentumScrollEnd={(e) => settle(e.nativeEvent.contentOffset.x)}
          onScrollEndDrag={(e) => Platform.OS === 'web' && settle(e.nativeEvent.contentOffset.x)}
          accessibilityRole="radiogroup">
          {PLANS.map((p, i) => {
            const pkg = packages?.[packageId(p.id, period)];
            const off = period === 'annual' ? saving(p.id) : null;
            return (
              <PlanCard key={p.id} i={i} x={x} size={card} gap={GAP} tone={p.tone} selected={i === index} onPress={() => goTo(i)}>
                {i === 1 ? <Text style={styles.cardBadge}>{text.recommended}</Text> : null}
                <Text style={styles.cardName}>{p.name}</Text>
                {off ? (
                  <View style={styles.cardSave}>
                    <Text style={styles.cardWas}>{off.full}</Text>
                    <Text style={styles.saveBadge}>{text.save(off.pct)}</Text>
                  </View>
                ) : null}
                <Text style={styles.cardPrice}>{billed(pkg)}</Text>
                {period === 'annual' && pkg?.product.pricePerMonthString ? (
                  <Text style={styles.cardSmall}>{text.aboutPerMonth(pkg.product.pricePerMonthString)}</Text>
                ) : null}
              </PlanCard>
            );
          })}
        </Animated.ScrollView>

        <View style={styles.bottom}>
          {/* four rows always: the button doesn't jump when the plan changes */}
          <View style={styles.points}>
            {plan.points.split(' · ').map((point) => (
              <View key={point} style={styles.point}>
                <Svg width={18} height={18} viewBox="0 0 24 24">
                  <Path d="M5 12.5l4.2 4.2L19 7" stroke={GREEN} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
                </Svg>
                <Text style={styles.pointText}>{point}</Text>
              </View>
            ))}
          </View>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <BigButton scale="family" label={busy ? text.buying : trial ? text.startTrial : text.subscribe} onPress={chosen && !busy ? start : undefined} />
          {chosen ? <Text style={styles.small}>{trial ? text.after(billed(chosen)) : text.afterNoTrial(billed(chosen))}</Text> : null}
          <View style={styles.links}>
            {/* Apple asks for "Restore purchases"; on the web a family that paid is already signed in with it */}
            {Platform.OS === 'web' ? null : (
              <Pressable onPress={restoreNow} accessibilityRole="button" hitSlop={8}>
                <Text style={styles.link}>{text.restore}</Text>
              </Pressable>
            )}
            <Pressable onPress={() => WebBrowser.openBrowserAsync(TERMS_URL)} accessibilityRole="link" hitSlop={8}>
              <Text style={styles.link}>{t.agree.terms}</Text>
            </Pressable>
            <Pressable onPress={() => WebBrowser.openBrowserAsync(PRIVACY_URL)} accessibilityRole="link" hitSlop={8}>
              <Text style={styles.link}>{t.agree.privacy}</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** Monthly / Yearly, like the iOS switch: a white pill slides under the chosen one. */
function Switch({ period, onChange, save }: { period: Period; onChange: (p: Period) => void; save: number | null }) {
  return (
    <View style={styles.switch} accessibilityRole="radiogroup" accessibilityLabel={text.periodA11y}>
      {(['monthly', 'annual'] as const).map((p) => {
        const on = p === period;
        return (
          <PressScale
            key={p}
            sound={false}
            onPress={() => onChange(p)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            animateColor
            containerStyle={styles.switchHalf}
            style={[styles.switchPill, on && styles.switchOn]}>
            <View style={styles.switchRow}>
              <Text style={[styles.switchText, on && styles.switchTextOn]} numberOfLines={1}>
                {p === 'monthly' ? text.monthly : text.annual}
              </Text>
              {p === 'annual' && save ? <Text style={styles.switchSave}>{`-${save}%`}</Text> : null}
            </View>
          </PressScale>
        );
      })}
    </View>
  );
}

/** A square plan card: its own tone, a white label in the middle. The further from the middle, the smaller and fainter. */
function PlanCard({ i, x, size, gap, tone, selected, onPress, children }: { i: number; x: SharedValue<number>; size: number; gap: number; tone: string; selected: boolean; onPress: () => void; children: ReactNode }) {
  const look = useAnimatedStyle(() => {
    const d = Math.abs(x.value / (size + gap) - i);
    return { transform: [{ scale: interpolate(d, [0, 1], [1, 0.82], 'clamp') }], opacity: interpolate(d, [0, 1], [1, 0.55], 'clamp') };
  });
  return (
    <Animated.View style={look}>
      <PressScale sound={false} onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected }} style={[styles.card, { width: size, height: size, backgroundColor: tone }]}>
        <View style={styles.cardLabel}>{children}</View>
      </PressScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  page: { flexGrow: 1, justifyContent: 'space-between', paddingTop: 12, paddingBottom: 12 },
  top: { alignItems: 'center', paddingHorizontal: 24, gap: 6 },
  title: { marginTop: 8, fontSize: 28, fontWeight: fontWeight.bold, letterSpacing: -0.6, color: colors.ink, textAlign: 'center' },
  hint: { fontSize: family.fontSize.note, lineHeight: 20, color: colors.muted, textAlign: 'center' },
  switch: { marginTop: 10, flexDirection: 'row', padding: 4, borderRadius: 999, backgroundColor: colors.surface },
  switchHalf: { flexShrink: 1 },
  switchPill: { height: 40, paddingHorizontal: 18, borderRadius: 999, justifyContent: 'center' },
  switchOn: { backgroundColor: colors.background, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  switchSave: { overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999, fontSize: 12, fontWeight: fontWeight.bold, color: '#FFFFFF', backgroundColor: GREEN },
  switchText: { fontSize: 15, fontWeight: fontWeight.semibold, color: colors.muted },
  switchTextOn: { color: colors.ink },
  card: { borderRadius: 30, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 18, shadowOffset: { width: 0, height: 10 } },
  cardLabel: { minWidth: '64%', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 16, borderRadius: 16, backgroundColor: '#FFFFFF' },
  cardBadge: { fontSize: 12, fontWeight: fontWeight.semibold, color: colors.muted },
  cardName: { fontSize: 21, fontWeight: fontWeight.bold, color: colors.ink },
  cardPrice: { marginTop: 2, fontSize: 16, fontWeight: fontWeight.semibold, color: colors.ink, fontVariant: ['tabular-nums'] },
  cardSave: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  cardWas: { fontSize: 13, color: colors.muted, textDecorationLine: 'line-through', fontVariant: ['tabular-nums'] },
  saveBadge: { overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999, fontSize: 11, fontWeight: fontWeight.bold, color: '#FFFFFF', backgroundColor: GREEN },
  cardSmall: { fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums'] },
  bottom: { paddingHorizontal: 24, gap: 10 },
  points: { minHeight: 4 * 26, gap: 4 },
  point: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pointText: { fontSize: family.fontSize.body - 1, color: colors.ink },
  small: { fontSize: 12, lineHeight: 17, color: colors.muted, textAlign: 'center' },
  links: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 18 },
  link: { fontSize: family.fontSize.note, color: colors.muted, textDecorationLine: 'underline' },
  error: { fontSize: family.fontSize.note, lineHeight: 21, color: colors.error, fontWeight: '600' },
});
