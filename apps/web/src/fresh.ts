// Some things need a sign-in of the last few minutes (a stolen, old session must not make sign-in links). Rather than
// only saying so, Keepsake asks for the passkey right there and goes on with what was pressed.
import { ApiError } from './api';
import { useHousehold } from './household';
import { keepSubscription } from './notify';
import { signIn } from './passkeys';
import { useConfirm } from './ui';

export const needsFreshSignIn = (e: unknown) => e instanceof ApiError && e.status === 403 && e.message === 'sign in again to do this';

/** Runs `f`; when it needs a fresh sign-in, asks for the passkey and runs it once more. Undefined: they left it. */
export function useFreshSignIn(): <T>(f: () => Promise<T>) => Promise<T | undefined> {
  const { me } = useHousehold();
  const ask = useConfirm();
  return async (f) => {
    try { return await f(); } catch (e) { if (!needsFreshSignIn(e)) throw e; }
    if (!(await ask({ title: 'First, show it’s you', body: 'A sign-in link opens someone’s account, so Keepsake asks for your passkey again.', confirm: 'Use my passkey', dismiss: 'Not now' }))) return undefined;
    const s = await signIn();
    // Someone else's passkey signed them in here: this page is no longer theirs to act on.
    if (s.person?.id !== me.id) { window.location.assign('/'); return undefined; }
    // The new sign-in replaced the old one, and with it this device's notifications: kept.
    void keepSubscription(me.id);
    return f();
  };
}
