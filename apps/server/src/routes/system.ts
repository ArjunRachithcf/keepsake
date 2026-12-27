// Public: says only that the server runs, its version and mode, and the welcome's addresses and the edge's name
// (operator settings, ADR 0014 and 0020; contracts/openapi.yaml, docs/security.md).
import type { Data } from '../data';
import type { Router } from '../router';
import { VERSION } from '../version';

export function systemRoutes(api: Router, data: Data) {
  api.get('/health', { public: true }, (r) => data.publicView(r).health(VERSION));
  api.get('/welcome', { public: true }, (r) => data.publicView(r).welcome());
}
