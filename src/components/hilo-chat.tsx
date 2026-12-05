import { useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, useAnimatedKeyboard, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LiveBot, type BotMood } from '@/components/live-bot';
import { PressScale } from '@/components/press-scale';
import { t } from '@/i18n';
import { supabase } from '@/lib/supabase';
import { colors, fontWeight } from '@/theme';

const text = t.hiloChat;
type Msg = { role: 'user' | 'assistant'; content: string };

/**
 * "Talk to Hilo" (plan step 6): a small bubble from the top right of Hoy, not a full screen. Hilo, small, says hi
 * and asks how they're doing; it knows the grandparent's day (`today`). Nothing is kept: closing it ends the chat.
 */
export function HiloChat({ open, onClose, seniorId, me, today }: { open: boolean; onClose: () => void; seniorId: string; me: string; today: string }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const keyboard = useAnimatedKeyboard();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState('');
  const [mood, setMood] = useState<BotMood>('idle');
  const [failed, setFailed] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const pop = useSharedValue(0);

  const top = insets.top + 64;
  const cardW = Math.min(width - 32, 360);
  const maxH = Math.min(480, height - top - 24);
  // Spongy from the top right (where its button is), and shorter when the keyboard is up
  const card = useAnimatedStyle(() => ({
    opacity: Math.min(1, pop.value * 1.5),
    transform: [{ scale: 0.6 + 0.4 * pop.value }],
    height: Math.max(220, Math.min(maxH, height - top - keyboard.height.value - 16)),
  }));

  const onShow = () => {
    pop.value = 0;
    pop.value = withSpring(1, { damping: 13, stiffness: 180 });
    // a fresh hello each time it opens
    setMsgs([{ role: 'assistant', content: text.hello(me) }]);
    setFailed(false);
    setMood('speaking');
    setTimeout(() => setMood('idle'), 1200);
  };
  const close = () => {
    pop.value = withTiming(0, { duration: 140 });
    setTimeout(onClose, 140);
  };

  const send = async () => {
    const said = draft.trim();
    if (!said || mood === 'thinking') return;
    const next: Msg[] = [...msgs, { role: 'user', content: said }];
    setMsgs(next);
    setDraft('');
    setFailed(false);
    setMood('thinking');
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
    const { data, error } = await supabase.functions.invoke('family-talk', { body: { senior_id: seniorId, messages: next, today } });
    if (error || !data?.reply) {
      setMood('idle');
      setFailed(true);
      return;
    }
    setMsgs((m) => [...m, { role: 'assistant', content: data.reply as string }]);
    setMood('speaking');
    setTimeout(() => setMood('idle'), 1500);
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
  };

  return (
    <Modal visible={open} transparent animationType="none" onShow={onShow} onRequestClose={close} statusBarTranslucent>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityRole="button" accessibilityLabel={t.common.close} />
      <Animated.View style={[styles.card, { top, width: cardW, transformOrigin: 'top right' }, card]} accessibilityViewIsModal>
        <View style={styles.head}>
          <LiveBot size={44} mood={mood} look="left" />
          <Text style={styles.name}>Hilo</Text>
          <PressScale onPress={close} accessibilityRole="button" accessibilityLabel={t.common.close} hitSlop={10} style={styles.x}>
            <Text style={styles.xText}>✕</Text>
          </PressScale>
        </View>

        <ScrollView ref={scroll} style={styles.flex} contentContainerStyle={styles.msgs} keyboardShouldPersistTaps="handled" onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
          {msgs.map((m, i) => (
            <Animated.View key={i} entering={FadeIn.duration(220)} style={[styles.bubble, m.role === 'user' ? styles.mine : styles.hilo]}>
              <Text style={[styles.msg, m.role === 'user' && styles.mineText]}>{m.content}</Text>
            </Animated.View>
          ))}
          {mood === 'thinking' ? (
            <View style={[styles.bubble, styles.hilo]}>
              <Text style={styles.msg}>…</Text>
            </View>
          ) : null}
          {failed ? <Text style={styles.failed}>{text.failed}</Text> : null}
        </ScrollView>

        <View style={styles.inputRow}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={text.placeholder}
            placeholderTextColor={colors.muted}
            style={styles.input}
            multiline
            maxLength={1500}
            accessibilityLabel={text.placeholder}
          />
          <PressScale onPress={send} accessibilityRole="button" accessibilityLabel={text.send} style={[styles.send, !draft.trim() && styles.sendOff]}>
            <Text style={styles.sendText}>↑</Text>
          </PressScale>
        </View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    position: 'absolute',
    right: 16,
    borderRadius: 30,
    padding: 14,
    backgroundColor: colors.paper,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 8 },
  name: { flex: 1, fontSize: 20, fontWeight: fontWeight.heavy, letterSpacing: -0.4, color: colors.ink },
  x: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  xText: { fontSize: 15, fontWeight: fontWeight.bold, color: colors.ink },
  msgs: { gap: 8, paddingVertical: 6 },
  bubble: { maxWidth: '86%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20 },
  hilo: { alignSelf: 'flex-start', backgroundColor: colors.surface, borderBottomLeftRadius: 6 },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.ink, borderBottomRightRadius: 6 },
  msg: { fontSize: 16, lineHeight: 22, color: colors.ink },
  mineText: { color: colors.onAccent },
  failed: { fontSize: 14, color: colors.error, paddingHorizontal: 4 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingTop: 8 },
  input: { flex: 1, minHeight: 46, maxHeight: 110, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, borderRadius: 23, fontSize: 16, color: colors.ink, backgroundColor: colors.surface },
  send: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  sendOff: { opacity: 0.3 },
  sendText: { fontSize: 22, fontWeight: fontWeight.heavy, color: colors.onAccent },
});
