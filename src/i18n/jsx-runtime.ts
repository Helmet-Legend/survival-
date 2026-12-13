/**
 * Moteur JSX de l'application (babel, esbuild : importSource
 * « fenrir-i18n ») : celui de React, avec la traduction des textes.
 */
import * as runtime from 'react/jsx-runtime';

import { translateProps } from './jsx';

type Jsx = (type: unknown, props: unknown, key?: unknown) => unknown;
const base = runtime as unknown as { jsx: Jsx; jsxs: Jsx; Fragment: unknown };

export const Fragment = base.Fragment;
export function jsx(type: unknown, props: unknown, key?: unknown) {
  return base.jsx(type, translateProps(props), key);
}
export function jsxs(type: unknown, props: unknown, key?: unknown) {
  return base.jsxs(type, translateProps(props), key);
}
