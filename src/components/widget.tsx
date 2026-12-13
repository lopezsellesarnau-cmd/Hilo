import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Float, RainbowEdge } from '@/components/health-motion';
import { PressScale } from '@/components/press-scale';
import { fontWeight } from '@/theme';

const MUTED = 'rgba(255,255,255,0.55)';

/**
 * The long black widget (1.4, like Live Activities): a 3D icon that floats, a label, one value, a quiet line and a
 * small picture on the right. Health's dashboard and Today use it. `tone="alert"`: something's wrong (dark red).
 */
export function Widget({
  icon,
  phase = 0,
  edge,
  tone,
  label,
  value,
  unit,
  sub,
  right,
  onPress,
  a11y,
}: {
  icon: ReactNode;
  phase?: number;
  edge?: boolean;
  tone?: 'alert';
  label: string;
  value: ReactNode;
  unit?: string;
  sub?: string;
  right?: ReactNode;
  onPress?: () => void;
  a11y: string;
}) {
  return (
    <PressScale onPress={onPress} disabled={!onPress} accessibilityRole="button" accessibilityLabel={a11y} style={[s.wg, tone === 'alert' && s.alert]}>
      {edge ? <RainbowEdge radius={32} /> : null}
      <Float phase={phase}>{icon}</Float>
      <View style={s.mid}>
        <Text style={[s.lab, tone === 'alert' && s.labAlert]} numberOfLines={1}>
          {label}
        </Text>
        {typeof value === 'string' ? (
          <Text style={s.val} numberOfLines={1}>
            {value}
            {unit ? <Text style={s.unit}>{` ${unit}`}</Text> : null}
          </Text>
        ) : (
          value
        )}
        {sub ? (
          <Text style={s.sub} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
      {right ? <View style={s.right}>{right}</View> : null}
    </PressScale>
  );
}

/** A small ring: done (green with a tick) or how far along */

const s = StyleSheet.create({
  wg: {
    height: 96,
    borderRadius: 32,
    backgroundColor: '#0d0d0e',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 12,
    paddingRight: 18,
  },
  mid: { flex: 1, minWidth: 0 },
  lab: { fontSize: 13, fontWeight: '500' as const, color: MUTED },
  val: {
    marginTop: 1,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: fontWeight.semibold,
    letterSpacing: -0.3,
    color: '#fff',
  },
  unit: {
    fontSize: 15,
    fontWeight: '500' as const,
    letterSpacing: 0,
    color: MUTED,
  },
  sub: { marginTop: 1, fontSize: 13, color: MUTED },
  right: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  alert: { backgroundColor: '#2a0f0d' },
  labAlert: { color: '#ff8f86' },
});

/** The widget's value style, for a value drawn by hand (the profile's rolling word) */
export const widgetValue = s.val;
