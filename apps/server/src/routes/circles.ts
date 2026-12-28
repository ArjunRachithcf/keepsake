// Circles (ADR 0018, Model R; slice 4.1c): named groups of the family that decide who sees whom. Everyone reads the
// circles they are in (admins, all of them); admins make, change and remove them; an admin or a circle's stewards set
// who is in it. Where parcels go is read only in the household's answer (`parcels`), never here. Who may is
// household/circles.ts's.
import { CIRCLE_KINDS } from '@keepsake/contracts';
import type { Data } from '../data';
import { Refused } from '../errors';
import type { Router } from '../router';
import { bool, circleMembers, nullablePlainText, nullableText, object, oneOf, plainText, type Body } from '../validate';

const FIELDS = ['name', 'kind', 'autoJoin', 'place', 'parcelNote'];
/** The most people one circle holds: the household's people are bounded well below it. */
const MAX_MEMBERS = 500;

function fields(b: Body, required: boolean) {
  const out = {
    name: plainText(b, 'name', 60, { required }),
    kind: oneOf(b, 'kind', CIRCLE_KINDS, { required }),
    autoJoin: bool(b, 'autoJoin'),
    // A home's only (the module refuses them on kin): its place ("Lives in") and "Where parcels go", an address.
    place: nullablePlainText(b, 'place', 60),
    parcelNote: nullableText(b, 'parcelNote', 300),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as Partial<{ name: string; kind: (typeof CIRCLE_KINDS)[number]; autoJoin: boolean; place: string | null; parcelNote: string | null }>;
}

export function circleRoutes(api: Router, data: Data) {
  api.get('/circles', (r) => data.view(r).circles());

  api.post('/circles', (r, res) => {
    const f = fields(object(r.body, FIELDS), true);
    const id = data.circles.add(r, { name: f.name!, kind: f.kind!, autoJoin: f.autoJoin ?? false, place: f.place ?? null, parcelNote: f.parcelNote ?? null });
    res.created();
    return data.view(r).circle(id);
  });

  api.patch('/circles/:circleId', (r) => {
    const f = fields(object(r.body, FIELDS), false);
    if (!Object.keys(f).length) throw Refused.field('name', 'required');
    return data.view(r).circle(data.circles.edit(r, r.params.circleId, f));
  });

  api.delete('/circles/:circleId', (r) => data.circles.remove(r, r.params.circleId));

  // The circles as the caller reads them after the change, the same answer as GET /circles, so the screen redraws from
  // it. A steward cannot take themselves out (that changes the stewards, an admin's to do: circles.ts `setMembers`).
  api.put('/circles/:circleId/members', (r) => {
    data.circles.setMembers(r, r.params.circleId, circleMembers(object(r.body, ['members']), MAX_MEMBERS));
    return data.view(r).circles();
  });
}
