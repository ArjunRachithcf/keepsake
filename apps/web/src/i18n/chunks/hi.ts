// The hi catalogue as a chunk of its own (i18n/index.tsx loads it only for a page in hi). `url` is this chunk's own
// address once built, which the service worker is told to keep with the shell (public/sw.js, keepShell).
export { hi as catalogue } from '@keepsake/i18n/locales/hi';
export const url = import.meta.url;
