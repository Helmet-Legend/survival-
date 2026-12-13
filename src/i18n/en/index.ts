/**
 * Dictionnaire anglais : texte français exact → traduction. Les {0}, {1}…
 * marquent les parties variables (même numéro des deux côtés).
 */
import common from './common.json';
import plan from './plan.json';
import screens from './screens.json';
import stockForms from './stockForms.json';

export const EN: Readonly<Record<string, string>> = {
  ...common,
  ...plan,
  ...screens,
  ...stockForms,
};
