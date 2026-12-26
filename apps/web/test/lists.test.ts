// My wishes as blocks: every wish is on exactly one list, colours say whose day it is, and Family starts with whoever
// celebrates next.
import { describe, expect, it } from 'vitest';
import type { Celebration, Wish } from '../src/api';
import { tones } from '../src/blocks';
import { shortMoney } from '../src/format';
import { nextOf } from '../src/pages/Family';
import { andMore, listsOf } from '../src/pages/MyWishes';
import { turnsText } from '../src/blocks';
import { move, parse, pathOf } from '../src/router';

const cel = (id: string, people: string[]) => ({ id, name: id, people, birthdays: [], nextDate: '2026-12-31', daysUntil: 5 }) as unknown as Celebration;
const wish = (id: string, celebrationId: string | null) => ({ id, name: id, celebrationId, state: 'listed' }) as unknown as Wish;

describe('my lists', () => {
  it('put every wish on one list, any time last, and lose none of an earlier celebration', () => {
    const l = listsOf({ celebrations: [cel('xmas', ['a', 'b']), cel('mine', ['a'])], wishes: [wish('1', 'xmas'), wish('2', null), wish('3', 'gone'), wish('4', 'mine')] });
    expect(l.map((x) => [x.id, x.tone, x.wishes.map((w) => w.id)])).toEqual([['xmas', 'deep', ['1']], ['mine', 'violet', ['4']], ['earlier', 'teal', ['3']], ['any', 'soft', ['2']]]);
  });
  it('have no "earlier" when there is none', () => {
    expect(listsOf({ celebrations: [], wishes: [] }).map((x) => x.id)).toEqual(['any']);
  });
  it('say the first wishes and how many more', () => {
    expect([[], ['a'], ['a', 'b'], ['a', 'b', 'c']].map((x) => andMore(x))).toEqual(['', 'a', 'a and b', 'a, b and 1 more']);
  });
});

describe('colours and order', () => {
  it('own days are violet, shared ones deep and teal in turn', () => {
    expect([...tones([cel('a', ['x', 'y']), cel('b', ['x']), cel('c', ['x', 'y']), cel('d', ['x', 'y'])]).values()]).toEqual(['deep', 'violet', 'teal', 'deep']);
  });
  it('a shared birthday is an own day too, and says each age it knows', () => {
    const shared = (...turns: (number | null)[]) => ({ ...cel('b', ['p', 'q']), birthdays: turns.map((n, i) => ({ personId: ['p', 'q'][i]!, turns: n })) });
    const who = (id: string) => (id === 'p' ? { me: true, name: 'Alex' } : { me: false, name: 'Sam' });
    expect([...tones([shared(42, 40)]).values()]).toEqual(['violet']);
    expect([shared(42, 40), shared(null, 40), shared(42), shared(null), shared()].map((c) => turnsText(c, who))).toEqual(['You turn 42, Sam 40', 'Sam turns 40', 'You turn 42', '', '']);
  });
  it('someone\'s next day is their own before a shared one that is sooner', () => {
    const all = [cel('xmas', ['x', 'y']), cel('bday', ['x'])];
    expect(nextOf('x', all)?.id).toBe('bday');
    expect(nextOf('y', all)?.id).toBe('xmas');
    expect(nextOf('z', all)).toBeUndefined();
  });
});

describe('a list has its own address', () => {
  it('there and back', () => {
    for (const p of ['/', '/wishes/any', '/family', '/family/p_1', '/celebrations', '/celebrations/c_1', '/household']) expect(pathOf(parse(p))).toBe(p);
    expect(parse('/wishes/../x')).toEqual({ tab: 'wishes' });
    expect([move('/', '/wishes/any'), move('/wishes/any', '/'), move('/wishes/any', '/wishes/c_1'), move('/wishes/any', '/family')]).toEqual(['push', 'pop', 'fade', 'fade']);
  });
});

it('a price beside a name has cents only when there are some', () => {
  expect([shortMoney(12900, 'CHF'), shortMoney(12950, 'CHF')].map((s) => s.replace(/\s/g, ' '))).toEqual(['CHF 129', 'CHF 129.50']);
});
