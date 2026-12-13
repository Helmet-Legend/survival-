/**
 * Traduction à l'affichage : le texte français du code sert de clé au
 * dictionnaire anglais (src/i18n/en/). Un texte absent du dictionnaire
 * reste en français ; les noms saisis par l'utilisateur ne sont pas
 * touchés.
 *
 * Les textes à parties variables sont des modèles (« Reste {0} L ») : la
 * partie variable est reprise telle quelle, ou traduite si elle est
 * elle-même dans le dictionnaire.
 */
import { EN } from './en';
import { getLang } from './language';

const PLACEHOLDER = /\{(\d+)\}/g;
/** Partie variable sans mot à traduire : nombre, unité, « s » du pluriel. */
const LITERAL = /^(?:[\s\d.,\u202f%°+−\-–/×:()]*|\s*[\p{L}]{1,3}\s*)$/u;
/**
 * Pluriel anglais irrégulier : {s1:box|boxes} donne « box » si la partie
 * {1} (le « s » français) est vide, « boxes » sinon.
 */
const PLURAL = /\{s(\d+):([^|}]*)\|([^}]*)\}/g;

interface Pattern {
  regex: RegExp;
  /** Même modèle, parties variables les plus longues possible. */
  greedy: RegExp;
  /**
   * Modèle qui commence par {n} avec peu de mots autour : la première
   * partie doit être un nombre ou un texte connu (pas un nom saisi).
   */
  strictHead: boolean;
  /** Numéro de {n} pour chaque groupe capturé, dans l'ordre. */
  slots: number[];
  target: string;
}

let exact: Map<string, string> | null = null;
let patterns: Map<string, Pattern[]> | null = null;
const cache = new Map<string, string>();
const CACHE_MAX = 5000;

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Premier mot du modèle : index pour ne tester que quelques modèles. */
function headOf(s: string): string {
  const m = /^[^\s{]*/.exec(s);
  return m ? m[0] : '';
}

function build(): void {
  exact = new Map();
  patterns = new Map();
  for (const [fr, en] of Object.entries(EN)) {
    if (!/\{\d+\}/.test(fr)) {
      exact.set(fr, en);
      continue;
    }
    const slots: number[] = [];
    let source = '^';
    let last = 0;
    fr.replace(PLACEHOLDER, (match, n: string, offset: number) => {
      source += escape(fr.slice(last, offset)) + '([\\s\\S]*?)';
      slots.push(Number(n));
      last = offset + match.length;
      return match;
    });
    source += escape(fr.slice(last)) + '$';
    const head = headOf(fr);
    const list = patterns.get(head) ?? [];
    const letters = fr.replace(PLACEHOLDER, '').replace(/[^\p{L}]/gu, '');
    list.push({
      regex: new RegExp(source, 'u'),
      greedy: new RegExp(source.replace(/\*\?\)/g, '*)'), 'u'),
      slots,
      target: en,
      strictHead: fr.startsWith('{') && letters.length < 12,
    });
    patterns.set(head, list);
  }
  // Modèles les plus longs d'abord : le plus précis gagne.
  for (const list of patterns.values()) {
    list.sort((a, b) => b.regex.source.length - a.regex.source.length);
  }
}

/**
 * Traduction trouvée, avec le nombre de parties restées en français :
 * entre deux découpages possibles, celui qui en laisse le moins gagne.
 */
interface Found {
  text: string;
  miss: number;
}

function better(a: Found | undefined, b: Found | undefined) {
  if (a === undefined) {
    return b;
  }
  return b !== undefined && b.miss < a.miss ? b : a;
}

/** Texte entier : dictionnaire, modèle, ou morceau par morceau. */
function resolve(core: string, depth: number): Found | undefined {
  if (exact === null) {
    build();
  }
  // Puce en tête (« · Énergie : … ») : le texte qui suit.
  const bullet = /^([·•–-] )(.+)$/su.exec(core);
  if (bullet !== null && !exact!.has(core)) {
    const rest = resolve(bullet[2], depth);
    return rest === undefined
      ? undefined
      : { text: bullet[1] + rest.text, miss: rest.miss };
  }
  const whole = lookup(core, depth);
  if (whole !== undefined && whole.miss === 0) {
    return whole;
  }
  return better(whole, depth < 4 ? bySegments(core, depth + 1) : undefined);
}

/** Partie variable : traduite si elle est connue, espaces gardés. */
function nested(value: string, depth: number): Found | undefined {
  const core = value.trim();
  if (core === '') {
    return undefined;
  }
  const found = resolve(core, depth);
  return found === undefined
    ? undefined
    : { text: value.replace(core, () => found.text), miss: found.miss };
}

/** Noms comptés par le code (« 3 lampes ») : singulier, pluriel anglais. */
const NOUNS: Record<string, [string, string]> = {
  jour: ['day', 'days'],
  personne: ['person', 'people'],
  page: ['page', 'pages'],
  lampe: ['torch', 'torches'],
  sac: ['bag', 'bags'],
  document: ['document', 'documents'],
  contact: ['contact', 'contacts'],
  article: ['item', 'items'],
  boîte: ['box', 'boxes'],
  lot: ['lot', 'lots'],
  fiche: ['guide', 'guides'],
  adulte: ['adult', 'adults'],
  enfant: ['child', 'children'],
  bébé: ['baby', 'babies'],
  mois: ['month', 'months'],
  an: ['year', 'years'],
};
const COUNTED = /^(\d[\d\s.,\u202f]*) (\p{L}+?)(s?)$/u;

function counted(core: string): string | undefined {
  const m = COUNTED.exec(core);
  const noun = m === null ? undefined : NOUNS[m[2]] ?? NOUNS[m[2] + m[3]];
  if (m === null || noun === undefined) {
    return undefined;
  }
  const one = /^1(\D|$)/.test(m[1].trim());
  return `${m[1]} ${one ? noun[0] : noun[1]}`;
}

function lookup(core: string, depth: number): Found | undefined {
  if (exact === null || patterns === null) {
    build();
  }
  const hit = exact!.get(core) ?? counted(core);
  if (hit !== undefined) {
    return { text: hit, miss: 0 };
  }
  // Le premier mot d'un modèle peut s'arrêter sur un {n} (« +{0} pts ») :
  // tous les débuts du premier mot du texte sont essayés.
  const first = headOf(core);
  const heads = new Set<string>();
  for (let i = first.length; i >= 0; i--) {
    heads.add(first.slice(0, i));
  }
  // Le premier modèle dont toutes les parties variables sont connues
  // (nombre, texte du dictionnaire) gagne ; sinon, celui qui en laisse le
  // moins en français.
  let best: Found | undefined;
  for (const head of heads) {
    for (const p of patterns!.get(head) ?? []) {
      const lazy = p.regex.exec(core);
      if (lazy === null) {
        continue;
      }
      const greedy = p.greedy.exec(core);
      const splits =
        greedy === null || greedy.join('\u0000') === lazy.join('\u0000')
          ? [lazy]
          : [lazy, greedy];
      for (const m of splits) {
        const values: string[] = [];
        let miss = 0;
        let unknownHead = false;
        p.slots.forEach((slot, i) => {
          const value = m[i + 1];
          const t = depth < 4 ? nested(value, depth + 1) : undefined;
          if (t === undefined && !LITERAL.test(value)) {
            miss++;
            unknownHead = unknownHead || i === 0;
          }
          miss += t?.miss ?? 0;
          values[slot] = t?.text ?? value;
        });
        if (p.strictHead && unknownHead) {
          continue;
        }
        if (best === undefined || miss < best.miss) {
          best = {
            text: p.target
              .replace(PLURAL, (_, n: string, one: string, many: string) =>
                values[Number(n)] ? many : one,
              )
              .replace(PLACEHOLDER, (_, n: string) => values[Number(n)] ?? ''),
            miss,
          };
          if (miss === 0) {
            return best;
          }
        }
      }
    }
  }
  return best;
}

/**
 * Libellé composé sans modèle (« Nourriture : 3 articles, 1 à vérifier ») :
 * phrase par phrase, puis morceau par morceau entre « : », « , » et « · ».
 */
function bySegments(core: string, depth: number): Found | undefined {
  const sentences = core.split(/(?<=\.) (?=\S)/);
  if (sentences.length > 1) {
    return join(sentences, ' ', sentence => {
      const whole = lookup(sentence, depth);
      if (whole !== undefined && whole.miss === 0) {
        return whole;
      }
      const bare = sentence.endsWith('.')
        ? lookup(sentence.slice(0, -1), depth)
        : undefined;
      const dotted =
        bare === undefined
          ? undefined
          : {
              text: bare.text.endsWith('.') ? bare.text : `${bare.text}.`,
              miss: bare.miss,
            };
      return better(better(whole, dotted), pieces(sentence, depth));
    });
  }
  return pieces(core, depth);
}

/** Séparateurs, du plus fort au plus faible. */
const SEPARATORS = [' · ', ' : ', ', '];

function pieces(core: string, depth: number, level = 0): Found | undefined {
  for (let k = level; k < SEPARATORS.length; k++) {
    const sep = SEPARATORS[k];
    if (!core.includes(sep)) {
      continue;
    }
    const parts = core.split(sep);
    return join(parts, sep === ' : ' ? ': ' : sep, part => {
      const whole = lookup(part, depth);
      if (whole !== undefined && whole.miss === 0) {
        return whole;
      }
      return better(whole, pieces(part, depth, k + 1));
    });
  }
  return undefined;
}

/** Morceaux traduits un par un ; rien si aucun n'est connu. */
function join(
  parts: string[],
  sep: string,
  one: (part: string) => Found | undefined,
): Found | undefined {
  let known = false;
  let miss = 0;
  const out = parts.map(part => {
    const t = part.trim() === '' || LITERAL.test(part) ? undefined : one(part);
    if (t === undefined) {
      miss += part.trim() === '' || LITERAL.test(part) ? 0 : 1;
      return part;
    }
    known = true;
    miss += t.miss;
    return t.text;
  });
  return known ? { text: out.join(sep), miss } : undefined;
}

/** « 0 item » en français devient « 0 items » en anglais. */
function zeroPlural(text: string): string {
  return text.replace(
    /(^|[^\d.,])0 (\p{L}+)\b(?!\s*\()/gu,
    (all, before: string, word: string) => {
      const plural = ZERO[word];
      return plural === undefined ? all : `${before}0 ${plural}`;
    },
  );
}

const ZERO: Record<string, string> = {
  item: 'items',
  bag: 'bags',
  box: 'boxes',
  document: 'documents',
  lot: 'lots',
  day: 'days',
  guide: 'guides',
  book: 'books',
  page: 'pages',
  photo: 'photos',
  weapon: 'weapons',
  torch: 'torches',
  change: 'changes',
  reminder: 'reminders',
  purchase: 'purchases',
  person: 'people',
  litre: 'litres',
  point: 'points',
  round: 'rounds',
};

/** Texte traduit dans la langue courante (inchangé en français). */
export function tr(text: string): string {
  if (getLang() === 'fr' || text.length < 2) {
    return text;
  }
  const cached = cache.get(text);
  if (cached !== undefined) {
    return cached;
  }
  const start = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  const core = text.slice(start, end);
  const found = core === '' ? undefined : resolve(core, 0);
  const result =
    found === undefined
      ? text
      : text.slice(0, start) + zeroPlural(found.text) + text.slice(end);
  if (cache.size > CACHE_MAX) {
    cache.clear();
  }
  cache.set(text, result);
  return result;
}

/** Pour les tests : dictionnaire rechargé. */
export function resetTranslations(): void {
  exact = null;
  patterns = null;
  cache.clear();
}
