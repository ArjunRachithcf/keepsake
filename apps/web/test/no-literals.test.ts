// The extraction sweep (slices 2.1–2.4, ADR 0015, docs/i18n.md): a screen swept holds no sentence a person reads; each
// is a catalogue key, so it is in the page's language. A walk of the TypeScript compiler's tree over the files swept so
// far fails on such a literal: text between tags; a string or template in a place that is shown (a tag's child, an
// attribute such as aria-label, title, label or placeholder, a sheet's or a toast's title, body, confirm or dismiss);
// and anywhere else a string that reads as words (a capitalised word, two words, or typographic punctuation). Class
// names, styles, ids, keys, imports, comparisons with a code, types and the catalogue's own keys kept for later (a page's
// list of { label: 'tab.wishes' }) are never text; a key put straight on the page is, since the reader would see it, and
// so is one in a shown property of an object handed straight to a call (toast({ text: 'tab.wishes' })). The few
// exceptions are listed below, each with its reason. Each part of the sweep adds its files to SWEPT.
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { en } from '@keepsake/i18n';

const SRC = new URL('../src/', import.meta.url);

/** The files swept, by the slice that swept them. */
const SWEPT: Record<string, string[]> = {
  // the guest journey, with what it shows of the shared pieces (the sheet's buttons are ui.tsx's, the rest of ui.tsx is 2.3's)
  '2.1': ['pages/Guest.tsx', 'when.tsx', 'gift.tsx', 'questions.tsx', 'calendar.tsx', 'picture.tsx', 'hold.tsx', 'logo.tsx', 'icons.tsx'],
  // the pages before an account (the welcome, signing in, the one-time links, the text size at their foot), the birthday
  // asked before anything else with its boxes, the browser's passkey failures, and the error screen (App.tsx)
  '2.2': ['pages/SignIn.tsx', 'text-size.tsx', 'passkeys.ts', 'birthday.tsx', 'App.tsx'],
  // daily use: the plus, My wishes, a wish and its form, notices and thank-yous, the blocks and the countdown, Family, a
  // person's page, the year and a celebration's page, two birthdays on one day, unwrapping, the account sheet, and the
  // rest of ui.tsx
  '2.3': ['adding.tsx', 'pages/MyWishes.tsx', 'wish.tsx', 'wish-form.tsx', 'notify.tsx', 'blocks.tsx', 'countdown.tsx', 'pages/Family.tsx', 'pages/Person.tsx', 'pages/Celebrations.tsx', 'same-day.tsx', 'unwrap.tsx', 'account.tsx', 'ui.tsx'],
  // hosting and admin: a celebration's draw and its day, guest links, a celebration's form, adding a child and a kid's
  // own sign-in, the sheet's import, Family settings, and the motion and glass levels' names (motion.ts)
  '2.4': ['draw.tsx', 'days.tsx', 'links.tsx', 'celebration-form.tsx', 'child.tsx', 'import.tsx', 'pages/HouseholdPage.tsx', 'motion.ts'],
  // circles on screen and where parcels go
  '4.2': ['circles.tsx'],
  // a kid's "I'm making or buying something"
  '4.6c': ['making.tsx'],
  // "I'm bringing something else"
  '5.5': ['off-list.tsx'],
};

/** Literals that are not copy: the file, the literal, and why. */
const ALLOWED: { file: string; text: string; why: string }[] = [
  { file: 'pages/Guest.tsx', text: 'Keepsake', why: 'the name, never translated (docs/i18n.md); the page title of a screen with nothing else to call it' },
  { file: 'logo.tsx', text: 'Keepsake', why: 'the name, never translated: the logo\'s accessible name' },
  { file: 'pages/SignIn.tsx', text: 'Keepsake', why: 'the name, never translated (docs/i18n.md): the page title of the welcome and the sign-in' },
  { file: 'App.tsx', text: 'Keepsake', why: 'the name, never translated: the tab bar\'s accessible name' },
  { file: 'pages/SignIn.tsx', text: 'keepsake recover', why: 'a command whoever runs Keepsake types as it is, shown in <code> inside the sentence' },
  { file: 'ui.tsx', text: 'Keepsake', why: 'the name, never translated: the browser tab\'s title on Keepsake\'s own pages, which have no other' },
  { file: 'wish-form.tsx', text: 'https://', why: 'the start of a shop\'s address, the placeholder of the box it is typed in: the same in every language' },
  // the household's sheet, as its file has it: what the import reads is named as the file names it, in every language
  { file: 'import.tsx', text: 'Gift List', why: 'the sheet\'s tab, named as the file names it: the admin looks for these words in their spreadsheet' },
  { file: 'import.tsx', text: 'Person, Item, Link, Priority, Status, Bought by, Price, Occasion, Notes', why: 'the columns the import reads, named as the file must name them' },
  { file: 'import.tsx', text: 'Bought by', why: 'a column of the sheet, named as the file names it' },
  { file: 'import.tsx', text: 'Reserved', why: 'a status in the sheet\'s Status column, as the file writes it' },
  { file: 'import.tsx', text: 'Bought', why: 'a status in the sheet\'s Status column, as the file writes it' },
];

/** Attributes whose value is never shown: classes, styles, ids, links, the kind of an input. */
const HIDDEN_ATTRS = new Set(['className', 'style', 'key', 'id', 'htmlFor', 'type', 'role', 'rel', 'target', 'href', 'src', 'inputMode', 'autoComplete',
  'accept', 'aria-hidden', 'aria-describedby', 'aria-labelledby', 'aria-controls', 'aria-live', 'aria-current', 'viewBox', 'd', 'fill', 'stroke', 'name', 'icon', 'tone',
  'kind', 'to', 'url', 'file', 'describedBy', 'data-row', 'data-arrive']);
/** Attributes and object properties whose value a person reads or hears. */
const SHOWN = new Set(['aria-label', 'title', 'label', 'hint', 'placeholder', 'alt', 'sub', 'dropLabel', 'body', 'confirm', 'dismiss', 'text', 'eyebrow', 'footer']);

/** Reads as words: a capitalised word that is not inside an identifier, two words, or typographic punctuation (never markup, such as an icon's paths). */
const wordy = (s: string) => !/^\s*</.test(s) && /\p{L}{2,}/u.test(s) && (/(^|[^\p{L}\p{N}_-])\p{Lu}\p{Ll}/u.test(s) || /\p{L}[ \u00a0]+\p{L}/u.test(s) || /[’“”«»…]/u.test(s));

interface Found { line: number; text: string }

/** The literals in a source file that a person would read untranslated. */
function literals(source: string, name = 'x.tsx'): Found[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: Found[] = [];
  const add = (n: ts.Node, text: string) => out.push({ line: file.getLineAndCharacterOfPosition(n.getStart(file)).line + 1, text: text.trim() });
  /**
   * Where a value at `n` ends up shown, walking up through ternaries, `&&`, `??` and parentheses: on the page itself
   * (`jsx`: a tag's child or a shown attribute), in a shown property of an object (`prop`), or nowhere shown (null).
   */
  const place = (n: ts.Node): 'jsx' | 'prop' | null => {
    let at: ts.Node = n;
    for (;;) {
      const p = at.parent;
      if (!p) return null;
      if (ts.isParenthesizedExpression(p) || (ts.isConditionalExpression(p) && p.condition !== at)
        || (ts.isBinaryExpression(p) && p.right === at && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(p.operatorToken.kind))) { at = p; continue; }
      if (ts.isJsxExpression(p)) {
        const q = p.parent;
        if (ts.isJsxElement(q) || ts.isJsxFragment(q)) return 'jsx';
        if (ts.isJsxAttribute(q)) return SHOWN.has(q.name.getText(file)) ? 'jsx' : null;
        return null;
      }
      if (ts.isJsxAttribute(p)) return SHOWN.has(p.name.getText(file)) ? 'jsx' : null;
      if (ts.isPropertyAssignment(p) && p.initializer === at) return SHOWN.has(p.name.getText(file).replace(/['"]/g, '')) ? 'prop' : null;
      return null;
    }
  };
  const shown = (n: ts.Node) => place(n) !== null;
  /**
   * A catalogue key kept for later (a page's list of { label: 'tab.wishes' }, written with t() where it is drawn), never
   * one put straight on the page, where the reader would see the key itself: in a tag, or in a shown property of an
   * object handed straight to a call (toast({ text: 'tab.wishes' }), ask({ title: … })), which shows it as it is.
   */
  const keptKey = (n: ts.StringLiteral | ts.NoSubstitutionTemplateLiteral) => {
    if (!Object.hasOwn(en.messages, n.text)) return false;
    const where = place(n);
    if (where === 'jsx') return false;
    if (where === 'prop') {
      let o: ts.Node = n;
      while (!ts.isObjectLiteralExpression(o)) o = o.parent;
      let at: ts.Node = o;
      while (ts.isParenthesizedExpression(at.parent)) at = at.parent;
      const p = at.parent;
      if ((ts.isCallExpression(p) || ts.isNewExpression(p)) && p.arguments?.includes(at as ts.Expression)) return false;
    }
    return true;
  };
  /** Never text: types, imports, a class name or style, a comparison with a code, a key in an object or an index. */
  const skip = (n: ts.Node): boolean => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isTypeNode(n) || ts.isTypeAliasDeclaration(n) || ts.isInterfaceDeclaration(n)) return true;
    if (ts.isJsxAttribute(n) && (HIDDEN_ATTRS.has(n.name.getText(file)) || n.name.getText(file).startsWith('data-'))) return true;
    return false;
  };
  const codeLike = (n: ts.Node): boolean => {
    const p = n.parent;
    if (!p) return false;
    if (ts.isBinaryExpression(p) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(p.operatorToken.kind)) return true;
    // a property a browser may have ('PushManager' in window)
    if (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.InKeyword && p.left === n) return true;
    if (ts.isPropertyAssignment(p) && p.name === n) return true;
    if (ts.isElementAccessExpression(p) && p.argumentExpression === n) return true;
    if (ts.isCaseClause(p) && p.expression === n) return true;
    // a catalogue key, or another call's first argument that names a thing (an api path, a storage key, a selector)
    if (ts.isCallExpression(p) && p.arguments[0] === n && /^(t|rich|api|refused|querySelector|querySelectorAll|getElementById|closest|getItem|setItem|removeItem|addEventListener|removeEventListener|matchMedia)$/.test(p.expression.getText(file).split('.').pop()!)) return true;
    return false;
  };
  const visit = (n: ts.Node) => {
    if (skip(n)) return;
    if (ts.isJsxText(n)) {
      if (/\p{L}/u.test(n.text)) add(n, n.text);
      return;
    }
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      if (!codeLike(n) && !keptKey(n) && (wordy(n.text) || (shown(n) && /\p{L}/u.test(n.text)))) add(n, n.text);
      return;
    }
    if (ts.isTemplateExpression(n)) {
      const text = [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join('{}');
      // a word beside a value ("{n} wanted") is a sentence put together, wherever it goes
      if (wordy(text) || /\{\}[ \u00a0]+\p{L}|\p{L}[ \u00a0]+\{\}/u.test(text) || (shown(n) && /\p{L}/u.test(text))) add(n, text);
    }
    ts.forEachChild(n, visit);
  };
  visit(file);
  return out;
}

describe('no sentence is written in a swept screen (slices 2.1–2.4)', () => {
  it('the walk finds what a person reads, and only that', () => {
    const found = literals(`
      import { thing } from './Some Module';
      type Kind = 'Not text';
      const a = <p className="btn btn-sm" aria-label="Close">Hello there</p>;
      const b = <b>{busy ? 'Looking' : t('picture.get')}</b>;
      const c = ask({ title: 'Sure?', body: t('x.y'), confirm: 'yes' });
      const d = \`\${n} wanted\`;
      const e = state === 'Not text' ? <i title={\`Open \${x}\`} /> : null;
      const f = { 'Not text': 1 }[k];
      const g = api('/guest/Wishes', { method: 'PUT' });
      const h = <span className={\`row ks-wish\${mine ? ' is-mine' : ''}\`}>: {name}</span>;
      const i = new Error('This photo could not be opened.');
      const j = 'someone';
      const k = [{ to: '/', label: 'tab.wishes' }, { label: 'tab.wishez' }];
      const l = <p aria-label="tab.wishes">{'tab.family'}{on ? 'tab.wishes' : null}</p>;
      const m = toast({ text: 'tab.year' });
      const n = ask(({ title: ok ? 'tab.family' : t('x.y') }));
      const o = setTabs([{ label: 'tab.year' }]);
      const p = 'PushManager' in window && 'Not text' in x;
    `);
    // a lowercase word kept in a variable is not caught ('someone' above): the walk sees where text goes, not every word
    expect(found.map((x) => x.text)).toEqual(['Close', 'Hello there', 'Looking', 'Sure?', 'yes', '{} wanted', 'Open {}', 'This photo could not be opened.', 'tab.wishez', 'tab.wishes', 'tab.family', 'tab.wishes', 'tab.year', 'tab.family']);
  });

  for (const [slice, files] of Object.entries(SWEPT)) {
    it.each(files)(`${slice}: %s holds no literal a person reads`, (f) => {
      const allowed = new Set(ALLOWED.filter((a) => a.file === f).map((a) => a.text));
      const found = literals(readFileSync(new URL(f, SRC), 'utf8'), f).filter((x) => !allowed.has(x.text));
      expect(found.map((x) => `${f}:${x.line}: ${x.text}`)).toEqual([]);
    });
  }

  it('every exception is still needed, and has a reason', () => {
    for (const a of ALLOWED) {
      expect(a.why.length, a.text).toBeGreaterThan(10);
      expect(literals(readFileSync(new URL(a.file, SRC), 'utf8'), a.file).map((x) => x.text), `${a.file}: ${a.text}`).toContain(a.text);
    }
  });
});
