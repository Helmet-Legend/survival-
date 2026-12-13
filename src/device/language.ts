/**
 * Langue de l'interface gardée hors du coffre (module natif
 * `ResiliosScreen`), lue avant l'écran de code. Sans module natif (tests,
 * aperçu web) : langue du navigateur ou de l'environnement, rien de gardé.
 */
import { NativeModules, Platform } from 'react-native';

import { isLang, langFromLocale, type Lang } from '../i18n';

export interface LanguageStore {
  /** Langue choisie, ou celle du téléphone au premier lancement. */
  load(): Promise<Lang>;
  save(lang: Lang): Promise<void>;
}

interface NativeLanguage {
  getLanguage(): Promise<{ saved: string | null; system: string | null }>;
  setLanguage(lang: string): Promise<string>;
}

function systemLocale(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return undefined;
  }
}

export function nativeLanguageStore(): LanguageStore {
  const native =
    Platform.OS === 'android' || Platform.OS === 'ios'
      ? (NativeModules.ResiliosScreen as Partial<NativeLanguage> | undefined)
      : undefined;
  const { getLanguage, setLanguage } = native ?? {};
  if (getLanguage === undefined || setLanguage === undefined) {
    let chosen: Lang | null = null;
    return {
      load: async () => chosen ?? langFromLocale(systemLocale()),
      save: async lang => {
        chosen = lang;
      },
    };
  }
  return {
    load: async () => {
      try {
        const { saved, system } = await getLanguage();
        if (isLang(saved)) {
          return saved;
        }
        // Premier lancement : la langue du téléphone, gardée ensuite.
        const lang = langFromLocale(system ?? systemLocale());
        await setLanguage(lang);
        return lang;
      } catch {
        return langFromLocale(systemLocale());
      }
    },
    save: async lang => {
      await setLanguage(lang);
    },
  };
}
