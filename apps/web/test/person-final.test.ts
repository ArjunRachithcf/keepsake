// @vitest-environment happy-dom
// The person page's final structure (slice 4.9, Family review "Person page", answer 5): in order, the header with
// their next day, the line on who sees what, their wishes with the chips, sizes and likes, "More for givers" (asking,
// ideas, Remind me, links, parcels; shut on a phone, open wider) and "Manage {name}" for whoever keeps them and the
// admins (parents, birthday, photos, sign-in, circles, what they see, and removing them last under a heading of its
// own); parts with nothing in them are not drawn; a kid's rows open a wish to read, with a way to note "I'm making or
// buying this"; the coloured header still closes the page, and the back button says "Family" on a phone too.
import { act, createElement as h, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskedQuestion, Celebration, GuestLink, Household, Notice, Wish } from '../src/api';
import { AddingProvider } from '../src/adding';
import { HouseholdContext } from '../src/household';
import { setLocale, setReader } from '../src/i18n';
import { NoticesGroup } from '../src/notify';
import { Person } from '../src/pages/Person';
import { ConfirmHost } from '../src/ui';
import { all } from './css-rules';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const person = (id: string, name: string, role: 'admin' | 'adult' | 'kid', over: Record<string, unknown> = {}) =>
  ({ id, name, role, managers: [], signsIn: true, birthday: null, setsBirthday: false, letsPhotos: false, ownPhotos: false, canRemove: false, canInvite: false, ...over });
const anne = person('p_anne', 'Anne', 'admin');
const robin = person('p_robin', 'Robin', 'adult');
const leo = person('p_leo', 'Léo', 'adult');
const ada = person('p_ada', 'Ada', 'kid', { managers: ['p_anne', 'p_robin'], signsIn: false });
const tom = person('p_tom', 'Tom', 'kid', { managers: ['p_robin'], signsIn: true });
type P = ReturnType<typeof person>;
const people = [anne, robin, leo, ada, tom];
const household = (me: P) => ({ me, people, currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'UTC', placeName: null }) as unknown as Household;
const wish = (id: string, name: string, over: Record<string, unknown> = {}) =>
  ({ id, personId: 'p_robin', celebrationId: null, name, link: null, priceMinor: null, priceCurrency: null, quantity: 1, note: null, mostWanted: false,
    picture: null, state: 'listed', addedBy: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', canEdit: false, canApprove: false, ...over }) as unknown as Wish;
const xmas = { id: 'c_xmas', name: 'Christmas', autoName: false, date: '2026-12-25', nextDate: '2027-12-25', ownDate: '2026-12-25', time: null, canPlan: false,
  plans: [], daysUntil: 300, upcoming: true, place: null, poster: null, recurrence: 'yearly', birthdays: [], sameDay: [], canSplit: false, host: null,
  people: ['p_anne', 'p_robin', 'p_leo', 'p_ada', 'p_tom'], toApprove: 0, canEdit: false, draw: null } as unknown as Celebration;
const question = { id: 'q1', text: 'Which size?', on: '2026-12-20', state: 'open', answer: null, wish: null, mine: false, arrivesAt: null } as unknown as AskedQuestion;
const profile = (over: Record<string, unknown> = {}) => ({ sizes: [], likes: [], pleaseNo: [], sizesUpdatedAt: null, likesUpdatedAt: null, pleaseNoUpdatedAt: null, ...over });
const page = (p: P, over: Record<string, unknown> = {}) => ({ shareUntil: null, reminder: null, person: p, profile: profile(), celebrations: [xmas], wishes: [], keeps: false, ...over });

let root: Root;
let routes: Record<string, unknown>;
let phone: boolean;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  phone = false;
  routes = { '/celebrations': { upcoming: [xmas], past: [] } };
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    const body = path in routes ? routes[path] : path === '/links' ? { links: [] } : path === '/notices' ? { notices: [], unread: 0 } : {};
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
  // a phone's screen where a test says so (the 640 px of the page's rules), else a desktop's
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 640px)' ? phone : false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(async () => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); setReader({ kid: false }); await setLocale('en'); });
const show = async (me: P, id: string): Promise<string> => {
  setReader({ kid: me.role === 'kid' });
  const el: ReactElement = h(HouseholdContext.Provider, { value: { household: household(me), reload: async () => undefined } }, h(ConfirmHost, null, h(AddingProvider, null, h(Person, { id }))));
  act(() => root.render(el));
  await wait(30);
  return document.body.textContent ?? '';
};
const part = (cls: string) => document.querySelector<HTMLElement>(`.ks-part.${cls}`);
const headsIn = (el: Element | null) => [...el?.querySelectorAll('.ks-part-body .group-head h3') ?? []].map((x) => x.textContent);
const press = async (el: Element) => { await act(async () => { (el as HTMLElement).click(); }); await wait(10); };
const follows = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('the order of the page', () => {
  it('is the line on who sees what, the list, sizes and likes, "More for givers", then "Manage Ada"', async () => {
    routes['/people/p_ada'] = page({ ...ada, setsBirthday: true, letsPhotos: true, canRemove: true },
      { keeps: true, questions: [question], wishes: [wish('w1', 'A kite', { personId: 'p_ada' })], profile: profile({ likes: ['Kites'] }) });
    await show(anne, 'p_ada');
    const privacy = document.querySelector('.ks-privacy')!;
    const list = document.querySelector('.ks-wish')!;
    const sizes = [...document.querySelectorAll('.group-head h2')].find((x) => x.textContent === 'Sizes and likes')!;
    const more = part('ks-more')!, manage = part('ks-manage')!;
    expect(follows(privacy, list) && follows(list, sizes) && follows(sizes, more) && follows(more, manage)).toBe(true);
    // the two parts' own headings, and their groups' one level below
    expect(more.querySelector(':scope > h2')!.textContent).toBe('More for givers');
    expect(manage.querySelector(':scope > h2')!.textContent).toBe('Manage Ada');
    expect(headsIn(more)).toEqual(['Questions and answers', 'Remind me', 'Shared by link']);
    expect(headsIn(manage)).toEqual(['Parents', 'Birthday', 'Photos', 'Language', 'What Ada sees', 'Remove from the family']);
  });

  it('removes them last, under a heading of its own, with what it does said beside it', async () => {
    routes['/people/p_robin'] = page({ ...robin, canRemove: true });
    await show(anne, 'p_robin');
    const groups = [...part('ks-manage')!.querySelectorAll('.ks-section')];
    const last = groups[groups.length - 1]!;
    expect(last.querySelector('h3')!.textContent).toBe('Remove from the family');
    expect(last.querySelector('.btn-destructive')!.textContent).toBe('Remove Robin from the family');
    expect(last.querySelector('.group-foot')!.textContent).toBe('Robin and all their wishes leave the family for good. You’re asked once more first.');
  });

  it('keeps the birthday among what is managed: "Change birthday" with the date, or "Add Ada’s birthday", and nothing above the list', async () => {
    routes['/people/p_ada'] = page({ ...ada, setsBirthday: true, birthday: '2019-05-03' }, { keeps: true });
    await show(robin, 'p_ada');
    expect(part('ks-manage')!.textContent).toContain('Change birthday');
    expect(part('ks-manage')!.textContent).toContain('3 May 2019');
    expect(document.querySelectorAll('.ks-quick')).toHaveLength(0);
    routes['/people/p_ada'] = page({ ...ada, setsBirthday: true }, { keeps: true });
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    const text = await show(robin, 'p_ada');
    expect(text).toContain('No birthday yet');
    expect(text).toContain('Add Ada’s birthday');
  });

  it('a kid’s keeper manages photos, language, the sign-in and signing out there', async () => {
    routes['/people/p_tom'] = page({ ...tom, letsPhotos: true }, { keeps: true });
    await show(robin, 'p_tom');
    expect(headsIn(part('ks-manage'))).toEqual(['Parents', 'Photos', 'Language']);
    expect(part('ks-manage')!.textContent).toContain('Sign Tom out on every device');
  });

  it('a kid’s own sign-in, while they have none, is one more h3 under "Manage Ada" (4.9 review, finding 1)', async () => {
    routes['/people/p_ada'] = page({ ...ada, canInvite: true }, { keeps: true });
    await show(robin, 'p_ada');
    const manage = part('ks-manage')!;
    expect(headsIn(manage)).toEqual(['Parents', 'Language', 'Ada’s sign-in']);
    expect([...manage.querySelectorAll('h2')].map((x) => x.textContent)).toEqual(['Manage Ada']);
    const head = [...manage.querySelectorAll('h3')].find((x) => x.textContent === 'Ada’s sign-in')!;
    expect(head.closest('section')!.getAttribute('aria-labelledby')).toBe(head.id);
  });
});

describe('what is not drawn', () => {
  it('a giver who manages nothing has no "Manage" part, and reads a kid’s parents beside sizes and likes', async () => {
    routes['/people/p_ada'] = page(ada);
    const text = await show(leo, 'p_ada');
    expect(part('ks-manage')).toBeNull();
    const parents = [...document.querySelectorAll('.group-head h2')].find((x) => x.textContent === 'Parents');
    expect(parents).toBeTruthy();
    expect(parents!.closest('.ks-part')).toBeNull();
    expect(text).toContain('Anne and Robin');
  });

  it('no empty sizes and likes for a reader who cannot add them, and no empty Questions for a keeper, who cannot ask', async () => {
    routes['/people/p_ada'] = page(ada, { keeps: true, questions: [] });
    await show(robin, 'p_ada');
    expect(headsIn(part('ks-more'))).not.toContain('Questions and answers');
    routes['/people/p_robin'] = page(robin);
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    await show(leo, 'p_robin');
    expect([...document.querySelectorAll('h2, h3')].map((x) => x.textContent)).not.toContain('Sizes and likes');
  });

  it('a kid’s page shares no link with a giver who does not keep it, and a kid shares none at all', async () => {
    routes['/people/p_ada'] = page(ada);
    await show(leo, 'p_ada');
    expect(headsIn(part('ks-more'))).not.toContain('Shared by link');
    routes['/people/p_robin'] = page(robin);
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    await show(tom, 'p_robin');
    expect(headsIn(part('ks-more'))).toEqual(['Remind me']);
    expect(part('ks-manage')).toBeNull();
  });
});

describe('"More for givers" on a phone', () => {
  it('is shut at first, its heading a button that opens it; what is in it stays drawn while shut', async () => {
    phone = true;
    routes['/people/p_robin'] = page(robin, { questions: [], ideas: [] });
    await show(leo, 'p_robin');
    const more = part('ks-more')!;
    const button = more.querySelector('h2 > button.ks-part-fold')!;
    expect(button.textContent).toBe('More for givers');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    const body = document.getElementById(button.getAttribute('aria-controls')!)!;
    expect(body.hidden).toBe(true);
    expect(body.textContent).toContain('Remind me');
    await press(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(body.hidden).toBe(false);
    await press(button);
    expect(body.hidden).toBe(true);
  });

  it('is open wider, a heading and no button; "Manage" is never shut', async () => {
    routes['/people/p_robin'] = page({ ...robin, canRemove: true });
    await show(anne, 'p_robin');
    expect(part('ks-more')!.querySelector('button.ks-part-fold')).toBeNull();
    expect(part('ks-more')!.querySelector('.ks-part-body')!.hasAttribute('hidden')).toBe(false);
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    phone = true;
    await show(anne, 'p_robin');
    expect(part('ks-manage')!.querySelector('button.ks-part-fold')).toBeNull();
    expect(part('ks-manage')!.querySelector('.ks-part-body')!.hasAttribute('hidden')).toBe(false);
  });

  const asked = (over: Partial<GuestLink> = {}) => ({
    id: 'l_1', kind: 'share', label: 'Relatives abroad', guestName: null, person: { id: 'p_robin', name: 'Robin' }, celebration: null, lastDay: null,
    createdAt: '2026-12-01T00:00:00Z', openedAt: '2026-12-02T00:00:00Z', secondOpenedAt: null, revokedAt: null, reissuedAt: null, reissueCount: 0,
    endsAt: '2026-12-20T00:00:00Z', maxOpens: 20, opensUsed: 3, ended: 'time', askedOn: '2026-12-21', until: null, holds: 0,
    madeBy: { id: 'p_leo', name: 'Léo' }, revokedBy: null, language: null, currency: null, ...over,
  }) as unknown as GuestLink;

  it('opens by itself when a guest asked for a new link to one of the reader’s links, and shuts again (4.9 review, finding 2)', async () => {
    phone = true;
    routes['/links'] = { links: [asked()] };
    routes['/people/p_robin'] = page(robin);
    await show(leo, 'p_robin');
    const button = part('ks-more')!.querySelector('button.ks-part-fold')!;
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(part('ks-more')!.textContent).toContain('Asked for a new link on 21 Dec');
    await press(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    // a link nobody asked about, or one stopped, opens nothing
    for (const links of [[asked({ askedOn: null })], [asked({ revokedAt: '2026-12-22T00:00:00Z' })]]) {
      act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
      routes['/links'] = { links };
      await show(leo, 'p_robin');
      expect(part('ks-more')!.querySelector('button.ks-part-fold')!.getAttribute('aria-expanded')).toBe('false');
    }
  });

  it('opens when the notice of an answer, or of a guest asking for a link, leads to the page; once, and not for others', async () => {
    phone = true;
    const notice = (id: string, kind: Notice['kind']) => ({ id, kind, on: '2026-12-21', read: false, celebration: null, person: { id: 'p_robin', name: 'Robin' }, question: null,
      by: null, guest: 'Relatives abroad', opensAt: null, wish: null, did: null, was: null, word: null }) as unknown as Notice;
    routes['/people/p_robin'] = page(robin, { questions: [{ ...question, mine: true, state: 'answered', answer: 'M' }] });
    const more = () => part('ks-more')!.querySelector('button.ks-part-fold')!.getAttribute('aria-expanded');
    const follow = async (kind: Notice['kind']) => {
      act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
      routes['/notices'] = { notices: [notice(`n_${kind}`, kind)], unread: 1 };
      act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(leo), reload: async () => undefined } }, h('ul', null, h(NoticesGroup, { refresh: 0 })))));
      await wait(10);
      await press(document.querySelector('a[href="/family/p_robin"]')!);
      act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
      return show(leo, 'p_robin');
    };
    await follow('answered');
    expect(more()).toBe('true');
    // the next visit is an ordinary one
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    await show(leo, 'p_robin');
    expect(more()).toBe('false');
    await follow('link_asked');
    expect(more()).toBe('true');
    // a notice about something else on their page leaves it shut
    await follow('target_raised');
    expect(more()).toBe('false');
  });

  it('reads in French', async () => {
    await setLocale('fr');
    routes['/people/p_ada'] = page({ ...ada, canRemove: true });
    await show(anne, 'p_ada');
    expect(part('ks-more')!.querySelector('h2')!.textContent).toBe('Plus pour ceux qui offrent');
    expect(part('ks-manage')!.querySelector('h2')!.textContent).toBe('Gérer le profil d’Ada');
    expect(headsIn(part('ks-manage'))).toContain('Retirer de la famille');
  });
});

describe('a kid reading a wish', () => {
  const kite = wish('w1', 'A kite', { note: 'The red one,\nwith a long tail', link: 'https://shop.example/kite', priceMinor: 2500, priceCurrency: 'CHF', celebrationId: 'c_xmas' });

  it('opens its row to a read-only detail: what it is for, its price, its note and the shop', async () => {
    routes['/people/p_robin'] = page(robin, { wishes: [kite] });
    await show(tom, 'p_robin');
    const row = document.querySelector('.ks-wish')!;
    expect(row.classList.contains('is-opening')).toBe(true);
    const name = row.querySelector('button.ks-wish-name')!;
    expect(name.textContent).toBe('A kite, open it');
    await press(name);
    const sheet = [...document.querySelectorAll('dialog')].find((d) => d.querySelector('.ks-wish-detail'))!;
    expect(sheet.querySelector('h2')!.textContent).toBe('A kite');
    expect(sheet.querySelector('.ks-wish-detail-meta')!.textContent).toContain('Christmas');
    expect(sheet.querySelector('.ks-wish-detail-note')!.textContent).toBe('The red one,\nwith a long tail');
    expect(sheet.querySelector('a.btn')!.getAttribute('href')).toBe('https://shop.example/kite');
    // nothing to give or change in it: a link and the note, no form
    expect(sheet.querySelector('form, input, textarea')).toBeNull();
    expect(sheet.textContent).toContain('Note it under Robin’s list, so the grown-ups who look after you know. Robin never sees it.');
  });

  it('“I’m making or buying this” closes it and starts the kid’s note with the wish’s name, in the box, focused', async () => {
    routes['/people/p_robin'] = page(robin, { wishes: [kite], making: [] });
    await show(tom, 'p_robin');
    await press(document.querySelector('.ks-wish button.ks-wish-name')!);
    const sheet = [...document.querySelectorAll('dialog')].find((d) => d.querySelector('.ks-wish-detail'))!;
    await press([...sheet.querySelectorAll('button')].find((b) => b.textContent === 'I’m making or buying this')!);
    // once the sheet has gone and given the focus back to the row (420 ms), the box takes it
    await wait(500);
    const box = [...document.querySelectorAll<HTMLInputElement>('.ks-body input')].find((i) => i.maxLength === 200)!;
    expect(box.value).toBe('A kite');
    expect(document.activeElement).toBe(box);
  });

  it('keeps what the kid had typed in the box: the wish’s name goes in only while it is empty (4.9 review, finding 3)', async () => {
    routes['/people/p_robin'] = page(robin, { wishes: [kite], making: [] });
    await show(tom, 'p_robin');
    const box = () => [...document.querySelectorAll<HTMLInputElement>('.ks-body input')].find((i) => i.maxLength === 200)!;
    const typed = box();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(typed, 'A drawing');
      typed.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(box().value).toBe('A drawing');
    await press(document.querySelector('.ks-wish button.ks-wish-name')!);
    const sheet = [...document.querySelectorAll('dialog')].find((d) => d.querySelector('.ks-wish-detail'))!;
    await press([...sheet.querySelectorAll('button')].find((b) => b.textContent === 'I’m making or buying this')!);
    await wait(500);
    expect(box()).toBe(typed);
    expect(box().value).toBe('A drawing');
    expect(document.activeElement).toBe(typed);
  });

  it('a grown-up’s row does not open to be read: they claim from the row, or change a wish they keep', async () => {
    routes['/people/p_robin'] = page(robin, { wishes: [kite] });
    await show(leo, 'p_robin');
    expect(document.querySelector('.ks-wish button.ks-wish-name')).toBeNull();
    expect(document.querySelector('.ks-wish')!.classList.contains('is-opening')).toBe(false);
  });
});

describe('the way back (answer 5)', () => {
  it('the header still closes the page, and the back button says “Family”, on a phone too', async () => {
    routes['/people/p_robin'] = page(robin);
    await show(leo, 'p_robin');
    const back = document.querySelector('.ks-back')!;
    expect(back.classList.contains('is-labelled')).toBe(true);
    expect(back.textContent).toBe('Family');
    expect(back.getAttribute('href')).toBe('/family');
    expect(document.querySelector('.ks-hero')!.classList.contains('is-closing')).toBe(true);
    // on a phone its words are shown (elsewhere a phone's back button is its round chevron, its words for screen readers)
    const phoneRule = (sel: string) => all.find((r) => r.sel === sel && r.at.some((a) => a.includes('max-width: 640px')));
    expect(phoneRule('.ks-back.is-labelled span')!.body).toContain('position: static');
    expect(phoneRule('.ks-back.is-labelled')!.body).toContain('width: auto');
  });

  it('a sheet opened from inside a part starts its headings at h2 again', async () => {
    routes['/people/p_ada'] = page(ada);
    await show(anne, 'p_ada');
    await press([...part('ks-manage')!.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Change Ada’s parents')!);
    const sheet = [...document.querySelectorAll('dialog')].find((d) => d.querySelector('h2')?.textContent === 'Ada’s parents');
    expect(sheet).toBeTruthy();
  });
});
