// The de catalogue as a chunk of its own (i18n/index.tsx loads it only for a page in de). `url` is this chunk's own
// address once built, which the service worker is told to keep with the shell (public/sw.js, keepShell).
export { de as catalogue } from '@keepsake/i18n/locales/de';
export const url = import.meta.url;
