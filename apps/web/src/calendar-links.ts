// The addresses that open a person's own calendar: nothing is sent until they tap one.
import { addDays } from './format';

/** `timeZone`: the celebration's own (slice 3.8), whose clock `time` is on; none: the household's. */
export interface OneEvent { name: string; date: string; time: { from: string; to: string } | null; timeZone?: string | null; place: string | null; url: string | null; yearly?: boolean }

/** Apple's Calendar opens webcal: addresses as a calendar to subscribe to. */
export const appleLink = (url: string) => url.replace(/^https?:/, 'webcal:');
export const googleFollow = (url: string) => `https://calendar.google.com/calendar/r?${new URLSearchParams({ cid: appleLink(url) }).toString()}`;

const plain = (s: string) => s.replace(/[-:]/g, '');
/** Google Calendar's new event, filled in; its times are on the celebration's own clock, else the household's (`zone`). */
export function googleEvent(e: OneEvent, zone: string | undefined): string {
  // To a time before the one it starts at: into the night.
  const dates = e.time ? `${plain(e.date)}T${plain(e.time.from)}00/${plain(e.time.to > e.time.from ? e.date : addDays(e.date, 1))}T${plain(e.time.to)}00` : `${plain(e.date)}/${plain(addDays(e.date, 1))}`;
  const q = new URLSearchParams({ action: 'TEMPLATE', text: e.name, dates });
  const ctz = e.timeZone ?? zone;
  if (e.time && ctz) q.set('ctz', ctz);
  if (e.place) q.set('location', e.place);
  if (e.url) q.set('details', e.url);
  if (e.yearly) q.set('recur', e.date.endsWith('-02-29') ? 'RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1' : 'RRULE:FREQ=YEARLY');
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}
