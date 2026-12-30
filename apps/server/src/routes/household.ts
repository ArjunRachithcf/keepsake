// The household (spec §2): everyone in it sees it and each person's page; admins change it (its currency, the name
// of its place that clock times give, and the countries whose public holiday calendars give festivals' dates). Under HomersLab people are HomersLab's, so adding, changing and removing them
// answers 409 (kids' managers stay Keepsake's, and so do the children a parent adds here).
import { ROLES } from '@keepsake/contracts';
import type { Config } from '../config';
import { isBirthday, type Data } from '../data';
import { Refused } from '../errors';
import type { Req, Router } from '../router';
import { bool, id, ids, isCurrency, nicknameInput, nullablePlainText, object, oneOf, plainText, sizes, strings } from '../validate';

export function householdRoutes(api: Router, cfg: Config, data: Data) {
  const admin = (r: Req) => {
    if (data.me(r).role !== 'admin') throw new Refused(403, 'admins_only');
  };
  const standalone = () => {
    if (cfg.mode !== 'standalone') throw new Refused(409, 'people_at_edge');
  };

  api.get('/household', (r) => data.view(r).household());

  // The Family tab's block lines (slice 5.2): each person's next day, what is free on it, what waits for the caller's yes.
  api.get('/family', (r) => data.view(r).family());

  api.patch('/household', (r) => {
    admin(r);
    const b = object(r.body, ['currency', 'placeName', 'holidayCountries']);
    if (!('currency' in b) && !('placeName' in b) && !('holidayCountries' in b)) throw Refused.field('currency', 'required');
    if ('currency' in b && b.currency !== null && !isCurrency(b.currency)) throw new Refused(400, 'currency_code');
    // the household's place as clock times name it ("15:30 in Zurich", ADR 0017): blank or null clears it
    const place = 'placeName' in b ? nullablePlainText(b, 'placeName', 60) ?? null : undefined;
    // the countries whose public holiday calendar the admins add (slice 6.2c): two-letter codes, the whole list, checked
    // whole before anything is written, so a refused request changes nothing (review of 6.2c)
    const countries = b.holidayCountries;
    if (countries !== undefined && (!Array.isArray(countries) || countries.length > 50 || !countries.every((c) => typeof c === 'string'))) throw new Refused(400, 'holiday_countries');
    if (countries !== undefined) data.people.checkHolidayCountries(countries);
    if ('currency' in b) data.people.setCurrency(r, b.currency as string | null);
    if (place !== undefined) data.people.setPlaceName(r, place?.trim() ?? null);
    if (countries !== undefined) data.people.setHolidayCountries(r, countries as string[]);
    return data.view(r).household();
  });

  // "Prices that look like another currency" (slice 3.1, ADR 0016): the admins' one-time list of prices saved before
  // prices kept their own currency, a relabel of one (its currency only, never its figure as written), and "the rest
  // are right".
  api.get('/household/odd-prices', (r) => data.view(r).oddPrices());

  api.put('/household/odd-prices/:wishId', (r) => {
    admin(r);
    const b = object(r.body, ['currency']);
    if (!isCurrency(b.currency)) throw Refused.field('currency', 'currency');
    data.oddPrices.relabel(r, r.params.wishId, b.currency);
    return data.view(r).oddPrices();
  });

  api.delete('/household/odd-prices', (r) => {
    admin(r);
    data.oddPrices.done(r);
    return data.view(r).oddPrices();
  });

  api.post('/people', (r, res) => {
    admin(r);
    standalone();
    const b = object(r.body, ['name', 'role', 'confirmName']);
    const id = data.people.add(r, { name: plainText(b, 'name', 60, { required: true })!, role: oneOf(b, 'role', ROLES, { required: true })! }, bool(b, 'confirmName') ?? false);
    res.created();
    return data.view(r).person(id);
  });

  api.post('/children', (r, res) => {
    const b = object(r.body, ['name', 'birthday', 'guardian', 'managerIds', 'confirmName']);
    if (b.guardian !== true) throw new Refused(400, 'child_by_guardian');
    if (!isBirthday(b.birthday)) throw new Refused(400, 'birthday_date');
    const id = data.people.addChild(r, { name: plainText(b, 'name', 60, { required: true })!, birthday: b.birthday, managerIds: ids(b, 'managerIds', { max: 20 }) ?? [] }, bool(b, 'confirmName') ?? false);
    res.created();
    return data.view(r).person(id);
  });

  // Someone without an account, kept by family members (slice 4.5, ADR 0018): any grown-up, in both modes.
  api.post('/people/kept', (r, res) => {
    const b = object(r.body, ['name', 'birthday', 'keeperIds', 'circleIds', 'confirmName']);
    const name = plainText(b, 'name', 60, { required: true })!;
    if (b.birthday === undefined) throw Refused.field('birthday', 'required');
    if (!isBirthday(b.birthday)) throw new Refused(400, 'birthday_date');
    const id = data.people.addKept(r, { name, birthday: b.birthday, keeperIds: ids(b, 'keeperIds', { max: 20 }) ?? [], circleIds: ids(b, 'circleIds', { max: 20 }) ?? [] }, bool(b, 'confirmName') ?? false);
    res.created();
    return data.view(r).person(id);
  });

  // "The same person?" (slice 4.5): yes joins the account with the kept person, no clears the question. Yes answers
  // nothing: a keeper of a grown-up keeps them no longer once they have an account, and may not see them any more.
  api.post('/people/:personId/join', (r) => {
    const account = id(object(r.body, ['accountId']), 'accountId', { required: true })!;
    data.people.join(r, r.params.personId, account);
  });

  api.delete('/people/:personId/join/:accountId', (r) => {
    data.people.notSame(r, r.params.personId, r.params.accountId);
  });

  api.get('/people/:personId', (r) => data.view(r).personPage(r.params.personId, data.listFor(r.query)));

  // "Show {kid} their list" (slice 5.7): pictures and names only, as the kid sees their list; their keepers only.
  api.get('/people/:personId/show', (r) => data.view(r).show(r.params.personId));

  api.patch('/people/:personId', (r) => {
    admin(r);
    if (!data.people.isKeptHere(r.params.personId)) standalone();
    const b = object(r.body, ['name', 'role', 'confirmName']);
    data.people.edit(r, r.params.personId, { name: plainText(b, 'name', 60), role: oneOf(b, 'role', ROLES) }, bool(b, 'confirmName') ?? false);
    return data.view(r).person(r.params.personId);
  });

  api.delete('/people/:personId', (r) => {
    admin(r);
    if (!data.people.isKeptHere(r.params.personId)) standalone();
    data.people.remove(r, r.params.personId);
  });

  api.put('/people/:personId/managers', (r) => {
    admin(r);
    const list = ids(object(r.body, ['managerIds']), 'managerIds', { max: 20 });
    if (!list) throw Refused.field('managerIds', 'required');
    data.people.setManagers(r, r.params.personId, list);
    return data.view(r).person(r.params.personId);
  });

  api.put('/people/:personId/birthday', (r) => {
    const b = object(r.body, ['birthday']);
    if (b.birthday === undefined) throw Refused.field('birthday', 'required');
    if (!isBirthday(b.birthday)) throw new Refused(400, 'birthday_date');
    data.people.setBirthday(r, r.params.personId, b.birthday);
    return data.view(r).person(r.params.personId);
  });

  // What the caller calls someone, or what a kid they decide for calls them (slice 4.7): read back by them alone.
  api.put('/people/:personId/nickname', (r) => {
    const i = nicknameInput(r.body);
    data.people.setNickname(r, r.params.personId, i.name, i.kidId);
    return data.view(r).nickname(r.params.personId, i.kidId);
  });

  api.put('/people/:personId/own-photos', (r) => {
    const allowed = bool(object(r.body, ['allowed']), 'allowed');
    if (allowed === undefined) throw Refused.field('allowed', 'required');
    data.pictures.letKid(r, r.params.personId, allowed);
    return data.view(r).person(r.params.personId);
  });

  api.post('/people/:personId/invites', (r, res) => {
    data.auth.mayInvite(r, r.params.personId);
    if (cfg.mode !== 'standalone') throw new Refused(404, 'sign_in_at_edge');
    // Once someone has a passkey, only they add more (an admin cannot slip a passkey into someone's account).
    if (data.people.hasPasskey(r.params.personId)) throw new Refused(409, 'passkeys_their_own');
    data.fresh(r);
    res.created();
    return data.auth.invite(r, 'admin', r.params.personId);
  });

  api.delete('/people/:personId/invites', (r) => {
    data.auth.mayInvite(r, r.params.personId);
    if (cfg.mode !== 'standalone') throw new Refused(404, 'sign_in_at_edge');
    data.auth.cancelInvite(r, r.params.personId);
  });

  api.put('/people/:personId/profile', (r) => {
    const b = object(r.body, ['sizes', 'likes', 'pleaseNo']);
    data.people.setProfile(r, r.params.personId, {
      sizes: sizes(b),
      likes: strings(b, 'likes', { maxItems: 50, maxLength: 80, plain: true }),
      pleaseNo: strings(b, 'pleaseNo', { maxItems: 50, maxLength: 80, plain: true }),
    });
    return data.view(r).profile(r.params.personId);
  });
}
