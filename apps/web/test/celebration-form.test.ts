// Starting a celebration: whom one tap ticks (each group named by its catalogue key, slice 2.4).
import { describe, expect, it } from 'vitest';
import { groupsOf } from '../src/celebration-form';

const p = (id: string, role: 'admin' | 'adult' | 'kid' = 'adult') => ({ id, role });
describe('ticking a group', () => {
  it('everyone, the grown-ups (admins too), the kids', () => {
    expect(groupsOf([p('a', 'admin'), p('r'), p('m', 'kid'), p('l', 'kid')])).toEqual([
      { label: 'celebrationForm.everyone', ids: ['a', 'r', 'm', 'l'] }, { label: 'celebrationForm.adults', ids: ['a', 'r'] }, { label: 'celebrationForm.kids', ids: ['m', 'l'] }]);
  });
  it('no adults and kids where there are only grown-ups; nothing for two people', () => {
    expect(groupsOf([p('a'), p('r'), p('s')]).map((g) => g.label)).toEqual(['celebrationForm.everyone']);
    expect(groupsOf([p('a'), p('m', 'kid')])).toEqual([]);
  });
});
