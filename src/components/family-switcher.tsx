import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BigButton } from '@/components/big-button';
import { PressScale } from '@/components/press-scale';
import { t } from '@/i18n';
import { chooseFamily, isGrandparent, myFamilies, useMe } from '@/lib/me';
import { familyPlan } from '@/lib/purchases';
import { colors, family, fontWeight } from '@/theme';

const text = t.familySwitch;

/**
 * The family shown, on Hoy: its name with ▾. Opens a sheet with this person's families (a family is one side,
 * with its grandparents), "+ Añadir una familia" (Familia plan; on Básico it says so and shows the plan) and
 * joining another family with a code someone sent. Not on a grandparent's own phone.
 */
export function FamilySwitcher() {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const [families, setFamilies] = useState<{ id: string; name: string }[]>([]);
  const [plan, setPlan] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !me) return;
    myFamilies().then(setFamilies).catch(() => {});
    familyPlan(me.familyId).then(setPlan).catch(() => setPlan(null));
  }, [open, me]);

  if (!me || isGrandparent(me)) return null;

  const pick = async (id: string) => {
    setOpen(false);
    if (id !== me.familyId) await chooseFamily(id);
  };
  const go = (to: () => void) => {
    setOpen(false);
    to();
  };

  return (
    <>
      <PressScale onPress={() => setOpen(true)} accessibilityRole="button" accessibilityHint={text.title} hitSlop={8} style={styles.trigger}>
        <Text style={styles.triggerText} numberOfLines={1}>
          {me.familyName}
        </Text>
        <Text style={styles.chevron}>▾</Text>
      </PressScale>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityLabel={text.close} />
        <SafeAreaView edges={['bottom']} style={styles.sheet}>
          <Text style={styles.title} accessibilityRole="header">
            {text.title}
          </Text>
          {families.map((f) => {
            const on = f.id === me.familyId;
            return (
              <PressScale key={f.id} onPress={() => pick(f.id)} accessibilityRole="radio" accessibilityState={{ selected: on }} style={[styles.row, on && styles.rowOn]}>
                <Text style={[styles.rowText, on && styles.rowTextOn]} numberOfLines={1}>
                  {f.name}
                </Text>
                {on ? <Text style={styles.check}>✓</Text> : null}
              </PressScale>
            );
          })}

          {/* A second family (the other side) comes with the Familia plan */}
          {plan === 'family' ? (
            <PressScale
              onPress={() => go(() => router.push({ pathname: '/onboarding/family', params: { memberName: me.name, extra: '1' } }))}
              accessibilityRole="button"
              style={styles.row}>
              <Text style={styles.rowText}>{text.add}</Text>
            </PressScale>
          ) : (
            <View style={styles.upsell}>
              <Text style={styles.upsellText}>{text.addHint}</Text>
              <BigButton scale="family" variant="outline" label={text.seePlan} onPress={() => go(() => router.push('/paywall'))} />
            </View>
          )}

          <Pressable
            onPress={() => go(() => router.push({ pathname: '/onboarding/join', params: { memberName: me.name } }))}
            accessibilityRole="button"
            hitSlop={8}
            style={styles.join}>
            <Text style={styles.joinText}>{text.join}</Text>
          </Pressable>
        </SafeAreaView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', maxWidth: '100%' },
  triggerText: { fontSize: 17, fontWeight: fontWeight.bold, color: colors.ink, flexShrink: 1 },
  chevron: { fontSize: 13, color: colors.muted, marginTop: 2 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.25)' },
  sheet: { backgroundColor: colors.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 20, gap: 8 },
  title: { fontSize: family.fontSize.subtitle, fontWeight: fontWeight.bold, color: colors.ink, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 56, paddingHorizontal: 18, borderRadius: 18, backgroundColor: colors.surface },
  rowOn: { backgroundColor: colors.ink },
  rowText: { fontSize: family.fontSize.body, fontWeight: fontWeight.semibold, color: colors.ink, flexShrink: 1 },
  rowTextOn: { color: colors.onAccent },
  check: { fontSize: 18, fontWeight: fontWeight.bold, color: colors.onAccent },
  upsell: { gap: 12, paddingTop: 6 },
  upsellText: { fontSize: family.fontSize.note, lineHeight: 21, color: colors.muted },
  join: { alignSelf: 'center', paddingVertical: 14 },
  joinText: { fontSize: family.fontSize.note, fontWeight: fontWeight.semibold, color: colors.ink, textDecorationLine: 'underline' },
});
