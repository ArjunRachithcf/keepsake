// Celebrations (spec §3, ADR 0007): everyone sees them; grown-ups host; the host or an admin changes them.
import { isFestival, MAX_DAYS, POSTERS } from '@keepsake/contracts';
import type { CelebrationInput, CelebrationPatch, Data } from '../data';
import { Refused } from '../errors';
import type { Router } from '../router';
import { bool, dayAnswers, daySlot, ids, isDate, isId, nullablePlainText, nullableZone, object, oneOf, plainText, type Body } from '../validate';

const FIELDS = ['name', 'date', 'place', 'poster', 'recurrence', 'people', 'joins', 'timeZone', 'festival'];
const RECURRENCES = ['none', 'yearly', 'movable'] as const;

function fields(b: Body, required: boolean): Partial<CelebrationInput> {
  if (b.date !== undefined && !isDate(b.date)) throw new Refused(400, 'date_day');
  if (required && b.date === undefined) throw Refused.field('date', 'required');
  const people = ids(b, 'people', { min: 1, max: 100 });
  if (required && !people) throw Refused.field('people', 'required');
  const out: Partial<CelebrationInput> = {
    name: plainText(b, 'name', 60, { required }),
    date: b.date as string | undefined,
    place: nullablePlainText(b, 'place', 80),
    poster: oneOf(b, 'poster', POSTERS, { required }),
    recurrence: oneOf(b, 'recurrence', RECURRENCES, { required }),
    people,
    // Who of them joins in (slice 6.1): left out, everyone already on it keeps their role and anyone new is celebrated.
    joins: ids(b, 'joins', { max: 100 }),
    // Its own zone (slice 3.8): null is the household's. Never filled in from its host's here: the form shows it first.
    timeZone: nullableZone(b, 'timeZone'),
    // A movable one's festival (slice 6.2b): one Keepsake knows, or null for none.
    festival: festival(b),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

/** A festival as sent: a key of packages/contracts festivals.ts, or null; left out, undefined. */
function festival(b: Body): string | null | undefined {
  if (b.festival === undefined || b.festival === null) return b.festival;
  if (!isFestival(b.festival)) throw new Refused(400, 'festival_unknown');
  return b.festival;
}

/**
 * A change's fields, and the date of a movable one's that its `date` corrects (review of 6.2a): only with a `date`.
 */
function patchFields(b: Body): CelebrationPatch {
  if (b.replacesDate === undefined) return fields(b, false);
  if (!isDate(b.replacesDate) || b.date === undefined) throw new Refused(400, 'replaces_date_day');
  const patch: CelebrationPatch = fields(b, false);
  patch.replacesDate = b.replacesDate;
  return patch;
}

function replaces(b: Body): string | null {
  if (b.replaces === undefined || b.replaces === null) return null;
  if (!isId(b.replaces)) throw new Refused(400, 'replaces_day_plan');
  return b.replaces;
}

export function celebrationRoutes(api: Router, data: Data) {
  api.get('/celebrations', (r) => data.view(r).celebrations());

  api.post('/celebrations', (r, res) => {
    const f = fields(object(r.body, FIELDS), true) as CelebrationInput;
    const id = data.celebrations.add(r, { ...f, place: f.place ?? null, timeZone: f.timeZone ?? null });
    res.created();
    return data.view(r).celebration(id);
  });

  api.get('/celebrations/:celebrationId', (r) => data.view(r).celebrationPage(r.params.celebrationId));

  api.patch('/celebrations/:celebrationId', (r) => {
    data.celebrations.edit(r, r.params.celebrationId, patchFields(object(r.body, [...FIELDS, 'replacesDate'])));
    return data.view(r).celebration(r.params.celebrationId);
  });

  // "Keep it on this date" (slice 6.2b): its host answers the offer to let a yearly one's date move, which is not made again.
  api.delete('/celebrations/:celebrationId/festival-offer', (r) => {
    data.celebrations.keepDate(r, r.params.celebrationId);
    return data.view(r).celebration(r.params.celebrationId);
  });

  api.post('/celebrations/:celebrationId/day', (r) => {
    const b = object(r.body, ['options', 'hidden', 'kids', 'replaces']);
    if (!Array.isArray(b.options) || b.options.length < 1 || b.options.length > MAX_DAYS) throw new Refused(400, 'options_count');
    const options = b.options.map((o) => daySlot(object(o, ['date', 'from', 'to'])));
    if (new Set(options.map((o) => `${o.date} ${o.from} ${o.to}`)).size !== options.length) throw new Refused(400, 'options_each_once');
    data.celebrations.askDays(r, r.params.celebrationId, { options, hidden: bool(b, 'hidden') ?? false, kids: bool(b, 'kids') ?? true, replaces: replaces(b) });
    return data.view(r).celebration(r.params.celebrationId);
  });

  api.put('/celebrations/:celebrationId/day', (r) => {
    const b = object(r.body, ['date', 'from', 'to', 'hidden', 'replaces']);
    data.celebrations.pickDay(r, r.params.celebrationId, { ...daySlot(b), hidden: bool(b, 'hidden') ?? false, replaces: replaces(b) });
    return data.view(r).celebration(r.params.celebrationId);
  });

  api.delete('/celebrations/:celebrationId/day/:planId', (r) => {
    data.celebrations.dropDay(r, r.params.celebrationId, r.params.planId);
    return data.view(r).celebration(r.params.celebrationId);
  });

  api.put('/celebrations/:celebrationId/day/:planId/answers', (r) => {
    const b = object(r.body, ['answers', 'personId']);
    const answers = dayAnswers(b.answers);
    if (b.personId !== undefined && !isId(b.personId)) throw new Refused(400, 'person_in_household');
    data.celebrations.answerDays(r, r.params.celebrationId, r.params.planId, (b.personId as string | undefined) ?? null, answers);
    return data.view(r).celebration(r.params.celebrationId);
  });

  api.post('/celebrations/:celebrationId/day/:planId/remind', (r) => {
    data.celebrations.remindDays(r, r.params.celebrationId, r.params.planId);
    return data.view(r).celebration(r.params.celebrationId);
  });

  api.post('/celebrations/:celebrationId/merge', (r) => {
    const b = object(r.body, ['with']);
    if (!isId(b.with)) throw Refused.field('with', 'required');
    data.celebrations.merge(r, r.params.celebrationId, b.with);
    return data.view(r).celebration(r.params.celebrationId);
  });

  // "Take it back", or "Not this time".
  api.delete('/celebrations/:celebrationId/merge/:otherId', (r) => {
    data.celebrations.dropAsk(r, r.params.celebrationId, r.params.otherId);
    return data.view(r).celebration(r.params.celebrationId);
  });

  api.delete('/celebrations/:celebrationId/merge', (r) => {
    data.celebrations.split(r, r.params.celebrationId);
    return data.view(r).celebration(r.params.celebrationId);
  });

  api.delete('/celebrations/:celebrationId', (r) => data.celebrations.remove(r, r.params.celebrationId));
}
