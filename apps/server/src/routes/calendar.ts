// Keepsake in the person's own calendar (celebrations/calendar.ts): their link, what a calendar reads there, and one
// celebration as a file.
import type { Data } from '../data';
import type { Router } from '../router';
import { calendarShows } from '../validate';

export function calendarRoutes(api: Router, data: Data) {
  api.get('/calendar', (r) => data.view(r).calendar());

  api.post('/calendar', (r, res) => {
    const made = data.calendar.make(r, calendarShows(r.body));
    res.created();
    return made;
  });

  api.put('/calendar', (r) => data.calendar.change(r, calendarShows(r.body)));

  api.delete('/calendar', (r) => data.calendar.stop(r));

  // Read by a calendar, which sends no cookie: the token in the address is all it has.
  api.get('/calendar/:token/keepsake.ics', { public: true, calendar: true, budget: 'calendar' }, (r) => data.calendar.read(r, r.params.token));

  api.get('/celebrations/:celebrationId/event.ics', { calendar: true }, (r) =>
    data.view(r).celebrationFile(r.params.celebrationId, (r.query as { every?: unknown }).every === 'year'));
}
