// The ml catalogue as a chunk of its own (i18n/index.tsx loads it only for a page in ml). `url` is this chunk's own
// address once built, which the service worker is told to keep with the shell (public/sw.js, keepShell).
export { ml as catalogue } from '@keepsake/i18n/locales/ml';
export const url = import.meta.url;
