// The browser's half of a passkey (WebAuthn) with @simplewebauthn/browser.
import { browserSupportsWebAuthn, startAuthentication, startRegistration, WebAuthnError } from '@simplewebauthn/browser';
import { api, Worded, type AuthSession, type EnrolStart, type SignInStart } from './api';

/** The browser made or used no passkey: closed, refused, or (signing in) none for Keepsake on this device. */
export class PasskeyNotUsed extends Worded {
  constructor(options?: { cause?: unknown }) { super('passkey.notUsed', options); }
}

/**
 * The browser's failure as a catalogue sentence, written in the page's language when it is shown: it made or used no
 * passkey, or it cannot use one at all. Anything else the library throws is in English, so it reads as "Something went
 * wrong."; the failure itself is kept as the cause and written to the console, for whoever runs Keepsake to read.
 */
const friendly = (e: unknown): Error => {
  if (e instanceof WebAuthnError || (e instanceof Error && e.name === 'NotAllowedError')) return new PasskeyNotUsed({ cause: e });
  if (!browserSupportsWebAuthn()) return new Worded('passkey.unsupported', { cause: e });
  console.warn(e);
  return new Worded('error.wrong', { cause: e });
};

export const enrolOptions = (token: string, name?: string) =>
  api<EnrolStart>('/auth/enrol/options', { method: 'POST', body: { token, ...(name ? { name } : {}) } });

export async function finishEnrol(start: EnrolStart, label: string): Promise<AuthSession> {
  let response;
  try { response = await startRegistration({ optionsJSON: start.options as unknown as Parameters<typeof startRegistration>[0]['optionsJSON'] }); } catch (e) { throw friendly(e); }
  return api<AuthSession>('/auth/enrol/verify', { method: 'POST', body: { challengeId: start.challengeId, response, label } });
}

export async function signIn(): Promise<AuthSession> {
  const start = await api<SignInStart>('/auth/sign-in/options', { method: 'POST' });
  let response;
  try { response = await startAuthentication({ optionsJSON: start.options as unknown as Parameters<typeof startAuthentication>[0]['optionsJSON'] }); } catch (e) { throw friendly(e); }
  return api<AuthSession>('/auth/sign-in/verify', { method: 'POST', body: { challengeId: start.challengeId, response } });
}
