// A person's own settings (slice 0.2; spec §11–13): the language they read, their time zone, the currency they read
// amounts in, night pushes, a parent's notices about their kids and whether others read their age (slice 4.3). Everyone
// reads and changes their own; whoever keeps someone (a kid's parents) changes theirs. Each setting is used from the
// slice that needs it.
import type { Data } from '../data';
import type { Router } from '../router';
import { settingsPatch } from '../validate';

export function settingsRoutes(api: Router, data: Data) {
  api.get('/me/settings', (r) => data.view(r).settings(data.me(r).id));

  api.patch('/me/settings', (r) => data.view(r).settings(data.settings.set(r, data.me(r).id, settingsPatch(r.body))));

  api.patch('/people/:personId/settings', (r) => data.view(r).settings(data.settings.set(r, r.params.personId, settingsPatch(r.body))));
}
