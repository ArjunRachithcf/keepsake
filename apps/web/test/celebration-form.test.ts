// Starting a celebration: whom one tap ticks.
import { describe, expect, it } from 'vitest';
import { groupsOf } from '../src/celebration-form';

const p = (id: string, role: 'admin' | 'adult' | 'kid' = 'adult') => ({ id, role });
describe('ticking a group', () => {
  it('everyone, the grown-ups (admins too), the kids', () => {
    expect(groupsOf([p('a', 'admin'), p('r'), p('m', 'kid'), p('l', 'kid')])).toEqual([
      { label: 'Everyone', ids: ['a', 'r', 'm', 'l'] }, { label: 'Adults only', ids: ['a', 'r'] }, { label: 'Kids only', ids: ['m', 'l'] }]);
  });
  it('no adults and kids where there are only grown-ups; nothing for two people', () => {
    expect(groupsOf([p('a'), p('r'), p('s')]).map((g) => g.label)).toEqual(['Everyone']);
    expect(groupsOf([p('a'), p('m', 'kid')])).toEqual([]);
  });
});
