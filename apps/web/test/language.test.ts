// @vitest-environment happy-dom
// Which language a page starts in, before React (ADR 0015): a guest's page by the device's choice; anyone else's as if
// signed out (the device's choice, ?l=, the browser, English); the pseudo-locale only in development. Once signed in,
// the person's saved language, and a choice made on this device while signed out is saved to them first.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyPersonLanguage, chooseLanguage, deviceLanguage, language, setLocale, startingLanguage } from '../src/i18n';

const at = (pathname: string, search = '') => ({ pathname, search });
afterEach(async () => { localStorage.clear(); await setLocale('en'); });

describe('the language a page starts in', () => {
  it('signed out: the device\'s choice, then ?l=, then the browser\'s languages, then English', () => {
    expect(startingLanguage(at('/', '?l=fr'), ['de-CH'])).toBe('fr');
    expect(startingLanguage(at('/welcome'), ['pt-BR', 'ml-IN'])).toBe('ml');
    expect(startingLanguage(at('/'), ['pt-BR'])).toBe('en');
    localStorage.setItem('keepsake-language', 'hi');
    expect(startingLanguage(at('/', '?l=fr'), ['de'])).toBe('hi');
  });

  it('a guest: the device\'s choice; the address\'s ?l= is not theirs', () => {
    expect(startingLanguage(at('/guest', '?l=fr'), ['de'])).toBe('de');
    localStorage.setItem('keepsake-language', 'fr');
    expect(startingLanguage(at('/guest'), ['de'])).toBe('fr');
  });

  it('a device choice that is not one of the five is ignored', () => {
    localStorage.setItem('keepsake-language', 'tlh');
    expect(deviceLanguage()).toBeNull();
    expect(startingLanguage(at('/'), ['de'])).toBe('de');
  });

  it('the pseudo-locale only in development', () => {
    expect(startingLanguage(at('/', '?l=pseudo'), ['de'], true)).toBe('pseudo');
    expect(startingLanguage(at('/', '?l=pseudo'), ['de'], false)).toBe('de');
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

  it('nothing saved and nothing chosen: the browser\'s language, else English', async () => {
    await applyPersonLanguage({ language: null, role: 'kid' }, async () => undefined, ['fr-CH']);
    expect(language()).toBe('fr');
    await applyPersonLanguage({ language: null, role: 'kid' }, async () => undefined, []);
    expect(language()).toBe('en');
  });
});
