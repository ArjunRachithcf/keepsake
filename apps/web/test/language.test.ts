// @vitest-environment happy-dom
// Which language a page starts in, before React (ADR 0015): a guest's page by the device's choice; anyone else's as if
// signed out (the device's choice, ?l=, the browser, English); the pseudo-locale only in development. Once signed in,
// the person's saved language, and a choice made on this device while signed out is saved to them first.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyPersonLanguage, chooseLanguage, deviceLanguage, language, setLocale, setReader, signedOutLanguage, startingLanguage, t } from '../src/i18n';
import { nameIn, whoIn } from '../src/household';

const at = (pathname: string, search = '') => ({ pathname, search });
afterEach(async () => { localStorage.clear(); setReader({ kid: false }); await setLocale('en'); });

describe('the language a page starts in', () => {
  it('signed out: the device\'s choice, then ?l=, then the browser\'s languages, then English', () => {
    expect(startingLanguage(at('/', '?l=fr'), ['de-AT'])).toBe('fr');
    expect(startingLanguage(at('/welcome'), ['pt-BR', 'en-CA'])).toBe('en');
    expect(startingLanguage(at('/'), ['pt-BR'])).toBe('en');
    localStorage.setItem('keepsake-language', 'hi');
    expect(startingLanguage(at('/', '?l=fr'), ['de'])).toBe('hi');
  });

  it('a guest: the device\'s choice; the address\'s ?l= is not theirs', () => {
    expect(startingLanguage(at('/guest', '?l=fr'), ['fr'])).toBe('en');
    expect(startingLanguage(at('/guest', '?l=fr'), ['en'])).toBe('en');
    localStorage.setItem('keepsake-language', 'fr');
    expect(startingLanguage(at('/guest'), ['de'])).toBe('fr');
  });

  it('a device choice that is not one of the five is ignored', () => {
    localStorage.setItem('keepsake-language', 'tlh');
    expect(deviceLanguage()).toBeNull();
    expect(startingLanguage(at('/', '?l=fr'), ['de'])).toBe('fr');
  });

  it('the pseudo-locale only in development', () => {
    expect(startingLanguage(at('/', '?l=pseudo'), ['de'], true)).toBe('pseudo');
    expect(startingLanguage(at('/', '?l=pseudo'), ['fr'], false)).toBe('en');
  });
});

describe('the browser picks only a ready language (review 0.4 #2)', () => {
  it('a browser set to Malayalam, Hindi or German gets English until those catalogues are filled (2.6), marked lang="en"', async () => {
    expect(startingLanguage(at('/welcome'), ['ml-IN'])).toBe('en');
    expect(startingLanguage(at('/guest'), ['hi', 'de-AT'])).toBe('en');
    expect(startingLanguage(at('/'), ['de-AT', 'fr'])).toBe('en');
    await applyPersonLanguage({ language: null, role: 'adult' }, async () => undefined, ['ml-IN']);
    expect([language(), document.documentElement.lang]).toEqual(['en', 'en']);
  });
  it('a French browser gets English marked lang="en" until the screens are in French (final review 0.4)', async () => {
    for (const p of ['/welcome', '/guest', '/']) expect(startingLanguage(at(p), ['fr-FR', 'fr']), p).toBe('en');
    await applyPersonLanguage({ language: null, role: 'adult' }, async () => undefined, ['fr-FR']);
    expect([language(), document.documentElement.lang]).toEqual(['en', 'en']);
    // chosen on purpose, French is used
    expect(startingLanguage(at('/welcome', '?l=fr'), ['en'])).toBe('fr');
    await applyPersonLanguage({ language: 'fr', role: 'adult' }, async () => undefined, ['en']);
    expect([language(), document.documentElement.lang]).toEqual(['fr', 'fr']);
  });
  it('chosen on purpose, a beta language is used: ?l=, the device\'s choice, a saved one', async () => {
    expect(startingLanguage(at('/welcome', '?l=ml'), ['en'])).toBe('ml');
    localStorage.setItem('keepsake-language', 'hi');
    expect(startingLanguage(at('/guest'), ['en'])).toBe('hi');
    localStorage.clear();
    await applyPersonLanguage({ language: 'de', role: 'adult' }, async () => undefined, ['en']);
    expect(language()).toBe('de');
  });
});

describe('a signed-in reader\'s language from the first paint (review 0.4 #1)', () => {
  it('a page that may be theirs starts in the language of the person last signed in here, not the browser\'s', async () => {
    // Robin saved French; their browser is en-US
    await applyPersonLanguage({ language: 'fr', role: 'adult' }, async () => undefined, ['en-US']);
    for (const p of ['/', '/family', '/celebrations/c_1', '/setup']) expect(startingLanguage(at(p), ['en-US']), p).toBe('fr');
    // the guest page and the welcome keep their own order
    expect(startingLanguage(at('/guest'), ['en-US'])).toBe('en');
    expect(startingLanguage(at('/welcome'), ['en-US'])).toBe('en');
  });

  it('the person\'s language is the resolved one, a choice made signed out included', async () => {
    await chooseLanguage('ml', false);
    await applyPersonLanguage({ language: 'fr', role: 'adult' }, async () => undefined, []);
    localStorage.removeItem('keepsake-language');
    expect(startingLanguage(at('/'), ['en'])).toBe('ml');
  });

  it('a page starting in the person\'s French never tells the service worker English in between', async () => {
    const posted: unknown[] = [];
    const sw = Object.assign(new EventTarget(), { controller: { postMessage: (m: unknown) => posted.push(m) } });
    Object.defineProperty(navigator, 'serviceWorker', { value: sw, configurable: true });
    try {
      await applyPersonLanguage({ language: 'fr', role: 'adult' }, async () => undefined, ['en-US']);
      await setLocale('en'); // a new page: nothing drawn yet
      posted.length = 0;
      await setLocale(startingLanguage(at('/'), ['en-US']));
      await applyPersonLanguage({ language: 'fr', role: 'adult' }, async () => undefined, ['en-US']);
      expect(posted.length).toBeGreaterThan(0);
      expect(posted.every((m) => typeof (m as { path: unknown }).path === 'string')).toBe(true);
    } finally {
      Reflect.deleteProperty(navigator, 'serviceWorker');
    }
  });
});

describe('nobody signed in (review 0.4 #3)', () => {
  it('after a sign-out the person\'s language and the kid register are forgotten: the signed-out order again', async () => {
    await applyPersonLanguage({ language: 'fr', role: 'kid' }, async () => undefined, ['en-US']);
    expect([language(), t('person.you')]).toEqual(['fr', 'Toi']);
    await signedOutLanguage(at('/'), ['en-US']);
    expect([language(), t('person.you')]).toEqual(['en', 'You']);
    expect(startingLanguage(at('/'), ['en-US'])).toBe('en');
  });
  it('signed out, the device\'s choice and ?l= still count', async () => {
    await applyPersonLanguage({ language: 'fr', role: 'adult' }, async () => undefined, []);
    await signedOutLanguage(at('/', '?l=de'), ['en']);
    expect(language()).toBe('de');
    localStorage.setItem('keepsake-language', 'ml');
    await signedOutLanguage(at('/', '?l=de'), ['en']);
    expect(language()).toBe('ml');
  });
});

describe('a guest\'s page is a guest\'s, with or without a trailing slash (review 0.4 #6)', () => {
  it('/guest/ ignores ?l= as /guest does', () => {
    expect(startingLanguage(at('/guest/', '?l=fr'), ['en'])).toBe('en');
    expect(startingLanguage(at('/guest'), ['en'])).toBe(startingLanguage(at('/guest/'), ['en']));
  });
});

describe('people in a sentence (review 0.4 #4)', () => {
  const h = { me: { id: 'r' }, people: [{ id: 'r', name: 'Robin' }, { id: 'a', name: 'Alex' }] } as unknown as Parameters<typeof whoIn>[0];
  it('who() says "Someone" in the page\'s language; name() keeps the English words of the English sentences it goes into', async () => {
    await setLocale('fr');
    expect(whoIn(h, 'x')).toEqual({ me: false, name: 'Quelqu’un' });
    expect(whoIn(h, 'r').me).toBe(true);
    expect([nameIn(h, 'x'), nameIn(h, 'r'), nameIn(h, 'a')]).toEqual(['Someone', 'You', 'Alex']);
  });
});

describe('once signed in', () => {
  it('the saved language wins over the device and the browser', async () => {
    localStorage.setItem('keepsake-language', 'de');
    const save = vi.fn(async () => undefined);
    await applyPersonLanguage({ language: 'fr', role: 'adult' }, save, ['hi']);
    expect(language()).toBe('fr');
    expect(save).not.toHaveBeenCalled();
  });

  it('a choice made signed out is saved to the person at the next sign-in, and used', async () => {
    await chooseLanguage('ml', false);
    const save = vi.fn(async () => undefined);
    await applyPersonLanguage({ language: 'fr', role: 'adult' }, save, []);
    expect(save).toHaveBeenCalledWith('ml');
    expect(language()).toBe('ml');
    // saved once: the next sign-in reads it from the person
    save.mockClear();
    await applyPersonLanguage({ language: 'ml', role: 'adult' }, save, []);
    expect(save).not.toHaveBeenCalled();
  });

  it('a choice made signed in is not saved again from here (the account sheet saves it), and a failed save waits for the next sign-in', async () => {
    await chooseLanguage('de', true);
    const save = vi.fn(async () => undefined);
    await applyPersonLanguage({ language: 'de', role: 'adult' }, save, []);
    expect(save).not.toHaveBeenCalled();
    await chooseLanguage('hi', false);
    const failing = vi.fn(async () => { throw new Error('offline'); });
    await applyPersonLanguage({ language: 'de', role: 'adult' }, failing, []);
    expect(language()).toBe('hi');
    await applyPersonLanguage({ language: 'de', role: 'adult' }, save, []);
    expect(save).toHaveBeenCalledWith('hi');
  });

  it('nothing saved and nothing chosen: the browser\'s language when it is ready, else English', async () => {
    await applyPersonLanguage({ language: null, role: 'kid' }, async () => undefined, ['fr-BE', 'en-US']);
    expect(language()).toBe('en');
    await applyPersonLanguage({ language: null, role: 'kid' }, async () => undefined, ['fr-BE']);
    expect([language(), document.documentElement.lang]).toEqual(['en', 'en']);
    await applyPersonLanguage({ language: null, role: 'kid' }, async () => undefined, []);
    expect(language()).toBe('en');
  });
});
