// @vitest-environment happy-dom
// The Family tab's quick wins (slice 1.7): a line that says what the tab is for; an empty state that tells an admin
// where people are added; three colours for everyone else, never the soft one that is the reader's own; "You" and
// "Manage" under headings of their own after the people, clear of the tab bar, with "Add someone" (a child or a
// grown-up who signs in, slice 4.4) for every grown-up and Family settings for admins; someone who is not an admin opening /household lands on Family, at /family, told
// whom to ask; and the add-child form's one title, its "Parents" label and "You" as a ticked box that stays ticked.
import { act, createElement as h, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Celebration, Household } from '../src/api';
import { App } from '../src/App';
import { AddingProvider } from '../src/adding';
import { AddChild } from '../src/child';
import { HouseholdContext } from '../src/household';
import { setLocale, setReader } from '../src/i18n';
import { Family, TONES, toneOf } from '../src/pages/Family';
import { HouseholdPage } from '../src/pages/HouseholdPage';
import { ConfirmHost } from '../src/ui';
import { all, selectors } from './css-rules';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const person = (id: string, name: string, role: 'admin' | 'adult' | 'kid', over: Record<string, unknown> = {}) =>
  ({ id, name, role, managers: [], signsIn: true, birthday: '1990-05-03', setsBirthday: false, letsPhotos: false, ownPhotos: false, canRemove: false, canInvite: false, ...over });
const anne = person('p_anne', 'Anne', 'admin');
const robin = person('p_robin', 'Robin', 'adult');
const leo = person('p_leo', 'Léo', 'adult');
const ada = person('p_ada', 'Ada', 'kid', { managers: ['p_anne'], signsIn: false });
const tom = person('p_tom', 'Tom', 'kid', { managers: ['p_robin'], signsIn: false });
type P = ReturnType<typeof person>;
const household = (me: P, people: P[], over: Record<string, unknown> = {}) =>
  ({ me, people, currency: 'CHF', addFromLink: false, mode: 'homerslab', timeZone: 'UTC', placeName: null, ...over }) as unknown as Household;
const birthday = (p: P, days: number) => ({ id: `c_${p.id}`, name: `${p.name}’s birthday`, autoName: true, date: '2027-01-01', nextDate: '2027-01-01', ownDate: '2027-01-01',
  time: null, canPlan: false, plans: [], daysUntil: days, upcoming: true, place: null, poster: null, recurrence: 'yearly', birthdays: [{ personId: p.id, turns: null }],
  sameDay: [], canSplit: false, host: null, people: [p.id], toApprove: 0, canEdit: false, draw: null }) as unknown as Celebration;

let root: Root;
let upcoming: Celebration[];
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  upcoming = [];
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    const body = path === '/celebrations' ? { upcoming, past: [] } : path === '/home' ? { toApprove: [] } : path === '/links' ? { links: [] } : path.startsWith('/people/') ? { wishes: [] } : {};
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
});
afterEach(async () => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); setReader({ kid: false }); await setLocale('en'); });
const show = async (me: P, people: P[], el: ReactElement = h(Family), over: Record<string, unknown> = {}) => {
  setReader({ kid: me.role === 'kid' });
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(me, people, over), reload: async () => undefined } }, h(AddingProvider, null, el, h(ConfirmHost)))));
  await wait(30);
  return document.body.textContent ?? '';
};
const sub = () => [...document.querySelectorAll('.ks-plain-head .ks-step-sub')].map((p) => p.textContent);
const headings = () => [...document.querySelectorAll('.ks-family-more h2')].map((x) => x.textContent);
const rows = (heading: string) => {
  const section = [...document.querySelectorAll('.ks-family-more section')].find((s) => s.querySelector('h2')?.textContent === heading);
  return [...section?.querySelectorAll('.row') ?? []].map((r) => ({ title: r.querySelector('.row-title')?.textContent, sub: r.querySelector('.row-sub')?.textContent, href: r.getAttribute('href'), tag: r.tagName }));
};

describe('the line under the title', () => {
  it('says what the tab is for, not how the blocks are laid out, in French too', async () => {
    const text = await show(robin, [anne, robin, leo]);
    expect(sub()).toEqual(['Pick someone to see what they’d like. Next birthday first.']);
    expect(text).not.toContain('Whoever celebrates next is the biggest');
    await setLocale('fr');
    await show(robin, [anne, robin, leo]);
    expect(sub()).toEqual(['Choisissez quelqu’un pour voir ce qui lui ferait plaisir. Le prochain anniversaire d’abord.']);
    await show(ada, [anne, ada]);
    expect(sub()).toEqual(['Choisis quelqu’un pour voir ce qui lui ferait plaisir. Le prochain anniversaire d’abord.']);
  });

  it('with nobody else here, says so; an admin is told where people are added, with a link there', async () => {
    await show(anne, [anne], h(Family), { mode: 'standalone' });
    expect(sub()).toEqual(['Nobody else is here yet.', 'Add people in Family settings.']);
    const link = document.querySelector<HTMLAnchorElement>('.ks-plain-head a')!;
    expect(link.textContent).toBe('Family settings');
    expect(link.getAttribute('href')).toBe('/household');
    expect(document.querySelector('.ks-blocks')).toBeNull();
    await show(robin, [robin]);
    expect(sub()).toEqual(['Nobody else is here yet.']);
    await setLocale('fr');
    await show(anne, [anne], h(Family), { mode: 'standalone' });
    expect(sub()).toEqual(['Personne d’autre n’est encore là.', 'Ajoutez des personnes dans les réglages de la famille.']);
  });

  it('under HomersLab, says grown-ups come from the edge unless Family settings has an invitation to send', async () => {
    // no invitation address: Family settings can only add children, so the admin is not sent there for grown-ups
    await show(anne, [anne], h(Family), { edgeName: 'Hearth', inviteUrl: null });
    expect(sub()).toEqual(['Nobody else is here yet.', 'Grown-ups appear here once they sign in with Hearth. Add children in Family settings.']);
    expect(document.querySelector('.ks-plain-head a')!.getAttribute('href')).toBe('/household');
    await show(anne, [anne], h(Family), { edgeName: null, inviteUrl: null });
    expect(sub()[1]).toBe('Grown-ups appear here once they sign in with Homeward. Add children in Family settings.');
    // with one, Family settings has the Invite row
    await show(anne, [anne], h(Family), { edgeName: 'Hearth', inviteUrl: 'https://hearth.example/invite' });
    expect(sub()[1]).toBe('Add people in Family settings.');
    await setLocale('fr');
    await show(anne, [anne], h(Family), { edgeName: 'Hearth', inviteUrl: null });
    expect(sub()[1]).toBe('Les adultes apparaissent ici dès qu’ils se connectent avec Hearth. Ajoutez des enfants dans les réglages de la famille.');
  });

  it('names the tab in the browser in the reader’s language', async () => {
    await show(robin, [anne, robin]);
    expect(document.title).toMatch(/^Family\b/);
    await setLocale('fr');
    await show(robin, [anne, robin]);
    expect(document.title).toMatch(/^Famille\b/);
  });
});

describe('the colours of the blocks', () => {
  it('three tones take turns for everyone else; the soft one is never another person’s', async () => {
    upcoming = [birthday(robin, 3), birthday(leo, 9), birthday(ada, 20), birthday(tom, 40)];
    const people = [anne, robin, leo, ada, tom];
    await show(anne, people);
    const tones = [...document.querySelectorAll('.ks-blocks .ks-block')].map((b) => [...b.classList].find((c) => c.startsWith('tone-')));
    expect(tones).toEqual(['tone-violet', 'tone-teal', 'tone-deep', 'tone-violet']);
    expect(document.querySelector('.ks-blocks .tone-soft')).toBeNull();
    expect(TONES).not.toContain('soft');
    // the person page takes the block's colour: the fourth is violet again; only the reader's own is soft
    expect(toneOf('p_tom', 'p_anne', people, upcoming)).toBe('violet');
    expect(toneOf('p_anne', 'p_anne', people, upcoming)).toBe('soft');
  });
});

describe('"You" and "Manage"', () => {
  it('come after the people, each under its heading: your own page, then adding someone and, for an admin, Family settings', async () => {
    await show(anne, [anne, robin, ada]);
    expect(headings()).toEqual(['You', 'Manage']);
    expect(rows('You')).toEqual([{ title: 'About you', sub: 'Sizes, likes and birthday', href: '/family/p_anne', tag: 'A' }]);
    expect(rows('Manage')).toEqual([
      { title: 'Add someone', sub: 'A child, a grown-up who signs in, or someone without an account', href: null, tag: 'BUTTON' },
      { title: 'Family settings', sub: 'People, circles, parents, guest links and currency', href: '/household', tag: 'A' },
    ]);
    // after the people, not among them: the blocks' list holds people only
    const nav = document.querySelector('.ks-blocks.is-people')!;
    expect(nav.querySelectorAll(':scope > :not(.ks-block)')).toHaveLength(0);
    expect(nav.compareDocumentPosition(document.querySelector('.ks-family-more')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('"Add someone", and so adding a child, stays for every grown-up (spec, 2026-12-25); Family settings only for admins; a kid sees no "Manage"', async () => {
    await show(robin, [anne, robin, ada]);
    expect(headings()).toEqual(['You', 'Manage']);
    expect(rows('Manage').map((r) => r.title)).toEqual(['Add someone']);
    await show(robin, [anne, robin], h(Family), { mode: 'standalone' });
    expect(rows('Manage')[0]!.sub).toBe('A child, a grown-up who signs in, or someone without an account');
    await show(ada, [anne, robin, ada]);
    expect(headings()).toEqual(['You']);
    expect(document.body.textContent).not.toContain('Add someone');
    expect(document.body.textContent).not.toContain('Add a child');
  });

  it('the row opens the chooser, whose child opens the add-child form', async () => {
    await show(robin, [anne, robin]);
    await act(async () => { document.querySelector<HTMLButtonElement>('.ks-family-more button.row')!.click(); });
    await wait(10);
    const chooser = document.querySelector('.ks-someone')!;
    expect(chooser.closest('dialog')!.querySelector('h2')!.textContent).toBe('Add someone');
    await act(async () => { chooser.querySelector<HTMLButtonElement>('button.is-child')!.click(); });
    await wait(10);
    expect([...document.querySelectorAll('dialog[open] h2')].map((x) => x.textContent)).toContain('Add a child');
    expect(document.querySelector('dialog form .ks-child-guardian')).not.toBeNull();
  });

  it('in French, a kid reads “Toi”', async () => {
    await setLocale('fr');
    await show(anne, [anne, robin]);
    expect(headings()).toEqual(['Vous', 'Gérer']);
    expect(rows('Gérer').map((r) => r.title)).toEqual(['Ajouter quelqu’un', 'Réglages de la famille']);
    await show(ada, [anne, ada]);
    expect(headings()).toEqual(['Toi']);
  });

  it('the last row clears the tab bar, and the people no longer stretch to the foot of the page', () => {
    const more = all.find((r) => !r.at.length && selectors(r.sel).includes('.ks-family-more'))!;
    expect(more.body).toMatch(/padding:[^;]*calc\(var\(--k-nav\) \+ \d+px\)/);
    // the rule that gives a list of blocks its last block's room at the foot is not Family's any more
    const foot = all.find((r) => /> :last-child$/.test(r.sel) && r.sel.startsWith('.ks-blocks'))!;
    expect(foot.sel).toBe('.ks-blocks:not(.is-people) > :last-child');
    expect(all.find((r) => r.sel === '.ks-blocks.is-people')!.body).toMatch(/flex:\s*none/);
  });
});

describe('someone who is not an admin, on Family settings', () => {
  it('Family says only admins change them, and whom to ask, in French too', async () => {
    await show(robin, [anne, robin], h(Family, { askAdmin: true }));
    expect(document.querySelector('.ks-plain-head .notice')!.textContent).toBe('Only admins change family settings. Ask Anne.');
    await show(robin, [anne, robin, { ...leo, role: 'admin' }], h(Family, { askAdmin: true }));
    expect(document.querySelector('.ks-plain-head .notice')!.textContent).toBe('Only admins change family settings. Ask Anne or Léo.');
    await show(robin, [robin, leo], h(Family, { askAdmin: true }));
    expect(document.querySelector('.ks-plain-head .notice')!.textContent).toBe('Only admins change family settings.');
    await setLocale('fr');
    await show(tom, [anne, robin, tom], h(Family, { askAdmin: true }));
    expect(document.querySelector('.ks-plain-head .notice')!.textContent).toBe('Seuls les admins modifient les réglages de la famille. Demande à Anne.');
    await show(robin, [robin], h(Family));
    expect(document.querySelector('.ks-plain-head .notice')).toBeNull();
  });

  describe('the app', () => {
    const app = async (me: P, at: string) => {
      vi.stubGlobal('fetch', async (url: string) => {
        const path = url.replace(/^\/api/, '').split('?')[0]!;
        const body = path === '/auth/session' ? { mode: 'homerslab', signedIn: true, setupNeeded: false, person: me }
          : path === '/household' ? household(me, [anne, robin, ada])
          : path === '/celebrations' ? { upcoming: [], past: [] } : path === '/home' ? { toApprove: [] } : path === '/notices' ? { notices: [], unread: 0 }
          : path === '/links' ? { links: [] } : path.startsWith('/people/') ? { wishes: [] } : {};
        return { status: 200, ok: true, type: 'basic', json: async () => body };
      });
      history.replaceState(null, '', at);
      await act(async () => { root.render(h(App)); });
      await wait(60);
    };

    it('lands on Family at /family, told whom to ask, with no back button; Back skips /household; the line goes once they move on', async () => {
      history.replaceState(null, '', '/');
      history.pushState(null, '', '/elsewhere');
      const before = history.length;
      await app(robin, '/household');
      expect(location.pathname).toBe('/family');
      expect(history.length).toBe(before);
      expect(document.querySelector('h1')!.textContent).toBe('Family');
      expect(document.querySelector('.ks-plain-head .notice')!.textContent).toBe('Only admins change family settings. Ask Anne.');
      expect(document.querySelector('#main')!.classList.contains('is-plain')).toBe(false);
      expect(document.querySelector('.ks-bar')!.classList.contains('is-deep')).toBe(false);
      expect(document.querySelector('.ks-tabbar a[aria-current="page"]')!.getAttribute('href')).toBe('/family');
      // to the Year and back: the line has done its work
      await act(async () => { document.querySelector<HTMLAnchorElement>('.ks-tabbar a[href="/celebrations"]')!.click(); });
      await wait(30);
      expect(location.pathname).toBe('/celebrations');
      await act(async () => { document.querySelector<HTMLAnchorElement>('.ks-tabbar a[href="/family"]')!.click(); });
      await wait(30);
      expect(location.pathname).toBe('/family');
      expect(document.querySelector('.ks-plain-head .notice')).toBeNull();
    });

    it('a kid lands there too; an admin stays on Family settings', async () => {
      await app(ada, '/household');
      expect(location.pathname).toBe('/family');
      expect(document.querySelector('.ks-plain-head .notice')!.textContent).toBe('Only admins change family settings. Ask Anne.');
      act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
      await app(anne, '/household');
      expect(location.pathname).toBe('/household');
      expect(document.querySelector('.ks-plain-head .notice')).toBeNull();
      expect(document.querySelector('#main')!.classList.contains('is-plain')).toBe(true);
    });
  });
});

describe('the add-child form', () => {
  const open = async (me: P = robin) => show(me, [anne, robin, leo], h(AddChild, { open: true, onClose: () => undefined, onAdded: () => undefined }));

  it('has one title: the sheet’s heading names it, and the words on the screen are not a second heading', async () => {
    await open();
    const dialog = document.querySelector('dialog')!;
    const titles = [...dialog.querySelectorAll('h1, h2, h3, h4, [role="heading"]')].map((x) => x.textContent);
    expect(titles).toEqual(['Add a child']);
    expect(dialog.querySelector('.ks-step-title')!.textContent).toBe('Add a child');
    expect(dialog.querySelector('.ks-step-title')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('calls the group “Parents”, and “You” is a ticked box that cannot be unticked, like the others’ boxes', async () => {
    await open();
    const group = document.querySelector('.ks-child-yes')!;
    expect(document.getElementById(group.getAttribute('aria-labelledby')!)!.textContent).toBe('Parents');
    expect(document.body.textContent).not.toContain('Who says yes to their wishes?');
    const boxes = [...group.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(boxes.map((b) => b.labels?.[0]?.textContent)).toEqual(['You', 'Anne', 'Léo']);
    expect(boxes[0]!.checked && boxes[0]!.disabled).toBe(true);
    expect(boxes.slice(1).every((b) => !b.checked && !b.disabled)).toBe(true);
    // shown, not hidden away as before
    const hidden = all.filter((r) => selectors(r.sel).some((s) => s.startsWith('.ks-child-yes') && s.includes('disabled')) && /display:\s*none/.test(r.body));
    expect(hidden).toEqual([]);
  });

  it('keeps its guardian wording and its birthday check', async () => {
    const text = await open();
    expect(text).toContain('Only for their parents and legal guardians.');
    expect(text).toContain('I am their parent or legal guardian');
    expect(text).toContain('Nobody else should add a child. The whole family sees them, their birthday and their wishes.');
    // a day the month does not have is refused before anything is sent
    const posts: string[] = [];
    const before = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { if (init?.method === 'POST') posts.push(url); return before(url); });
    const dialog = document.querySelector('dialog')!;
    const name = dialog.querySelector<HTMLInputElement>('.ks-box')!;
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'Ada'); name.dispatchEvent(new Event('input', { bubbles: true })); });
    const [day, month] = [...dialog.querySelectorAll<HTMLSelectElement>('.ks-birthday select')];
    act(() => { day!.value = '31'; day!.dispatchEvent(new Event('change', { bubbles: true })); });
    act(() => { month!.value = '2'; month!.dispatchEvent(new Event('change', { bubbles: true })); });
    const year = dialog.querySelector<HTMLInputElement>('.ks-birthday input')!;
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(year, '2019'); year.dispatchEvent(new Event('input', { bubbles: true })); });
    act(() => { dialog.querySelector<HTMLInputElement>('.ks-child-guardian input')!.click(); });
    await act(async () => { dialog.querySelector('form')!.requestSubmit(); });
    await wait(10);
    expect(dialog.querySelector('.notice-error')!.textContent).toContain('February 2019 has only 28 days.');
    expect(posts).toEqual([]);
  });

  it('is offered on Family settings through the same chooser, in French too', async () => {
    await setLocale('fr');
    await show(anne, [anne, robin], h(HouseholdPage));
    const rowsNamed = [...document.querySelectorAll('.row-label')].map((x) => x.textContent);
    expect(rowsNamed).toContain('Ajouter quelqu’un');
    expect(rowsNamed).not.toContain('Add someone');
  });

  it('in French', async () => {
    await setLocale('fr');
    await open();
    const dialog = document.querySelector('dialog')!;
    expect(dialog.querySelector('h2')!.textContent).toBe('Ajouter un enfant');
    expect(dialog.querySelector('.ks-step-title')!.textContent).toBe('Ajouter un enfant');
    expect(document.getElementById(dialog.querySelector('.ks-child-yes')!.getAttribute('aria-labelledby')!)!.textContent).toBe('Parents');
  });
});
