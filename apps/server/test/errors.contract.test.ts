// Refusals carry a code (ADR 0015, slice 0.5): `{ error, code }`, and `params` for a field's problem. The page decides
// by the code and writes it in the reader's language; the English stays for logs and older pages. Checked here: every
// refusal the catalogue can make fits contracts/openapi.yaml's Error, the seam's check (isRefusal) lets exactly those
// through, and the API sends them so.
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { englishOf, FIELD_PROBLEMS, FIELDS, isRefusal, Refused, refusal, REFUSALS, type Code } from '../src/errors';
import { ajv, household, ORIGIN, pointer, sessionCookie, standalone, withM4 } from './helpers';

const errorSchema = () => ajv.getSchema(pointer('components', 'schemas', 'Error'))!;
const codes = Object.keys(REFUSALS) as Code[];

describe('the catalogue', () => {
  it('each code is a lower-case name, and each says something of its own', () => {
    for (const c of codes) expect(c).toMatch(/^[a-z][a-z0-9_]{0,63}$/);
    expect(new Set(Object.values(REFUSALS)).size).toBe(codes.length);
    for (const p of Object.keys(FIELD_PROBLEMS)) expect(codes).not.toContain(`field_${p}`);
  });

  it('every plain refusal fits the contract and the seam', () => {
    const validate = errorSchema();
    for (const c of codes) {
      const body = refusal(c);
      expect(body).toEqual({ error: REFUSALS[c], code: c });
      expect(validate(body), `${c}: ${JSON.stringify(validate.errors)}`).toBe(true);
      expect(isRefusal(body), c).toBe(true);
      expect(new Refused(409, c).body()).toEqual(body);
    }
  });

  it('every field problem, with its params, fits the contract and the seam', () => {
    const validate = errorSchema();
    for (const p of Object.keys(FIELD_PROBLEMS) as (keyof typeof FIELD_PROBLEMS)[]) {
      const [template, ...names] = FIELD_PROBLEMS[p] as readonly [string, ...string[]];
      const fill = names.map((n) => (n === 'values' ? ['en', 'fr'] : 7));
      const body = Refused.field('name', p, ...fill).body();
      expect(body.code).toBe(`field_${p}`);
      expect(body.params).toEqual({ field: 'name', ...Object.fromEntries(names.map((n, i) => [n, fill[i]])) });
      expect(body.error).toBe(`name: ${template.replace(/#/g, '7').replace(/@/g, 'en, fr')}`);
      expect(validate(body), `${p}: ${JSON.stringify(validate.errors)}`).toBe(true);
      expect(isRefusal(body), p).toBe(true);
    }
  });

  it('a field\'s problem is built only with its params: the constructor takes plain codes (slice 0.5 review)', () => {
    // @ts-expect-error a field's code without its params would be a refusal the seam turns into a 500
    expect(() => new Refused(400, 'field_required')).not.toThrow();
    // @ts-expect-error params come only from Refused.field and Refused.unknownField
    expect(new Refused(400, 'not_found', { field: 'name' }).body()).toEqual(refusal('not_found'));
  });

  it('an unknown field is named only in letters', () => {
    expect(Refused.unknownField('colour').body()).toEqual({ error: 'unknown field colour', code: 'unknown_field', params: { name: 'colour' } });
    expect(Refused.unknownField('<b>hi</b>').body()).toEqual({ error: 'unknown field', code: 'unknown_field' });
    expect(isRefusal(Refused.unknownField('colour').body())).toBe(true);
  });
});

describe('the seam lets nothing else through', () => {
  it.each([
    ['no code', { error: 'not found' }],
    ['an unknown code', { error: 'not found', code: 'not_a_code' }],
    ['English of another code', { error: 'admins only', code: 'not_found' }],
    ['English of nothing', { error: 'Robin has claimed it', code: 'taken' }],
    ['another key', { error: 'not found', code: 'not_found', rows: [] }],
    ['params on a plain refusal', { error: 'not found', code: 'not_found', params: { field: 'name' } }],
    ['a field outside the list', { error: 'secret: required', code: 'field_required', params: { field: 'secret' } }],
    ['a missing number', { error: 'name: 1 to # characters', code: 'field_chars', params: { field: 'name' } }],
    ['a number given as text', { error: 'name: 1 to 60 characters', code: 'field_chars', params: { field: 'name', max: '60' } }],
    ['an extra param', { error: 'name: required', code: 'field_required', params: { field: 'name', extra: 1 } }],
    ['English that does not match its params', { error: 'name: 1 to 61 characters', code: 'field_chars', params: { field: 'name', max: 60 } }],
    ['a word that is not the code\'s own', { error: 'role: one of Robin Smith', code: 'field_one_of', params: { field: 'role', values: ['Robin Smith'] } }],
    ['an unknown field named with more than letters', { error: 'unknown field a b', code: 'unknown_field', params: { name: 'a b' } }],
    ['params that are a list', { error: 'name: required', code: 'field_required', params: ['name'] }],
  ])('%s', (_why, body) => {
    expect(isRefusal(body)).toBe(false);
  });

  it('englishOf knows only the catalogue', () => {
    expect(englishOf('not_found')).toBe('not found');
    expect(englishOf('field_chars', { field: 'name', max: 60 })).toBe('name: 1 to 60 characters');
    expect(englishOf('toString')).toBeNull();
    expect(englishOf('field_constructor', { field: 'name' })).toBeNull();
    expect(FIELDS).toContain('language');
  });
});

describe('the API sends codes', () => {
  it('a refusal, a field\'s problem, an unknown field, the auth hook and the 404', async () => {
    const db = household();
    const { app } = await buildApp(standalone(), db);
    const as = { cookie: sessionCookie(db, 'p_alex'), origin: ORIGIN };
    const send = (method: 'GET' | 'PATCH' | 'POST', url: string, payload?: unknown, headers: Record<string, string> = as) => app.inject({ method, url, payload: payload as object, headers });
    expect((await send('PATCH', '/api/people/p_nobody/settings', { nightPush: true })).json()).toEqual(refusal('no_such_person'));
    expect((await send('PATCH', '/api/me/settings', { language: 'xx' })).json()).toEqual({
      error: 'language: one of en, fr, de, hi, ml, or null', code: 'field_one_of_or_null', params: { field: 'language', values: ['en', 'fr', 'de', 'hi', 'ml'] },
    });
    expect((await send('PATCH', '/api/me/settings', { colour: 'red' })).json()).toEqual({ error: 'unknown field colour', code: 'unknown_field', params: { name: 'colour' } });
    expect((await send('GET', '/api/household', undefined, {})).json()).toEqual(refusal('signed_out'));
    expect((await send('POST', '/api/wishes', {}, { cookie: as.cookie, origin: 'https://elsewhere.example' })).json()).toEqual(refusal('other_origin'));
    expect((await send('GET', '/api/nothing')).json()).toEqual(refusal('not_found'));
    await app.close();
  });

  it('a wrong type for a day\'s hidden or kids is the field\'s problem, not a 500 (slice 0.5 review)', async () => {
    const db = withM4(household());
    const { app } = await buildApp(standalone(), db);
    const send = (method: 'POST' | 'PUT', url: string, payload: object) => app.inject({ method, url, payload, headers: { cookie: sessionCookie(db, 'p_sam'), origin: ORIGIN } });
    const boolean = (field: string) => ({ error: `${field}: true or false`, code: 'field_boolean', params: { field } });
    for (const [method, url, payload, field] of [
      ['POST', '/api/celebrations/c_b3/day', { options: [{ date: '2026-12-05' }], hidden: 'yes' }, 'hidden'],
      ['POST', '/api/celebrations/c_b3/day', { options: [{ date: '2026-12-05' }], kids: 1 }, 'kids'],
      ['PUT', '/api/celebrations/c_b2/day', { date: '2026-12-05', hidden: 'x' }, 'hidden'],
    ] as const) {
      const r = await send(method, url, payload);
      expect([r.statusCode, r.json()], `${method} ${url} ${field}`).toEqual([400, boolean(field)]);
    }
    await app.close();
  });
});
