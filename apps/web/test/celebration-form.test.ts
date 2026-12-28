// Starting a celebration: whom one tap ticks (each group named by its catalogue key, slice 2.4).
import { describe, expect, it } from 'vitest';
import { groupsOf, isYearly, namesBirthday, ownZone } from '../src/celebration-form';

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

describe('a name that says a birthday, which Keepsake makes by itself', () => {
  const family = ['Anne', 'Robin', 'Léo', 'Ada'];
  it('English, German, Hindi and Malayalam say it in one word', () => {
    for (const n of ['Robin’s birthday', 'Geburtstag von Ada', 'अदा का जन्मदिन', 'അദയുടെ പിറന്നാൾ']) expect(namesBirthday(n, family), n).toBe(true);
    expect(namesBirthday('Wedding anniversary', family)).toBe(false);
  });
  it('French "anniversaire" only as one person\'s own or of someone in the family: a wedding, a couple\'s ("notre") or the grandparents\' is made by hand', () => {
    for (const n of ['Anniversaire de Léo', 'L’anniversaire d’Ada', 'anniversaire  de   robin et Ada', 'Mon anniversaire', 'Anniversaire de Le\u0301o',
      'Mon anniversaire des 40 ans', 'Mon anniversaire dimanche', 'Son anniversaire de 10 ans', 'Ton anniversaire', 'Notre anniversaire commun']) expect(namesBirthday(n, family), n).toBe(true);
    for (const n of ['Anniversaire de mariage', 'anniversaire  de mariage', 'Anniversaire de noces', 'Anniversaire des grands-parents', 'Notre anniversaire de mariage',
      'Anniversaire de mariage d’Anne et Robin', 'Anniversaire', 'Anniversaire de Mamie', 'Anniversaire d’Adam',
      'Notre anniversaire', 'Leur anniversaire', 'Votre anniversaire', 'Mon anniversaire de mariage', 'Son anniversaire de rencontre', 'Mon anniversaire d’adoption']) expect(namesBirthday(n, family), n).toBe(false);
  });
  it('a name comes back each year however its accent is typed', () => {
    for (const n of ['Noël', 'Noe\u0308l', 'Pâques', 'Pa\u0302ques', 'Père Noël secret', 'Anniversaire de noces']) expect(isYearly(n), n).toBe(true);
    expect(isYearly('Pendaison de crémaillère')).toBe(false);
  });
});

describe('a new celebration\'s own time zone (slice 3.8)', () => {
  it('starts at its host\'s where that is not the household\'s, under its current name; else the household\'s', () => {
    expect(ownZone('Asia/Tokyo', 'Europe/Zurich')).toBe('Asia/Tokyo');
    expect(ownZone('Asia/Saigon', 'Europe/Zurich')).toBe('Asia/Ho_Chi_Minh');
    expect(ownZone('Europe/Zurich', 'Europe/Zurich')).toBe('');
    expect(ownZone('Asia/Saigon', 'Asia/Ho_Chi_Minh')).toBe('');
    expect(ownZone(null, 'Europe/Zurich')).toBe('');
    expect(ownZone(undefined, 'Europe/Zurich')).toBe('');
  });
});
