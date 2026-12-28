// @vitest-environment happy-dom
// "Share the cost with others" in one sheet (slice 1.14): "The gift costs", filled in from the wish's price, and "Your
// share", which may stay empty; one POST starts the group gift and chips in. What it costs below the price is asked
// first; a share past what it costs is refused before anything is sent. The CHF 159 / 40 case, in English and French.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household, Wish } from '../src/api';
import { GiftLine, GroupForm } from '../src/gift';
import { HouseholdContext } from '../src/household';
import { setLocale } from '../src/i18n';
import { ConfirmHost } from '../src/ui';
import { currentToast, dismissToast } from '../src/toast';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const me = { id: 'p_anne', name: 'Anne', role: 'adult', managers: [], signsIn: true };
const leo = { ...me, id: 'p_leo', name: 'Léo' };
const household = { me, people: [me, leo], currency: 'CHF', addFromLink: true, mode: 'standalone', timeZone: 'UTC' } as unknown as Household;
const wish = (priceMinor: number | null) => ({
  id: 'w_lamp', personId: 'p_leo', celebrationId: null, name: 'A reading lamp', link: null, priceMinor, quantity: 1, note: null, mostWanted: false,
  picture: null, state: 'listed', addedBy: null, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', canEdit: false, canApprove: false,
  gift: { claimed: 0, left: 1, given: false, claims: [], group: null, mine: null, shareOffered: true },
}) as unknown as Wish;

let root: Root;
const posts: { url: string; body: unknown }[] = [];
beforeEach(() => {
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  posts.length = 0;
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === 'POST') posts.push({ url, body: JSON.parse(init.body!) });
    return { status: 200, ok: true, json: async () => ({}) };
  });
});
afterEach(() => { act(() => root.unmount()); act(() => dismissToast()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });
afterEach(async () => { await setLocale('en'); });

const type = (el: HTMLInputElement, v: string) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const field = (label: string) => {
  const l = [...document.querySelectorAll('label')].find((x) => x.textContent === label);
  if (!l) throw new Error(`no field "${label}" among ${[...document.querySelectorAll('label')].map((x) => x.textContent).join(', ')}`);
  return document.getElementById(l.htmlFor) as HTMLInputElement;
};
const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text)!;
const click = async (b: HTMLButtonElement) => { await act(async () => { b.click(); }); await wait(20); };
const open = async (w: Wish, onChanged = () => undefined, opener = 'Share the cost with others') => {
  act(() => root.render(h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } },
    h(ConfirmHost, null, h('ul', null, h('li', null, h(GiftLine, { wish: w, onChanged, to: 'Léo', occasion: null })))))));
  await wait(20);
  await click([...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith(opener))!);
};
// Intl writes a no-break space between the code and the amount
const plain = (s: string | null | undefined) => (s ?? '').replace(/[\u00a0\u202f]/g, ' ');
const errors = () => [...document.querySelectorAll('.notice-error')].map((x) => x.textContent);
const asking = () => [...document.querySelectorAll('.sheet')].find((x) => x.querySelector('.sheet-foot'));

describe('a group gift in its wish\'s currency (slice 3.1, ADR 0016)', () => {
  it('a wish priced in rupees in a household of francs: what it costs and your share are typed in rupees', async () => {
    await open({ ...wish(2_500_000), priceCurrency: 'INR' } as Wish);
    expect(field('The gift costs (INR)').value).toBe('25000');
    type(field('Your share (INR)'), '5000');
    await click(button('Start the group gift'));
    expect(posts).toEqual([{ url: '/api/wishes/w_lamp/group', body: { targetMinor: 2_500_000, myShareMinor: 500_000 } }]);
  });

  it('a share is typed in the group gift\'s own currency, and your share is written in it', async () => {
    const g = { organizer: null, targetMinor: 2_500_000, currency: 'INR', enough: false, state: 'open', givers: [], myShareMinor: 500_000, canManage: false };
    await open({ ...wish(2_500_000), priceCurrency: 'PKR', gift: { claimed: 0, left: 0, given: false, claims: [], group: g, mine: null } } as unknown as Wish, () => undefined, 'Change my share');
    expect(field('Your share (INR)').value).toBe('5000');
    expect(plain(document.body.textContent)).toContain('₹5,000');
  });

  it('a wish priced in euros may share its cost in a household with no currency yet, in euros', async () => {
    act(() => root.render(h(HouseholdContext.Provider, { value: { household: { ...household, currency: null }, reload: async () => undefined } },
      h(ConfirmHost, null, h('ul', null, h('li', null, h(GiftLine, { wish: { ...wish(15_900), priceCurrency: 'EUR' } as Wish, onChanged: () => undefined, to: 'Léo', occasion: null })))))));
    await wait(20);
    const share = [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Share the cost with others'));
    expect(share).toBeDefined();
    await click(share!);
    expect(field('The gift costs (EUR)').value).toBe('159');
  });
});

describe('the offer on the list and a share\'s "about" (slice 3.3c, ADR 0016)', () => {
  const render = (w: Wish) => act(() => root.render(h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } },
    h(ConfirmHost, null, h('ul', null, h('li', null, h(GiftLine, { wish: w, onChanged: () => undefined, to: 'Léo', occasion: null })))))));
  const offered = () => [...document.querySelectorAll('button')].some((b) => b.textContent?.startsWith('Share the cost with others'));

  it('is on the list where the server offers it, whatever the price reads in its own currency', async () => {
    // CHF 159, which the page once offered by itself: where the server says no, the offer stays inside "I'll get it"
    render({ ...wish(15_900), gift: { ...wish(15_900).gift!, shareOffered: false } } as Wish);
    await wait(20);
    expect(offered()).toBe(false);
    // ₹9,000, below the ₹10,000 the page once asked of rupees: on the list where the server says so
    render({ ...wish(900_000), priceCurrency: 'INR', gift: { ...wish(900_000).gift!, shareOffered: true } } as Wish);
    await wait(20);
    expect(offered()).toBe(true);
    // an answer from before 3.3c, without the field: not on the list (inside "I'll get it" as ever)
    const { shareOffered: _, ...older } = wish(15_900).gift!;
    render({ ...wish(15_900), gift: older } as unknown as Wish);
    await wait(20);
    expect(offered()).toBe(false);
  });

  it('your share in another currency says about what it is in yours, dated when the rate is old', async () => {
    const g = { organizer: null, targetMinor: 2_500_000, currency: 'INR', enough: false, state: 'open', givers: [], myShareMinor: 500_000, canManage: false };
    const share = () => plain(document.querySelector('.ks-group-state .row-sub')?.textContent);
    render({ ...wish(2_500_000), priceCurrency: 'INR', gift: { claimed: 0, left: 0, given: false, claims: [], group: { ...g, myShareApprox: { amountMinor: 4_700, currency: 'CHF', rateOf: null } }, mine: null, shareOffered: false } } as unknown as Wish);
    await wait(20);
    expect(share()).toBe('Your share ₹5,000 · about CHF 47');
    render({ ...wish(2_500_000), priceCurrency: 'INR', gift: { claimed: 0, left: 0, given: false, claims: [], group: { ...g, myShareApprox: { amountMinor: 4_700, currency: 'CHF', rateOf: '2026-12-12' } }, mine: null, shareOffered: false } } as unknown as Wish);
    await wait(20);
    expect(share()).toBe('Your share ₹5,000 · about CHF 47 (rate of 12 Dec)');
    render({ ...wish(2_500_000), priceCurrency: 'INR', gift: { claimed: 0, left: 0, given: false, claims: [], group: g, mine: null, shareOffered: false } } as unknown as Wish);
    await wait(20);
    expect(share()).toBe('Your share ₹5,000');
    await act(async () => { await setLocale('fr'); });
    render({ ...wish(2_500_000), priceCurrency: 'INR', gift: { claimed: 0, left: 0, given: false, claims: [], group: { ...g, myShareApprox: { amountMinor: 4_700, currency: 'CHF', rateOf: null } }, mine: null, shareOffered: false } } as unknown as Wish);
    await wait(20);
    expect(share()).toMatch(/^Votre part : 5 000 ₹ · environ 47 CHF$/);
  });
});

describe('"Share the cost with others": the gift costs, and your share', () => {
  it('CHF 159 with a share of 40: one POST starts it and chips in, and says so', async () => {
    const changed = vi.fn();
    await open(wish(15_900), changed);
    expect(field('The gift costs (CHF)').value).toBe('159');
    expect(document.querySelector('.notice')!.textContent).toBe('Everyone giving to Léo can chip in. Léo never sees it.');
    expect(field('Your share (CHF)').value).toBe('');
    expect(document.getElementById(field('Your share (CHF)').getAttribute('aria-describedby')!)!.textContent).toMatch(/^Leave it empty to chip in later/);
    type(field('Your share (CHF)'), '40');
    await click(button('Start the group gift'));
    expect(asking()).toBeUndefined(); // the price itself: nothing to ask
    expect(posts).toEqual([{ url: '/api/wishes/w_lamp/group', body: { targetMinor: 15_900, myShareMinor: 4_000 } }]);
    expect(changed).toHaveBeenCalledOnce();
    expect(plain(currentToast()?.text)).toBe('Group gift started, with your share of CHF 40.');
  });

  it('your share left empty: started without chipping in', async () => {
    await open(wish(15_900));
    type(field('The gift costs (CHF)'), "1'299.50");
    await click(button('Start the group gift'));
    expect(posts).toEqual([{ url: '/api/wishes/w_lamp/group', body: { targetMinor: 129_950 } }]);
    expect(currentToast()?.text).toBe('Group gift started.');
  });

  it('below the price, asks first; "Change it" sends nothing, "Yes, start it" does', async () => {
    await open(wish(15_900));
    type(field('The gift costs (CHF)'), '120');
    type(field('Your share (CHF)'), '40.-');
    await click(button('Start the group gift'));
    const sheet = asking()!;
    expect(plain(sheet.querySelector('.sheet-title')!.textContent)).toBe('Start at CHF 120?');
    expect(plain(sheet.textContent)).toContain('The wish says it costs CHF 159. The group gift is enough once the shares reach CHF 120.');
    await click(button('Change it'));
    expect(posts).toEqual([]);
    expect(field('The gift costs (CHF)').value).toBe('120'); // what was typed stays
    await click(button('Start the group gift'));
    await click(button('Yes, start it'));
    expect(posts).toEqual([{ url: '/api/wishes/w_lamp/group', body: { targetMinor: 12_000, myShareMinor: 4_000 } }]);
  });

  it('refuses before sending: a share past what it costs, words for a number, another currency, nothing it costs', async () => {
    await open(wish(15_900));
    type(field('Your share (CHF)'), '160');
    await click(button('Start the group gift'));
    expect(errors()).toEqual(['Your share is at most what the gift costs.']);
    expect(field('Your share (CHF)').getAttribute('aria-invalid')).toBe('true');
    type(field('Your share (CHF)'), 'forty');
    await click(button('Start the group gift'));
    expect(errors()).toEqual(['Your share is a number, like 40 or 40.50, or leave it empty.']);
    type(field('Your share (CHF)'), '€40');
    await click(button('Start the group gift'));
    expect(errors()).toEqual(['Amounts here are in CHF. Type the amount in CHF.']);
    type(field('Your share (CHF)'), '');
    type(field('The gift costs (CHF)'), '');
    await click(button('Start the group gift'));
    expect(errors()).toEqual(['What the gift costs is a number, like 159 or 159.50.']);
    expect(field('The gift costs (CHF)').getAttribute('aria-invalid')).toBe('true');
    expect(posts).toEqual([]);
  });

  it('a wish without a price (offered inside "I\'ll get it"): what it costs starts empty, and no price to ask about', async () => {
    act(() => root.render(h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } },
      h(ConfirmHost, null, h(GroupForm, { currency: 'CHF', wish: wish(null), to: 'Léo', onDone: () => undefined })))));
    await wait(20);
    expect(field('The gift costs (CHF)').value).toBe('');
    type(field('The gift costs (CHF)'), '50');
    await click(button('Start the group gift'));
    expect(asking()).toBeUndefined();
    expect(posts).toEqual([{ url: '/api/wishes/w_lamp/group', body: { targetMinor: 5_000 } }]);
  });

  it('in French', async () => {
    await act(async () => { await setLocale('fr'); });
    await open(wish(15_900), undefined, 'Partager le coût avec d’autres'); // the row's button is French too
    expect([...document.querySelectorAll('button')].some((b) => b.textContent?.startsWith('Share the cost'))).toBe(false);
    expect(field('Le cadeau coûte (CHF)').value).toBe('159');
    type(field('Votre part (CHF)'), '40');
    type(field('Le cadeau coûte (CHF)'), '120');
    await click(button('Lancer le cadeau commun'));
    expect(plain(asking()!.querySelector('.sheet-title')!.textContent)).toBe('Commencer à 120 CHF ?');
    await click(button('Oui, commencer'));
    expect(posts).toEqual([{ url: '/api/wishes/w_lamp/group', body: { targetMinor: 12_000, myShareMinor: 4_000 } }]);
    expect(currentToast()?.text).toMatch(/^Cadeau commun lancé, avec votre part de /);
  });

  it('a refusal from the server goes where it belongs: someone else\'s start or claim to the sheet, no field marked wrong', async () => {
    const answer = (status: number, body: object) => vi.stubGlobal('fetch', async () => ({ status, ok: false, json: async () => body }));
    await open(wish(15_900));
    const invalid = () => [...document.querySelectorAll('input[aria-invalid="true"]')].map((x) => x.id);
    for (const code of ['taken', 'group_gift_already', 'no_currency_yet', 'listed_only']) {
      answer(409, { error: 'refused', code });
      await click(button('Start the group gift'));
      expect(errors()).toHaveLength(1);
      expect(invalid()).toEqual([]);
      // above the button, below both fields
      const notice = document.querySelector('.notice-error')!;
      expect(notice.nextElementSibling).toBe(button('Start the group gift'));
    }
    answer(409, { error: 'refused', code: 'share_changes_today' });
    type(field('Your share (CHF)'), '40');
    await click(button('Start the group gift'));
    expect(invalid()).toEqual([field('Your share (CHF)').id]);
    answer(400, { error: 'refused', code: 'field_whole_number', params: { field: 'targetMinor', min: 1, max: 100_000_000_000 } });
    await click(button('Start the group gift'));
    expect(invalid()).toEqual([field('The gift costs (CHF)').id]);
    answer(400, { error: 'refused', code: 'field_whole_number', params: { field: 'myShareMinor', min: 1, max: 100_000_000_000 } });
    await click(button('Start the group gift'));
    expect(invalid()).toEqual([field('Your share (CHF)').id]);
  });

  it('a refusal from the server is in the reader\'s language, not the server\'s English (review of 1.14)', async () => {
    const answer = (code: string, error: string) => vi.stubGlobal('fetch', async () => ({ status: 409, ok: false, json: async () => ({ error, code }) }));
    await open(wish(15_900));
    answer('group_gift_already', 'it is a group gift already');
    await click(button('Start the group gift'));
    expect(errors()).toEqual(['Someone has made this a group gift already.']);
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    await act(async () => { await setLocale('fr'); });
    await open(wish(15_900), undefined, 'Partager le coût avec d’autres');
    for (const [code, english, french] of [
      ['group_gift_already', 'it is a group gift already', 'Quelqu’un en a déjà fait un cadeau commun.'],
      ['taken', 'someone is getting it already', 'Quelqu’un l’offre déjà.'],
      ['share_changes_today', 'you changed your share 3 times today: again tomorrow', 'Vous avez modifié votre part 3 fois aujourd’hui. Vous pourrez la modifier de nouveau demain.'],
    ]) {
      answer(code, english);
      await click(button('Lancer le cadeau commun'));
      expect(errors()).toEqual([french]);
    }
    // a code the catalogue does not write yet still shows the server's English
    answer('not_group_gift', 'it is not a group gift');
    await click(button('Lancer le cadeau commun'));
    expect(errors()).toEqual(['It is not a group gift']);
  });

  it('an error is read with its field: each field\'s notice is in its aria-describedby while it shows (review of 1.14)', async () => {
    await open(wish(15_900));
    const described = (label: string) => (field(label).getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean).map((x) => document.getElementById(x)?.textContent);
    expect(described('The gift costs (CHF)')).toEqual([]);
    type(field('Your share (CHF)'), '160');
    await click(button('Start the group gift'));
    expect(described('Your share (CHF)')).toEqual([expect.stringMatching(/^Leave it empty to chip in later/), 'Your share is at most what the gift costs.']);
    expect(described('The gift costs (CHF)')).toEqual([]);
    type(field('Your share (CHF)'), '');
    type(field('The gift costs (CHF)'), 'lots');
    await click(button('Start the group gift'));
    expect(described('The gift costs (CHF)')).toEqual(['What the gift costs is a number, like 159 or 159.50.']);
    expect(described('Your share (CHF)')).toEqual([expect.stringMatching(/^Leave it empty to chip in later/)]);
  });
});

describe('"Chip in" on a group gift someone started', () => {
  const grouped = { ...wish(15_900), gift: { claimed: 0, left: 1, given: false, claims: [], mine: null,
    group: { state: 'open', myShareMinor: null, enough: false, givers: [], canManage: false } } } as unknown as Wish;

  it('in French: the opener, the sheet, its field and its error, linked to the field (review of 1.14)', async () => {
    await act(async () => { await setLocale('fr'); });
    await open(grouped, undefined, 'Participer');
    expect(document.querySelector('.sheet-title')!.textContent).toBe('Participer');
    expect(document.querySelector('.sheet .notice')!.textContent).toMatch(/^Les autres personnes qui offrent voient que vous participez/);
    const box = field('Votre part (CHF)');
    expect(box.getAttribute('aria-describedby')).toBeNull();
    await click([...document.querySelectorAll<HTMLButtonElement>('button[type="submit"]')].at(-1)!);
    expect(errors()).toEqual(['Un montant, comme 30 ou 30,50.']);
    expect(document.getElementById(box.getAttribute('aria-describedby')!)!.textContent).toBe('Un montant, comme 30 ou 30,50.');
    expect(document.body.textContent).not.toMatch(/Chip in|Your share|An amount/);
  });
});
