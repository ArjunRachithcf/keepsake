// Gifts (spec §3, ADR 0003): claim, bought, given, unclaim; group gifts and shares; after the celebration, a giver's
// name on a gift. Who may act is gifts/gifts.ts's (givers only: never the wish's person, never a kid, decided before
// any gift is read); what comes back is the view layer's, for the request's person.
import { GROUP_STATES } from '@keepsake/contracts';
import type { Data } from '../data';
import { Refused, type Field } from '../errors';
import type { Router } from '../router';
import { MONEY_MAX as MONEY, bool, claimPatch, id, int, nullableDay, nullableId, object, oneOf, plainText } from '../validate';

const required = <T>(v: T | undefined, field: Field): T => {
  if (v === undefined) throw Refused.field(field, 'required');
  return v;
};

export function giftRoutes(api: Router, data: Data) {
  api.put('/wishes/:wishId/claim', (r) => {
    const quantity = required(int(object(r.body, ['quantity']), 'quantity', 1, 99), 'quantity');
    return data.view(r).wish(data.gifts.claim(r, r.params.wishId, quantity));
  });

  api.patch('/wishes/:wishId/claim', (r) => {
    const p = claimPatch(r.body);
    return data.view(r).wish(data.gifts.editClaim(r, r.params.wishId, p));
  });

  api.delete('/wishes/:wishId/claim', (r) => data.gifts.unclaim(r, r.params.wishId));

  // "I'm bringing something else" (slice 5.5): something not on the person's list, with the caller's claim on it.
  api.post('/people/:personId/offlist', (r, res) => {
    const b = object(r.body, ['text', 'celebrationId', 'giveOn']);
    const wishId = data.gifts.bringOffList(r, r.params.personId, {
      text: plainText(b, 'text', 120, { required: true })!, celebrationId: nullableId(b, 'celebrationId') ?? null, giveOn: nullableDay(b, 'giveOn') ?? null,
    });
    res.created();
    return data.view(r).wish(wishId);
  });

  // Giving together (slice 5.4): the claim's giver adds a grown-up; its giver takes one off, or a co-giver steps off.
  api.post('/wishes/:wishId/claim/with', (r) => {
    const personId = required(id(object(r.body, ['personId']), 'personId'), 'personId');
    return data.view(r).wish(data.gifts.addWith(r, r.params.wishId, personId));
  });

  api.delete('/wishes/:wishId/claim/with/:personId', (r) => data.gifts.removeWith(r, r.params.wishId, r.params.personId));

  // What was posted to someone a grown-up keeps arrived (slice 5.3): their keeper says so.
  api.put('/wishes/:wishId/arrived', (r) => data.view(r).wish(data.gifts.arrived(r, r.params.wishId)));

  api.delete('/wishes/:wishId/imported-claim', (r) => data.gifts.releaseImported(r, r.params.wishId));

  api.put('/wishes/:wishId/named', (r) => {
    const named = required(bool(object(r.body, ['named']), 'named'), 'named');
    return data.view(r).wish(data.gifts.setNamed(r, r.params.wishId, named));
  });

  api.post('/wishes/:wishId/group', (r) => {
    const b = object(r.body, ['targetMinor', 'myShareMinor']);
    const target = required(int(b, 'targetMinor', 1, MONEY), 'targetMinor');
    return data.view(r).wish(data.gifts.startGroup(r, r.params.wishId, target, int(b, 'myShareMinor', 1, MONEY)));
  });

  api.patch('/wishes/:wishId/group', (r) => {
    const b = object(r.body, ['targetMinor', 'state']);
    const targetMinor = int(b, 'targetMinor', 1, MONEY);
    const state = oneOf(b, 'state', GROUP_STATES);
    if (targetMinor === undefined && state === undefined) throw new Refused(400, 'target_or_state');
    return data.view(r).wish(data.gifts.editGroup(r, r.params.wishId, { targetMinor, state }));
  });

  api.delete('/wishes/:wishId/group', (r) => data.gifts.endGroup(r, r.params.wishId));

  api.put('/wishes/:wishId/group/share', (r) => {
    const amount = required(int(object(r.body, ['amountMinor']), 'amountMinor', 1, MONEY), 'amountMinor');
    return data.view(r).wish(data.gifts.chipIn(r, r.params.wishId, amount));
  });

  api.delete('/wishes/:wishId/group/share', (r) => data.gifts.withdraw(r, r.params.wishId));
}
