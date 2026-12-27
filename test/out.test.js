import test from 'node:test';
import assert from 'node:assert/strict';
import { makeIcs } from '../src/ics.js';
import { listCsv, cancelText, money } from '../src/lists.js';
import { toDay } from '../src/dates.js';

const today = toDay(2026, 3, 1);
const sub = (o = {}) => ({ id: 1, name: 'Lumo', cents: 1299, yearly: 15588, next: toDay(2026, 3, 20), cadence: { key: 'month', label: 'Monthly' }, ...o });
const unfold = (s) => s.replaceAll('\r\n ', '');

test('reminder lands three days before, or today if that has passed', () => {
  assert.match(makeIcs([sub()], today), /DTSTART;VALUE=DATE:20260317\r\nDTEND;VALUE=DATE:20260318\r\n/);
  assert.match(makeIcs([sub({ next: today + 1 })], today), /DTSTART;VALUE=DATE:20260301/);
});
test('names cannot break out of their line', () => {
  const ics = makeIcs([sub({ name: 'A;B,C\\D\r\nEND:VEVENT\nX:1\u0007' })], today);
  assert.equal(ics.match(/^END:VEVENT/gm).length, 1);
  assert.ok(unfold(ics).includes('A\\;B\\,C\\\\D END:VEVENT X:1 '));
});
test('lines are folded at 75 bytes without splitting a character', () => {
  const ics = makeIcs([sub({ name: '\u00e9\u{1F6B0}'.repeat(60) })], today);
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
  assert.ok(!ics.includes('\ufffd'));
  assert.ok(unfold(ics).includes('\u00e9\u{1F6B0}'.repeat(60)));
  assert.ok(!/[^\r]\n/.test(ics) && ics.endsWith('END:VCALENDAR\r\n'));
});
test('saved list cannot run as a spreadsheet formula', () => {
  assert.ok(listCsv([sub({ name: '=HYPERLINK("x")' })]).includes(`"'=HYPERLINK(""x"")"`));
});
test('copied list and money', () => {
  assert.equal(money(123456), '$1,234.56');
  assert.match(cancelText([sub()]), /Lumo, \$12\.99 monthly, \$155\.88 a year/);
});
