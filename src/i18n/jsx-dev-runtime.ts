/** Variante de développement de jsx-runtime.ts. */
import * as runtime from 'react/jsx-dev-runtime';

import { translateProps } from './jsx';

type JsxDev = (
  type: unknown,
  props: unknown,
  key: unknown,
  isStatic: boolean,
  source?: unknown,
  self?: unknown,
) => unknown;
const base = runtime as unknown as { jsxDEV: JsxDev; Fragment: unknown };

export const Fragment = base.Fragment;
export function jsxDEV(
  type: unknown,
  props: unknown,
  key: unknown,
  isStatic: boolean,
  source?: unknown,
  self?: unknown,
) {
  return base.jsxDEV(type, translateProps(props), key, isStatic, source, self);
}
