import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { OnboardingStep } from '@/components/onboarding-step';
import { PressScale } from '@/components/press-scale';
import { TextField } from '@/components/text-field';
import { toast } from '@/components/toast';
import { t } from '@/i18n';
import { loadBooks, type BookCard } from '@/lib/album-book';
import { loadMe } from '@/lib/me';
import { goBack } from '@/lib/nav';
import { loadPhotos, type PhotoTile } from '@/lib/photos';
import { albumItems, emptyAddress, orderPrint, PRINT_PRICE, type Address, type PrintDraft } from '@/lib/print';
import { colors, fontWeight } from '@/theme';

const text = t.print;
const STEPS = 5;

type Page = { kind: 'cover' } | { kind: 'photo'; tile: PhotoTile } | { kind: 'text'; body: string; title: string };

/**
 * The printed album (plan step 5), in the onboarding's style: what goes in (their books, and the family's photos),
 * the cover's title, a preview of the square pages, where to send it, and the order. One screen, five steps,
 * each one landing like the onboarding bubble. Payment comes later: the order is saved as requested.
 */
export default function PrintFlow() {
  const [step, setStep] = useState(1);
  const [books, setBooks] = useState<BookCard[]>([]);
  const [tiles, setTiles] = useState<PhotoTile[]>([]);
  const [items, setItems] = useState(0);
  const [draft, setDraft] = useState<PrintDraft>({ title: '', subtitle: String(new Date().getFullYear()), books: [], photos: true, address: emptyAddress });
  const [pageW, setPageW] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadBooks()
      .then((b) => {
        setBooks(b);
        // every book with pages goes in to start with
        setDraft((d) => ({ ...d, books: b.filter((x) => x.pages > 0).map((x) => x.id) }));
      })
      .catch(() => {});
    loadPhotos(40)
      .then((p) => setTiles(p.tiles))
      .catch(() => {});
    loadMe()
      .then((me) => me && setDraft((d) => (d.title ? d : { ...d, title: me.familyName })))
      .catch(() => {});
    albumItems()
      .then(setItems)
      .catch(() => {});
  }, []);

  const set = (patch: Partial<PrintDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setAddress = (patch: Partial<Address>) => setDraft((d) => ({ ...d, address: { ...d.address, ...patch } }));
  const back = () => (step > 1 ? setStep(step - 1) : goBack('/family/photos'));
  const next = () => setStep((s) => Math.min(STEPS, s + 1));

  const order = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await orderPrint(draft);
    } catch {
      setSaving(false);
      return setError(t.common.saveFailed);
    }
    toast(text.ordered);
    router.dismissAll();
    router.replace('/family/book');
  };

  // The preview: the cover, then photos and the chosen books' pages in turn
  const chosen = books.filter((b) => draft.books.includes(b.id) && b.first);
  const photosIn = draft.photos ? tiles : [];
  const pages: Page[] = [{ kind: 'cover' }];
  for (let i = 0; i < Math.max(photosIn.length, chosen.length) && pages.length < 13; i++) {
    if (photosIn[i]) pages.push({ kind: 'photo', tile: photosIn[i] });
    if (chosen[i]) pages.push({ kind: 'text', body: chosen[i].first!, title: chosen[i].title });
  }

  const a = draft.address;
  const addressOk = [a.name, a.street, a.city, a.postcode, a.country].every((x) => x.trim());

  const steps: Record<number, { q: string; hint?: string; body: React.ReactNode; footer: React.ReactNode }> = {
    1: {
      q: text.contentQ,
      hint: text.contentHint,
      body: (
        <View style={styles.list}>
          {books.length ? null : <Text style={styles.note}>{text.noBooks}</Text>}
          {books.map((b) => {
            const on = draft.books.includes(b.id);
            return (
              <PressScale key={b.id} onPress={() => set({ books: on ? draft.books.filter((x) => x !== b.id) : [...draft.books, b.id] })} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={[styles.row, on && styles.rowOn]}>
                <Text style={[styles.rowText, on && styles.rowTextOn]} numberOfLines={1}>
                  {b.title}
                </Text>
                <Text style={[styles.rowSub, on && styles.rowTextOn]}>{on ? '✓' : t.albumBook.pages(b.pages)}</Text>
              </PressScale>
            );
          })}
          <PressScale onPress={() => set({ photos: !draft.photos })} accessibilityRole="checkbox" accessibilityState={{ checked: draft.photos }} style={[styles.row, draft.photos && styles.rowOn]}>
            <Text style={[styles.rowText, draft.photos && styles.rowTextOn]}>{text.allPhotos}</Text>
            <Text style={[styles.rowSub, draft.photos && styles.rowTextOn]}>{draft.photos ? '✓' : ''}</Text>
          </PressScale>
        </View>
      ),
      footer: <BigButton scale="family" label={t.common.continue} onPress={draft.photos || draft.books.length ? next : undefined} />,
    },
    2: {
      q: text.coverQ,
      hint: text.coverHint,
      body: (
        <View style={styles.list}>
          <TextField label={text.titleLabel} value={draft.title} onChangeText={(v) => set({ title: v })} maxLength={80} autoCapitalize="words" />
          <TextField label={text.subtitleLabel} value={draft.subtitle} onChangeText={(v) => set({ subtitle: v })} placeholder={text.subtitlePlaceholder} maxLength={80} />
        </View>
      ),
      footer: <BigButton scale="family" label={t.common.continue} onPress={draft.title.trim() ? next : undefined} />,
    },
    3: {
      q: text.previewQ,
      hint: text.previewHint,
      body: (
        <View onLayout={(e) => setPageW(e.nativeEvent.layout.width)}>
          {pageW ? (
            <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={{ width: pageW }}>
              {pages.map((p, i) => (
                <View key={i} style={[styles.page, { width: pageW, height: pageW }]}>
                  {p.kind === 'cover' ? (
                    <View style={[styles.sheet, styles.cover]}>
                      {tiles[0] ? <Image source={{ uri: tiles[0].url, cacheKey: tiles[0].path }} style={styles.coverPhoto} contentFit="cover" /> : null}
                      <Text style={styles.coverTitle} numberOfLines={2}>
                        {draft.title}
                      </Text>
                      {draft.subtitle ? <Text style={styles.coverSub}>{draft.subtitle}</Text> : null}
                    </View>
                  ) : p.kind === 'photo' ? (
                    <View style={[styles.sheet, styles.photoSheet]}>
                      <Image source={{ uri: p.tile.url, cacheKey: p.tile.path }} style={styles.photo} contentFit="cover" />
                    </View>
                  ) : (
                    <View style={[styles.sheet, styles.textSheet]}>
                      <Text style={styles.textTitle}>{p.title}</Text>
                      <Text style={styles.textBody} numberOfLines={10}>
                        {p.body}
                      </Text>
                    </View>
                  )}
                </View>
              ))}
            </ScrollView>
          ) : null}
        </View>
      ),
      footer: <BigButton scale="family" label={t.common.continue} onPress={next} />,
    },
    4: {
      q: text.addressQ,
      hint: text.addressHint,
      body: (
        <View style={styles.list}>
          <TextField label={text.name} value={a.name} onChangeText={(v) => setAddress({ name: v })} autoCapitalize="words" textContentType="name" />
          <TextField label={text.street} value={a.street} onChangeText={(v) => setAddress({ street: v })} textContentType="fullStreetAddress" />
          <View style={styles.pair}>
            <View style={styles.flex}>
              <TextField label={text.postcode} value={a.postcode} onChangeText={(v) => setAddress({ postcode: v })} textContentType="postalCode" />
            </View>
            <View style={styles.flex2}>
              <TextField label={text.city} value={a.city} onChangeText={(v) => setAddress({ city: v })} textContentType="addressCity" />
            </View>
          </View>
          <TextField label={text.country} value={a.country} onChangeText={(v) => setAddress({ country: v })} textContentType="countryName" />
          <TextField label={text.phone} value={a.phone} onChangeText={(v) => setAddress({ phone: v })} keyboardType="phone-pad" textContentType="telephoneNumber" />
        </View>
      ),
      footer: <BigButton scale="family" label={t.common.continue} onPress={addressOk ? next : undefined} />,
    },
    5: {
      q: text.confirmQ,
      hint: text.confirmHint,
      body: (
        <View style={styles.list}>
          <View style={styles.summary}>
            <Text style={styles.sumTitle}>{draft.title}</Text>
            {draft.subtitle ? <Text style={styles.sumSub}>{draft.subtitle}</Text> : null}
            <Text style={styles.sumLine}>{text.pages(items)}</Text>
            <Text style={styles.sumLine}>{[a.name, a.street, `${a.postcode} ${a.city}`, a.country].filter((x) => x.trim()).join(', ')}</Text>
          </View>
          <View style={styles.priceRow}>
            <Text style={styles.priceLabel}>{text.price}</Text>
            <Text style={styles.price}>{PRINT_PRICE}</Text>
          </View>
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </View>
      ),
      footer: <BigButton scale="family" label={saving ? t.common.saving : text.order} onPress={order} />,
    },
  };

  const s = steps[step];
  return (
    <OnboardingStep key={step} step={step} total={STEPS} onBack={back} mood={saving ? 'thinking' : 'idle'} question={s.q} hint={s.hint} footer={s.footer}>
      {s.body}
    </OnboardingStep>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flex2: { flex: 2 },
  list: { gap: 10 },
  pair: { flexDirection: 'row', gap: 10 },
  note: { fontSize: 15, color: colors.muted },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 58, paddingHorizontal: 20, borderRadius: 29, backgroundColor: colors.background },
  rowOn: { backgroundColor: colors.ink },
  rowText: { flexShrink: 1, fontSize: 18, fontWeight: fontWeight.bold, color: colors.ink },
  rowSub: { fontSize: 15, fontWeight: fontWeight.semibold, color: colors.muted },
  rowTextOn: { color: colors.onAccent },
  page: { padding: 4 },
  sheet: { flex: 1, borderRadius: 20, overflow: 'hidden' },
  cover: { justifyContent: 'flex-end', padding: 22, backgroundColor: colors.ink },
  coverPhoto: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.55 },
  coverTitle: { fontSize: 34, lineHeight: 36, fontWeight: fontWeight.heavy, letterSpacing: -1, color: colors.onAccent },
  coverSub: { marginTop: 6, fontSize: 16, fontWeight: fontWeight.semibold, color: 'rgba(255,255,255,0.75)' },
  photoSheet: { padding: 18, backgroundColor: colors.background },
  photo: { flex: 1, borderRadius: 6 },
  textSheet: { padding: 24, gap: 10, backgroundColor: colors.paper },
  textTitle: { fontSize: 13, fontWeight: fontWeight.bold, letterSpacing: 1, color: colors.muted },
  textBody: { fontSize: 16, lineHeight: 23, color: colors.ink },
  summary: { gap: 6, padding: 20, borderRadius: 24, backgroundColor: colors.background },
  sumTitle: { fontSize: 24, fontWeight: fontWeight.heavy, letterSpacing: -0.6, color: colors.ink },
  sumSub: { fontSize: 16, fontWeight: fontWeight.semibold, color: colors.muted },
  sumLine: { fontSize: 15, lineHeight: 21, color: colors.muted },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4 },
  priceLabel: { fontSize: 15, fontWeight: fontWeight.semibold, color: colors.muted },
  price: { fontSize: 30, fontWeight: fontWeight.heavy, letterSpacing: -1, color: colors.ink },
  error: { fontSize: 15, fontWeight: '600', color: colors.error },
});
