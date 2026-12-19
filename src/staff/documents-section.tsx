import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextStyle } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { toast } from '@/components/toast';

import { addDocument, deleteDocument, listDocuments, MAX_BYTES, openDocument, type OrgDocument } from './documents';
import type { StaffMember } from './session';
import { staffColors, staffFont } from './theme';
import { askForAccess, createVault, recoverWithCode, vaultState, type OrgVaultState } from './vault';

const faint = '#b9b8b4';
const date = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const size = (n: number) =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
const kind = (mime: string) => (mime === 'application/pdf' ? 'PDF' : mime.startsWith('image/') ? 'IMG' : 'FILE');

type Busy = { name: string; step: 'Locking…' | 'Uploading…' };

/**
 * Documents on a person's page: care plans, GP letters, hospital discharges. Locked in this browser before
 * they're uploaded; only the team's approved browsers can open them. Hilo stores them but can't read them.
 */
export function DocumentsSection({ me, personId }: { me: StaffMember; personId: string }) {
  const [state, setState] = useState<OrgVaultState | 'loading' | 'error'>('loading');
  const [docs, setDocs] = useState<OrgDocument[] | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy[]>([]);

  const load = useCallback(async () => {
    try {
      const s = await vaultState(me.orgId, me.userId);
      setState(s);
      if (s.kind === 'open') setDocs(await listDocuments(me.orgId, personId));
    } catch {
      setState('error');
    }
  }, [me.orgId, me.userId, personId]);

  useEffect(() => {
    // Loads once per person; setState happens after the awaits inside load
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const setUp = async () => {
    try {
      setCode(await createVault(me.orgId, me.userId, me.name));
      setState({ kind: 'open', devices: [] });
      setDocs([]);
    } catch {
      toast.error('Couldn’t set it up. Try again.');
    }
  };

  const pick = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'application/pdf,image/*,.doc,.docx';
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      for (const f of files) {
        if (f.size > MAX_BYTES) {
          toast.error(`${f.name} is over 25 MB`);
          continue;
        }
        setBusy((b) => [...b, { name: f.name, step: 'Locking…' }]);
        try {
          const t = setTimeout(
            () => setBusy((b) => b.map((x) => (x.name === f.name ? { ...x, step: 'Uploading…' } : x))),
            400,
          );
          await addDocument(me.orgId, personId, me.name, f);
          clearTimeout(t);
        } catch {
          toast.error(`Couldn’t add ${f.name}. Try again.`);
        }
        setBusy((b) => b.filter((x) => x.name !== f.name));
      }
      setDocs(await listDocuments(me.orgId, personId).catch(() => docs));
    };
    input.click();
  };

  if (state === 'loading') return <Text style={styles.quiet}> </Text>;
  if (state === 'error') return <Text style={styles.quiet}>Documents didn’t load. Reload the page to try again.</Text>;

  if (code) return <RecoveryCode code={code} onDone={() => setCode(null)} />;

  if (state.kind === 'none') {
    return me.role === 'admin' ? (
      <View style={styles.block}>
        <Text style={styles.text}>
          Keep care plans, GP letters and hospital discharges here. They’re locked in your browser before they leave it,
          so only your team can read them. Not even Hilo can.
        </Text>
        <Btn label="Set up documents" onPress={setUp} />
      </View>
    ) : (
      <Text style={styles.quiet}>A coordinator sets up documents for your organisation.</Text>
    );
  }

  if (state.kind === 'locked') return <Locked me={me} registered={state.registered} onOpen={load} />;

  return (
    <View style={styles.block}>
      {docs?.length || busy.length ? (
        <View>
          {busy.map((b) => (
            <Animated.View key={`busy-${b.name}`} entering={FadeIn.duration(200)} style={styles.row}>
              <View style={styles.icon}>
                <Text style={styles.iconText}>···</Text>
              </View>
              <Text style={[styles.title, { color: staffColors.muted }]} numberOfLines={1}>
                {b.name}
              </Text>
              <Text style={styles.meta}>{b.step}</Text>
            </Animated.View>
          ))}
          {docs?.map((d, i) => (
            <Animated.View key={d.id} entering={FadeInDown.delay(i * 50).duration(300)}>
              <DocRow
                doc={d}
                canDelete={me.role === 'admin' || d.createdBy === me.userId}
                onOpen={() => openDocument(me.orgId, d).catch(() => toast.error('Couldn’t open it. Try again.'))}
                onDelete={async () => {
                  try {
                    await deleteDocument(d);
                    setDocs((list) => list?.filter((x) => x.id !== d.id) ?? null);
                  } catch {
                    toast.error('Couldn’t delete it. Try again.');
                  }
                }}
              />
            </Animated.View>
          ))}
        </View>
      ) : null}
      <Pressable
        onPress={pick}
        accessibilityRole="button"
        style={({ hovered }: { hovered?: boolean }) => [styles.add, hovered && styles.addHover]}>
        <Text style={styles.addText}>+ Add a document</Text>
      </Pressable>
      <Text style={styles.lock}>Locked in your browser. Hilo stores them but can’t read them.</Text>
    </View>
  );
}

function DocRow({
  doc,
  canDelete,
  onOpen,
  onDelete,
}: {
  doc: OrgDocument;
  canDelete: boolean;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const [sure, setSure] = useState(false);
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`Open ${doc.title}`}
      style={({ hovered }: { hovered?: boolean }) => [styles.row, hovered && styles.rowHover]}>
      <View style={styles.icon}>
        <Text style={styles.iconText}>{kind(doc.mime)}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.title} numberOfLines={1}>
          {doc.title}
        </Text>
        <Text style={styles.meta}>
          {doc.by} · {date(doc.createdAt)} · {size(doc.size)}
        </Text>
      </View>
      {canDelete ? (
        <Pressable
          onPress={() => (sure ? onDelete() : setSure(true))}
          onHoverOut={() => setSure(false)}
          accessibilityRole="button"
          hitSlop={6}>
          <Text style={[styles.meta, sure && { color: staffColors.error }]}>{sure ? 'Delete?' : 'Delete'}</Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
}

/** Shown once, right after the folder is made */
function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Animated.View entering={FadeIn.duration(300)} style={styles.block}>
      <Text style={styles.strong}>Save this recovery code</Text>
      <Text style={styles.text}>
        If every browser of your team is lost, this code is the only way back into your documents. Hilo can’t recover
        them. Keep it somewhere safe, like your password manager.
      </Text>
      <Text style={styles.code} selectable>
        {code}
      </Text>
      <View style={styles.buttons}>
        <Btn
          grey
          label={copied ? 'Copied' : 'Copy'}
          onPress={() => navigator.clipboard?.writeText(code).then(() => setCopied(true))}
        />
        <Btn label="I’ve saved it" onPress={onDone} />
      </View>
    </Animated.View>
  );
}

/** This browser isn't in yet: ask a coordinator, or use the recovery code */
function Locked({ me, registered, onOpen }: { me: StaffMember; registered: boolean; onOpen: () => void }) {
  const [asked, setAsked] = useState(registered);
  const [typing, setTyping] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);

  const ask = async () => {
    try {
      await askForAccess(me.orgId, me.userId, me.name);
      setAsked(true);
    } catch {
      toast.error('Couldn’t ask. Try again.');
    }
  };
  const recover = async () => {
    if (busy || code.replace(/[^0-9a-z]/gi, '').length < 24) return;
    setBusy(true);
    setWrong(false);
    const ok = await recoverWithCode(me.orgId, me.userId, me.name, code).catch(() => false);
    setBusy(false);
    if (ok) onOpen();
    else setWrong(true);
  };

  return (
    <View style={styles.block}>
      <Text style={styles.text}>
        {asked
          ? 'This browser is waiting for a coordinator to let it in (on Team). Then documents open here.'
          : 'Documents are locked to your team’s browsers, and this one isn’t in yet.'}
      </Text>
      {typing ? (
        <View style={styles.buttons}>
          <TextInput
            value={code}
            onChangeText={setCode}
            onSubmitEditing={recover}
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
            placeholderTextColor={faint}
            autoCapitalize="characters"
            style={styles.input}
            accessibilityLabel="Recovery code"
          />
          <Btn label={busy ? 'Opening…' : 'Open'} onPress={recover} />
        </View>
      ) : (
        <View style={styles.buttons}>
          {asked ? null : <Btn label="Ask for access" onPress={ask} />}
          <Btn grey label="I have the recovery code" onPress={() => setTyping(true)} />
        </View>
      )}
      {wrong ? <Text style={[styles.meta, { color: staffColors.error }]}>That code didn’t open it.</Text> : null}
    </View>
  );
}

function Btn({ label, onPress, grey }: { label: string; onPress: () => void; grey?: boolean }) {
  return (
    <Pressable onPress={onPress} style={[styles.btn, grey && styles.btnGrey]} accessibilityRole="button">
      <Text style={[styles.btnText, grey && { color: staffColors.ink }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  block: { gap: 10, alignItems: 'stretch' },
  quiet: { fontFamily: staffFont, fontSize: 13, color: faint },
  text: { fontFamily: staffFont, fontSize: 13, lineHeight: 19, color: staffColors.soft },
  strong: { fontFamily: staffFont, fontSize: 14, fontWeight: '600', color: staffColors.ink },
  code: {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: 17,
    letterSpacing: 1,
    color: staffColors.ink,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: '#f4f4f2',
    alignSelf: 'flex-start',
  },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  rowHover: { backgroundColor: '#f4f4f2' },
  icon: {
    width: 28,
    height: 34,
    borderRadius: 6,
    backgroundColor: '#f4f4f2',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 5,
  },
  iconText: { fontFamily: staffFont, fontSize: 7.5, fontWeight: '700', letterSpacing: 0.3, color: staffColors.muted },
  title: { fontFamily: staffFont, fontSize: 13, fontWeight: '500', color: staffColors.ink },
  meta: { fontFamily: staffFont, fontSize: 11.5, color: staffColors.muted },
  add: {
    height: 40,
    borderRadius: 10,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#dcdbd7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addHover: { borderColor: staffColors.ink },
  addText: { fontFamily: staffFont, fontSize: 12, color: staffColors.muted },
  lock: { fontFamily: staffFont, fontSize: 11, color: faint },
  input: {
    height: 30,
    minWidth: 300,
    borderRadius: 15,
    backgroundColor: '#f4f4f2',
    paddingHorizontal: 14,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: 12,
    color: staffColors.ink,
    outlineWidth: 0,
  } as TextStyle,
  btn: {
    height: 30,
    paddingHorizontal: 14,
    borderRadius: 15,
    backgroundColor: staffColors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  btnGrey: { backgroundColor: '#f4f4f2' },
  btnText: { fontFamily: staffFont, fontSize: 12, fontWeight: '500', color: '#fff' },
});
