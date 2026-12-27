// A guest's routes (ADR 0009): the token from the link's #fragment is exchanged (a POST, rate limited apart from the family's sign-ins,
// only after the guest taps Open) for a guest session on this device (two at most), which lasts as long as the link; after that a
// guest sees what their link reaches (each request names it: X-Keepsake-Link), gives their name, claims, opens their
// draw and asks. Nothing else: these routes take the guest session only, and no other route takes it.
import type { Data } from '../data';
import { Refused, type Field } from '../errors';
import type { Router } from '../router';
import { claimPatch, int, linkReading, object, plainText, text } from '../validate';

const required = <T>(v: T | undefined, field: Field): T => {
  if (v === undefined) throw Refused.field(field, 'required');
  return v;
};

/** A link by its token, or by its id on a device that opened it. */
function keyOf(body: unknown): unknown {
  const b = object(body, ['token', 'link']);
  if (b.token !== undefined && b.link !== undefined) throw new Refused(400, 'token_or_link');
  return b.link !== undefined ? { link: b.link } : b.token;
}

export function guestRoutes(api: Router, data: Data) {
  api.post('/guest/session', { public: true, budget: 'guest' }, (r, res) => {
    const s = data.guest.start(r, keyOf(r.body));
    res.startGuest(s.cookie, s.maxAge);
    return s.page;
  });

  // The same answer for every link, known or not.
  api.post('/guest/ask', { public: true, budget: 'guest' }, (r) => data.guest.askForLink(r, keyOf(r.body)));

  api.get('/guest', { guest: true }, (r) => data.guest.view(r).page());

  api.get('/guest/event.ics', { guest: true, calendar: true }, (r) => data.guest.view(r).celebrationFile());

  // The guest's language and currency (slice 2.5): kept on the link, so the server's own words follow them.
  api.patch('/guest', { guest: true }, (r) => {
    data.guest.setReading(r, linkReading(object(r.body, ['language', 'currency'])));
    return data.guest.view(r).page();
  });

  api.put('/guest/name', { guest: true }, (r) => {
    data.guest.setName(r, plainText(object(r.body, ['name']), 'name', 60, { required: true })!);
    return data.guest.view(r).page();
  });

  api.post('/guest/draw/open', { guest: true }, (r) => {
    data.guest.openDraw(r);
    return data.guest.view(r).page();
  });

  api.get('/guest/wishes/:wishId/picture', { guest: true }, (r) => data.guest.view(r).picture(r.params.wishId));

  api.put('/guest/wishes/:wishId/claim', { guest: true }, (r) => {
    const quantity = required(int(object(r.body, ['quantity']), 'quantity', 1, 99), 'quantity');
    return data.guest.view(r).wish(data.guest.claim(r, r.params.wishId, quantity));
  });

  api.patch('/guest/wishes/:wishId/claim', { guest: true }, (r) => {
    const p = claimPatch(r.body);
    return data.guest.view(r).wish(data.guest.editClaim(r, r.params.wishId, p));
  });

  api.delete('/guest/wishes/:wishId/claim', { guest: true }, (r) => data.guest.unclaim(r, r.params.wishId));

  api.post('/guest/questions', { guest: true }, (r, res) => {
    const id = data.guest.ask(r, text(object(r.body, ['text']), 'text', 200, { required: true })!);
    res.created();
    return data.guest.view(r).question(id);
  });

  api.post('/guest/sign-out', { guest: true }, (r, res) => {
    data.guest.signOut(r);
    res.endGuest();
  });
}
