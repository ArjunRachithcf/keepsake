import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// HomersLab's design system, vendored unchanged (src/vendor/homerslab, README.md there), then Keepsake's own look.
import './vendor/homerslab/tokens.css';
import './vendor/homerslab/components.css';
import './vendor/homerslab/icons.js';
import './vendor/homerslab/motion.js';
import './keepsake.css';
import { App } from './App';
import { savedGlass, savedMotion, setGlass, setMotion } from './motion';
import { startOrbs } from './orbs';
import { startElastic } from './elastic';
import { setLocale, startingLanguage } from './i18n';
import { savedTextSize, setTextSize } from './text-size';

// This device's glass level (the account sheet sets it): there at once, before the first paint glides anywhere.
setGlass(savedGlass(), false);
// This device's motion (the account sheet sets it): reduced before anything starts moving. (Full leaves <html> as it
// is, so a data-motion="reduce" set by anything else stays.)
if (savedMotion() === 'reduce') setMotion('reduce', false);
// This device's text size (the account sheet, the guest page and the pages before an account set it): there before the
// first paint, so nothing is drawn at one size and then another.
setTextSize(savedTextSize(), false);

// The page's language before anything is drawn (ADR 0015): its chunk loaded and <html lang dir> set, so nothing shows in
// English first: on a page that may be theirs, the language of the person last signed in here; their saved language is
// checked once the household is read, and a page that finds nobody signed in goes back to the signed-out order (App.tsx).
void setLocale(startingLanguage(location, navigator.languages ?? [])).finally(() => {
  createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
});

// The orbs of every card keep moving gently, wherever motion is welcome (orbs.ts).
startOrbs();
// On a touch screen, a drag past the start or the end of anything that scrolls stretches its blocks (elastic.ts).
startElastic();

// The offline shell and the push handler (public/sw.js): never in development (Vite serves the sources), and only in a
// secure context (https, or localhost).
if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined); });
}
