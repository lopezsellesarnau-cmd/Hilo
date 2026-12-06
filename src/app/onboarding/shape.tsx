import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { DotBot } from '@/components/dot-bot';
import { BOT_SHAPES, type BotShape } from '@/components/live-bot';
import { OnboardingStep } from '@/components/onboarding-step';
import { PressScale } from '@/components/press-scale';
import { t } from '@/i18n';
import { getHiloShape, saveHiloShape, setHiloShape } from '@/lib/hilo-shape';
import { colors, family } from '@/theme';

const text = t.shapeStep;
// Hexagon first: it's the app icon
const ORDER: BotShape[] = ['hexagon', ...BOT_SHAPES.filter((s) => s !== 'hexagon')];

/**
 * Step 5 (1.3): the shape of this grandparent's Hilo, after their names and before their town. Nine shapes in the
 * bubble; Hilo above it takes the one tapped. Same value as Ajustes → their Hilo (people.bot_shape).
 */
export default function ShapeStep() {
  const { seniorId, seniorName = '' } = useLocalSearchParams<{ seniorId: string; seniorName: string }>();
  const [shape, setShape] = useState<BotShape>(getHiloShape());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = (s: BotShape) => {
    setShape(s);
    setHiloShape(s); // the big Hilo above the bubble changes with it
    setError(null);
  };

  const next = async () => {
    if (saving) return;
    setSaving(true);
    const ok = await saveHiloShape(seniorId, shape);
    setSaving(false);
    if (!ok) return setError(t.common.saveFailed);
    router.push({ pathname: '/onboarding/place', params: { seniorId, seniorName } });
  };

  return (
    <OnboardingStep
      step={5}
      mood={saving ? 'thinking' : 'idle'}
      question={text.question(seniorName)}
      hint={text.hint}
      footer={<BigButton scale="family" label={saving ? t.common.saving : t.common.continue} onPress={saving ? undefined : next} />}>
      <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel={t.chooseHilo.a11y}>
        {ORDER.map((s) => {
          const on = s === shape;
          return (
            <PressScale
              key={s}
              onPress={() => pick(s)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={t.chooseHilo.names[s]}
              style={[styles.cell, on && styles.cellOn]}>
              <DotBot shape={s} size={48} />
            </PressScale>
          );
        })}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </OnboardingStep>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 },
  cell: { width: 76, height: 76, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background, borderWidth: 2.5, borderColor: 'transparent' },
  cellOn: { borderColor: colors.ink },
  error: { fontSize: family.fontSize.note, lineHeight: 21, color: colors.error, fontWeight: '600' },
});
