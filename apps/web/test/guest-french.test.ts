// @vitest-environment happy-dom
// Slice 2.1 (the extraction sweep, part 1): the whole guest journey in French with no English word. Every screen a guest
// can reach is drawn in French, its sheets opened: before Open, a link that has ended, that guests cannot reach yet,
// that opened on two devices already or that opens nothing; a share link with every kind of wish, question and note
// about the link; before the guest gives a name; a kid's list; a draw link before, at and after its opening; "I'll get
// it" with its chips and its calendar; the Ask sheet before and after sending; "Add to calendar"; "Forget this link".
// What is shown, and what a screen reader hears (aria-label, title, placeholder), is checked word by word against
// English: a word that only English's catalogue has is an English word left on the page. The data is in French, as a
// French family's would be (what people type is never translated).
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '@keepsake/i18n';
import { fr } from '@keepsake/i18n/locales/fr';
import type { AskedQuestion, GuestPage, Wish } from '../src/api';
import { addDays, setDeviceZone, houseToday } from '../src/format';
import { setLocale } from '../src/i18n';
import { Guest } from '../src/pages/Guest';
import { currentToast, dismissToast } from '../src/toast';
import { ConfirmHost } from '../src/ui';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

/** The words of a text, lower case: letters, with an apostrophe inside a word. */
const words = (s: string) => (s.toLowerCase().match(/\p{L}[\p{L}’']*/gu) ?? []).map((w) => w.replace(/[’']+$/, ''));
/** A catalogue's words, without its placeholders, the names of a select's cases and tags. */
const messagesText = (m: Record<string, string | undefined>) => Object.values(m).join(' ')
  .replace(/\{[a-zA-Z]+, (plural|select|selectordinal),/g, ' ').replace(/\{[a-zA-Z]+(, de)?\}/g, ' ').replace(/[=\w]+ ?\{/g, ' ').replace(/<\/?[a-z]+>/g, ' ');
/** Words only English's catalogue has: one of them on a French page is English left there. */
const ENGLISH = (() => {
  const french = new Set(words(messagesText(fr.messages)));
  return new Set(words(messagesText(en.messages)).filter((w) => w.length > 2 && !french.has(w)));
})();
/**
 * The words of what a page shows and says, dialogs and toasts included. The currency list at the foot (slice 2.5) is
 * left out: its names are Intl's, in French already, and its codes ("ALL", "TRY") are codes, not English words.
 */
function pageWords(): string[] {
  const said = [...document.querySelectorAll('[aria-label], [title], [placeholder], [alt]')]
    .flatMap((e) => ['aria-label', 'title', 'placeholder', 'alt'].map((a) => e.getAttribute(a) ?? ''));
  const body = document.body.cloneNode(true) as HTMLElement;
  for (const o of body.querySelectorAll('.ks-prices-foot option')) o.remove();
  return words([body.textContent ?? '', ...said, currentToast()?.text ?? ''].join(' '));
}
const english = () => [...new Set(pageWords().filter((w) => ENGLISH.has(w)))];

const now = houseToday();
const noel = { id: 'c_noel', name: 'Noël', date: addDays(now, 28), birthday: false };
const anniv = { id: 'c_ada', name: 'L’anniversaire d’Ada', date: addDays(now, 60), birthday: true };
const gift = (over: object = {}) => ({ claimed: 0, left: 1, given: false, claims: [], group: null, mine: null, ...over });
const wish = (over: Partial<Wish> & { gift?: object } = {}) => ({
  id: 'w_cerf', personId: 'p_ada', celebrationId: 'c_noel', name: 'Un cerf-volant', link: null, priceMinor: null, priceCurrency: null, quantity: 1, note: null,
  mostWanted: false, picture: null, state: 'listed', addedBy: null, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', canEdit: false,
  canApprove: false, ...over, gift: gift(over.gift),
}) as unknown as Wish;
const question = (over: Partial<AskedQuestion>) => ({ id: 'q', text: 'Quelle pointure ?', on: addDays(now, 1), state: 'open', answer: null, wish: null, mine: false, arrivesAt: null, ...over }) as AskedQuestion;
const other = { giver: null, guest: null, imported: false, quantity: 1, mine: false };

const wishes = [
  wish({ id: 'w_libre', name: 'Un cerf-volant', priceMinor: 2990, quantity: 2, link: 'https://www.boutique.example/cerf', note: 'Le rouge', mostWanted: true }),
  wish({ id: 'w_mien', name: 'Un livre de contes', gift: { claimed: 1, left: 0, claims: [{ ...other, mine: true, acting: true, state: 'claimed' }], mine: { giveOn: noel.date, over: false } } }),
  wish({ id: 'w_achete', name: 'Des feutres', gift: { claimed: 1, left: 0, claims: [{ ...other, mine: true, acting: true, state: 'bought' }], mine: { giveOn: null, over: false } } }),
  wish({ id: 'w_pris', name: 'Une luge', gift: { claimed: 1, left: 0, claims: [{ ...other, state: 'bought' }] } }),
  wish({ id: 'w_deux', name: 'Des chaussettes', quantity: 3, gift: { claimed: 1, left: 2, claims: [{ ...other, state: 'claimed' }] } }),
];
const share = (over: Partial<GuestPage> = {}): GuestPage => ({
  link: 'l_1', kind: 'share', name: 'Nora', currency: 'CHF', timeZone: 'Europe/Zurich', placeName: null,
  person: { id: 'p_ada', name: 'Ada' },
  profile: { sizes: [{ label: 'Chaussures', value: '31' }], sizesUpdatedAt: '2026-10-01T10:00:00Z', likes: ['les chats', 'le violet'], likesUpdatedAt: null, pleaseNo: ['les paillettes'], pleaseNoUpdatedAt: null },
  celebration: null, draw: null, wishes,
  questions: [
    question({ id: 'q1', state: 'waiting', mine: true, arrivesAt: `${addDays(now, 1)}T07:00:00Z` }),
    question({ id: 'q2', state: 'open', text: 'Quelle couleur ?' }),
    question({ id: 'q3', state: 'answered', text: 'Plutôt grand ?', answer: 'Oui, très' }),
    question({ id: 'q4', state: 'answered', text: 'Un jeu ?', wish: { id: 'w_libre', name: 'Un cerf-volant' } }),
    question({ id: 'q5', state: 'declined', mine: true, text: 'Combien ?' }),
  ],
  lastDay: null, secondDeviceOn: addDays(now, -2), reissued: { on: addDays(now, -3), count: 2, earlierLastUsedOn: addDays(now, -4) },
  endsAt: `${addDays(now, 40)}T00:00:00Z`, opensLeft: 1, sharedBy: 'Anne', occasions: [noel, anniv], answeredBy: null,
  ...over,
}) as GuestPage;
const draw = (d: Partial<NonNullable<GuestPage['draw']>>, over: Partial<GuestPage> = {}) => share({
  kind: 'draw', person: null, profile: null, questions: [], wishes: [], occasions: [noel], sharedBy: null, endsAt: null, opensLeft: null, secondDeviceOn: null, reissued: null,
  celebration: { id: 'c_noel', name: 'Noël en famille', date: noel.date, place: 'Chez Anne', poster: 'pine' },
  draw: { drawn: false, opened: false, canOpen: false, total: 6, openedCount: 0, budgetMinor: 3000, drawTogetherAt: null, receiverGuest: null, ...d },
  lastDay: noel.date, ...over,
} as Partial<GuestPage>);

let root: Root;
let answer: (method: string, url: string) => { status: number; body?: unknown };
beforeAll(async () => { await setLocale('fr'); });
afterAll(async () => { await setLocale('en'); });
beforeEach(() => {
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  answer = () => ({ status: 200 });
  vi.stubGlobal('fetch', async (url: string, init: { method?: string } = {}) => {
    const a = answer(init.method ?? 'GET', url);
    return { status: a.status, ok: a.status < 300, json: async () => a.body ?? {} };
  });
  // the device is elsewhere than the household, so the clock times say both places
  setDeviceZone('Asia/Tokyo');
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); dismissToast(); setDeviceZone(undefined); history.replaceState(null, '', '/'); });

const button = (name: RegExp) => [...document.querySelectorAll('button')].find((b) => name.test(b.textContent ?? '') || name.test(b.getAttribute('aria-label') ?? '')) as HTMLButtonElement;
const click = async (name: RegExp) => { await act(async () => { button(name).click(); }); await wait(30); };
/** The guest page for a link in the address, opened with Open, answering `page` (or a refusal). */
async function opened(page: GuestPage | { status: number; body: unknown }) {
  history.replaceState(null, '', `/guest#${'a'.repeat(43)}`);
  answer = (method, url) => ('status' in page ? page : { status: 200, body: url.match(/\/guest(\/session)?$/) ? page : {} });
  act(() => root.render(h(ConfirmHost, null, h(Guest))));
  await wait(20);
  expect(english()).toEqual([]);
  await click(/^Ouvrir$/);
}

describe('the guest journey in French (slice 2.1)', () => {
  it('knows enough English to notice it', () => {
    for (const w of ['wish', 'link', 'open', 'ask', 'taken', 'never', 'tap', 'devices']) expect(ENGLISH.has(w), w).toBe(true);
  });

  it('before Open, and every link that does not open', async () => {
    for (const [status, code] of [[410, 'link_ended'], [409, 'guests_off'], [409, 'link_two_devices'], [401, 'link_gone']] as const) {
      await opened({ status, body: { error: 'x', code } });
      expect(document.querySelector('h1')?.textContent).not.toBe('');
      expect(english(), code).toEqual([]);
      act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    }
  });

  it('a share link: the hero, the notes about the link, every kind of wish and question, the sizes and likes', async () => {
    await opened(share());
    expect(document.body.textContent).toContain('Bonjour, Nora');
    expect(document.body.textContent).toContain('Déjà pris');
    expect(english()).toEqual([]);
  });

  it('before the guest gives a name, and a kid\'s list (whoever answers for the kid is named, not the kid)', async () => {
    await opened(share({ name: null, answeredBy: 'parents' }));
    expect(document.body.textContent).toContain('D’abord, votre nom');
    expect(document.body.textContent).toContain('Les parents d’Ada répondent pour Ada');
    expect(english()).toEqual([]);
  });

  it('"I\'ll get it": the chips, then the calendar, then the day said', async () => {
    await opened(share());
    await click(/^Je l’offre/);
    expect(document.querySelector('dialog[open]')?.textContent).toContain('Un autre jour');
    expect(english()).toEqual([]);
    await click(/^Un autre jour/);
    expect(document.body.textContent).toContain('Je ne sais pas encore le jour');
    expect(english()).toEqual([]);
    const day = [...document.querySelectorAll<HTMLButtonElement>('.ks-cal-grid button')].find((b) => !b.disabled)!;
    await act(async () => { day.click(); }); await wait(10);
    expect(english()).toEqual([]);
  });

  it('the Ask sheet, before and after sending', async () => {
    await opened(share());
    await click(/^Poser une question à Ada/);
    expect(english()).toEqual([]);
    const sent = question({ id: 'q9', state: 'waiting', mine: true, text: 'Quelle taille ?', arrivesAt: `${addDays(now, 1)}T07:00:00Z` });
    answer = (method, url) => ({ status: 200, body: method === 'POST' ? sent : url.endsWith('/guest') ? share() : {} });
    const box = document.querySelector('dialog[open] textarea') as HTMLTextAreaElement;
    await act(async () => { box.value = 'Quelle taille ?'; box.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { (document.querySelector('dialog[open] form') as HTMLFormElement).requestSubmit(); }); await wait(30);
    expect(document.querySelector('dialog[open]')?.textContent).toContain('Envoyée, anonymement');
    expect(english()).toEqual([]);
  });

  it('the Ask sheet on a kid\'s list names whoever answers for the kid, never the kid (the 1.3 follow-up)', async () => {
    await opened(share({ answeredBy: 'parents' }));
    await click(/^Poser une question à Ada/);
    const sheet = document.querySelector('dialog[open]')?.textContent ?? '';
    expect(sheet).toContain('pas même les parents d’Ada');
    expect(sheet).toContain('les parents d’Ada répondent pour Ada');
    expect(sheet).not.toContain('Ada ne saura');
    expect(english()).toEqual([]);
  });

  it('a kid nobody answers for (no admin, or only kids as parents) offers no Ask, as the person page does', async () => {
    await opened(share({ answeredBy: 'anyone' }));
    expect(button(/^Poser une question à Ada/)).toBeUndefined();
    expect(document.querySelector('dialog textarea')).toBeNull();
    // the questions asked before stay, without the foot about asking
    expect(document.body.textContent).toContain('Quelle couleur ?');
    expect(document.body.textContent).not.toContain('Anonyme');
    expect(english()).toEqual([]);
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    // with none, there is no Questions group at all
    await opened(share({ answeredBy: 'anyone', questions: [] }));
    expect(document.getElementById('g-q')).toBeNull();
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    // a newer server's word reads as "a grown-up who looks after the list", and keeps its Ask
    await opened(share({ answeredBy: 'cousins' as GuestPage['answeredBy'] }));
    expect(button(/^Poser une question à Ada/)).toBeDefined();
  });

  it('a link that stops working while the page is open says so in French', async () => {
    await opened(share());
    answer = (method) => (method === 'PUT' ? { status: 401, body: { error: 'this link is unknown, used or expired', code: 'link_gone' } } : { status: 200, body: share() });
    await click(/^Je l’offre/);
    expect(currentToast()?.text).toBe(fr.messages['refusal.link_gone']);
    expect(english()).toEqual([]);
  });

  it('"Add to calendar → file" that fails says so in French, with or without a code', async () => {
    for (const [body, said] of [[{}, fr.messages['error.wrong']], [{ error: 'this link is unknown, used or expired', code: 'link_gone' }, fr.messages['refusal.link_gone']]] as const) {
      await opened(draw({}));
      await click(/^Ajouter à l’agenda$/);
      answer = () => ({ status: 401, body });
      await click(/^Fichier d’agenda/);
      expect(document.querySelector('dialog[open]')?.textContent).toContain(said);
      expect(english()).toEqual([]);
      act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    }
  });

  it('"Forget this link on this device" asks first', async () => {
    await opened(share());
    await click(/^Oublier ce lien sur cet appareil$/);
    expect(document.body.textContent).toContain('Oublier ce lien sur cet appareil\u00a0?');
    expect(english()).toEqual([]);
  });

  it('a draw link before the names are drawn, while it opens together, sealed, and opened (with "Add to calendar")', async () => {
    for (const d of [{}, { drawn: true, drawTogetherAt: `${addDays(now, 2)}T18:00:00Z` }, { drawn: true, canOpen: true, openedCount: 2 }, { drawn: true, opened: true, openedCount: 3, receiverGuest: 'Cousin Paul' }]) {
      await opened(draw(d));
      expect(english(), JSON.stringify(d)).toEqual([]);
      act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    }
    await opened(draw({}));
    await click(/^Ajouter à l’agenda$/);
    expect(english()).toEqual([]);
  });

  it('a draw\'s budget reads in its own currency, which a change of the family\'s leaves as it was (slice 3.4)', async () => {
    await opened(draw({ budgetCurrency: 'EUR' }));
    const t = (document.body.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');
    expect(t).toMatch(/Environ 30 €\./);
    expect(t).not.toMatch(/30 CHF/);
  });

  it('a draw\'s budget in another currency than the guest\'s says about what it is in theirs, before and after opening, dated when the rate is old (slice 3.3b)', async () => {
    const approx = { amountMinor: 8000, currency: 'JPY', rateOf: null };
    for (const d of [{}, { drawn: true, opened: true, openedCount: 3, receiverGuest: 'Cousin Paul' }]) {
      await opened(draw({ budgetMinor: 5000, budgetCurrency: 'EUR', budgetApprox: approx, ...d }));
      const t = (document.body.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');
      expect(t, JSON.stringify(d)).toMatch(/Environ 50 € \(environ 8 ?000 (¥|JPY|JP¥) pour vous\)\./);
      expect(english(), JSON.stringify(d)).toEqual([]);
      act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    }
    await opened(draw({ budgetMinor: 5000, budgetCurrency: 'EUR', budgetApprox: { ...approx, rateOf: '2026-12-12' } }));
    expect((document.body.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ')).toMatch(/Environ 50 € \(environ 8 ?000 (¥|JPY|JP¥) pour vous, taux du 12 déc\.?\)\./);
    expect(english()).toEqual([]);
  });

  it('a refusal on the page is in French too', async () => {
    await opened(share());
    answer = (method) => (method === 'PUT' ? { status: 409, body: { error: 'someone is getting it already', code: 'taken' } } : { status: 200, body: share() });
    await click(/^Je l’offre/);
    expect(currentToast()?.text).toBe('Quelqu’un l’offre déjà.');
    expect(english()).toEqual([]);
  });
});
