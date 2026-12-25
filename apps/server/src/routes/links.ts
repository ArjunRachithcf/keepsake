// Guest links (ADR 0009) as the household sees them: make a share link or a personal draw link (the address is shown
// once), list the ones you manage (never their address again), revoke, or give one a new address. Who may is guests/guests.ts's and draws/draws.ts's.
import type { Data } from '../data';
import type { Router } from '../router';
import { linkLimits, object, plainText } from '../validate';

export function linkRoutes(api: Router, data: Data) {
  api.get('/links', (r) => data.view(r).links());

  api.post('/people/:personId/links', (r, res) => {
    const b = object(r.body, ['label', 'lasts', 'opens']);
    const made = data.links.share(r, r.params.personId, plainText(b, 'label', 60, { required: true })!, linkLimits(b));
    res.created();
    return made;
  });

  api.post('/celebrations/:celebrationId/guests', (r, res) => {
    const made = data.links.invite(r, r.params.celebrationId, plainText(object(r.body, ['name']), 'name', 60, { required: true })!);
    res.created();
    return made;
  });

  api.delete('/links/:linkId', (r) => data.links.revoke(r, r.params.linkId));

  // Longer, on the same address: whoever may make it.
  api.post('/links/:linkId/keep', (r) => data.links.keep(r, r.params.linkId, linkLimits(object(r.body, ['lasts', 'opens']))));

  // A new address for the same link (review M-b): its managers only; the old one and its sessions end.
  api.post('/links/:linkId/address', (r) => data.links.reissue(r, r.params.linkId));
}
