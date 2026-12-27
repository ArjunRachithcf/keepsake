// A guest link's address (ADR 0009, 0015): `/guest#<token>.<lang>`. The token is the 43 characters before the first
// dot; after it, the language the page opens in (slice 2.5). An address made before 2.5 has the token alone and still
// works. Once opened the token leaves the address, and the language stays in the fragment (`/guest?link=<id>#.fr`), so
// a reload is in it from the first paint. The fragment never reaches a request line or a log.
import { languageOfTag } from '@keepsake/i18n';
import type { Language } from '@keepsake/contracts';

/** The token (null when there is none, or it is not 43 URL-safe characters) and the language of a guest link's fragment. */
export function guestFragment(hash: string): { token: string | null; language: Language | null } {
  const f = hash.startsWith('#') ? hash.slice(1) : hash;
  const dot = f.indexOf('.');
  const token = dot < 0 ? f : f.slice(0, dot);
  return { token: /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null, language: dot < 0 ? null : languageOfTag(f.slice(dot + 1)) };
}

/** The fragment that keeps a language once the token has left the address: `#.fr`, or nothing without one. */
export const languageFragment = (language: string | null | undefined) => (language ? `#.${language}` : '');
