// Notices, Web Push, "Remind me" and thank-yous (ADR 0010); "Add from a link" (ADR 0011). Who may act is the facade's
// and the domain modules'; what comes back is the view layer's, for the request's person.
import type { Data } from '../data';
import { Refused } from '../errors';
import type { Router } from '../router';
import { endpoint, id, nullableInt, object, picture, PICTURE_BODY, pushSubscription, shopLink, text, thanksInput } from '../validate';

export function noticeRoutes(api: Router, data: Data) {
  api.get('/notices', (r) => data.view(r).notices());

  // "Mark seen" sends nothing (or `{}`): all of them; following one sends its id.
  api.post('/notices/read', (r) => data.notices.read(r, r.body === undefined || r.body === null ? undefined : id(object(r.body, ['id']), 'id')));

  // "Undo" on a kid's `kid_did` notice (slice 4.6b): a change to a listed wish or to their profile.
  api.post('/notices/:noticeId/undo', (r) => data.notices.undo(r, r.params.noticeId));

  // A kid is about to sign out (slice 4.6b): their parents are told. Anyone else's call does nothing.
  api.post('/me/signing-out', (r) => data.people.signingOut(r));

  api.get('/push', (r) => data.view(r).push());

  api.put('/push/subscription', (r) => data.push.subscribe(r, pushSubscription(r.body)));

  api.post('/push/unsubscribe', (r) => data.push.unsubscribe(r, endpoint(r.body)));

  api.put('/people/:personId/reminder', (r) => {
    const b = object(r.body, ['days']);
    if (b.days === undefined) throw Refused.field('days', 'required');
    data.notices.remind(r, r.params.personId, nullableInt(b, 'days', 1, 60) ?? null);
    return data.view(r).reminder(r.params.personId);
  });

  // With one photo or drawing, if the device sends one (slice 5.7): a picture of 100 KB, as text.
  api.put('/wishes/:wishId/thanks', { bodyLimit: PICTURE_BODY }, (r) => {
    const x = thanksInput(r.body);
    const wishId = data.thanks.say(r, r.params.wishId, x.text, x.image);
    return data.view(r).thanks(wishId);
  });

  // A thank-you's photo or drawing (slice 5.7): read by whoever reads the thank-you, changed by whoever may write it.
  api.get('/wishes/:wishId/thanks/picture', (r) => data.view(r).thanksPicture(r.params.wishId));

  api.put('/wishes/:wishId/thanks/picture', { bodyLimit: PICTURE_BODY }, (r) => {
    data.thanks.picture(r, r.params.wishId, picture(r.body, false).image);
    return data.view(r).thanks(r.params.wishId);
  });

  api.delete('/wishes/:wishId/thanks/picture', (r) => data.thanks.dropPicture(r, r.params.wishId));

  api.post('/link-preview', (r) => data.preview(r, shopLink(r.body)));

  api.post('/link-preview/picture', (r) => data.pictures.fromShop(r, text(object(r.body, ['ticket']), 'ticket', 40, { required: true })!));
}
