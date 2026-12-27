// The browser's passkey failures (passkeys.ts `friendly`): each reads as a catalogue sentence, and the failure itself is
// kept as its cause; one the page has no words for is written to the console too, so whoever runs Keepsake can tell what
// went wrong behind "Something went wrong." (second review of slice 2.2).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const lib = vi.hoisted(() => ({ supports: true, fail: new Error('x') as unknown }));
vi.mock('@simplewebauthn/browser', () => {
  class WebAuthnError extends Error {}
  return {
    WebAuthnError,
    browserSupportsWebAuthn: () => lib.supports,
    startAuthentication: async () => { throw lib.fail; },
    startRegistration: async () => { throw lib.fail; },
  };
});

import { Worded } from '../src/api';
import { PasskeyNotUsed, signIn } from '../src/passkeys';

beforeEach(() => {
  lib.supports = true;
  vi.stubGlobal('fetch', async () => ({ status: 200, ok: true, type: 'basic', json: async () => ({ challengeId: 'c', options: {} }) }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const failure = async () => { try { await signIn(); } catch (e) { return e; } throw new Error('signed in'); };

describe('a passkey failure in the browser', () => {
  it('none made or used: the page\'s sentence, the browser\'s failure kept as its cause', async () => {
    const denied = Object.assign(new Error('The operation either timed out or was not allowed.'), { name: 'NotAllowedError' });
    lib.fail = denied;
    const e = await failure();
    expect(e).toBeInstanceOf(PasskeyNotUsed);
    expect((e as Error).cause).toBe(denied);
  });

  it('one the page has no words for: "Something went wrong.", with the failure kept and written to the console', async () => {
    const odd = new TypeError('options.challenge is not a buffer');
    lib.fail = odd;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const e = await failure();
    expect(e).toBeInstanceOf(Worded);
    expect((e as Worded).key).toBe('error.wrong');
    expect((e as Error).cause).toBe(odd);
    expect(warn).toHaveBeenCalledWith(odd);
  });

  it('a browser without passkeys says so, and keeps what failed', async () => {
    lib.supports = false;
    const odd = new Error('no credentials API');
    lib.fail = odd;
    const e = await failure();
    expect((e as Worded).key).toBe('passkey.unsupported');
    expect((e as Error).cause).toBe(odd);
  });
});
