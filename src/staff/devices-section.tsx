import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { toast } from '@/components/toast';

import type { StaffMember } from './session';
import { staffColors, staffFont } from './theme';
import { approveDevice, removeDevice, vaultState, type OrgDevice, type OrgVaultState } from './vault';

const faint = '#b9b8b4';

/**
 * Team → the browsers that can open documents. A browser that asked shows "Let in": a coordinator whose
 * browser is already in seals the organisation key for it. Remove takes a lost or old browser out.
 */
export function DevicesSection({ me }: { me: StaffMember }) {
  const [state, setState] = useState<OrgVaultState | null>(null);

  const load = useCallback(() => {
    vaultState(me.orgId, me.userId)
      .then(setState)
      .catch(() => setState(null));
  }, [me.orgId, me.userId]);
  useEffect(load, [load]);

  if (!state) return null;
  if (state.kind === 'none') {
    return (
      <View style={styles.section}>
        <Text style={styles.h2}>Browsers that open documents</Text>
        <Text style={styles.text}>Documents aren’t set up yet. Set them up from anyone’s page.</Text>
      </View>
    );
  }

  const devices = state.kind === 'open' ? state.devices : [];
  const waiting = devices.filter((d) => !d.approved);

  return (
    <View style={styles.section}>
      <Text style={styles.h2}>
        Browsers that open documents
        {waiting.length ? <Text style={styles.note}>{`  ${waiting.length} waiting`}</Text> : null}
      </Text>
      {state.kind === 'locked' ? (
        <Text style={styles.text}>
          This browser isn’t in yet, so it can’t let others in. Open documents on someone’s page to ask, or use the
          recovery code.
        </Text>
      ) : (
        devices.map((d) => <Row key={d.id} me={me} device={d} onChange={load} />)
      )}
    </View>
  );
}

function Row({ me, device, onChange }: { me: StaffMember; device: OrgDevice; onChange: () => void }) {
  const [sure, setSure] = useState(false);
  const letIn = async () => {
    try {
      await approveDevice(me.orgId, me.userId, device);
      toast(`${device.name} can open documents`);
      onChange();
    } catch {
      toast.error('Couldn’t let it in. Try again.');
    }
  };
  const remove = async () => {
    if (!sure) return setSure(true);
    try {
      await removeDevice(device);
      onChange();
    } catch {
      toast.error('Couldn’t remove it. Try again.');
    }
  };
  return (
    <View style={styles.row}>
      <View style={[styles.dot, device.approved ? styles.dotOn : null]} />
      <Text style={styles.name} numberOfLines={1}>
        {device.name}
        {device.mine ? <Text style={styles.note}>{'  this browser'}</Text> : null}
      </Text>
      {device.approved ? null : (
        <Pressable onPress={letIn} style={styles.btn} accessibilityRole="button">
          <Text style={styles.btnText}>Let in</Text>
        </Pressable>
      )}
      {device.mine ? null : (
        <Pressable onPress={remove} onHoverOut={() => setSure(false)} accessibilityRole="button" hitSlop={6}>
          <Text style={[styles.note, sure && { color: staffColors.error }]}>{sure ? 'Remove?' : 'Remove'}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 6 },
  h2: { fontFamily: staffFont, fontSize: 13, fontWeight: '600', color: staffColors.ink, marginBottom: 4 },
  note: { fontFamily: staffFont, fontSize: 12, fontWeight: '400', color: faint },
  text: { fontFamily: staffFont, fontSize: 13, lineHeight: 19, color: staffColors.soft, maxWidth: 560 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, maxWidth: 560 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#d2453b' },
  dotOn: { backgroundColor: staffColors.ink },
  name: { flex: 1, fontFamily: staffFont, fontSize: 13, color: staffColors.ink },
  btn: {
    height: 26,
    paddingHorizontal: 12,
    borderRadius: 13,
    backgroundColor: staffColors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: { fontFamily: staffFont, fontSize: 12, fontWeight: '500', color: '#fff' },
});
