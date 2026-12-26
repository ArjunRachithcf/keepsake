// @keepsake/i18n (ADR 0015): the catalogues, the ICU subset they are written in, and which language a page uses.
// English is here; the other languages are imported one at a time from `@keepsake/i18n/locales/<code>`, so a page
// loads only its own.
export { parse, render, renderText, placeholders, tagsOf, de, MessageError, type Node, type Params, type TagFn, type RenderOptions } from './message';
export { translator, lookup, pseudoText, KID, type BaseKey, type Catalogue, type Meta, type Translate } from './catalogue';
export { languageOfTag, resolveLanguage, READY, LANGUAGE_NAMES, type Situation, type Sources } from './resolve';
export { en, type Key, type Messages } from '../locales/en';
import { en } from '../locales/en';
import type { Catalogue } from './catalogue';

/** The pseudo-locale (development only): English's messages, accented, about 40% longer and bracketed. */
export const pseudo: Catalogue = { ...en, code: 'pseudo', name: 'Pseudo', beta: true, pseudo: true };
