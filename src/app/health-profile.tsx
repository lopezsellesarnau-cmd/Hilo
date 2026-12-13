import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BigButton } from '@/components/big-button';
import { DotBot } from '@/components/dot-bot';
import { ChoiceChips } from '@/components/choice-chips';
import { KeyboardLift } from '@/components/keyboard-lift';
import { PressScale } from '@/components/press-scale';
import { Pressable } from '@/components/pressable';
import { TextField } from '@/components/text-field';
import { WheelPicker } from '@/components/wheel-picker';
import { toast } from '@/components/toast';
import { WideFrame } from '@/components/wide-split';
import { dateLocale, t } from '@/i18n';
import { selectedSenior } from '@/lib/grandparents';
import { ageOf, emptyProfile, loadProfile, profileSuggestions, saveProfile, type HealthProfile } from '@/lib/health-profile';
import { type Finding } from '@/lib/doc-findings';
import { useHiloShape } from '@/lib/hilo-shape';
import { goBack } from '@/lib/nav';
import { colors, fontWeight } from '@/theme';

const text = t.profile;
type Senior = { id: string; family_id: string; display_name: string };
type ListKey = 'allergies' | 'conditions' | 'operations';
const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', '0+', '0-'] as const;
const pad = (n: number) => String(n).padStart(2, '0');
const DAYS = Array.from({ length: 31 }, (_, i) => ({ value: pad(i + 1), label: String(i + 1) }));
const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: pad(i + 1), label: new Date(2000, i, 1).toLocaleDateString(dateLocale, { month: 'short' }).replace('.', '') }));
// grandparents: born between 1915 and 40 years ago
const YEARS = Array.from({ length: new Date().getFullYear() - 40 - 1915 + 1 }, (_, i) => String(1915 + i)).map((y) => ({ value: y, label: y }));

/** Date of birth on three wheels (day, month, year), like the visit's day and time. Until set: a button */
function BirthField({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  if (!value) {
    return (
      <View style={styles.section}>
        <Text style={styles.label}>{text.birth.toUpperCase()}</Text>
        <PressScale onPress={() => onChange('1945-01-01')} accessibilityRole="button" style={styles.addBirth}>
          <Text style={styles.addBirthText}>+ {text.addBirth}</Text>
        </PressScale>
      </View>
    );
  }
  const [y, m, d] = value.split('-');
  // a day the month doesn't have (31 Feb) becomes its last day
  const set = (yy: string, mm: string, dd: string) => {
    const last = new Date(Number(yy), Number(mm), 0).getDate();
    onChange(`${yy}-${mm}-${pad(Math.min(Number(dd), last))}`);
  };
  return (
    <View style={styles.section}>
      <View style={styles.birthHead}>
        <Text style={styles.label}>{text.birth.toUpperCase()}</Text>
        <Text style={styles.age}>{text.age(ageOf(value))}</Text>
      </View>
      <View style={styles.wheels}>
        <View style={styles.wheel}>
          <WheelPicker options={DAYS} value={d} onChange={(v) => set(y, m, v)} label={text.day} itemHeight={52} fontSize={26} />
        </View>
        <View style={styles.wheelWide}>
          <WheelPicker options={MONTHS} value={m} onChange={(v) => set(y, v, d)} label={text.month} itemHeight={52} fontSize={26} />
        </View>
        <View style={styles.wheelWide}>
          <WheelPicker options={YEARS} value={y} onChange={(v) => set(v, m, d)} label={text.year} itemHeight={52} fontSize={26} />
        </View>
      </View>
      <Pressable onPress={() => onChange(null)} accessibilityRole="button" hitSlop={8} style={styles.clear}>
        <Text style={styles.clearText}>{text.clearBirth}</Text>
      </Pressable>
    </View>
  );
}

/** A short list: each item a chip with ✕, and a field to add one more */
function ListField({ label, hint, items, onChange, alert }: { label: string; hint: string; items: string[]; onChange: (v: string[]) => void; alert?: boolean }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim();
    if (v && !items.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...items, v.slice(0, 80)]);
    setDraft('');
  };
  return (
    <View style={styles.section}>
      <Text style={[styles.label, alert && styles.labelAlert]}>{label.toUpperCase()}</Text>
      {items.length ? (
        <View style={styles.chips}>
          {items.map((x) => (
            <PressScale key={x} onPress={() => onChange(items.filter((y) => y !== x))} accessibilityRole="button" accessibilityLabel={`${text.remove}: ${x}`} style={[styles.chip, alert && styles.chipAlert]}>
              <Text style={[styles.chipText, alert && styles.chipTextAlert]}>{x}  ✕</Text>
            </PressScale>
          ))}
        </View>
      ) : null}
      <View style={styles.addRow}>
        <TextInput value={draft} onChangeText={setDraft} onSubmitEditing={add} submitBehavior="submit" returnKeyType="done" placeholder={hint} placeholderTextColor="#b0b0ae" accessibilityLabel={label} style={styles.addInput} />
        <PressScale onPress={add} accessibilityRole="button" accessibilityLabel={text.add} style={[styles.addBtn, !draft.trim() && styles.addOff]}>
          <Text style={styles.addText}>+</Text>
        </PressScale>
      </View>
    </View>
  );
}

/** What Hilo found in the documents: Hilo on a black card, each thing with where it was, Add or No */
function Found({ items, onAnswer }: { items: Finding[]; onAnswer: (f: Finding, add: boolean) => void }) {
  const shape = useHiloShape();
  return (
    <View style={styles.found}>
      <View style={styles.foundHead}>
        <DotBot shape={shape} size={30} color={colors.onAccent} eyes={colors.ink} />
        <Text style={styles.foundTitle}>{text.found(items.length)}</Text>
      </View>
      {items.map((f) => (
        <View key={f.key} style={styles.foundRow}>
          <View style={styles.foundText}>
            <Text style={[styles.foundLabel, f.kind === 'allergy' && styles.foundAlert]}>{f.kind === 'allergy' ? text.foundAllergy(f.label) : f.label}</Text>
            <Text style={styles.foundFrom} numberOfLines={1}>
              {text.foundIn(f.docTitle)}
            </Text>
          </View>
          <PressScale onPress={() => onAnswer(f, false)} accessibilityRole="button" accessibilityLabel={`${text.no}: ${f.label}`} style={styles.foundNo}>
            <Text style={styles.foundNoText}>{text.no}</Text>
          </PressScale>
          <PressScale onPress={() => onAnswer(f, true)} accessibilityRole="button" accessibilityLabel={`${text.add}: ${f.label}`} style={styles.foundYes}>
            <Text style={styles.foundYesText}>{text.add}</Text>
          </PressScale>
        </View>
      ))}
    </View>
  );
}

/**
 * The grandparent's health profile (1.4): allergies first (in red), conditions, operations, blood type, their doctor
 * and who to call. Locked on this phone with the family key before it's saved, like the documents.
 */
export default function HealthProfileScreen() {
  const [senior, setSenior] = useState<Senior | null>(null);
  const [profile, setProfile] = useState<HealthProfile | 'locked' | null>(null);
  const [saving, setSaving] = useState(false);
  const [found, setFound] = useState<Finding[]>([]);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        const { data: s } = await selectedSenior('id, family_id, display_name');
        if (!s) return;
        setSenior(s as Senior);
        const loaded = await loadProfile(s.id);
        setProfile(loaded);
        if (loaded !== 'locked') profileSuggestions(loaded).then(setFound).catch(() => {});
      })().catch(() => toast.error(t.common.loadFailed));
    }, []),
  );

  const p = profile && profile !== 'locked' ? profile : null;
  const set = (patch: Partial<HealthProfile>) => setProfile((x) => ({ ...(x && x !== 'locked' ? x : emptyProfile()), ...patch }));
  const setList = (k: ListKey) => (v: string[]) => set({ [k]: v } as Partial<HealthProfile>);

  // Add or No: saved at once (with the rest of the page as it is), and it leaves the list
  const answer = async (f: Finding, add: boolean) => {
    if (!senior || !p) return;
    const list = f.kind === 'allergy' ? 'allergies' : 'conditions';
    const next: HealthProfile = add ? { ...p, [list]: [...p[list], f.label] } : { ...p, dismissed: [...p.dismissed, f.key] };
    setProfile(next);
    setFound((x) => x.filter((y) => y.key !== f.key));
    try {
      await saveProfile(senior.id, senior.family_id, next);
      toast(add ? text.added(f.label) : text.dismissed);
    } catch {
      toast.error(t.common.saveFailed);
    }
  };

  const save = async () => {
    if (!senior || !p || saving) return;
    setSaving(true);
    try {
      await saveProfile(senior.id, senior.family_id, p);
      toast(t.common.saved);
      goBack('/family/health');
    } catch {
      toast.error(t.common.saveFailed);
    }
    setSaving(false);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <WideFrame>
        <KeyboardLift>
          <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
            <Pressable onPress={() => goBack('/family/health')} accessibilityRole="button" hitSlop={12} style={styles.back}>
              <Text style={styles.backText}>‹ {t.health.title}</Text>
            </Pressable>
            <Text style={styles.kicker}>{text.title.toUpperCase()}</Text>
            <Text style={styles.title} accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
              {senior?.display_name ?? ' '}
            </Text>
            <Text style={styles.sub}>{text.sub}</Text>

            {profile === 'locked' ? (
              <View style={styles.section}>
                <Text style={styles.lockedText}>{text.locked}</Text>
                <BigButton scale="family" label={text.openDocs} onPress={() => router.push('/documents')} />
              </View>
            ) : p ? (
              <>
                {found.length ? <Found items={found} onAnswer={answer} /> : null}
                <BirthField value={p.birthDate} onChange={(birthDate) => set({ birthDate })} />
                <ListField label={text.allergies} hint={text.allergiesHint} items={p.allergies} onChange={setList('allergies')} alert />
                <ListField label={text.conditions} hint={text.conditionsHint} items={p.conditions} onChange={setList('conditions')} />
                <ListField label={text.operations} hint={text.operationsHint} items={p.operations} onChange={setList('operations')} />

                <View style={styles.section}>
                  <ChoiceChips label={text.bloodType} options={BLOOD.map((b) => ({ value: b, label: b }))} value={p.bloodType ?? ''} onChange={(v) => set({ bloodType: v === p.bloodType ? null : v })} />
                </View>

                <View style={styles.section}>
                  <TextField label={text.doctor} value={p.doctor.name} onChangeText={(name) => set({ doctor: { ...p.doctor, name } })} placeholder={text.doctorHint} />
                  <TextField label={text.phone} value={p.doctor.phone} onChangeText={(phone) => set({ doctor: { ...p.doctor, phone } })} keyboardType="phone-pad" />
                </View>
                <View style={styles.section}>
                  <TextField label={text.emergency} value={p.emergency.name} onChangeText={(name) => set({ emergency: { ...p.emergency, name } })} placeholder={text.emergencyHint} />
                  <TextField label={text.phone} value={p.emergency.phone} onChangeText={(phone) => set({ emergency: { ...p.emergency, phone } })} keyboardType="phone-pad" />
                </View>

                <View style={styles.footer}>
                  <BigButton scale="family" label={saving ? t.common.saving : text.save} onPress={saving ? undefined : save} />
                  <Text style={styles.lockNote}>🔒 {text.lockNote}</Text>
                </View>
              </>
            ) : null}
          </ScrollView>
        </KeyboardLift>
      </WideFrame>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  screen: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 32 },
  back: { alignSelf: 'flex-start', paddingVertical: 4 },
  backText: { fontSize: 17, fontWeight: fontWeight.semibold, color: colors.muted },
  kicker: { marginTop: 18, fontSize: 13, fontWeight: fontWeight.bold, letterSpacing: 1, color: colors.muted },
  title: { marginTop: 4, fontSize: 44, lineHeight: 46, fontWeight: fontWeight.bold, letterSpacing: -1.8, color: colors.ink },
  sub: { marginTop: 8, fontSize: 17, fontWeight: fontWeight.semibold, color: colors.muted },
  section: { marginTop: 28, gap: 12 },
  label: { fontSize: 13, fontWeight: fontWeight.bold, letterSpacing: 0.8, color: colors.muted },
  labelAlert: { color: colors.error },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { height: 40, paddingHorizontal: 16, borderRadius: 20, justifyContent: 'center', backgroundColor: colors.ink },
  chipAlert: { backgroundColor: colors.error },
  chipText: { fontSize: 16, fontWeight: fontWeight.bold, color: colors.onAccent },
  chipTextAlert: { color: '#fff' },
  addRow: { flexDirection: 'row', gap: 8 },
  addInput: { flex: 1, height: 52, borderRadius: 16, paddingHorizontal: 16, fontSize: 18, color: colors.ink, backgroundColor: colors.surface },
  addBtn: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  addOff: { opacity: 0.3 },
  addText: { fontSize: 26, lineHeight: 28, fontWeight: fontWeight.bold, color: colors.onAccent },
  addBirth: { alignSelf: 'flex-start', height: 48, paddingHorizontal: 20, borderRadius: 24, justifyContent: 'center', backgroundColor: colors.surface },
  addBirthText: { fontSize: 17, fontWeight: fontWeight.bold, color: colors.ink },
  birthHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  age: { fontSize: 17, fontWeight: fontWeight.bold, color: colors.ink },
  wheels: { flexDirection: 'row', alignItems: 'center' },
  wheel: { flex: 1 },
  wheelWide: { flex: 1.4 },
  clear: { alignSelf: 'flex-start', paddingVertical: 4 },
  clearText: { fontSize: 15, fontWeight: fontWeight.semibold, color: colors.muted, textDecorationLine: 'underline' },
  found: { marginTop: 24, padding: 20, gap: 14, borderRadius: 28, backgroundColor: colors.ink },
  foundHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  foundTitle: { flex: 1, fontSize: 17, fontWeight: fontWeight.bold, color: colors.onAccent },
  foundRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.2)' },
  foundText: { flex: 1, gap: 2 },
  foundLabel: { fontSize: 19, fontWeight: fontWeight.bold, color: colors.onAccent },
  foundAlert: { color: '#ff8a80' },
  foundFrom: { fontSize: 14, color: 'rgba(255,255,255,0.6)' },
  foundNo: { height: 40, paddingHorizontal: 14, borderRadius: 20, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  foundNoText: { fontSize: 15, fontWeight: fontWeight.bold, color: colors.onAccent },
  foundYes: { height: 40, paddingHorizontal: 16, borderRadius: 20, justifyContent: 'center', backgroundColor: colors.onAccent },
  foundYesText: { fontSize: 15, fontWeight: fontWeight.bold, color: colors.ink },
  lockedText: { fontSize: 18, lineHeight: 25, color: colors.muted },
  footer: { marginTop: 32, gap: 12 },
  lockNote: { textAlign: 'center', fontSize: 14, color: colors.muted },
});
