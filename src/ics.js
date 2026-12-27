import { iso, showDate } from './dates.js';
import { money } from './lists.js';

export const DAYS_BEFORE = 3;
const stamp = (day) => iso(day).replaceAll('-', '');
const escape = (s) => s.replace(/[\r\n]+/g, ' ').replace(/\p{Cc}/gu, ' ').replace(/[\\;,]/g, '\\$&');

/** Calendar lines hold at most 75 bytes; longer ones carry on after a line break and a space. */
function fold(line) {
  const bytes = (s) => new TextEncoder().encode(s).length;
  return [...line].reduce(({ out, size }, c) => {
    const n = bytes(c);
    return size + n > 75 ? { out: `${out}\r\n ${c}`, size: 1 + n } : { out: out + c, size: size + n };
  }, { out: '', size: 0 }).out;
}

/** One all-day reminder per subscription, a few days ahead of `next`. */
export function makeIcs(subs, today) {
  const events = subs.flatMap((s, i) => {
    const day = Math.max(today, s.next - DAYS_BEFORE);
    return [
      'BEGIN:VEVENT', `UID:${stamp(s.next)}-${i}-${s.cents}@still-paying`, `DTSTAMP:${stamp(today)}T000000Z`,
      `DTSTART;VALUE=DATE:${stamp(day)}`, `DTEND;VALUE=DATE:${stamp(day + 1)}`,
      `SUMMARY:${escape(`${s.name} charges ${money(s.cents)} around ${showDate(s.next)}`)}`,
      `DESCRIPTION:${escape(`${s.cadence.label}, about ${money(s.yearly)} a year. Cancel before then if you do not want it.`)}`,
      'TRANSP:TRANSPARENT', 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(s.name)}`, 'TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT',
    ];
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Still paying//EN', 'CALSCALE:GREGORIAN', ...events, 'END:VCALENDAR'].map((l) => `${fold(l)}\r\n`).join('');
}
