// Guest links (ADR 0009) as the household sees them: make a share link or a personal draw link (the address is shown
// once), list the ones you manage (never their address again), set the language and currency its page reads in
// (slice 2.5), revoke, or give one a new address. Who may is guests/guests.ts's and draws/draws.ts's.
import type { Data } from '../data';
import type { Router } from '../router';
import { linkLimits, linkReading, object, plainText } from '../validate';

export function linkRoutes(api: Router, data: Data) {
  api.get('/links', (r) => data.view(r).links());

  api.post('/people/:personId/links', (r, res) => {
    const b = object(r.body, ['label', 'lasts', 'opens', 'language', 'currency']);
    const made = data.links.share(r, r.params.personId, plainText(b, 'label', 60, { required: true })!, linkLimits(b), linkReading(b));
    res.created();
    return made;
  });

  api.post('/celebrations/:celebrationId/guests', (r, res) => {
    const b = object(r.body, ['name', 'language', 'currency']);
    const made = data.links.invite(r, r.params.celebrationId, plainText(b, 'name', 60, { required: true })!, linkReading(b));
    res.created();
    return made;
  });

  api.delete('/links/:linkId', (r) => data.links.revoke(r, r.params.linkId));

  // The language its page opens in and the currency its prices are read in (slice 2.5): whoever manages it.
  api.patch('/links/:linkId', (r) => data.links.setReading(r, r.params.linkId, linkReading(object(r.body, ['language', 'currency']))));

  // Longer, on the same address: whoever may make it.
  api.post('/links/:linkId/keep', (r) => data.links.keep(r, r.params.linkId, linkLimits(object(r.body, ['lasts', 'opens']))));

  // A new address for the same link (review M-b): its managers only; the old one and its sessions end.
  api.post('/links/:linkId/address', (r) => data.links.reissue(r, r.params.linkId));
}
