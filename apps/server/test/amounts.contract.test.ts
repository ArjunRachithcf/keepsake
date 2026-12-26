// The amounts in contracts/amounts.json, as the server reads a shop page's price (`minorUnits`, slice 1.1, ADR 0016):
// the web reads a typed price the same way, held to the same file (apps/web/test/amounts.contract.test.ts).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { minorUnits } from '../src/wishes/preview';

const { amounts } = JSON.parse(readFileSync(new URL('../../../contracts/amounts.json', import.meta.url), 'utf8')) as { amounts: [string, string, number | null][] };

describe('contracts/amounts.json, read by minorUnits', () => {
  it('holds amounts in each way the slice names', () => {
    const texts = amounts.map((a) => a[0]);
    for (const v of ['50.-', '1,299', "1'299.50", '39,90', '1 299,50', '1,29,900', '20 francs', 'CHF 20', '20 CHF']) expect(texts).toContain(v);
  });
  it.each(amounts)('%s %s → %s', (text, currency, want) => expect(minorUnits(text, currency)).toBe(want));
});
