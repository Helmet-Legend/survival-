/**
 * Réglages › Langue : Français | English. Le changement est immédiat et
 * gardé hors du coffre (voir src/device/language.ts).
 */
import { Languages } from 'lucide-react-native';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LANGS, setLang, useLang, type Lang } from '../../i18n';
import { useSession } from '../session';
import { colors, radius, sizes, space } from '../theme';

const LABELS: Record<Lang, { short: string; name: string }> = {
  fr: { short: 'FR', name: 'Français' },
  en: { short: 'EN', name: 'English' },
};

export function LanguageRow() {
  const { language } = useSession();
  const lang = useLang();
  const choose = (next: Lang) => {
    if (next === lang) {
      return;
    }
    setLang(next);
    language.save(next).catch(() => undefined);
  };
  return (
    <View style={styles.row}>
      <Languages color={colors.text} size={20} strokeWidth={2} />
      <Text style={styles.label}>Langue</Text>
      <View accessibilityRole="radiogroup" style={styles.toggle}>
        {LANGS.map(l => {
          const on = l === lang;
          return (
            <Pressable
              key={l}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              // Nom de chaque langue dans sa propre langue : jamais traduit.
              accessibilityLanguage={l}
              accessibilityLabel={LABELS[l].name}
              onPress={() => choose(l)}
              hitSlop={4}
              style={[styles.option, on && styles.optionOn]}
            >
              <Text style={[styles.optionText, on && styles.optionTextOn]}>
                {LABELS[l].short}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    minHeight: sizes.buttonHeight,
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingLeft: 18,
    paddingRight: space.s,
  },
  label: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '700' },
  toggle: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: radius.s + 2,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  option: {
    minWidth: 48,
    minHeight: 38,
    borderRadius: radius.s,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionOn: { backgroundColor: colors.cyan },
  optionText: { color: colors.text, fontSize: 14, fontWeight: '800' },
  optionTextOn: { color: colors.bg },
});
