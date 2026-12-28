// The addresses that open someone's calendar (src/calendar-links.ts).
import { describe, expect, it } from 'vitest';
import { appleLink, googleEvent, googleFollow } from '../src/calendar-links';

const e = { name: 'Tea & cake', date: '2026-12-31', time: null, place: 'The garden', url: 'https://keepsake.example/celebrations/c1' };
const q = (u: string) => Object.fromEntries(new URL(u).searchParams);

describe('calendar addresses', () => {
  it('Apple and Google follow the same link', () => {
    expect(appleLink('https://keepsake.example/api/calendar/t/keepsake.ics')).toBe('webcal://keepsake.example/api/calendar/t/keepsake.ics');
    expect(q(googleFollow('https://keepsake.example/x.ics'))).toEqual({ cid: 'webcal://keepsake.example/x.ics' });
  });
  it('an all-day event ends the day after', () => {
    expect(q(googleEvent(e, 'Europe/Zurich'))).toEqual({ action: 'TEMPLATE', text: 'Tea & cake', dates: '20261231/20270101', location: 'The garden', details: e.url });
  });
  it('a time is the household’s, into the night too', () => {
    expect(q(googleEvent({ ...e, time: { from: '18:00', to: '02:00' } }, 'Europe/Zurich'))).toMatchObject({ dates: '20261231T180000/20270101T020000', ctz: 'Europe/Zurich' });
  });
  it('a celebration in its own time zone hands Google its zone, not the household’s; a whole day stays a whole day (slice 3.8)', () => {
    expect(q(googleEvent({ ...e, time: { from: '18:00', to: '21:00' }, timeZone: 'Asia/Tokyo' }, 'Europe/Zurich'))).toMatchObject({ dates: '20261231T180000/20261231T210000', ctz: 'Asia/Tokyo' });
    expect(q(googleEvent({ ...e, timeZone: 'Asia/Tokyo' }, 'Europe/Zurich'))).not.toHaveProperty('ctz');
    expect(q(googleEvent({ ...e, time: { from: '18:00', to: '21:00' }, timeZone: null }, 'Europe/Zurich')).ctz).toBe('Europe/Zurich');
  });
  it('every year; 29 February on the month’s last day', () => {
    expect(q(googleEvent({ ...e, yearly: true }, undefined)).recur).toBe('RRULE:FREQ=YEARLY');
    expect(q(googleEvent({ ...e, date: '2028-02-29', yearly: true }, undefined)).recur).toContain('BYMONTHDAY=-1');
  });
});
