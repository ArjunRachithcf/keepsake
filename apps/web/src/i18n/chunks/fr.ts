// The fr catalogue as a chunk of its own (i18n/index.tsx loads it only for a page in fr). `url` is this chunk's own
// address once built, which the service worker is told to keep with the shell (public/sw.js, keepShell).
export { fr as catalogue } from '@keepsake/i18n/locales/fr';
export const url = import.meta.url;
