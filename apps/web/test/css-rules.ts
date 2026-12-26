// Reading keepsake.css for the motion tests: its rules with the at-rules they sit in, a selector list split at its own
// commas, and the keyframes an animation names.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const css = readFileSync(join(import.meta.dirname, '../src/keepsake.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

export interface Rule { at: string[]; sel: string; body: string }
/** Every rule with the at-rules it sits in, innermost last. */
export function rules(src: string): Rule[] {
  const out: Rule[] = [];
  const walk = (text: string, at: string[]) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i);
      if (open < 0) break;
      const head = text.slice(i, open).replace(/^[\s;]+/, '').trim();
      let depth = 1, j = open + 1;
      while (depth && j < text.length) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
      const inner = text.slice(open + 1, j - 1);
      if (head.startsWith('@media') || head.startsWith('@supports') || head.startsWith('@container')) walk(inner, [...at, head]);
      else out.push({ at, sel: head, body: inner });
      i = j;
    }
  };
  walk(src, []);
  return out;
}

export const all = rules(css);
export const animated = all.filter((r) => !r.sel.startsWith('@') && /(^|;)\s*animation(-name)?\s*:/.test(r.body));
export const keyframes = (name: string) => all.filter((r) => r.sel === `@keyframes ${name}`);
/** The selectors of a list, split at its own commas (not those inside :is() or :not()). */
export const selectors = (sel: string) => {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < sel.length; i++) {
    if (sel[i] === '(') depth++; else if (sel[i] === ')') depth--;
    else if (sel[i] === ',' && !depth) { out.push(sel.slice(from, i).trim()); from = i + 1; }
  }
  return [...out, sel.slice(from).trim()];
};
/** The keyframes a rule's animation and animation-name name (none left out). */
export const names = (body: string) => [
  ...[...body.matchAll(/(?:^|;)\s*animation\s*:([^;]+)/g)].flatMap((m) => m[1]!.split(',').map((a) => a.trim().split(/\s+/)[0]!)),
  ...[...body.matchAll(/(?:^|;)\s*animation-name\s*:([^;]+)/g)].flatMap((m) => m[1]!.split(',').map((a) => a.trim())),
].filter((n) => n !== 'none');
/** The properties a set of keyframes moves. */
export const moves = (name: string) => [...(keyframes(name)[0]?.body ?? '').matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]!);
