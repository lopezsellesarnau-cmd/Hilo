import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextStyle } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import type { BotShape } from '@/components/live-bot';
import { toast } from '@/components/toast';

import { addDocument, deleteDocument, listDocuments, MAX_BYTES, openDocument, type OrgDocument } from './documents';
import { PersonBot } from './icons';
import { RainbowEdge, RainbowHalo } from './rainbow';
import type { StaffMember } from './session';
import { staffColors, staffFont } from './theme';
import { askForAccess, createVault, recoverWithCode, vaultState, type OrgVaultState } from './vault';

const faint = '#b9b8b4';
const date = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const size = (n: number) =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

type Busy = { name: string; step: 'Locking' | 'Uploading' };

/**
 * Documents on a person's page: care plans, GP letters, hospital discharges. Locked in this browser before
 * they're uploaded; only the team's approved browsers can open them. Hilo stores them but can't read them.
 */
export function DocumentsSection({ me, personId, shape }: { me: StaffMember; personId: string; shape?: BotShape }) {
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

  const add = async (files: File[]) => {
    for (const f of files) {
      if (f.size > MAX_BYTES) {
        toast.error(`${f.name} is over 25 MB`);
        continue;
      }
      setBusy((b) => [...b, { name: f.name, step: 'Locking' }]);
      const t = setTimeout(
        () => setBusy((b) => b.map((x) => (x.name === f.name ? { ...x, step: 'Uploading' } : x))),
        700,
      );
      try {
        // The rainbow stays at least 1.8 s: locking takes a blink, and the moment should be seen
        await Promise.all([addDocument(me.orgId, personId, me.name, f), new Promise((r) => setTimeout(r, 1800))]);
        setDocs(await listDocuments(me.orgId, personId));
      } catch {
        toast.error(`Couldn’t add ${f.name}. Try again.`);
      }
      clearTimeout(t);
      setBusy((b) => b.filter((x) => x.name !== f.name));
    }
  };

  const pick = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'application/pdf,image/*,.doc,.docx';
    input.onchange = () => add(Array.from(input.files ?? []));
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

  const working = busy[0];
  return (
    <View style={styles.block}>
      {docs?.length ? (
        <View>
          {docs.map((d, i) => (
            <Animated.View key={d.id} entering={FadeInDown.delay(i * 50).duration(300)}>
              <DocRow
                doc={d}
                canDelete={me.role === 'admin' || d.createdBy === me.userId}
                onOpen={() => openDocument(me.orgId, d)}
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
      <Drop onFiles={add}>
        <Pressable
          onPress={working ? undefined : pick}
          accessibilityRole="button"
          accessibilityLabel="Add a document"
          style={({ hovered }: { hovered?: boolean }) => [
            styles.add,
            hovered && !working && styles.addHover,
            working && styles.addBusy,
          ]}>
          {working ? (
            <>
              <RainbowEdge radius={12} />
              <RainbowHalo size={18}>
                <PersonBot shape={shape} size={18} />
              </RainbowHalo>
              <Text style={styles.addText} numberOfLines={1}>
                {working.step === 'Locking' ? 'Locking' : 'Uploading'}{' '}
                <Text style={{ color: staffColors.ink }}>“{working.name}”</Text>…
                {busy.length > 1 ? <Text style={{ color: faint }}>{`  ${busy.length - 1} more`}</Text> : null}
              </Text>
            </>
          ) : (
            <Text style={styles.addText}>+ Add a document, or drop it here</Text>
          )}
        </Pressable>
      </Drop>
      <View style={styles.lockRow}>
        <LockIcon />
        <Text style={styles.lock}>Locked on your team’s browsers. Hilo stores them but can’t read them.</Text>
      </View>
    </View>
  );
}

/** Files dropped on it (web) */
function Drop({ onFiles, children }: { onFiles: (files: File[]) => void; children: React.ReactNode }) {
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onFiles(Array.from(e.dataTransfer.files));
      }}
      style={{
        width: '100%',
        borderRadius: 12,
        transform: over ? 'scale(1.01)' : undefined,
        transition: 'transform .2s',
      }}>
      {children}
    </div>
  );
}

function LockIcon() {
  return (
    <svg width={11} height={11} viewBox="0 0 12 12" fill="none" stroke={faint} strokeWidth={1.3}>
      <rect x="2" y="5.5" width="8" height="5.5" rx="1.5" />
      <path d="M4 5.5V4a2 2 0 0 1 4 0v1.5" />
    </svg>
  );
}

/** A document, as the sketch: a sheet with its corner folded, title, who and when; Open on the right */
function DocRow({
  doc,
  canDelete,
  onOpen,
  onDelete,
}: {
  doc: OrgDocument;
  canDelete: boolean;
  onOpen: () => Promise<void>;
  onDelete: () => void;
}) {
  const [step, setStep] = useState<'idle' | 'unlocking' | 'opened'>('idle');
  const [sure, setSure] = useState(false);
  const open = async () => {
    if (step === 'unlocking') return;
    setStep('unlocking');
    try {
      await Promise.all([onOpen(), new Promise((r) => setTimeout(r, 1200))]);
      setStep('opened');
      setTimeout(() => setStep('idle'), 2400);
    } catch {
      setStep('idle');
      toast.error('Couldn’t open it. Try again.');
    }
  };
  return (
    <Pressable
      onPress={open}
      onHoverOut={() => setSure(false)}
      accessibilityRole="button"
      accessibilityLabel={`Open ${doc.title}`}
      style={({ hovered }: { hovered?: boolean }) => [styles.row, (hovered || step !== 'idle') && styles.rowHover]}>
      {({ hovered }: { hovered?: boolean }) => (
        <>
          {step === 'unlocking' ? <RainbowEdge radius={10} /> : null}
          <View style={styles.sheet}>
            <View style={styles.fold} />
            {doc.mime === 'application/pdf' ? <Text style={styles.sheetText}>PDF</Text> : null}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.title} numberOfLines={1}>
              {doc.title}
            </Text>
            <Text style={styles.meta} numberOfLines={1}>
              Added by {doc.by} · {date(doc.createdAt)} · {size(doc.size)}
            </Text>
          </View>
          {canDelete && hovered && step === 'idle' ? (
            <Pressable onPress={() => (sure ? onDelete() : setSure(true))} accessibilityRole="button" hitSlop={6}>
              <Text style={[styles.meta, { color: sure ? staffColors.error : faint }]}>
                {sure ? 'Delete?' : 'Delete'}
              </Text>
            </Pressable>
          ) : null}
          <Text style={[styles.status, step === 'opened' && { color: staffColors.ink }]}>
            {step === 'unlocking' ? 'Unlocking…' : step === 'opened' ? 'Opened' : 'Open'}
          </Text>
        </>
      )}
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
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  rowHover: { backgroundColor: '#f4f4f2' },
  sheet: {
    width: 26,
    height: 32,
    borderRadius: 5,
    backgroundColor: '#ecebe8',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 4,
  },
  fold: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 8,
    height: 8,
    backgroundColor: '#d9d8d4',
    borderBottomLeftRadius: 3,
  },
  sheetText: { fontFamily: staffFont, fontSize: 7, fontWeight: '700', letterSpacing: 0.3, color: staffColors.muted },
  title: { fontFamily: staffFont, fontSize: 13, fontWeight: '500', color: staffColors.ink },
  meta: { fontFamily: staffFont, fontSize: 11.5, color: staffColors.muted },
  status: { fontFamily: staffFont, fontSize: 11.5, color: staffColors.muted, minWidth: 70, textAlign: 'right' },
  add: {
    position: 'relative',
    width: '100%',
    height: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#dcdbd7',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 14,
  },
  addHover: { borderColor: staffColors.ink },
  addBusy: { borderColor: 'transparent', backgroundColor: '#fff' },
  addText: { fontFamily: staffFont, fontSize: 12, color: staffColors.muted, flexShrink: 1 },
  lockRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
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
