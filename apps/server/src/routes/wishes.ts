// Wishes (ADR 0007): the home screen, adding (your own, a kid's, or a suggestion), changing, approving, ordering.
// Who may do what is wishes/wishes.ts's; what comes back is the view layer's.
import { MAX_WISHES, type Data } from '../data';
import { Refused } from '../errors';
import type { Router } from '../router';
import { bool, id, ids, newWish, nullablePlainText, object, picture, WISH_FIELDS as FIELDS, wishFields as fields } from '../validate';

/** The word that may come with a no, for the suggester (slice 5.1a). */
const DECLINE_WORD = 200;
/** A picture of 100 KB, as text. */
const PICTURE_BODY = 140 * 1024;

export function wishRoutes(api: Router, data: Data) {
  api.get('/home', (r) => data.view(r).home(data.listFor(r.query)));

  // `holdForMe`: "I'll get it myself if it's a yes", on a suggestion of the caller's (slice 5.1c).
  api.post('/wishes', (r, res) => {
    const b = object(r.body, ['personId', ...FIELDS, 'holdForMe']);
    const personId = id(b, 'personId', { required: true })!;
    const wishId = data.wishes.add(r, personId, newWish(b), bool(b, 'holdForMe') ?? false);
    res.created();
    return data.view(r).wish(wishId);
  });

  api.patch('/wishes/:wishId', (r) => {
    const b = object(r.body, [...FIELDS, 'holdForMe']);
    const { holdForMe: _, ...rest } = b;
    data.wishes.edit(r, r.params.wishId, fields(rest, false), bool(b, 'holdForMe'));
    return data.view(r).wish(r.params.wishId);
  });

  api.get('/wishes/:wishId/picture', (r) => data.view(r).picture(r.params.wishId));

  api.put('/wishes/:wishId/picture', { bodyLimit: PICTURE_BODY }, (r) => {
    const p = picture(r.body);
    data.pictures.set(r, r.params.wishId, p.image, p.ticket);
    return data.view(r).wish(r.params.wishId);
  });

  api.delete('/wishes/:wishId/picture', (r) => data.pictures.drop(r, r.params.wishId));

  api.delete('/wishes/:wishId', (r) => data.wishes.remove(r, r.params.wishId));

  // "Put it back": a keeper lists a wish a kid removed again (slice 1.13); "Bring back": a declined one (slice 5.1a).
  api.post('/wishes/:wishId/restore', (r) => {
    data.wishes.restore(r, r.params.wishId);
    return data.view(r).wish(r.params.wishId);
  });

  api.post('/wishes/:wishId/approve', (r) => {
    data.wishes.approve(r, r.params.wishId);
    return data.view(r).wish(r.params.wishId);
  });

  // No to a suggestion or a kid's waiting wish (slice 5.1a): it is kept, to bring back; a word may come with it, for the
  // suggester or the kid whose waiting wish it was (a request without a body says none, as before). On a wish the caller
  // already said no to, only the word changes (slice 5.1b).
  api.post('/wishes/:wishId/decline', (r) => {
    const word = r.body === undefined || r.body === null ? undefined : nullablePlainText(object(r.body, ['word']), 'word', DECLINE_WORD);
    data.wishes.decline(r, r.params.wishId, word ?? null);
  });

  api.put('/people/:personId/wish-order', (r) => {
    const list = ids(object(r.body, ['wishIds']), 'wishIds', { max: MAX_WISHES });
    if (!list) throw Refused.field('wishIds', 'required');
    data.wishes.order(r, r.params.personId, list);
  });
}
