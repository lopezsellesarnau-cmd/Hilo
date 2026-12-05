import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';

import { PressScale } from '@/components/press-scale';
import { t } from '@/i18n';
import { myTurns } from '@/lib/album-book';
import { onFamilyChange } from '@/lib/me';
import { colors, fontWeight } from '@/theme';

/**
 * Hoy: when someone passed you the pen in an album's book ("@Carla"), a card saying it's your turn, with the
 * button to write your page. Nothing otherwise. Before the server has the album books, it just stays away.
 */
export function TurnCard() {
  const reduce = useReducedMotion();
  const [turn, setTurn] = useState<{ albumId: string; title: string } | null>(null);
  const load = useCallback(() => {
    myTurns()
      .then((list) => setTurn(list[0] ?? null))
      .catch(() => setTurn(null));
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
      return onFamilyChange(load);
    }, [load]),
  );
  if (!turn) return null;
  return (
    <Animated.View entering={reduce ? undefined : FadeInDown.springify().damping(15)} style={styles.card}>
      <Text style={styles.label}>{t.albumBook.book.toUpperCase()}</Text>
      <Text style={styles.title}>{t.albumBook.turnCard(turn.title)}</Text>
      <View style={styles.row}>
        <PressScale onPress={() => router.push({ pathname: '/album/write', params: { id: turn.albumId } })} accessibilityRole="button" style={styles.button}>
          <Text style={styles.buttonText}>{t.albumBook.turnGo}</Text>
        </PressScale>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: 28, gap: 10, padding: 22, borderRadius: 30, backgroundColor: colors.ink },
  label: { fontSize: 12, fontWeight: fontWeight.bold, letterSpacing: 1, color: 'rgba(255,255,255,0.55)' },
  title: { fontSize: 24, lineHeight: 28, fontWeight: fontWeight.heavy, letterSpacing: -0.6, color: colors.onAccent },
  row: { flexDirection: 'row', marginTop: 4 },
  button: { height: 48, paddingHorizontal: 20, borderRadius: 24, justifyContent: 'center', backgroundColor: colors.onAccent },
  buttonText: { fontSize: 16, fontWeight: fontWeight.bold, color: colors.ink },
});
