/**
 * Inventaire des textes français de l'interface (src/, hors src/content
 * et src/i18n), pour le dictionnaire anglais (src/i18n/en/).
 *
 * Sortie : JSON { "texte": ["fichier", ...] } ; les parties variables
 * (`${x}`, {x} dans le JSX) deviennent {0}, {1}…
 *
 *   node scripts/i18n-extract.js > /tmp/strings.json
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOT = path.join(__dirname, '..', 'src');
const SKIP_DIRS = ['content', 'i18n'];

/** Texte affichable : au moins deux lettres d'un mot, pas un identifiant. */
function looksFrench(s) {
  const t = s.trim();
  if (t.length < 2) return false;
  if (!/[A-Za-zÀ-ÿŒœ]{2,}/.test(t.replace(/\{\d+\}/g, ''))) return false;
  // identifiants, chemins, SQL, URL, formats
  if (/^[a-z][A-Za-z0-9_.-]*$/.test(t)) return false;
  if (/^[A-Z0-9_]+$/.test(t)) return false;
  if (
    /^(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|WITH|PRAGMA|BEGIN|COMMIT)\b/i.test(
      t,
    )
  )
    return false;
  if (/^(https?:|file:|data:|\.{0,2}\/)/.test(t)) return false;
  if (/^[#@]/.test(t)) return false;
  if (/^[a-z-]+\/[a-z0-9.+-]+$/i.test(t)) return false; // types MIME
  return true;
}

function cleanJsxText(raw) {
  const lines = raw.split(/\r\n|\n|\r/);
  let out = '';
  lines.forEach((line, i) => {
    let l = line.replace(/\t/g, ' ');
    if (i !== 0) l = l.replace(/^[ ]+/, '');
    if (i !== lines.length - 1) l = l.replace(/[ ]+$/, '');
    if (l) {
      if (out && i !== 0) out += ' ';
      out += l;
    }
  });
  return out;
}

const found = new Map();
function add(s, file) {
  const t = s.trim();
  if (!looksFrench(t)) return;
  if (!found.has(t)) found.set(t, new Set());
  found.get(t).add(file);
}

function templateText(node) {
  let s = node.head.text;
  node.templateSpans.forEach((span, i) => {
    s += `{${i}}` + span.literal.text;
  });
  return s;
}

function visit(node, file, sf) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    const parent = node.parent;
    // clés d'objet, comparaisons et types littéraux : pas des textes affichés
    if (parent && ts.isPropertyAssignment(parent) && parent.name === node)
      return;
    if (parent && ts.isLiteralTypeNode(parent)) return;
    if (parent && ts.isElementAccessExpression(parent)) return;
    if (parent && ts.isJsxAttribute(parent)) {
      const name = parent.name.getText(sf);
      if (
        /^(testID|nativeID|key|keyboardType|autoCapitalize|autoComplete|textContentType|returnKeyType|accessibilityRole|pointerEvents|resizeMode|behavior|mode|variant|tone|icon|style)$/.test(
          name,
        )
      )
        return;
    }
    add(node.text, file);
    return;
  }
  if (ts.isTemplateExpression(node)) {
    add(templateText(node), file);
    node.templateSpans.forEach(span => visit(span.expression, file, sf));
    return;
  }
  if (ts.isJsxElement(node)) {
    // Enfants : texte et expressions forment une seule chaîne à l'exécution
    // quand il n'y a pas d'élément imbriqué.
    const kids = node.children.filter(
      c => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces),
    );
    const simple = kids.every(
      c =>
        ts.isJsxText(c) ||
        (ts.isJsxExpression(c) &&
          c.expression &&
          !ts.isJsxElement(c.expression) &&
          !ts.isJsxSelfClosingElement(c.expression) &&
          !ts.isJsxFragment(c.expression)),
    );
    // Appel, condition : souvent un texte, joint à l'exécution ; sinon les
    // morceaux de texte sont traduits un par un.
    const dynamic = kids.some(
      c =>
        ts.isJsxExpression(c) &&
        c.expression &&
        (ts.isConditionalExpression(c.expression) ||
          ts.isBinaryExpression(c.expression) ||
          ts.isCallExpression(c.expression)),
    );
    const hasText = kids.some(c => ts.isJsxText(c));
    if (simple && hasText && kids.length > 1) {
      let s = '';
      let n = 0;
      node.children.forEach(c => {
        if (ts.isJsxText(c)) s += cleanJsxText(c.text);
        else if (ts.isJsxExpression(c) && c.expression) {
          if (ts.isStringLiteral(c.expression)) s += c.expression.text;
          else s += `{${n++}}`;
        }
      });
      add(s, file);
      if (dynamic) {
        node.children.forEach(c => {
          if (ts.isJsxText(c)) add(cleanJsxText(c.text), file);
        });
      }
    } else {
      node.children.forEach(c => {
        if (ts.isJsxText(c)) add(cleanJsxText(c.text), file);
      });
    }
    ts.forEachChild(node, c => {
      if (!ts.isJsxText(c)) visit(c, file, sf);
    });
    return;
  }
  ts.forEachChild(node, c => visit(c, file, sf));
}

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (dir === ROOT && SKIP_DIRS.includes(entry.name)) continue;
      walk(p);
    } else if (/\.tsx?$/.test(entry.name) && !/\.d\.ts$/.test(entry.name)) {
      const code = fs.readFileSync(p, 'utf8');
      const sf = ts.createSourceFile(
        p,
        code,
        ts.ScriptTarget.Latest,
        true,
        p.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      );
      visit(sf, path.relative(ROOT, p), sf);
    }
  }
}

function extract() {
  walk(ROOT);
  const out = {};
  [...found.keys()].sort().forEach(k => {
    out[k] = [...found.get(k)].sort();
  });
  return out;
}

module.exports = { extract };

if (require.main === module) {
  process.stdout.write(JSON.stringify(extract(), null, 1));
}
