/**
 * Passage des éléments JSX par la traduction (voir jsx-runtime.ts) : les
 * textes enfants et les libellés connus sont traduits au moment du rendu.
 */
import { getLang } from './language';
import { tr } from './translate';

/** Propriétés qui portent un texte affiché ou lu par le lecteur d'écran. */
const TEXT_PROPS = [
  'accessibilityLabel',
  'accessibilityHint',
  'aria-label',
  'placeholder',
  'label',
  'title',
  'message',
  'caption',
  'detail',
  'hint',
  'subtitle',
  'backLabel',
] as const;

function translateChildren(children: unknown): unknown {
  if (typeof children === 'string') {
    return tr(children);
  }
  if (!Array.isArray(children)) {
    return children;
  }
  // Texte et valeurs mêlés (« Reste », 300, « L ») : une seule phrase.
  if (
    children.length > 1 &&
    children.every(c => typeof c === 'string' || typeof c === 'number') &&
    children.some(c => typeof c === 'string')
  ) {
    const joined = children.join('');
    const translated = tr(joined);
    return translated === joined ? children : translated;
  }
  let changed = false;
  const next = children.map(c => {
    if (typeof c === 'string') {
      const t = tr(c);
      changed = changed || t !== c;
      return t;
    }
    return c;
  });
  return changed ? next : children;
}

export function translateProps<P>(props: P): P {
  if (getLang() === 'fr' || props === null || typeof props !== 'object') {
    return props;
  }
  const source = props as Record<string, unknown>;
  let out: Record<string, unknown> | null = null;
  const set = (key: string, value: unknown) => {
    if (value !== source[key]) {
      out = out ?? { ...source };
      out[key] = value;
    }
  };
  if ('children' in source) {
    set('children', translateChildren(source.children));
  }
  for (const key of TEXT_PROPS) {
    const value = source[key];
    if (typeof value === 'string') {
      set(key, tr(value));
    }
  }
  return (out ?? props) as P;
}
