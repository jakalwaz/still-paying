import { iso } from './dates.js';

export const money = (cents) => `${cents < 0 ? '-' : ''}$${Math.trunc(Math.abs(cents) / 100).toLocaleString('en-CA')}.${String(Math.abs(cents) % 100).padStart(2, '0')}`;
// A leading = + - or @ would run as a formula in a spreadsheet.
const cell = (s) => `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`;
const total = (subs) => subs.reduce((sum, s) => sum + s.yearly, 0);

export function listCsv(subs) {
  const rows = subs.map((s) => [cell(s.name), cell(s.cadence.label), (s.cents / 100).toFixed(2), (s.yearly / 100).toFixed(2), iso(s.next), s.choice ?? 'undecided']);
  return `\uFEFF${[['Name', 'How often', 'Price', 'Per year', 'Next charge', 'Choice'], ...rows].map((r) => r.join(',')).join('\r\n')}\r\n`;
}

export const cancelText = (subs) => ['To cancel', ...subs.map((s) => `${s.name}, ${money(s.cents)} ${s.cadence.label.toLowerCase()}, ${money(s.yearly)} a year. Next charge around ${iso(s.next)}.`), `Saves ${money(total(subs))} a year.`].join('\n');
