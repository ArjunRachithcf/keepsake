// The amounts in contracts/amounts.json, as the price box reads them (`parseMoney`, slice 1.1, ADR 0016): the server
// reads a shop page's price the same way, held to the same file (apps/server/test/amounts.contract.test.ts). Where the
// file says null, the box says it is not a price (undefined).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseMoney } from '../src/format';

const { amounts } = JSON.parse(readFileSync(new URL('../../../contracts/amounts.json', import.meta.url), 'utf8')) as { amounts: [string, string, number | null][] };

describe('contracts/amounts.json, read by parseMoney', () => {
  it.each(amounts)('%s %s → %s', (text, currency, want) => expect(parseMoney(text, currency)?.minor).toBe(want ?? undefined));
});
