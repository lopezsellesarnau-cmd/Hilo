import { router } from 'expo-router';
import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextStyle } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { BOT_SHAPES } from '@/components/live-bot';
import { findPlace, type Place } from '@/lib/place';
import { createPerson, usePeopleOverview, useTeam, type NewPerson, type NewPill } from '@/staff/data';
import { PersonBot } from '@/staff/icons';
import { PairCard } from '@/staff/pair-card';
import { useStaff } from '@/staff/session';
import { staffColors, staffFont } from '@/staff/theme';
import { VoiceCard } from '@/staff/voice-card';

const faint = '#b9b8b4';
const display = '"SF Pro Display", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif';

const LANGUAGES = [
  { value: 'es', label: 'Spanish' },
  { value: 'en', label: 'English' },
  { value: 'nl', label: 'Dutch' },
] as const;

// The browser is in the organisation, so its time zone is hers. Pill times are stored in local time.
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid';

/** "9:00, 21.00 2130" → ["09:00", "21:00", "21:30"]; null if any of them isn't a time. */
function parseTimes(text: string): string[] | null {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  if (!parts.length || parts.length > 8) return null;
  const times = parts.map((p) => {
    const m = p.match(/^(\d{1,2})[:.h]?(\d{2})$/);
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
    return `${m[1].padStart(2, '0')}:${m[2]}`;
  });
  return times.every(Boolean) ? [...new Set(times as string[])].sort() : null;
}

/**
 * New person, one quiet column like their page: the bot they'll have (the next shape on People) wakes up as
 * their name is typed; then how Hilo talks to them, pills and town. Once made, the pairing code for the visit.
 */
export default function NewPersonPage() {
  const me = useStaff();
  const team = useTeam();
  const overview = usePeopleOverview();
  // The shape People will give them: the next one in the order everyone joined
  const shape = BOT_SHAPES[(overview.data?.length ?? 0) % BOT_SHAPES.length];
  const [name, setName] = useState('');
  const [locale, setLocale] = useState<NewPerson['locale']>('es');
  const [talkTime, setTalkTime] = useState('10:00');
  const [speed, setSpeed] = useState(1);
  // A carer adding someone is usually her carer; a coordinator picks one
  const [carerId, setCarerId] = useState<string | null>(me.role === 'carer' ? me.userId : null);
  const [town, setTown] = useState('');
  const [place, setPlace] = useState<Place | null>(null);
  const [placeState, setPlaceState] = useState<'idle' | 'searching' | 'notFound'>('idle');
  const searching = useRef<Promise<Place | null | 'notFound'> | null>(null);
  const [pills, setPills] = useState<NewPill[]>([]);
  const [draft, setDraft] = useState<{ name: string; times: string } | null>(null);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [created, setCreated] = useState<{ id: string; name: string } | null>(null);

  /** Looks her town up once (OpenStreetMap), unless it is the one already found. Null when the field is empty. */
  const lookUp = (): Promise<Place | null | 'notFound'> => {
    const query = town.trim();
    if (!query) return Promise.resolve(null);
    if (place && query === place.city) return Promise.resolve(place);
    if (searching.current) return searching.current;
    setPlaceState('searching');
    searching.current = findPlace(query, locale).then((found) => {
      searching.current = null;
      setPlace(found);
      setPlaceState(found ? 'idle' : 'notFound');
      if (found) setTown(found.city);
      return found ?? 'notFound';
    });
    return searching.current;
  };

  const draftTimes = draft ? parseTimes(draft.times) : null;
  const draftOk = !!draft && !!draft.name.trim() && !!draftTimes;
  const addPill = () => {
    if (!draft || !draftOk) return;
    setPills((list) => [...list, { name: draft.name.trim(), times: draftTimes as string[] }]);
    setDraft(null);
  };

  const timeOk = /^([01]\d|2[0-3]):[0-5]\d$/.test(talkTime);
  const ready = name.trim().length > 0 && timeOk && !draft && !saving;

  const create = async () => {
    setTried(true);
    if (!ready) return;
    setSaving(true);
    setError(false);
    const found = await lookUp();
    if (found === 'notFound') return setSaving(false);
    const id = await createPerson(me.orgId, {
      name: name.trim(),
      locale,
      talkTime,
      timezone,
      voiceSpeed: speed,
      carerId,
      place: found,
      pills,
    });
    setSaving(false);
    if (!id) return setError(true);
    setCreated({ id, name: name.trim() });
  };

  const startAgain = () => {
    setName('');
    setTown('');
    setPlace(null);
    setPlaceState('idle');
    setPills([]);
    setDraft(null);
    setSpeed(1);
    setTried(false);
    setCreated(null);
  };

  const typed = name.trim().length > 0;

  if (created) {
    return (
      <ScrollView style={styles.page} contentContainerStyle={styles.column}>
        <Animated.View entering={FadeIn.duration(400)} style={styles.hero}>
          <PersonBot shape={shape} size={76} />
          <View style={styles.heroText}>
            <Text style={styles.done}>{`${created.name} is in ${me.orgName}.`}</Text>
            <Text style={styles.sub}>
              Their talks start once their phone is paired. Until then they show as &quot;Phone not paired&quot;.
            </Text>
          </View>
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(150).duration(400)} style={[styles.section, { maxWidth: 620 }]}>
          <PairCard personId={created.id} name={created.name} />
        </Animated.View>
        <View style={styles.actions}>
          <Btn
            label="Open their page →"
            onPress={() => router.push({ pathname: '/staff/person/[id]', params: { id: created.id } })}
          />
          <Btn grey label="Add another person" onPress={startAgain} />
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.column}>
      <Pressable onPress={() => router.back()} accessibilityRole="button" style={{ alignSelf: 'flex-start' }}>
        <Text style={styles.link}>← Back</Text>
      </Pressable>

      <View style={styles.hero}>
        <View style={{ opacity: typed ? 1 : 0.3 }}>
          <PersonBot shape={shape} size={76} />
        </View>
        <View style={styles.heroText}>
          <TextInput
            value={name}
            onChangeText={setName}
            maxLength={60}
            placeholder="Their name"
            placeholderTextColor={faint}
            style={styles.name}
            accessibilityLabel="Name"
            autoFocus
          />
          {tried && !typed ? (
            <Text style={styles.error}>Their name is needed.</Text>
          ) : (
            <Text style={styles.sub}>Add them now, then pair their phone at the visit.</Text>
          )}
        </View>
      </View>

      <View style={styles.columns}>
        <View style={styles.main}>
          <Section title="Hilo calls them">
            <Row label="At">
              <input
                type="time"
                value={talkTime}
                onChange={(e) => setTalkTime(e.target.value)}
                style={domField}
                aria-label="Talk time"
              />
              {tried && !timeOk ? <Text style={styles.error}>Pick a time.</Text> : null}
            </Row>
            <Row label="In">
              <View style={styles.chips}>
                {LANGUAGES.map((l) => (
                  <Chip key={l.value} label={l.label} on={locale === l.value} onPress={() => setLocale(l.value)} />
                ))}
              </View>
            </Row>
            <Row label="Voice">
              <VoiceCard compact locale={locale} name={name} speed={speed} onSpeed={setSpeed} />
            </Row>
          </Section>

          <Section title="Carer">
            <select
              value={carerId ?? ''}
              onChange={(e) => setCarerId(e.target.value || null)}
              style={{ ...domField, alignSelf: 'flex-start' }}
              aria-label="Carer">
              <option value="">Not assigned</option>
              {(team.data ?? []).map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.display_name}
                </option>
              ))}
            </select>
          </Section>

          <Section title="Pills" note="Hilo reminds them and asks if they took it">
            <View style={styles.chips}>
              {pills.map((p, i) => (
                <Animated.View key={`${p.name}-${i}`} entering={FadeIn.duration(200)} style={styles.pill}>
                  <Text style={styles.pillText}>{`${p.name} · ${p.times.join(', ')}`}</Text>
                  <Pressable
                    onPress={() => setPills((list) => list.filter((_, j) => j !== i))}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${p.name}`}
                    hitSlop={6}>
                    <Text style={styles.x}>×</Text>
                  </Pressable>
                </Animated.View>
              ))}
              {draft || pills.length >= 20 ? null : (
                <Pressable
                  onPress={() => setDraft({ name: '', times: '' })}
                  accessibilityRole="button"
                  style={({ hovered }: { hovered?: boolean }) => [styles.add, hovered && styles.addHover]}>
                  <Text style={styles.addText}>+ Add a pill</Text>
                </Pressable>
              )}
            </View>
            {draft ? (
              <Animated.View entering={FadeIn.duration(200)} style={styles.draft}>
                <TextInput
                  value={draft.name}
                  onChangeText={(v) => setDraft({ ...draft, name: v })}
                  maxLength={80}
                  placeholder="Enalapril"
                  placeholderTextColor={faint}
                  style={[styles.field, { flexGrow: 2, flexBasis: 160 }]}
                  autoFocus
                />
                <TextInput
                  value={draft.times}
                  onChangeText={(v) => setDraft({ ...draft, times: v })}
                  onSubmitEditing={addPill}
                  placeholder="09:00, 21:00"
                  placeholderTextColor={faint}
                  style={[styles.field, { flexGrow: 1, flexBasis: 110 }]}
                />
                <Btn label="Add" onPress={addPill} off={!draftOk} />
                <Pressable onPress={() => setDraft(null)} accessibilityRole="button" hitSlop={8}>
                  <Text style={styles.link}>Cancel</Text>
                </Pressable>
                {draft.times.trim() && !draftTimes ? (
                  <Text style={[styles.error, { flexBasis: '100%' }]}>
                    Times like 09:00, several with commas, up to 8.
                  </Text>
                ) : null}
              </Animated.View>
            ) : null}
            {tried && draft ? <Text style={styles.error}>Add or cancel the pill first.</Text> : null}
          </Section>

          <Section title="Town" note="optional · for the weather and local holidays in their talks">
            <TextInput
              value={town}
              onChangeText={(v) => {
                setTown(v);
                if (placeState === 'notFound') setPlaceState('idle');
              }}
              onBlur={() => void lookUp()}
              maxLength={80}
              placeholder="Alcoy"
              placeholderTextColor={faint}
              style={[styles.field, { alignSelf: 'flex-start', minWidth: 240 }]}
            />
            {placeState === 'searching' ? (
              <Text style={styles.hint}>Looking it up…</Text>
            ) : placeState === 'notFound' ? (
              <Text style={styles.error}>{"That town wasn't found. Check the spelling, or leave it empty."}</Text>
            ) : place && town.trim() === place.city ? (
              <Text style={styles.hint}>{place.label}</Text>
            ) : null}
          </Section>

          <View style={styles.actions}>
            <Btn
              label={saving ? 'Adding…' : typed ? `Add ${name.trim().split(/\s+/)[0]}` : 'Add them'}
              onPress={create}
              off={!ready}
            />
            <Btn grey label="Cancel" onPress={() => router.push('/staff')} />
          </View>
          {error ? <Text style={styles.error}>{"They weren't added. Check the connection and try again."}</Text> : null}
        </View>

        <View style={styles.side}>
          <Section title="What happens next">
            <Step n={1} on={typed} text={typed ? `You add ${name.trim().split(/\s+/)[0]}.` : 'You add them.'} />
            <Step n={2} text="At the visit, you pair their phone with a code." />
            <Step
              n={3}
              text={`Hilo calls every day at ${timeOk ? talkTime : '…'}, in ${LANGUAGES.find((l) => l.value === locale)?.label}${pills.length ? `, and reminds them of ${pills.length} ${pills.length === 1 ? 'pill' : 'pills'}` : ''}.`}
            />
            <Step n={4} text="You see how they are on Today, between visits." />
          </Section>
        </View>
      </View>
    </ScrollView>
  );
}

function Step({ n, text, on }: { n: number; text: string; on?: boolean }) {
  return (
    <View style={styles.step}>
      <View style={[styles.stepN, on && styles.stepOn]}>
        <Text style={[styles.stepNText, on && { color: '#fff' }]}>{n}</Text>
      </View>
      <Text style={styles.stepText}>{text}</Text>
    </View>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>
        {title}
        {note ? <Text style={styles.sectionNote}>{`  ${note}`}</Text> : null}
      </Text>
      {children}
    </View>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>{children}</View>
    </View>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={[styles.chip, on && styles.chipOn]}>
      <Text style={[styles.chipText, on && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

function Btn({ label, onPress, grey, off }: { label: string; onPress: () => void; grey?: boolean; off?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off }}
      style={[styles.btn, grey && styles.btnGrey, off && { opacity: 0.35 }]}>
      <Text style={[styles.btnText, grey && { color: staffColors.ink }]}>{label}</Text>
    </Pressable>
  );
}

// The browser's own select and time picker (the staff pages are web only), as quiet grey pills
const domField: CSSProperties = {
  border: 0,
  borderRadius: 15,
  height: 30,
  padding: '0 12px',
  background: '#f4f4f2',
  fontFamily: staffFont,
  fontSize: 13,
  color: staffColors.ink,
  outline: 'none',
  width: 'fit-content',
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: staffColors.page },
  column: {
    width: '100%',
    maxWidth: 1180,
    paddingTop: 28,
    paddingHorizontal: 44,
    paddingBottom: 72,
  },
  columns: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 56, alignItems: 'flex-start' },
  main: { flexGrow: 3, flexShrink: 1, flexBasis: 460, minWidth: 0 },
  side: { flexGrow: 2, flexShrink: 1, flexBasis: 300, minWidth: 0, maxWidth: 420 },
  heroText: { flex: 1, minWidth: 0, gap: 6, alignItems: 'flex-start' },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 5 },
  stepN: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#f4f4f2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepOn: { backgroundColor: staffColors.ink },
  stepNText: { fontFamily: staffFont, fontSize: 10, fontWeight: '600', color: staffColors.muted },
  stepText: { flex: 1, fontFamily: staffFont, fontSize: 13, lineHeight: 18, color: staffColors.soft },
  link: { fontFamily: staffFont, fontSize: 12, color: staffColors.muted },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 22, paddingTop: 22, paddingBottom: 26 },
  name: {
    fontFamily: display,
    fontSize: 26,
    fontWeight: '600',
    letterSpacing: -0.8,
    color: staffColors.ink,
    width: '100%',
    outlineStyle: 'none',
  } as unknown as TextStyle,
  done: {
    fontFamily: display,
    fontSize: 22,
    fontWeight: '600',
    letterSpacing: -0.6,
    color: staffColors.ink,
  },
  sub: {
    fontFamily: staffFont,
    fontSize: 13,
    lineHeight: 19,
    color: staffColors.muted,
    maxWidth: 520,
  },
  section: { borderTopWidth: 1, borderTopColor: '#ecebe8', paddingVertical: 20, gap: 8 },
  sectionTitle: { fontFamily: staffFont, fontSize: 13, fontWeight: '600', color: staffColors.ink, marginBottom: 4 },
  sectionNote: { fontWeight: '400', fontSize: 12, color: faint },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 34 },
  rowLabel: { width: 48, fontFamily: staffFont, fontSize: 12, color: staffColors.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { height: 28, paddingHorizontal: 12, borderRadius: 14, backgroundColor: '#f4f4f2', justifyContent: 'center' },
  chipOn: { backgroundColor: staffColors.ink },
  chipText: { fontFamily: staffFont, fontSize: 12, color: staffColors.ink },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 28,
    paddingLeft: 12,
    paddingRight: 10,
    borderRadius: 14,
    backgroundColor: '#f4f4f2',
  },
  pillText: { fontFamily: staffFont, fontSize: 12, color: staffColors.ink, fontVariant: ['tabular-nums'] },
  x: { fontFamily: staffFont, fontSize: 14, color: staffColors.muted },
  add: {
    height: 28,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#dcdbd7',
    justifyContent: 'center',
  },
  addHover: { borderColor: staffColors.ink },
  addText: { fontFamily: staffFont, fontSize: 12, color: staffColors.muted },
  draft: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4 },
  field: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 15,
    backgroundColor: '#f4f4f2',
    fontFamily: staffFont,
    fontSize: 13,
    color: staffColors.ink,
    outlineStyle: 'none',
  } as unknown as TextStyle,
  hint: { fontFamily: staffFont, fontSize: 12, color: staffColors.muted },
  error: { fontFamily: staffFont, fontSize: 12, color: staffColors.error },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: 20,
    borderTopWidth: 1,
    borderTopColor: '#ecebe8',
  },
  btn: {
    height: 32,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: staffColors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnGrey: { backgroundColor: '#f4f4f2' },
  btnText: { fontFamily: staffFont, fontSize: 13, fontWeight: '500', color: '#fff' },
});
