import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { LiveBot, type BotShape } from '@/components/live-bot';
import { PressScale } from '@/components/press-scale';
import { chooseGrandparent, useGrandparents } from '@/lib/grandparents';
import { isGrandparent, useMe } from '@/lib/me';
import { colors, fontWeight } from '@/theme';

/**
 * The family's grandparents as a row of their Hilos, on Hoy: the one shown is full black, the others faded.
 * Tap one and every screen (Hoy, Salud, Fotos, Libro…) is about them. Nothing with a single grandparent,
 * nor on a grandparent's own phone.
 */
export function GrandparentRow() {
  const { list, selected } = useGrandparents();
  // on a grandparent's own phone the screens are always about them
  const me = useMe();
  if (list.length < 2 || isGrandparent(me)) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} accessibilityRole="tablist">
      {list.map((g) => {
        const on = g.id === selected;
        return (
          <PressScale
            key={g.id}
            onPress={() => !on && chooseGrandparent(g.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={g.name}
            style={[styles.item, !on && styles.off]}>
            <LiveBot size={46} shape={(g.shape ?? 'hexagon') as BotShape} />
            <Text style={[styles.name, on && styles.nameOn]} numberOfLines={1}>
              {g.name}
            </Text>
            <View style={[styles.mark, on && styles.markOn]} />
          </PressScale>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: 18, paddingVertical: 6 },
  item: { alignItems: 'center', width: 64, gap: 6 },
  off: { opacity: 0.35 },
  name: { fontSize: 14, fontWeight: fontWeight.semibold, color: colors.muted, maxWidth: 64 },
  nameOn: { color: colors.ink },
  mark: { width: 18, height: 3, borderRadius: 2, backgroundColor: 'transparent' },
  markOn: { backgroundColor: colors.ink },
});
