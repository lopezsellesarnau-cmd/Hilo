import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Animated, {
  FadeIn,
  FadeInDown,
  LinearTransition,
  useReducedMotion,
} from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";

import { CardSwap } from "@/components/card-swap";
import { DocDrop } from "@/components/doc-drop";
import { LiveBot } from "@/components/live-bot";
import { FolderIcon, HEALTH_COLORS } from "@/components/health-icons";
import { PageHero } from "@/components/health-motion";
import { PressScale } from "@/components/press-scale";
import { toast } from "@/components/toast";
import { WideFrame } from "@/components/wide-split";
import { dateLocale, t } from "@/i18n";
import {
  docKind,
  imageUri,
  listDocuments,
  readLater,
  type Doc,
} from "@/lib/documents";
import {
  approveDevice,
  askForAccess,
  createVault,
  recoverWithCode,
  removeDevice,
  vaultState,
  type Device,
  type VaultState,
} from "@/lib/vault";
import { colors, fontWeight } from "@/theme";
import { goBack } from "@/lib/nav";

import { canRead } from "../../modules/hilo-docs";

import { Pressable } from "@/components/pressable";
const text = t.docs;

/**
 * Documentos (v2). Her documents, locked end to end: only the family's phones open them.
 * Closed: create the folder (and save the recovery code, shown once), ask to be let in, or open it with the code.
 * Open: Ask Hilo (searched on this phone), the Card swap, the File drop with her Bot, the list, the phones.
 */
export default function DocumentsScreen() {
  const reduce = useReducedMotion();
  const [state, setState] = useState<VaultState | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string | null>(null); // the new recovery code, on screen once
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const [sure, setSure] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [readingOld, setReadingOld] = useState(false);
  const readingRef = useRef(false);

  // Documents added before this phone could read: read them once, one by one, on the phone
  useEffect(() => {
    if (!canRead || !docs || readingRef.current) return;
    const unread = docs.filter((d) => !d.meta.read);
    if (!unread.length) return;
    readingRef.current = true;
    (async () => {
      setReadingOld(true);
      for (const d of unread) await readLater(d).catch(() => false);
      setReadingOld(false);
      readingRef.current = false;
    })();
  }, [docs]);

  const loadDocs = useCallback(() => {
    listDocuments()
      .then(setDocs)
      .catch(() => setError(t.common.loadFailed));
  }, []);
  const load = useCallback(() => {
    vaultState()
      .then((s) => {
        setState(s);
        if (s.kind === "open") loadDocs();
      })
      .catch(() => setError(t.common.loadFailed));
  }, [loadDocs]);
  useFocusEffect(load);

  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch {
      setError(t.common.saveFailed);
    }
    setBusy(false);
  };

  const create = () => run(async () => setCode(await createVault()));
  const recover = () =>
    run(async () => {
      if (await recoverWithCode(typed)) {
        setTyping(false);
        setTyped("");
        toast(text.opened);
        load();
      } else setError(text.wrongCode);
    });
  const approve = (d: Device) =>
    run(async () => {
      await approveDevice(d);
      toast(text.approved(d.name));
      load();
    });
  const remove = (d: Device) => {
    if (sure !== d.id) return setSure(d.id);
    setSure(null);
    run(async () => {
      await removeDevice(d);
      load();
    });
  };

  const openDoc = (id: string) =>
    router.push({ pathname: "/document/[id]", params: { id } });

  const layout = reduce ? undefined : LinearTransition.springify().damping(18);
  const enter = reduce ? undefined : FadeInDown.springify().damping(16);

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
      <WideFrame>
        <ScrollView
          contentContainerStyle={styles.screen}
          keyboardShouldPersistTaps="handled"
        >
          <Pressable
            onPress={() => goBack("/family/health")}
            accessibilityRole="button"
            hitSlop={12}
            style={styles.back}
          >
            <Text style={styles.backText}>‹ {t.health.title}</Text>
          </Pressable>

          {!state && !error ? (
            <ActivityIndicator style={styles.spinner} color={colors.ink} />
          ) : null}

          {/* The new recovery code: shown once */}
          {code ? (
            <Animated.View entering={enter}>
              <Text style={styles.big} accessibilityRole="header">
                {text.saveCodeTitle}
              </Text>
              <Text style={styles.body}>{text.saveCodeText}</Text>
              <View
                style={styles.codeBox}
                accessible
                accessibilityLabel={code.split("").join(" ")}
              >
                {code.split("-").map((g, i) => (
                  <Text key={i} style={styles.codeGroup}>
                    {g}
                  </Text>
                ))}
              </View>
              <Text style={styles.warn}>{text.loseWarning}</Text>
              <PressScale
                onPress={() => Share.share({ message: text.shareCode(code) })}
                accessibilityRole="button"
                style={styles.primary}
              >
                <Text style={styles.primaryText}>{text.saveCode}</Text>
              </PressScale>
              <Pressable
                onPress={() => {
                  setCode(null);
                  load();
                }}
                accessibilityRole="button"
                style={styles.quiet}
              >
                <Text style={styles.quietText}>{text.savedIt}</Text>
              </Pressable>
            </Animated.View>
          ) : null}

          {/* No folder yet */}
          {!code && state?.kind === "none" ? (
            <Animated.View entering={enter}>
              <PageHero
                icon={<FolderIcon size={104} />}
                title={t.health.docs}
                status={undefined}
                ink={colors.ink}
                muted={colors.muted}
              />
              <Text style={styles.body}>{text.intro}</Text>
              <PressScale
                onPress={create}
                accessibilityRole="button"
                style={[styles.primary, busy && styles.busy]}
              >
                <Text style={styles.primaryText}>
                  {busy ? t.common.saving : text.create}
                </Text>
              </PressScale>
            </Animated.View>
          ) : null}

          {/* There's a folder, but this phone isn't in */}
          {!code && state?.kind === "locked" ? (
            <Animated.View entering={enter} layout={layout}>
              <PageHero
                icon={<FolderIcon size={104} />}
                title={t.health.docs}
                status={t.health.docsLocked}
                ink={colors.ink}
                muted={colors.muted}
              />
              <Text style={styles.body}>
                {state.registered ? text.waiting : text.lockedText}
              </Text>
              {state.registered ? (
                <PressScale
                  onPress={load}
                  accessibilityRole="button"
                  style={styles.primary}
                >
                  <Text style={styles.primaryText}>{text.check}</Text>
                </PressScale>
              ) : (
                <PressScale
                  onPress={() =>
                    run(async () => (await askForAccess(), load()))
                  }
                  accessibilityRole="button"
                  style={[styles.primary, busy && styles.busy]}
                >
                  <Text style={styles.primaryText}>{text.ask}</Text>
                </PressScale>
              )}
              {typing ? (
                <Animated.View
                  entering={reduce ? undefined : FadeIn.duration(200)}
                  style={styles.codeEntry}
                >
                  <TextInput
                    autoFocus
                    value={typed}
                    onChangeText={setTyped}
                    placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                    placeholderTextColor="rgba(0,0,0,0.25)"
                    autoCapitalize="characters"
                    autoCorrect={false}
                    accessibilityLabel={text.codeLabel}
                    style={styles.codeInput}
                  />
                  <PressScale
                    onPress={recover}
                    accessibilityRole="button"
                    style={[styles.primary, busy && styles.busy]}
                  >
                    <Text style={styles.primaryText}>
                      {busy ? text.opening : text.open}
                    </Text>
                  </PressScale>
                </Animated.View>
              ) : (
                <Pressable
                  onPress={() => setTyping(true)}
                  accessibilityRole="button"
                  style={styles.quiet}
                >
                  <Text style={styles.quietText}>{text.useCode}</Text>
                </Pressable>
              )}
            </Animated.View>
          ) : null}

          {/* Open: add (File drop with her Bot), the documents, and the phones that can open them */}
          {!code && state?.kind === "open" ? (
            <Animated.View entering={enter} layout={layout}>
              <PageHero
                icon={<FolderIcon size={104} />}
                title={t.health.docs}
                status={docs ? `${docs.length} ${t.health.saved}` : undefined}
                ink={colors.ink}
                muted={colors.muted}
              />
              {/* Ask Hilo (frame 5): its own screen */}
              {docs?.length ? (
                <PressScale
                  onPress={() => router.push("/ask")}
                  accessibilityRole="button"
                  style={styles.askRow}
                >
                  <Text style={styles.askFake} numberOfLines={1}>
                    {text.askButton}
                  </Text>
                  <View style={styles.askGo}>
                    <LiveBot
                      size={30}
                      color={colors.onAccent}
                      eyeColor={colors.ink}
                    />
                  </View>
                </PressScale>
              ) : null}
              {readingOld ? (
                <Text style={styles.readingOld}>{text.readingOld}</Text>
              ) : null}

              {docs?.length ? (
                <View style={styles.stack}>
                  <CardSwap
                    items={docs.map((d) => ({
                      id: d.id,
                      title: d.meta.title,
                      sub: when(
                        d.meta.date ? `${d.meta.date}T12:00:00` : d.createdAt,
                      ),
                      tag: docKind(d) === "PDF" ? "PDF" : text.photoTag,
                      loadImage:
                        docKind(d) === "PDF" ? undefined : () => imageUri(d),
                    }))}
                    onOpen={openDoc}
                    hint={text.swapHint}
                    nextLabel={text.nextDoc}
                  />
                  {docs.length > 1 ? (
                    <Text style={styles.swipe}>{text.swipe}</Text>
                  ) : null}
                </View>
              ) : null}

              <View style={styles.drop}>
                <DocDrop onAdded={loadDocs} />
              </View>

              <Text style={styles.label}>{text.docsLabel.toUpperCase()}</Text>
              {docs && !docs.length ? (
                <Text style={styles.empty}>{text.empty}</Text>
              ) : null}
              {docs?.length ? (
                <View style={styles.docList}>
                  {docs.map((d, i) => (
                    <Animated.View key={d.id} entering={enter} layout={layout}>
                      <Pressable
                        onPress={() => openDoc(d.id)}
                        accessibilityRole="button"
                        accessibilityLabel={d.meta.title}
                        style={({ pressed }) => [
                          styles.doc,
                          i === 0 && styles.docFirst,
                          pressed && styles.docPressed,
                        ]}
                      >
                        <View
                          style={[
                            styles.docTag,
                            docKind(d) === "PDF" && styles.docTagDark,
                          ]}
                        >
                          <Text
                            style={[
                              styles.docTagText,
                              docKind(d) === "PDF" && styles.docTagTextDark,
                            ]}
                          >
                            {docKind(d) === "PDF" ? "PDF" : text.photoTag}
                          </Text>
                        </View>
                        <View style={styles.deviceText}>
                          <Text style={styles.docName} numberOfLines={1}>
                            {d.meta.title}
                          </Text>
                          <Text style={styles.docSub}>
                            {when(d.createdAt)} · {size(d.size)}
                          </Text>
                        </View>
                        <Text style={styles.chev}>›</Text>
                      </Pressable>
                    </Animated.View>
                  ))}
                </View>
              ) : null}

              <Text style={[styles.label, styles.labelGap]}>
                {text.phones.toUpperCase()}
              </Text>
              <View style={styles.deviceList}>
                {state.devices.map((d, i) => (
                  <Animated.View
                    key={d.id}
                    layout={layout}
                    style={[styles.device, i === 0 && styles.docFirst]}
                  >
                    <View style={styles.deviceText}>
                      <Text style={styles.deviceName}>{d.name}</Text>
                      <Text style={styles.deviceSub}>
                        {d.mine
                          ? text.thisPhone
                          : d.approved
                            ? text.canOpen
                            : text.wantsIn}
                      </Text>
                    </View>
                    {!d.approved ? (
                      <PressScale
                        onPress={() => approve(d)}
                        accessibilityRole="button"
                        accessibilityLabel={text.approve}
                        style={styles.pill}
                      >
                        <Text style={styles.pillText}>{text.approve}</Text>
                      </PressScale>
                    ) : null}
                    {!d.mine ? (
                      <PressScale
                        onPress={() => remove(d)}
                        accessibilityRole="button"
                        accessibilityLabel={`${text.remove}: ${d.name}`}
                        style={[styles.x, sure === d.id && styles.xSure]}
                      >
                        <Text
                          style={[
                            styles.xText,
                            sure === d.id && styles.xTextSure,
                          ]}
                        >
                          {sure === d.id ? text.removeSure : "✕"}
                        </Text>
                      </PressScale>
                    ) : null}
                  </Animated.View>
                ))}
              </View>
            </Animated.View>
          ) : null}

          {error ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>
      </WideFrame>
    </SafeAreaView>
  );
}

const when = (iso: string) =>
  new Date(iso).toLocaleDateString(dateLocale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const size = (b: number) =>
  b < 1024 * 1024
    ? `${Math.max(1, Math.round(b / 1024))} KB`
    : `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  screen: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 56 },
  back: { alignSelf: "flex-start", paddingVertical: 4, paddingHorizontal: 8 },
  backText: {
    fontSize: 17,
    fontWeight: fontWeight.semibold,
    color: colors.muted,
  },
  spinner: { marginTop: 80 },
  bot: { marginTop: 24 },
  big: {
    marginTop: 18,
    paddingHorizontal: 8,
    fontSize: 34,
    lineHeight: 40,
    fontWeight: fontWeight.bold,
    letterSpacing: -0.4,
    color: colors.ink,
  },
  body: {
    marginTop: 4,
    marginBottom: 20,
    paddingHorizontal: 8,
    fontSize: 16,
    lineHeight: 22,
    color: colors.muted,
  },
  codeBox: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    padding: 20,
    borderRadius: 28,
    backgroundColor: colors.ink,
  },
  codeGroup: {
    width: "30%",
    fontSize: 26,
    fontWeight: fontWeight.bold,
    letterSpacing: 2,
    color: colors.onAccent,
    fontVariant: ["tabular-nums"],
    fontFamily: "Menlo",
  },
  warn: {
    marginTop: 16,
    marginBottom: 20,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: fontWeight.semibold,
    color: colors.ink,
  },
  primary: {
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#0d0d0e",
  },
  busy: { opacity: 0.5 },
  primaryText: { fontSize: 17, fontWeight: fontWeight.semibold, color: "#fff" },
  quiet: { height: 52, alignItems: "center", justifyContent: "center" },
  quietText: {
    fontSize: 16,
    fontWeight: fontWeight.semibold,
    color: colors.muted,
  },
  codeEntry: { marginTop: 16, gap: 10 },
  codeInput: {
    height: 58,
    borderRadius: 29,
    paddingHorizontal: 20,
    fontSize: 17,
    fontWeight: fontWeight.bold,
    letterSpacing: 1,
    color: colors.ink,
    backgroundColor: colors.surface,
    fontFamily: "Menlo",
  },
  label: {
    marginTop: 8,
    marginBottom: 8,
    marginHorizontal: 8,
    fontSize: 13,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.4,
    color: colors.muted,
  },
  drop: { marginBottom: 28 },
  askRow: {
    marginTop: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 20,
    paddingRight: 6,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.surface,
  },
  askFake: {
    flex: 1,
    fontSize: 16,
    fontWeight: fontWeight.regular,
    color: "rgba(0,0,0,0.4)",
  },
  askGo: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#0d0d0e",
  },
  readingOld: {
    marginTop: 12,
    fontSize: 14,
    fontWeight: fontWeight.semibold,
    color: colors.muted,
  },
  stack: { marginTop: 24, marginBottom: 32, alignItems: "center" },
  swipe: {
    marginTop: 18,
    fontSize: 14,
    fontWeight: fontWeight.semibold,
    color: colors.muted,
  },
  labelGap: { marginTop: 28 },
  empty: {
    paddingVertical: 14,
    paddingHorizontal: 8,
    fontSize: 16,
    color: colors.muted,
  },
  docList: {
    paddingHorizontal: 16,
    borderRadius: 28,
    backgroundColor: "#0d0d0e",
  },
  doc: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255,255,255,0.14)",
  },
  docFirst: { borderTopWidth: 0 },
  docName: { fontSize: 17, fontWeight: fontWeight.semibold, color: "#fff" },
  docSub: { marginTop: 2, fontSize: 13, color: "rgba(255,255,255,0.55)" },
  docPressed: { opacity: 0.6 },
  docTag: {
    width: 38,
    height: 48,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
  },
  docTagDark: { backgroundColor: HEALTH_COLORS.violet },
  docTagText: {
    fontSize: 10,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.3,
    color: "#0d0d0e",
  },
  docTagTextDark: { color: "#fff" },
  chev: { fontSize: 24, color: "rgba(255,255,255,0.3)" },
  deviceList: {
    paddingHorizontal: 16,
    borderRadius: 24,
    backgroundColor: colors.surface,
  },
  device: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(0,0,0,0.1)",
  },
  deviceText: { flex: 1 },
  deviceName: {
    fontSize: 17,
    fontWeight: fontWeight.semibold,
    color: colors.ink,
  },
  deviceSub: { marginTop: 2, fontSize: 13, color: colors.muted },
  pill: {
    height: 36,
    borderRadius: 18,
    paddingHorizontal: 14,
    justifyContent: "center",
    backgroundColor: "#0d0d0e",
  },
  pillText: { fontSize: 14, fontWeight: fontWeight.semibold, color: "#fff" },
  x: {
    minWidth: 32,
    height: 32,
    borderRadius: 16,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.06)",
  },
  xSure: { backgroundColor: HEALTH_COLORS.red },
  xText: { fontSize: 13, fontWeight: fontWeight.semibold, color: colors.ink },
  xTextSure: { color: "#fff" },
  error: {
    marginTop: 16,
    fontSize: 15,
    lineHeight: 21,
    color: colors.error,
    fontWeight: fontWeight.semibold,
  },
});
