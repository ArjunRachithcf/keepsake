// Starting a celebration: whom one tap ticks (each group named by its catalogue key, slice 2.4).
import { describe, expect, it } from 'vitest';
import { de } from '@keepsake/i18n/locales/de';
import { fr } from '@keepsake/i18n/locales/fr';
import { hi } from '@keepsake/i18n/locales/hi';
import { ml } from '@keepsake/i18n/locales/ml';
import { en } from '@keepsake/i18n';
import { groupsOf, namesBirthday, ownZone, repeatsOf, zoneHintOf } from '../src/celebration-form';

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
});

describe('how often a new celebration comes back, as its name is typed (review of 6.2a)', () => {
  it('a name comes back each year however its accent is typed', () => {
    for (const n of ['Noël', 'Noe\u0308l', 'Père Noël secret', 'Anniversaire de noces', 'Name day', 'Vishu', 'വിഷു', 'क्रिसमस']) expect(repeatsOf(n), n).toBe('yearly');
    expect(repeatsOf('Pendaison de crémaillère')).toBe('none');
    expect(repeatsOf('  ')).toBe('yearly');
  });
  it('a festival whose date moves is never "every year on this date", however its accent is typed', () => {
    for (const n of ['Easter', 'Orthodox Easter', 'Pâques', 'Pa\u0302ques', 'Ostern', 'Pfingsten', 'Diwali', 'Eid al-Fitr', 'Eid-ul-Adha', 'Holi', 'Hanukkah', 'Chanukah', 'Onam',
      'Mother’s Day', "Mother's day", 'Mothers Day', 'Fête des mères', 'Fete des meres', 'Muttertag', 'Father’s Day', 'Thanksgiving', 'Lunar New Year', 'Pessach', 'Raksha Bandhan',
      'ईस्टर', 'दिवाली', 'होली की पार्टी', 'ईद', 'ഈസ്റ്റർ', 'ഓണം', 'ദീപാവലി']) expect(repeatsOf(n), n).toBe('movable');
  });
  it('a Latin festival counts only as a whole word: a holiday is not Holi, Heidi is not Eid, Eastern is not Easter', () => {
    expect(repeatsOf('Summer holidays')).toBe('none');
    expect(repeatsOf('Heidi’s farewell')).toBe('none');
    expect(repeatsOf('Eastern trip')).toBe('none');
    expect(repeatsOf('Christmas at the Holiday Inn')).toBe('yearly');
  });
  it('someone\'s own day stays on its date whatever festival its name also says', () => {
    for (const n of ['Ada’s birthday at Easter', 'Anniversaire de Léo à Pâques', 'Wedding anniversary at Diwali', 'होली पर जन्मदिन']) expect(repeatsOf(n), n).toBe('yearly');
  });
  it('each language\'s own chips: Christmas and Secret Santa every year on this date, Easter every year with its date moving', () => {
    for (const c of [en, fr, de, hi, ml]) {
      const m = c.messages as Record<string, string>;
      expect(repeatsOf(m['celebrationForm.christmas']!), c.code).toBe('yearly');
      expect(repeatsOf(m['celebrationForm.secretSanta']!), c.code).toBe('yearly');
      expect(repeatsOf(m['celebrationForm.easter']!), c.code).toBe('movable');
    }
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

describe('what the time zone field says (slice 3.8 review)', () => {
  const HOUSE = 'Europe/Zurich';
  const c = (o: { time?: { from: string; to: string } | null; timeZone?: string | null; birthdays?: string[] } = {}) =>
    ({ time: o.time ?? null, timeZone: o.timeZone ?? null, birthdays: (o.birthdays ?? []).map((personId) => ({ personId })) }) as unknown as Parameters<typeof zoneHintOf>[0]['celebration'];
  it('the household\'s own zone picked from the list reads as the household\'s, never as "18:00 in Zurich"', () => {
    expect(zoneHintOf({ zone: HOUSE, house: HOUSE, place: '', meId: 'p_anne' })).toBe('Its times are the family’s.');
    expect(zoneHintOf({ zone: 'Asia/Tokyo', house: HOUSE, place: '', meId: 'p_anne' })).toContain('“18:00 in Tokyo”');
    expect(zoneHintOf({ zone: 'Asia/Tokyo', house: HOUSE, place: 'Lakeside', meId: 'p_anne' })).toContain('“18:00 in Lakeside”');
  });
  it('a time already chosen keeps its hour and whoever it concerns is told; picking the household\'s own again changes nothing', () => {
    const chosen = c({ time: { from: '18:00', to: '21:00' } });
    expect(zoneHintOf({ zone: 'Asia/Tokyo', house: HOUSE, place: '', celebration: chosen, meId: 'p_anne' })).toContain('stays at 18:00, in this time zone, and whoever it concerns is told');
    expect(zoneHintOf({ zone: HOUSE, house: HOUSE, place: '', celebration: chosen, meId: 'p_anne' })).not.toContain('stays at');
  });
  it('on someone else\'s birthday says they see it too; on one\'s own it does not', () => {
    expect(zoneHintOf({ zone: '', house: HOUSE, place: '', celebration: c({ birthdays: ['p_leo'] }), meId: 'p_anne' })).toContain('Whoever’s birthday it is sees the time zone too.');
    expect(zoneHintOf({ zone: '', house: HOUSE, place: '', celebration: c({ birthdays: ['p_anne'] }), meId: 'p_anne' })).not.toContain('Whoever’s birthday');
    expect(zoneHintOf({ zone: '', house: HOUSE, place: '', celebration: c(), meId: 'p_anne' })).not.toContain('Whoever’s birthday');
  });
});
