// @vitest-environment happy-dom
// Slice 2.3 (the extraction sweep, part 3): daily use in French with no English word, and a kid reading it in the kid
// register. My wishes (the front page with its groups, a list opened and reordered, what was received with a thank-you
// to write, what was given), a wish's form (both steps), Family, a person's page (someone else's, one's own, a kid's for
// whoever keeps the kid), the year and a celebration's page, two birthdays on one day, and the account sheet's
// passkeys. What is shown and what a screen reader hears is checked word by word against English, as the guest
// journey's test does (guest-french.test.ts); a kid's pages never say "vous", "votre" or "vos" (docs/i18n.md: tu).
import { act, createElement as h, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '@keepsake/i18n';
import { fr } from '@keepsake/i18n/locales/fr';
import type { Celebration, Household, Wish } from '../src/api';
import { You } from '../src/account';
import { AddingProvider, useAdding } from '../src/adding';
import { comingLine, listsWords } from '../src/blocks';
import { setDeviceZone, setTimeZone } from '../src/format';
import { HouseholdContext } from '../src/household';
import { LocaleProvider, setLocale, setReader, t } from '../src/i18n';
import { Celebrations, CelebrationView, moreLine } from '../src/pages/Celebrations';
import { Family } from '../src/pages/Family';
import { andMore, MyWishes } from '../src/pages/MyWishes';
import { Person } from '../src/pages/Person';
import { SameDayCard, SplitDay } from '../src/same-day';
import { ConfirmHost } from '../src/ui';
import { WishForm } from '../src/wish-form';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms = 30) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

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
 * The groups of a page that the sweep's last part (slice 2.4: hosting and admin) puts in French, by their English
 * heading: a person's "Shared by link" (links.tsx). Left out here until then; 2.4 drops them from this list.
 */
const LATER = ['Shared by link'];
/** The words of what a page shows and says (a dialog's too), with its tab's title. */
function pageWords(): string[] {
  const body = document.body.cloneNode(true) as HTMLElement;
  for (const s of body.querySelectorAll('section')) if (LATER.includes(s.querySelector('h2')?.textContent ?? '')) s.remove();
  const said = [...body.querySelectorAll('[aria-label], [title], [placeholder], [alt]')]
    .flatMap((e) => ['aria-label', 'title', 'placeholder', 'alt'].map((a) => e.getAttribute(a) ?? ''));
  return words([body.textContent ?? '', ...said, document.title].join(' '));
}
const english = () => [...new Set(pageWords().filter((w) => ENGLISH.has(w)))];
/** "vous", "votre", "vos": the adult register, never said to a kid. */
const formal = () => [...new Set(pageWords().filter((w) => ['vous', 'votre', 'vos', 'vôtre'].includes(w)))];

const anne = { id: 'p_anne', name: 'Anne', role: 'admin', managers: [], signsIn: true, setsBirthday: true, letsPhotos: false, ownPhotos: true, canRemove: false, canInvite: false, birthday: '1985-03-12' };
const robin = { id: 'p_robin', name: 'Robin', role: 'adult', managers: [], signsIn: true, setsBirthday: false, letsPhotos: false, ownPhotos: true, canRemove: true, canInvite: false, birthday: null };
const ada = { id: 'p_ada', name: 'Ada', role: 'kid', managers: ['p_anne'], signsIn: true, setsBirthday: false, letsPhotos: true, ownPhotos: false, canRemove: true, canInvite: false, birthday: '2018-12-12', language: 'fr' };
const people = [anne, robin, ada];
const household = (me: typeof anne) => ({ me, people, currency: 'CHF', addFromLink: true, mode: 'standalone', timeZone: 'UTC', placeName: null, edgeName: null }) as unknown as Household;

const wish = (id: string, name: string, over: Partial<Wish> = {}) => ({ id, personId: 'p_anne', celebrationId: null, name, link: null, priceMinor: 2500, priceCurrency: 'CHF',
  quantity: 1, note: null, mostWanted: false, picture: null, state: 'listed', addedBy: null, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
  canEdit: true, canApprove: false, gift: null, ...over }) as unknown as Wish;
const noel = { id: 'c_noel', name: 'Noël', autoName: false, date: '2026-12-24', nextDate: '2026-12-24', ownDate: '2026-12-24', time: null, canPlan: false, plans: [],
  daysUntil: 28, upcoming: true, place: 'Reykjavík', poster: null, recurrence: 'yearly', birthdays: [], sameDay: [], canSplit: false, host: { id: 'p_robin', name: 'Robin' },
  people: ['p_anne', 'p_robin', 'p_ada'], toApprove: 1, canEdit: true, draw: { mine: 'ready', drawn: true, opened: 1, total: 3 } } as unknown as Celebration;
const birthdayOf = (p: { id: string; name: string }, date: string, turns: number) => ({ ...noel, id: `c_${p.id}`, name: `L’anniversaire ${p.name === 'Anne' ? 'd’Anne' : `de ${p.name}`}`,
  autoName: true, date, nextDate: date, ownDate: date, daysUntil: 16, place: null, host: null, draw: null, toApprove: 0, people: [p.id],
  birthdays: [{ personId: p.id, turns }] }) as unknown as Celebration;
const adas = birthdayOf(ada, '2026-12-12', 8);
const annes = { ...birthdayOf(anne, '2026-12-12', 42), canSplit: true };
const ids = { a: 'p_anne', r: 'p_robin' };

const homeOf = (me: typeof anne) => {
  const mine = me.id;
  const listed = ['Un cerf-volant', 'Des chaussettes en laine', 'Un puzzle', 'Une lampe'].map((n, i) => wish(`w${i}`, n, { personId: mine, celebrationId: 'c_noel', mostWanted: i === 0, quantity: i === 1 ? 2 : 1 }));
  const kid = me.role === 'kid';
  return {
    together: [{ mine: kid ? adas.id : annes.id, id: kid ? annes.id : adas.id, name: 'L’anniversaire de Léo', date: '2026-12-12', ask: 'received', both: false, ours: [mine], theirs: [kid ? 'p_anne' : 'p_ada'] }],
    thanked: kid ? [] : [{ id: 't1', wish: { id: 'g1', name: 'Un livre' }, from: { id: 'p_robin', name: 'Robin' }, by: { id: 'p_anne', name: 'Anne' }, text: 'Merci beaucoup', on: '2026-11-20' }],
    questions: [], next: noel, celebrations: [noel], wishes: [...listed, wish('w9', 'Un bonnet', { personId: mine })],
    suggestions: [wish('s1', 'Une écharpe', { personId: mine, state: 'suggested', canApprove: true, addedBy: { id: 'p_robin', name: 'Robin' } })],
    toApprove: kid ? [] : [wish('a1', 'Un tambour', { personId: 'p_ada', state: 'awaiting_parent', canApprove: true, addedBy: { id: 'p_ada', name: 'Ada' } })],
    suggested: kid ? [] : [wish('g2', 'Un vélo', { personId: 'p_robin', state: 'suggested', addedBy: { id: 'p_anne', name: 'Anne' } })],
    thanks: [
      { wish: wish('r1', 'Une poupée', { personId: mine }), celebration: null, on: '2026-11-01', from: [{ id: 'p_robin', name: 'Robin' }], sent: null },
      { wish: wish('r3', 'Une toupie', { personId: mine }), celebration: null, on: '2026-11-24', from: [], sent: null },
      { wish: wish('r2', 'Un ballon', { personId: kid ? mine : 'p_ada' }), celebration: null, on: '2026-11-23', from: [], sent: { text: 'Merci', on: '2026-11-24', by: kid ? null : { id: 'p_anne', name: 'Anne' } } },
    ],
    gave: kid ? [] : [{ wish: wish('g1', 'Un livre', { personId: 'p_robin' }), celebration: { id: 'c_noel', name: 'Noël' }, on: '2026-11-20', named: true }],
  };
};
const profile = { sizes: [{ label: 'Chaussures', value: '38' }], likes: ['Le jardin'], pleaseNo: ['Les bougies'], sizesUpdatedAt: '2026-10-01T00:00:00Z', likesUpdatedAt: '2026-10-01T00:00:00Z', pleaseNoUpdatedAt: null };
const pageOf = (person: typeof anne, keeps: boolean, wishes: Wish[]) => ({ shareUntil: null, reminder: null, person, keeps, celebrations: [noel], wishes, profile,
  questions: keeps ? null : [], ideas: keeps ? null : [], removed: [] });

let root: Root;
let routes: Record<string, unknown>;
beforeAll(async () => { await setLocale('fr'); });
afterAll(async () => { setReader({ kid: false }); await setLocale('en'); });
beforeEach(() => {
  setTimeZone('UTC'); setDeviceZone('UTC');
  root = createRoot(document.body.appendChild(document.createElement('div')));
  routes = {};
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    if (path.endsWith('/draw')) return { status: 200, ok: true, type: 'basic', json: async () => ({ budgetMinor: null }) };
    const body = path in routes ? routes[path] : path === '/notices' ? { notices: [], unread: 0 } : path === '/links' ? { links: [] } : path === '/push' ? { publicKey: null } : {};
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); setReader({ kid: false }); history.replaceState(null, '', '/'); });

const show = async (me: typeof anne, el: ReactElement) => {
  setReader({ kid: me.role === 'kid' });
  routes['/home'] = homeOf(me);
  // a kid approves nothing: the server counts nothing waiting for a kid's yes
  routes['/celebrations'] = { upcoming: me.role === 'kid' ? [{ ...noel, toApprove: 0 }, adas] : [noel, annes], past: [{ ...noel, id: 'c_old', name: 'Pâques', upcoming: false, draw: null }] };
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(me), reload: async () => undefined } }, h(AddingProvider, null, el, h(ConfirmHost)))));
  await wait();
};
const again = () => { act(() => root.unmount()); document.body.innerHTML = ''; root = createRoot(document.body.appendChild(document.createElement('div'))); };
const press = async (name: RegExp) => {
  const b = [...document.querySelectorAll<HTMLElement>('button, a')].find((x) => name.test(x.textContent ?? ''));
  if (!b) throw new Error(`no button ${name}`);
  await act(async () => { b.click(); }); await wait();
};
const shut = async () => { const d = document.querySelector<HTMLDialogElement>('dialog[open]'); if (d) await act(async () => { d.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }); await wait(); };

/** Every place a reader goes in a day, with what opens from it: each one's words checked by `check`. */
async function day(me: typeof anne, check: (where: string) => void) {
  const kid = me.role === 'kid';
  await show(me, h(MyWishes, {}));
  check('home');
  for (const list of ['c_noel', 'received', 'given', 'any']) {
    again(); await show(me, h(MyWishes, { list }));
    check(list);
    if (list === 'c_noel') { await press(/^Changer l’ordre/); check('reorder'); }
    if (list === 'received') { await press(/^Dire merci/); check('thanks'); }
  }
  again(); await show(me, h(WishForm, { personId: me.id, celebrations: [noel], onDone: () => undefined }));
  check('new wish');
  again(); await show(me, h(WishForm, { personId: me.id, celebrations: [noel], wish: wish('w1', 'Un puzzle', { personId: me.id, note: 'Mille pièces' }), onDone: () => undefined }));
  check('change a wish');
  again(); await show(me, h(WishForm, { personId: 'p_robin', celebrations: [noel], onDone: () => undefined }));
  check('suggest');
  routes['/people/p_robin'] = pageOf(robin, false, [wish('w5', 'Un vélo', { personId: 'p_robin', canEdit: false, celebrationId: 'c_noel' }), wish('w6', 'Un livre', { personId: 'p_robin', canEdit: false })]);
  routes['/people/p_ada'] = pageOf(ada, me.id === 'p_anne', [wish('w9', 'Un tambour', { personId: 'p_ada' })]);
  routes[`/people/${me.id}`] = pageOf(me, true, [wish('w7', 'Un puzzle', { personId: me.id, celebrationId: 'c_noel' }), wish('w8', 'Un bonnet', { personId: me.id })]);
  routes['/people/p_anne'] ??= pageOf(anne, false, []);
  again(); await show(me, h(Family));
  check('family');
  for (const id of ['p_robin', me.id, ...(kid ? [] : ['p_ada'])]) {
    again(); await show(me, h(Person, { id }));
    check(`person ${id}`);
    if (id === me.id) { await press(/^Modifier$/); check(`profile ${id}`); await shut(); }
    if (id === 'p_robin' && !kid) { await press(/^Retirer Robin/); check('remove Robin'); await shut(); }
    if (id === 'p_ada' && !kid) { await press(/^Déconnecter Ada/); check('sign Ada out'); await shut(); }
  }
  again(); await show(me, h(Celebrations));
  check('year');
  // its draw is 2.4's (draw.tsx): the page here has none
  routes['/celebrations/c_noel'] = { celebration: { ...noel, draw: null }, lists: [{ person: { id: me.id, name: me.name }, wishes: homeOf(me).wishes }, { person: { id: 'p_robin', name: 'Robin' }, wishes: [] }] };
  again(); await show(me, h(CelebrationView, { id: 'c_noel' }));
  check('Noël');
  const own = kid ? adas : annes;
  routes[`/celebrations/${own.id}`] = { celebration: own, lists: [{ person: { id: me.id, name: me.name }, wishes: [] }] };
  again(); await show(me, h(CelebrationView, { id: own.id }));
  check('own birthday');
  routes['/me/passkeys'] = { passkeys: [{ id: 'k1', label: 'iPhone', createdAt: '2026-10-01T00:00:00Z', lastUsedAt: '2026-11-25T00:00:00Z', backedUp: true, invitedBy: 'Robin' },
    { id: 'k2', label: 'Mac', createdAt: '2026-10-01T00:00:00Z', lastUsedAt: null, backedUp: true, invitedBy: null }] };
  again(); await show(me, h(You, { onSignOut: () => undefined }));
  check('passkeys');
  expect(document.body.textContent).toMatch(/Utilisée le 25\snov\./);
  await press(kid ? /^Me déconnecter partout/ : /^Se déconnecter partout/); check('everywhere'); await shut();
  await press(/^Retirer/); check('remove a passkey'); await shut();
}

describe('daily use in French (slice 2.3)', () => {
  it('knows enough English to notice it', () => {
    for (const w of ['wishes', 'thank', 'together', 'passkeys', 'year', 'list', 'drawn']) expect(ENGLISH.has(w), w).toBe(true);
  });

  it('a grown-up reads every page in French', async () => {
    await day(anne, (where) => expect(english(), where).toEqual([]));
  }, 20_000);

  it('a kid reads every page in French, said with "tu"', async () => {
    await day(ada, (where) => {
      expect(english(), where).toEqual([]);
      expect(formal(), where).toEqual([]);
    });
  }, 20_000);

  it('two birthdays on one day, each way it can stand', async () => {
    const s = { mine: annes.id, id: adas.id, name: 'L’anniversaire d’Ada', date: '2026-12-12', ours: ['p_anne'], theirs: ['p_robin'] };
    for (const [ask, both] of [['received', false], ['sent', false], ['none', false], ['none', true]] as const) {
      for (const theirs of [['p_robin'], ['p_ada']]) {
        again(); await show(anne, h(SameDayCard, { s: { ...s, ask, both, theirs }, onChanged: () => undefined }));
        expect(english(), `${ask} ${both} ${theirs}`).toEqual([]);
      }
    }
    again(); await show(anne, h(SameDayCard, { s: { ...s, ask: 'sent', both: false, ours: ['p_ada'], theirs: ['p_robin', 'p_anne'] }, onChanged: () => undefined }));
    expect(document.body.textContent).toContain('Robin et Anne ont reçu la proposition de fêter avec Ada');
    expect(document.body.textContent).toContain('Rien ne change tant que Robin et Anne n’ont pas dit oui.');
    again(); await show(anne, h(SameDayCard, { s: { ...s, ask: 'none', both: false, theirs: ['p_ada'] }, onChanged: () => undefined }));
    expect(document.body.textContent).toContain('Un parent d’Ada doit dire oui.');
    expect(document.body.textContent).toContain('Demander aux parents d’Ada');
    again(); await show(anne, h(SplitDay, { c: annes, onChanged: async () => undefined }));
    await press(/^Séparer en anniversaires/);
    expect(english()).toEqual([]);
  });

  it('writes whole sentences, never pieces put together', () => {
    expect(andMore(['Un cerf-volant', 'Un puzzle', 'Une lampe', 'Un bonnet'])).toBe('Un cerf-volant, Un puzzle et 2 autres');
    expect(andMore(['Un cerf-volant', 'Un puzzle'])).toBe('Un cerf-volant et Un puzzle');
    expect(comingLine(adas, 'p_ada')).toBe('Fête ses 8 ans dans 16 jours');
    expect(comingLine({ ...adas, birthdays: [{ personId: 'p_ada', turns: 1 }] }, 'p_ada')).toBe('Fête son premier anniversaire dans 16 jours');
    expect(comingLine({ ...adas, daysUntil: 40, nextDate: '2027-01-05', ownDate: '2027-01-05' }, 'p_ada', true)).toBe('Vous fêtez vos 8 ans le 5 janvier');
    expect(comingLine({ ...adas, nextDate: '2026-12-13' }, 'p_ada')).toBe('Fête dans 16 jours');
    expect(comingLine(noel, 'p_ada')).toBe('Noël dans 28 jours');
    const name = (id: string) => ({ [ids.a]: 'Anne', [ids.r]: 'Robin' })[id] ?? 'Quelqu’un';
    expect(listsWords({ name: 'x', people: ['p_robin', 'p_anne'], birthdays: [{ personId: 'p_robin', turns: null }, { personId: 'p_anne', turns: null }] }, 'p_ada', name).title).toBe('Ce qui ferait plaisir à Robin et Anne');
    expect(listsWords({ name: 'x', people: ['p_robin', 'p_ada'], birthdays: [{ personId: 'p_robin', turns: null }, { personId: 'p_ada', turns: null }] }, 'p_ada', name).title).toBe('Ce qui vous ferait plaisir, à vous et à Robin');
    // twins on one birthday: a kid reads it with "toi", and no "vous", the plural one included (final review)
    setReader({ kid: true });
    expect(listsWords({ name: 'x', people: ['p_robin', 'p_ada'], birthdays: [{ personId: 'p_robin', turns: null }, { personId: 'p_ada', turns: null }] }, 'p_ada', name).title).toBe('Ce qui ferait plaisir à toi et à Robin');
    setReader({ kid: false });
  });

  // final review: the line under a celebration's day was put together, its first part lowercased and the whole line's
  // first letter raised, which a language whose nouns keep a capital (German) cannot survive
  it('the line under a celebration\'s day changes no letter\'s case: the part that opens it has its own form', async () => {
    expect(moreLine(noel, '', 'p_anne')).toBe('Reykjavík, chaque année, Robin reçoit');
    expect(moreLine({ ...noel, place: null, host: { id: 'p_anne', name: 'Anne' } }, '', 'p_anne')).toBe('Chaque année, vous recevez');
    expect(moreLine({ ...noel, place: null, recurrence: 'once', host: { id: 'p_anne', name: 'Anne' } } as Celebration, '', 'p_anne')).toBe('Vous recevez');
    expect(moreLine({ ...noel, place: 'chez nous' }, 'Fête ses 8 ans', 'p_anne')).toBe('Fête ses 8 ans, chez nous, chaque année, Robin reçoit');
    setReader({ kid: true });
    expect(moreLine({ ...noel, place: null, host: { id: 'p_ada', name: 'Ada' } }, '', 'p_ada')).toBe('Chaque année, tu reçois');
    setReader({ kid: false });
    await setLocale('en');
    try {
      expect(moreLine({ ...noel, place: null, host: { id: 'p_anne', name: 'Anne' } }, '', 'p_anne')).toBe('Every year, you host');
      expect(moreLine({ ...noel, place: null, recurrence: 'once', host: null } as Celebration, 'Turns 8', 'p_anne')).toBe('Turns 8');
      // the pseudo-locale's capitals are accented letters: lowercasing the age part would show here
      await setLocale('pseudo');
      routes['/celebrations/c_p_ada'] = { celebration: { ...adas, recurrence: 'yearly' }, lists: [] };
      await show(anne, h(CelebrationView, { id: 'c_p_ada' }));
      expect(document.querySelector('.ks-block-title .ks-regular')?.textContent).toBe(`${t('birthday.turns', { age: 8 })}, ${t('year.everyYear', { first: 'no' })}`);
    } finally { await setLocale('fr'); }
  });

  // final review: the plus's words are written by AddingProvider, so a language switch draws them again
  it('the plus changes language with the page', async () => {
    await setLocale('en');
    try {
      const Label = () => h('span', { id: 'plus' }, useAdding().plus.label);
      act(() => root.render(h(LocaleProvider, null, h(HouseholdContext.Provider, { value: { household: household(anne), reload: async () => undefined } }, h(AddingProvider, null, h(Label))))));
      await wait();
      expect(document.getElementById('plus')?.textContent).toBe('Add');
      await act(async () => { await setLocale('fr'); });
      expect(document.getElementById('plus')?.textContent).toBe('Ajouter');
    } finally { await setLocale('fr'); }
  });
});
