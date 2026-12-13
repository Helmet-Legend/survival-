/**
 * Langue de l'interface : français (langue d'écriture du code) ou anglais.
 *
 * Au premier lancement, la langue du téléphone décide (français si le
 * téléphone est en français, anglais sinon) ; ensuite, seul le choix des
 * Réglages compte. Le choix est gardé hors du coffre (module natif
 * `ResiliosScreen`), pour que l'écran de code suive aussi la langue.
 */
import { useSyncExternalStore } from 'react';

export type Lang = 'fr' | 'en';

export const LANGS: readonly Lang[] = ['fr', 'en'];

let current: Lang = 'fr';
const listeners = new Set<() => void>();

export function getLang(): Lang {
  return current;
}

/** Locale BCP 47 des dates et des nombres. */
export function getLocale(): string {
  return current === 'en' ? 'en-GB' : 'fr-FR';
}

export function setLang(lang: Lang): void {
  if (lang === current) {
    return;
  }
  current = lang;
  listeners.forEach(listener => listener());
}

export function subscribeLang(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Langue courante ; le composant se redessine quand elle change. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribeLang, getLang, getLang);
}

/** Langue d'après la locale du téléphone (« fr-FR », « en_US »…). */
export function langFromLocale(locale: string | null | undefined): Lang {
  return locale && /^fr\b|^fr[-_]/i.test(locale) ? 'fr' : 'en';
}

export function isLang(value: unknown): value is Lang {
  return value === 'fr' || value === 'en';
}
