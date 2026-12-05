import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { DotBot } from '@/components/dot-bot';
import { OnboardingStep } from '@/components/onboarding-step';
import { PressScale } from '@/components/press-scale';
import { TextField } from '@/components/text-field';
import { toast } from '@/components/toast';
import { t } from '@/i18n';
import { BOOK_SIZE, currentBook, loadAlbumBook, setBookCover } from '@/lib/album-book';
import { goBack } from '@/lib/nav';
import { canPay, payError, payForPrint } from '@/lib/pay';
import { loadAlbum, type AlbumPhoto } from '@/lib/photos';
import { dropUnpaid, emptyAddress, orderBookPrint, PRINT_PRICE, type Address, type PrintDraft } from '@/lib/print';
import { colors, fontWeight } from '@/theme';

const text = t.print;
const STEPS = 4;

type Draft = Pick<PrintDraft, 'title' | 'subtitle' | 'address'>;
type Page = { kind: 'cover' } | { kind: 'photo'; photo: AlbumPhoto } | { kind: 'text'; body: string; by: string };

/** The cover: their own photo (or dark), the title, and Hilo's bot small in the lower right, as a watermark */
function Cover({ uri, title, subtitle, side }: { uri: string | null; title: string; subtitle: string; side: number }) {
  return (
    <View style={[styles.sheet, styles.cover, { width: side, height: side }]}>
      {uri ? <Image source={{ uri }} style={styles.coverPhoto} contentFit="cover" /> : null}
      <Text style={styles.coverTitle} numberOfLines={2}>
        {title}
      </Text>
      {subtitle ? <Text style={styles.coverSub}>{subtitle}</Text> : null}
      <View style={styles.watermark} accessible={false}>
        <DotBot shape="circle" size={Math.round(side * 0.07)} />
      </View>
    </View>
  );
}

/**
 * Printing a full book (Dec 2026, Arnau): the book of 30 it was made from (param `book`; without it, the one in
 * progress, so the flow can be previewed). Four steps in the onboarding's style: the cover (their photo, title,
 * the bot as a small watermark), a preview of the square pages, where to send it, and the order. Payment comes
 * later: the order is saved as requested.
 */
export default function PrintFlow() {
  const { book: bookParam } = useLocalSearchParams<{ book?: string }>();
  const [bookId, setBookId] = useState<string | null>(bookParam ?? null);
  const [step, setStep] = useState(1);
  const [photos, setPhotos] = useState<AlbumPhoto[]>([]);
  const [texts, setTexts] = useState<{ body: string; by: string }[]>([]);
  const [count, setCount] = useState(0);
  const [familyId, setFamilyId] = useState<string | null>(null);
  const [cover, setCover] = useState<{ uri: string; mime: string } | null>(null);
  const [draft, setDraft] = useState<Draft>({ title: '', subtitle: String(new Date().getFullYear()), address: emptyAddress });
  const [pageW, setPageW] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payable, setPayable] = useState(false);

  useEffect(() => {
    (async () => {
      const id = bookParam ?? (await currentBook())?.id ?? null;
      if (!id) return;
      setBookId(id);
      const { album, photos: p } = await loadAlbum(id);
      if (!album?.familyId) return;
      const fid = album.familyId;
      setPhotos(p);
      setFamilyId(fid);
      setDraft((d) => (d.title ? d : { ...d, title: album.title ?? t.photos.chapterN(album.number) }));
      const { pages } = await loadAlbumBook(id, fid);
      setTexts(pages.map((x) => ({ body: x.body, by: x.author })));
      setCount(p.length + pages.length);
    })().catch(() => setError(t.common.loadFailed));
  }, [bookParam]);

  useEffect(() => {
    canPay()
      .then(setPayable)
      .catch(() => {});
  }, []);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const setAddress = (patch: Partial<Address>) => setDraft((d) => ({ ...d, address: { ...d.address, ...patch } }));
  const back = () => (step > 1 ? setStep(step - 1) : goBack('/family/photos'));
  const next = () => setStep((s) => Math.min(STEPS, s + 1));

  const pickCover = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, allowsEditing: true, aspect: [1, 1] });
    if (res.canceled || !res.assets.length) return;
    setCover({ uri: res.assets[0].uri, mime: res.assets[0].mimeType ?? 'image/jpeg' });
  };

  const order = async () => {
    if (saving || !bookId) return;
    setSaving(true);
    setError(null);
    let orderId: string;
    try {
      if (cover && familyId && !(await setBookCover(bookId, familyId, cover.uri, cover.mime))) throw new Error('cover');
      orderId = await orderBookPrint(bookId, draft);
    } catch (e) {
      setSaving(false);
      const msg = (e as { message?: string } | null)?.message ?? '';
      return setError(msg === 'cover' ? text.coverFailed : msg.includes('Not enough') ? text.lockedHint(BOOK_SIZE - count) : `${t.common.saveFailed}${__DEV__ && msg ? `\n(${msg})` : ''}`);
    }
    // Stripe's sheet (Apple Pay, card, iDEAL); closed or failed, the unpaid order goes away again
    const paid = await payForPrint(orderId, draft.address.name).catch(() => 'failed' as const);
    if (paid !== 'paid') {
      await dropUnpaid(orderId).catch(() => {});
      setSaving(false);
      if (paid === 'failed') setError(__DEV__ && payError ? `${text.payFailed}\n(${payError})` : text.payFailed);
      return;
    }
    toast(text.ordered);
    router.dismissAll();
    router.replace('/family/book');
  };

  // The preview: the cover, then the book's photos and written pages in turn
  const pages: Page[] = [{ kind: 'cover' }];
  for (let i = 0; i < Math.max(photos.length, texts.length) && pages.length < 31; i++) {
    if (photos[i]) pages.push({ kind: 'photo', photo: photos[i] });
    if (texts[i]) pages.push({ kind: 'text', ...texts[i] });
  }

  const a = draft.address;
  const addressOk = [a.name, a.street, a.city, a.postcode, a.country].every((x) => x.trim());

  const steps: Record<number, { q: string; hint?: string; body: React.ReactNode; footer: React.ReactNode }> = {
    1: {
      q: text.coverQ,
      hint: text.coverHint,
      body: (
        <View style={styles.list} onLayout={(e) => setPageW(e.nativeEvent.layout.width)}>
          {pageW ? (
            <PressScale onPress={pickCover} accessibilityRole="button" accessibilityLabel={cover ? text.changeCover : text.pickCover} style={styles.coverPick}>
              <Cover uri={cover?.uri ?? null} title={draft.title} subtitle={draft.subtitle} side={Math.round(pageW * 0.62)} />
              <View style={styles.pickPill}>
                <Text style={styles.pickText}>{cover ? text.changeCover : text.pickCover}</Text>
              </View>
            </PressScale>
          ) : null}
          <TextField label={text.titleLabel} value={draft.title} onChangeText={(v) => set({ title: v })} maxLength={80} autoCapitalize="words" />
          <TextField label={text.subtitleLabel} value={draft.subtitle} onChangeText={(v) => set({ subtitle: v })} placeholder={text.subtitlePlaceholder} maxLength={80} />
        </View>
      ),
      footer: <BigButton scale="family" label={t.common.continue} onPress={draft.title.trim() ? next : undefined} />,
    },
    2: {
      q: text.previewQ,
      hint: text.previewHint,
      body: (
        <View onLayout={(e) => setPageW(e.nativeEvent.layout.width)}>
          {pageW ? (
            <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={{ width: pageW }}>
              {pages.map((p, i) => (
                <View key={i} style={[styles.page, { width: pageW, height: pageW }]}>
                  {p.kind === 'cover' ? (
                    <Cover uri={cover?.uri ?? null} title={draft.title} subtitle={draft.subtitle} side={pageW - 8} />
                  ) : p.kind === 'photo' ? (
                    <View style={[styles.sheet, styles.photoSheet]}>
                      <Image source={{ uri: p.photo.url, cacheKey: p.photo.path }} style={styles.photo} contentFit="cover" />
                    </View>
                  ) : (
                    <View style={[styles.sheet, styles.textSheet]}>
                      <Text style={styles.textBody} numberOfLines={11}>
                        {p.body}
                      </Text>
                      <Text style={styles.textTitle}>{p.by}</Text>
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
    3: {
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
    4: {
      q: text.confirmQ,
      hint: text.confirmHint,
      body: (
        <View style={styles.list}>
          <View style={styles.summary}>
            <Text style={styles.sumTitle}>{draft.title}</Text>
            {draft.subtitle ? <Text style={styles.sumSub}>{draft.subtitle}</Text> : null}
            <Text style={styles.sumLine}>{text.pages(count)}</Text>
            <Text style={styles.sumLine}>{[a.name, a.street, `${a.postcode} ${a.city}`, a.country].filter((x) => x.trim()).join(', ')}</Text>
          </View>
          <View style={styles.priceRow}>
            <Text style={styles.priceLabel}>{text.price}</Text>
            <Text style={styles.price}>{PRINT_PRICE}</Text>
          </View>
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </View>
      ),
      footer: count < BOOK_SIZE ? <Text style={styles.error}>{t.print.lockedHint(BOOK_SIZE - count)}</Text> : payable ? <BigButton scale="family" label={saving ? t.common.saving : text.pay(PRINT_PRICE)} onPress={order} /> : <Text style={styles.error}>{text.noPay}</Text>,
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
  watermark: { position: 'absolute', right: 12, bottom: 12, opacity: 0.9 },
  coverPick: { alignItems: 'center', gap: 12, marginBottom: 6 },
  pickPill: { height: 40, paddingHorizontal: 18, borderRadius: 20, justifyContent: 'center', backgroundColor: colors.surface },
  pickText: { fontSize: 15, fontWeight: fontWeight.bold, color: colors.ink },
  coverPhoto: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 1 },
  coverTitle: { paddingRight: 30, fontSize: 34, lineHeight: 36, fontWeight: fontWeight.heavy, letterSpacing: -1, color: colors.onAccent, textShadowColor: 'rgba(0,0,0,0.35)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 8 },
  coverSub: { marginTop: 6, fontSize: 16, fontWeight: fontWeight.semibold, color: colors.onAccent, textShadowColor: 'rgba(0,0,0,0.35)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 },
  photoSheet: { padding: 18, backgroundColor: colors.background },
  photo: { flex: 1, borderRadius: 6 },
  textSheet: { padding: 24, gap: 10, justifyContent: 'space-between', backgroundColor: colors.paper },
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
