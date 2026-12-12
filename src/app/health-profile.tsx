import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BigButton } from '@/components/big-button';
import { ChoiceChips } from '@/components/choice-chips';
import { KeyboardLift } from '@/components/keyboard-lift';
import { PressScale } from '@/components/press-scale';
import { Pressable } from '@/components/pressable';
import { TextField } from '@/components/text-field';
import { toast } from '@/components/toast';
import { WideFrame } from '@/components/wide-split';
import { t } from '@/i18n';
import { selectedSenior } from '@/lib/grandparents';
import { emptyProfile, loadProfile, saveProfile, type HealthProfile } from '@/lib/health-profile';
import { goBack } from '@/lib/nav';
import { colors, fontWeight } from '@/theme';

const text = t.profile;
type Senior = { id: string; family_id: string; display_name: string };
type ListKey = 'allergies' | 'conditions' | 'operations';
const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', '0+', '0-'] as const;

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

/**
 * The grandparent's health profile (1.4): allergies first (in red), conditions, operations, blood type, their doctor
 * and who to call. Locked on this phone with the family key before it's saved, like the documents.
 */
export default function HealthProfileScreen() {
  const [senior, setSenior] = useState<Senior | null>(null);
  const [profile, setProfile] = useState<HealthProfile | 'locked' | null>(null);
  const [saving, setSaving] = useState(false);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        const { data: s } = await selectedSenior('id, family_id, display_name');
        if (!s) return;
        setSenior(s as Senior);
        setProfile(await loadProfile(s.id));
      })().catch(() => toast.error(t.common.loadFailed));
    }, []),
  );

  const p = profile && profile !== 'locked' ? profile : null;
  const set = (patch: Partial<HealthProfile>) => setProfile((x) => ({ ...(x && x !== 'locked' ? x : emptyProfile()), ...patch }));
  const setList = (k: ListKey) => (v: string[]) => set({ [k]: v } as Partial<HealthProfile>);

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
  lockedText: { fontSize: 18, lineHeight: 25, color: colors.muted },
  footer: { marginTop: 32, gap: 12 },
  lockNote: { textAlign: 'center', fontSize: 14, color: colors.muted },
});
