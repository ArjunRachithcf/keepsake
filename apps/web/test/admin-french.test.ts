// @vitest-environment happy-dom
// Slice 2.4 (the extraction sweep, part 4): hosting and admin in French with no English word. Family settings (on its
// own and under an edge), with a reset asked about and the sheet's import read through; a celebration's draw (the
// host's part, its options, everyone's state and one's own card); the day to celebrate on (asked, answered, the
// answers and the planner's steps); a guest link made and read; a celebration's form; adding a child. What is shown and
// what a screen reader hears is checked word by word against English, as the guest journey's test does
// (guest-french.test.ts); a kid reading their draw or answering a day is never said "vous", "votre" or "vos".
import { act, createElement as h, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '@keepsake/i18n';
import { fr } from '@keepsake/i18n/locales/fr';
import type { Celebration, DayPlan, Draw, GuestLink, Household, ImportPlan } from '../src/api';
import { CelebrationForm } from '../src/celebration-form';
import { AddChild, KidSignIn } from '../src/child';
import { DaySection } from '../src/days';
import { DrawCard, DrawForm, DrawRest } from '../src/draw';
import { addDays, setDeviceZone, setTimeZone, houseToday } from '../src/format';
import { HouseholdContext } from '../src/household';
import { LocaleProvider, setLocale, setReader } from '../src/i18n';
import { LinksList, ShareLinks } from '../src/links';
import { SHEET } from '../src/import';
import { LANGUAGES } from '@keepsake/contracts';
import { HouseholdPage } from '../src/pages/HouseholdPage';
import { dismissToast } from '../src/toast';
import { ConfirmHost } from '../src/ui';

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
 * The words of what a page shows and says (a dialog's too). Left out: the currencies and languages a box lists (codes,
 * and each language's own name, "English"); and the sheet's own names, which the import writes as the file has them
 * ("Gift List", its columns).
 */
function pageWords(): string[] {
  const body = document.body.cloneNode(true) as HTMLElement;
  for (const o of body.querySelectorAll('option')) if (/^[A-Z]{3}$/.test(o.getAttribute('value') ?? '') || LANGUAGES.includes(o.getAttribute('value') as never)) o.remove();
  const said = [...body.querySelectorAll('[aria-label], [title], [placeholder], [alt]')]
    .flatMap((e) => ['aria-label', 'title', 'placeholder', 'alt'].map((a) => e.getAttribute(a) ?? ''));
  let all = [body.textContent ?? '', ...said].join(' ');
  for (const v of Object.values(SHEET)) all = all.split(v).join(' ');
  return words(all);
}
const english = () => [...new Set(pageWords().filter((w) => ENGLISH.has(w)))];
/** "vous", "votre", "vos": the adult register, never said to a kid. */
const formal = () => [...new Set(pageWords().filter((w) => ['vous', 'votre', 'vos', 'vôtre'].includes(w)))];

const anne = { id: 'p_anne', name: 'Anne', role: 'admin', managers: [], signsIn: true, setsBirthday: true, canRemove: false, birthday: '1985-03-12', opened: 'recently' };
const robin = { id: 'p_robin', name: 'Robin', role: 'adult', managers: [], signsIn: true, setsBirthday: false, canRemove: true, birthday: null, opened: 'longAgo' };
const leo = { id: 'p_leo', name: 'Léo', role: 'adult', managers: [], signsIn: false, setsBirthday: false, canRemove: true, birthday: null,
  invite: { createdAt: '2026-11-20T10:00:00Z', expiresAt: '2026-12-04T10:00:00Z' } };
const ada = { id: 'p_ada', name: 'Ada', role: 'kid', managers: ['p_anne'], signsIn: false, setsBirthday: false, canRemove: true, birthday: '2018-12-12' };
const sam = { id: 'p_sam', name: 'Sam', role: 'adult', managers: [], signsIn: true, setsBirthday: false, canRemove: true, birthday: null };
const people = [anne, robin, leo, ada, sam];
const household = (me: { id: string; role: string } = anne, over: Record<string, unknown> = {}) => ({
  me, people, currency: 'CHF', amounts: 3, addFromLink: true, mode: 'standalone', timeZone: 'UTC', placeName: null, edgeName: null, guestLinks: true, ...over,
}) as unknown as Household;

const NOW = new Date().toISOString();
const link = (over: Partial<GuestLink> = {}): GuestLink => ({
  id: 'l_1', kind: 'share', label: 'Marraine', guestName: 'Marraine Inès', person: { id: 'p_ada', name: 'Ada' }, celebration: null, lastDay: null,
  createdAt: NOW, openedAt: NOW, secondOpenedAt: NOW, revokedAt: null, reissuedAt: NOW, reissueCount: 2, endsAt: new Date(Date.now() + 9 * 86_400_000).toISOString(), maxOpens: 20,
  opensUsed: 3, ended: null, askedOn: null, until: { day: addDays(houseToday(), 7), celebration: 'L’anniversaire d’Ada', soon: [] }, holds: 1,
  madeBy: { id: 'p_robin', name: 'Robin' }, revokedBy: null, language: 'fr', currency: null, ...over,
});
const links = [
  link(),
  link({ id: 'l_2', label: 'Les voisins', ended: 'time', endsAt: new Date(Date.now() - 86_400_000).toISOString(), askedOn: null, holds: 2 }),
  link({ id: 'l_3', kind: 'draw', label: 'Cousine Zoé', person: null, celebration: { id: 'c_noel', name: 'Père Noël secret' }, lastDay: addDays(houseToday(), 20), revokedAt: NOW,
    revokedBy: { id: 'p_anne', name: 'Anne' }, holds: 0 }),
];

const plan: ImportPlan = {
  rows: 9, wishes: 5, claims: 2, ready: true,
  people: [{ name: 'Anne', personId: 'p_anne', status: 'matched', rows: 4 }, { name: 'Mamie', personId: null, status: 'unmapped', rows: 3 }, { name: 'Tonton', personId: null, status: 'skipped', rows: 1 }],
  occasions: [{ name: 'Noël', celebrationId: null, status: 'any', rows: 6 }],
  buyers: [{ name: 'Inconnu', personId: null, rows: 1 }],
  skipped: [{ row: 7, reason: 'no_item' }, { row: 9, reason: 'person_skipped' }],
  warnings: [{ row: 3, kind: 'link_dropped' }, { row: 4, kind: 'buyer_unknown' }],
} as unknown as ImportPlan;

let root: Root;
let routes: Record<string, unknown>;
beforeAll(async () => { await setLocale('fr'); });
afterAll(async () => { setReader({ kid: false }); await setLocale('en'); });
beforeEach(() => {
  setTimeZone('UTC'); setDeviceZone('UTC');
  root = createRoot(document.body.appendChild(document.createElement('div')));
  routes = { '/links': { links }, '/celebrations': { upcoming: [], past: [] }, '/import/dry-run': plan };
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    const body = path in routes ? routes[path] : {};
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); setReader({ kid: false }); dismissToast(); });

const show = async (el: ReactElement, hh = household()) => {
  setReader({ kid: hh.me.role === 'kid' });
  await act(async () => { root.render(h(HouseholdContext.Provider, { value: { household: hh, reload: async () => undefined } }, h(ConfirmHost, null, el))); });
  await wait();
};
const button = (name: string | RegExp) => {
  const b = [...document.querySelectorAll('button')].find((x) => (typeof name === 'string' ? x.textContent?.trim() === name : name.test(x.textContent ?? '')));
  if (!b) throw new Error(`no button ${name}`);
  return b as HTMLButtonElement;
};
const press = async (name: string | RegExp) => { await act(async () => { button(name).click(); }); await wait(); };
const text = () => (document.body.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');
/**
 * A day asked about with one day to answer for: who said yes to it and who has not answered yet. The reader says yes or
 * is still to answer alongside two others, so the answers list them and "you" in one list.
 */
const asked = (askedIds: string[], yes: string[], waiting: string[], canManage = false, maybe: string[] = []) => {
  const day = { id: 'd1', hidden: false, kids: true, open: true, askedBy: { id: 'p_robin', name: 'Robin' }, canManage, chosen: null, asked: askedIds, waiting,
    reminded: false, answersFor: [], options: [{ id: 'o1', date: addDays(houseToday(), 10), from: null, to: null, yes, maybe, no: [] }] } as unknown as DayPlan;
  return { id: 'c1', name: 'Nouvel An', plans: [day], canPlan: canManage, birthdays: [], ownDate: addDays(houseToday(), 12), recurrence: 'once', people: askedIds, draw: null } as unknown as Celebration;
};
const answers = async (c: Celebration, hh: Household, see: string) => {
  act(() => root.unmount());
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await show(h(DaySection, { c, onChanged: async () => undefined }), hh);
  await press(see);
};

describe('hosting and admin in French (slice 2.4)', () => {
  it('knows enough English to notice it', () => {
    for (const w of ['draw', 'link', 'guest', 'import', 'answers', 'reset', 'passkeys', 'child', 'celebrate']) expect(ENGLISH.has(w), w).toBe(true);
  });

  it('Family settings: the people, their links and buttons, every guest link and the import, and a reset asked about', async () => {
    await show(h(HouseholdPage));
    expect(english()).toEqual([]);
    expect(text()).toContain('Lien créé le 20 nov., valable jusqu’au 4 déc.');
    expect(text()).toContain('Les voisins');
    expect(text()).toContain('Terminé hier · 2 cadeaux toujours réservés');
    // a link's row opened shows its story
    await act(async () => { document.querySelector<HTMLButtonElement>('li[data-row="l_1"] .ks-link-row')!.click(); });
    await wait();
    expect(text()).toMatch(/ouvert aujourd’hui sous le nom « Marraine Inès » · sur un deuxième appareil aujourd’hui · nouvelle adresse aujourd’hui \(2 jusqu’ici\) · créé le/);
    expect(english()).toEqual([]);
    await press(/^Réinitialiser les clés/);
    expect(text()).toContain('Réinitialiser les clés d’accès de Robin ?');
    expect(english()).toEqual([]);
    await press('Pas maintenant');
    await press(/^Arrêter/);
    expect(text()).toContain('Arrêter le lien pour « Marraine » ?');
    expect(text()).toContain('Ce que la personne avait seulement dit offrir redevient libre pour les autres.');
    expect(english()).toEqual([]);
  });

  it('a reset asked about says so in the language the reader switches to while it shows', async () => {
    routes['/people/p_robin/passkeys/reset'] = { state: 'asked', waitsFor: 'a_day', notBefore: null, approvedBy: null };
    // as in the app, whatever reads useLocale() under LocaleProvider draws again when the language changes
    await show(h(LocaleProvider, null, h(HouseholdPage)));
    await press(/^Réinitialiser les clés/);
    await act(async () => { document.querySelector<HTMLButtonElement>('.btn-danger')!.click(); });
    await wait();
    expect(text()).toContain('Demandé : appuyez de nouveau sur Réinitialiser les clés dès demain');
    try {
      await act(async () => { await setLocale('en'); });
      await wait();
      expect(text()).toContain('Asked: press Reset passkeys again from tomorrow');
      expect(text()).not.toContain('Demandé');
    } finally {
      await act(async () => { await setLocale('fr'); });
    }
  });

  it('Family settings under an edge: inviting there, and no sign-in links', async () => {
    await show(h(HouseholdPage), household(anne, { mode: 'edge', edgeName: 'HomersLab', inviteUrl: 'https://auth.example.test/if/flow/invite/' }));
    expect(english()).toEqual([]);
    expect(text()).toContain('Les personnes et les rôles viennent de HomersLab.');
    expect(text()).toContain('Inviter quelqu’un');
  });

  it('the sheet\'s import: the dry run, what is left out and changed, and the question before it imports', async () => {
    await show(h(HouseholdPage));
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [new File(['Person,Item\nAnne,Un livre\n'], 'cadeaux.csv', { type: 'text/csv' })] });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    await wait(60);
    expect(text()).toContain('9 lignes : 5 souhaits, 2 réservations, 2 lignes laissées de côté');
    expect(text()).toContain('Laissées de côté : 1 sans article et 1 dont la personne est ignorée (lignes 7, 9).');
    expect(text()).toContain('Les noms « Bought by » qui ne correspondent à personne ne font aucune réservation : Inconnu.');
    expect(english()).toEqual([]);
    await press('Importer 5 souhaits et 2 réservations…');
    expect(text()).toContain('Les lignes de Tonton, comme vous l’avez choisi');
    expect(english()).toEqual([]);
  });

  const noel = { id: 'c_noel', name: 'Père Noël secret', people: ['p_anne', 'p_robin', 'p_leo', 'p_ada', 'p_sam'], nextDate: addDays(houseToday(), 20), date: addDays(houseToday(), 20),
    upcoming: true, host: { id: 'p_anne', name: 'Anne' }, recurrence: 'yearly', birthdays: [], draw: { mine: 'ready', drawn: true, opened: 2, total: 5 } } as unknown as Celebration;
  const draw = (over: Partial<Draw> = {}) => ({
    celebrationId: 'c_noel', year: 2026, on: noel.nextDate, budgetMinor: 3000, kidsDraw: true, notLastYear: true, drawTogetherAt: null, revealOn: addDays(houseToday(), 21),
    people: people.map((p) => ({ id: p.id, name: p.name })), guests: ['Cousine Zoé'], exclusions: [[{ id: 'p_anne', name: 'Anne' }, { id: 'p_robin', name: 'Robin' }]],
    drawn: true, drawnAt: '2026-11-26T10:00:00Z', redrawnAt: null, opened: 2, total: 6, over: false, revealed: true, canManage: true, canRedraw: true,
    mine: null, pairs: [{ giver: { id: 'p_anne', name: 'Anne' }, receiver: null }], ...over,
  }) as unknown as Draw;
  const state = (d: Draw) => ({ draw: d, setDraw: () => undefined, error: null, setError: () => undefined, load: async () => undefined, url: '/celebrations/c_noel/draw' });

  it('a draw: the host\'s part, who drew whom, the guests by link, and its options', async () => {
    await show(h(DrawRest, { ...state(draw()), celebration: noel, onChanged: () => undefined }));
    expect(text()).toContain('2 sur 6 ont ouvert leur tirage');
    expect(text()).toContain('Anne et Robin · visible par vous seulement');
    expect(text()).toContain('Anne → une personne partie');
    expect(english()).toEqual([]);
    await press('Options');
    expect(english()).toEqual([]);
    await press('Refaire le tirage');
    expect(text()).toContain('Tirer les noms à nouveau ?');
    expect(english()).toEqual([]);
  });

  it('a new draw\'s sheet, and a celebration\'s form with its draw', async () => {
    await show(h(DrawForm, { celebration: noel, onDone: () => undefined }));
    expect(english()).toEqual([]);
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    await show(h(CelebrationForm, { onDone: () => undefined }));
    expect(text()).toContain('Noël');
    expect(text()).toContain('Père Noël secret');
    await press('Père Noël secret');
    expect(english()).toEqual([]);
  });

  it('the day to celebrate on: asked, answered, the answers, and the planner\'s steps', async () => {
    const option = (id: string, date: string, from: string | null, to: string | null, yes: string[], maybe: string[] = [], no: string[] = []) => ({ id, date, from, to, yes, maybe, no });
    const day = { id: 'd1', hidden: false, kids: true, open: true, askedBy: { id: 'p_robin', name: 'Robin' }, canManage: true, chosen: null,
      asked: ['p_anne', 'p_robin', 'p_leo', 'p_sam'], waiting: ['p_anne', 'p_leo'], reminded: false, answersFor: ['p_anne'],
      options: [option('o1', addDays(houseToday(), 10), '15:00', '18:00', ['p_robin', 'p_sam']), option('o2', addDays(houseToday(), 11), null, null, ['p_robin'], ['p_sam'], [])] } as unknown as DayPlan;
    const c = { id: 'c1', name: 'Nouvel An', plans: [day], canPlan: true, birthdays: [], ownDate: addDays(houseToday(), 12), recurrence: 'once', people: ['p_anne', 'p_robin'], draw: null } as unknown as Celebration;
    await show(h(DaySection, { c, onChanged: async () => undefined }));
    expect(text()).toContain('Robin a demandé pour 2 jours. 2 sur 4 ont répondu.');
    expect(english()).toEqual([]);
    await press('Dire quand vous pouvez venir');
    expect(english()).toEqual([]);
    await act(async () => { document.querySelector<HTMLButtonElement>('dialog button[aria-label="Retour"], dialog button[aria-label="Fermer"]')!.click(); });
    await wait();
    await press('Voir les réponses');
    expect(text()).toMatch(/Robin et Sam peuvent/);
    expect(english()).toEqual([]);
    await press('Changer la question');
    expect(english()).toEqual([]);
    await press(/^Suivant/);
    expect(english()).toEqual([]);
  });

  it('the answers name the reader last in the same list as the others: "Robin, Sam et vous", never "et … et vous"', async () => {
    await answers(asked(['p_anne', 'p_robin', 'p_sam', 'p_leo'], ['p_robin', 'p_sam', 'p_anne'], ['p_leo']), household(), 'Voir les réponses');
    expect(text()).toContain('Robin, Sam et vous pouvez');
    await answers(asked(['p_anne', 'p_robin', 'p_sam', 'p_leo'], ['p_robin'], ['p_leo', 'p_sam', 'p_anne']), household(), 'Voir les réponses');
    expect(text()).toContain('Léo, Sam et vous n’avez pas encore répondu.');
    expect(english()).toEqual([]);
    await setLocale('en');
    try {
      await answers(asked(['p_anne', 'p_robin', 'p_sam', 'p_leo'], ['p_robin', 'p_sam', 'p_anne'], ['p_leo']), household(), 'See the answers');
      expect(text()).toContain('Robin, Sam and you can');
      expect(text()).not.toMatch(/and \S+ and you/);
      await answers(asked(['p_anne', 'p_robin', 'p_sam', 'p_leo'], ['p_robin'], ['p_leo', 'p_sam', 'p_anne']), household(), 'See the answers');
      expect(text()).toContain('Léo, Sam and you have not yet.');
    } finally { await setLocale('fr'); }
  });

  it('the reader\'s own maybe reads "peut-être pour vous" ("pour toi" to a kid), never "Vous peut-être"', async () => {
    await answers(asked(['p_anne', 'p_robin', 'p_sam'], ['p_robin'], ['p_sam'], false, ['p_anne']), household(), 'Voir les réponses');
    expect(text()).toContain('peut-être pour vous');
    expect(text()).not.toMatch(/vous peut-être/i);
    await answers(asked(['p_ada', 'p_robin', 'p_sam'], ['p_robin'], ['p_sam'], false, ['p_ada']), household(ada), 'Voir les réponses');
    expect(text()).toContain('peut-être pour toi');
    expect(text()).not.toMatch(/toi peut-être/i);
    expect(formal()).toEqual([]);
  });

  it('a link whose opens are used up: "Son unique ouverture" for a link that opened once, not "Les 1 ouvertures"', async () => {
    routes['/links'] = { links: [link({ id: 'l_9', ended: 'opens', maxOpens: 1, opensUsed: 1, holds: 0 }), link({ id: 'l_8', label: 'Les cousins', ended: 'opens', maxOpens: 5, opensUsed: 5, holds: 0 })] };
    await show(h(LinksList, { plain: true, title: 'Liens' }));
    expect(text()).toContain('Son unique ouverture est utilisée');
    expect(text()).toContain('Les 5 ouvertures sont utilisées');
    expect(text()).not.toContain('Les 1 ');
    await setLocale('en');
    try {
      act(() => root.unmount());
      root = createRoot(document.body.appendChild(document.createElement('div')));
      await show(h(LinksList, { plain: true, title: 'Links' }));
      expect(text()).toContain('Its one open is used');
      expect(text()).toContain('All 5 opens are used');
    } finally { await setLocale('fr'); }
  });

  it('a guest link made: how long it works, its language and currency, then the address once', async () => {
    await show(h(ShareLinks, { personId: 'p_ada', name: 'Ada', usual: { day: addDays(houseToday(), 7), celebration: 'L’anniversaire d’Ada', soon: [] } }));
    expect(english()).toEqual([]);
    await press('Créer un lien');
    expect(english()).toEqual([]);
    const own = [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].at(-1)!;
    await act(async () => { own.click(); });
    expect(text()).toContain('Il marche pendant');
    expect(english()).toEqual([]);
  });

  it('adding a child, and a kid\'s own sign-in', async () => {
    await show(h(AddChild, { open: true, onClose: () => undefined, onAdded: () => undefined }));
    expect(english()).toEqual([]);
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    await show(h(KidSignIn, { kid: { ...ada, invite: { createdAt: NOW, expiresAt: addDays(houseToday(), 7) } } as never, onChanged: () => undefined }));
    expect(text()).toContain('Un lien attend Ada, jusqu’au');
    expect(english()).toEqual([]);
  });
});

describe('a kid reads their draw and answers a day with "tu" (slice 2.4)', () => {
  const kid = { ...ada, id: 'p_ada' };
  const mine = (over = {}) => ({ opened: false, canOpen: true, receiver: null, receiverGuest: false, unreadable: false, sealed: false, ...over });
  const noel = { id: 'c_noel', name: 'Père Noël secret', people: ['p_anne', 'p_ada', 'p_robin', 'p_sam'], nextDate: addDays(houseToday(), 20), upcoming: true,
    host: { id: 'p_anne', name: 'Anne' }, recurrence: 'yearly', birthdays: [], draw: { mine: 'ready', drawn: true, opened: 1, total: 4 } } as unknown as Celebration;
  const draw = (m: ReturnType<typeof mine>, over = {}) => ({ celebrationId: 'c_noel', year: 2026, on: noel.nextDate, budgetMinor: null, kidsDraw: true, notLastYear: false,
    drawTogetherAt: null, revealOn: null, people: [], guests: [], exclusions: null, drawn: true, drawnAt: NOW, redrawnAt: NOW, opened: 1, total: 4, over: false,
    revealed: false, canManage: false, canRedraw: false, mine: m, pairs: null, ...over }) as unknown as Draw;
  const card = (d: Draw) => h(DrawCard, { draw: d, setDraw: () => undefined, error: null, setError: () => undefined, load: async () => undefined, url: '/celebrations/c_noel/draw', celebration: noel, onChanged: () => undefined });

  it('the draw: drawn again, ready to open, and the person who left', async () => {
    await show(card(draw(mine())), household(kid));
    expect(text()).toContain('Ta personne a peut-être changé.');
    expect(formal()).toEqual([]);
    expect(english()).toEqual([]);
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    await show(card(draw(mine({ opened: true, canOpen: false }), { redrawnAt: null })), household(kid));
    expect(text()).toContain('La personne que tu as tirée ne fait plus partie de la famille.');
    expect(formal()).toEqual([]);
  });

  it('everyone\'s state of the draw, as a kid in it sees it', async () => {
    await show(h(DrawRest, { draw: draw(mine(), { canManage: false }), setDraw: () => undefined, error: null, setError: () => undefined, load: async () => undefined,
      url: '/celebrations/c_noel/draw', celebration: noel, onChanged: () => undefined }), household(kid));
    expect(text()).toContain('Anne a tiré les noms');
    expect(formal()).toEqual([]);
    expect(english()).toEqual([]);
  });

  it('a day: asked, then answered', async () => {
    const day = { id: 'd1', hidden: false, kids: true, open: true, askedBy: { id: 'p_anne', name: 'Anne' }, canManage: false, chosen: null,
      asked: ['p_anne', 'p_ada', 'p_sam'], waiting: ['p_ada'], reminded: false, answersFor: ['p_ada'],
      options: [{ id: 'o1', date: addDays(houseToday(), 10), from: '12:00', to: '15:00', yes: ['p_anne'], maybe: [], no: [] }] } as unknown as DayPlan;
    const c = { id: 'c1', name: 'Nouvel An', plans: [day], canPlan: false, birthdays: [], ownDate: addDays(houseToday(), 12), recurrence: 'once', people: ['p_anne', 'p_ada'], draw: null } as unknown as Celebration;
    await show(h(DaySection, { c, onChanged: async () => undefined }), household(kid));
    expect(text()).toContain('Quels jours peux-tu venir ?');
    expect(formal()).toEqual([]);
    await press('Dire quand tu peux venir');
    expect(text()).toContain('Tu peux les changer jusqu’au choix d’Anne.');
    expect(formal()).toEqual([]);
    expect(english()).toEqual([]);
  });

  it('the answers: "Anne, Sam et toi pouvez", and what suits most said to a kid', async () => {
    await answers(asked(['p_anne', 'p_ada', 'p_sam', 'p_robin'], ['p_anne', 'p_sam', 'p_ada'], ['p_robin']), household(kid), 'Voir les réponses');
    expect(text()).toContain('Anne, Sam et toi pouvez');
    expect(formal()).toEqual([]);
    expect(english()).toEqual([]);
    await answers(asked(['p_anne', 'p_ada', 'p_sam', 'p_robin'], ['p_robin'], ['p_ada', 'p_anne', 'p_sam']), household(kid), 'Voir les réponses');
    expect(text()).toContain('Anne, Sam et toi n’avez pas encore répondu.');
    expect(formal()).toEqual([]);
  });

  it('a day chosen: their own birthday moved, and a day kept from someone else', async () => {
    const chosen = (birthday: string, hidden: boolean) => {
      const own = addDays(houseToday(), 12), on = addDays(houseToday(), 14);
      const day = { id: 'd1', hidden, kids: true, open: false, askedBy: { id: 'p_anne', name: 'Anne' }, canManage: false, chosen: { date: on, from: null, to: null },
        asked: [], waiting: [], reminded: false, answersFor: [], options: [] } as unknown as DayPlan;
      return { id: 'c1', name: 'Anniversaire', plans: [day], canPlan: false, birthdays: [{ personId: birthday, turns: 9 }], ownDate: own, nextDate: on, recurrence: 'yearly',
        people: ['p_anne', 'p_ada', 'p_sam'], draw: null } as unknown as Celebration;
    };
    await show(h(DaySection, { c: chosen('p_ada', false), onChanged: async () => undefined }), household(kid));
    expect(text()).toContain('Tu vois ce que tu as reçu dès');
    expect(formal()).toEqual([]);
    expect(english()).toEqual([]);
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    await show(h(DaySection, { c: chosen('p_sam', true), onChanged: async () => undefined }), household(kid));
    expect(text()).toContain('Caché à Sam : à toi de le dire quand tu veux.');
    expect(formal()).toEqual([]);
    expect(english()).toEqual([]);
  });

  it('the draw: waiting on a new sign-in, then their person shown', async () => {
    await show(card(draw(mine({ canOpen: false, sealed: true }), { redrawnAt: null })), household(kid));
    expect(text()).toContain('Il s’ouvre une fois ta nouvelle connexion confirmée.');
    expect(formal()).toEqual([]);
    expect(english()).toEqual([]);
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    await show(card(draw(mine({ opened: true, canOpen: false, receiver: { id: 'p_sam', name: 'Sam' } }), { redrawnAt: null, budgetMinor: 3000 })), household(kid));
    await act(async () => { document.querySelector<HTMLButtonElement>('button.ks-hold')!.click(); });
    await wait();
    expect(text()).toContain('Pour « Père Noël secret », tu offres à');
    expect(text()).toContain('Ce nom n’est visible que pour toi.');
    expect(formal()).toEqual([]);
    expect(english()).toEqual([]);
  });
});
