import * as WebBrowser from 'expo-web-browser';
import { StyleSheet, Text, View } from 'react-native';

import { t } from '@/i18n';
import { PRIVACY_URL, TERMS_URL } from '@/lib/legal';
import { colors, family, fontWeight } from '@/theme';

import { Pressable } from '@/components/pressable';
type Props = {
  checked: boolean;
  onChange: (checked: boolean) => void;
};

/** "Acepto los Términos y la Política de privacidad", with links that open in the app. */
export function AgreeBox({ checked, onChange }: Props) {
  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => onChange(!checked)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={`${t.agree.before}${t.agree.terms}${t.agree.middle}${t.agree.privacy}`}
        hitSlop={10}
        style={[styles.box, checked && styles.boxOn]}>
        {checked ? <Text style={styles.tick}>✓</Text> : null}
      </Pressable>
      <Text style={styles.text}>
        {t.agree.before}
        <Text style={styles.link} onPress={() => WebBrowser.openBrowserAsync(TERMS_URL)} accessibilityRole="link">
          {t.agree.terms}
        </Text>
        {t.agree.middle}
        <Text style={styles.link} onPress={() => WebBrowser.openBrowserAsync(PRIVACY_URL)} accessibilityRole="link">
          {t.agree.privacy}
        </Text>
        .
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  box: {
    flexShrink: 0,
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  boxOn: {
    backgroundColor: colors.accent,
  },
  tick: {
    fontSize: 18,
    fontWeight: fontWeight.heavy,
    color: colors.onAccent,
  },
  text: {
    flex: 1,
    fontSize: family.fontSize.note,
    lineHeight: 21,
    color: colors.muted,
  },
  link: {
    color: colors.ink,
    fontWeight: fontWeight.semibold,
    textDecorationLine: 'underline',
  },
});
