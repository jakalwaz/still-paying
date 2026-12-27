import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, groupByMerchant } from '../src/merchant.js';
import { findSubscriptions, nextAfter } from '../src/detect.js';
import { toDay, iso } from '../src/dates.js';

const on = (text, cents, ...dates) => dates.map((d) => ({ day: toDay(...d.split('-').map(Number)), text, cents }));
const monthly = (text, cents, n, day = 5, from = 1) => Array.from({ length: n }, (_, i) => ({ day: toDay(2026, from + i, day), text, cents }));
const find = (txns, extra = []) => findSubscriptions([...txns, ...extra]);

test('names: references, prefixes, cities and provinces go', () => {
  for (const s of ['LUMO FIT #4432 TORONTO ON', 'POS PURCHASE LUMO FIT 88213 MISSISSAUGA ON', 'Lumo Fit', 'SQ *LUMO FIT 416-555-0199', 'LUMO FIT*2K4T56 MONTR\u00c9AL QC CA', 'www.lumofit.com LUMO FIT'.slice(16)]) assert.equal(cleanName(s).short, 'LUMO FIT', s);
  assert.equal(cleanName('1PASTURE.COM/BILL 866-555-0100').short, '1PASTURE');
  assert.equal(cleanName('PAYPAL *SPINDLE').short, 'SPINDLE');
});
test('names: an unlisted town is dropped when a province follows', () => assert.equal(cleanName('SPINDLE GANDER NL').short, 'SPINDLE'));
test('grouping keeps neighbours apart', () => {
  const g = groupByMerchant(['LUMO FIT TORONTO ON', 'LUMO FIT 991', 'LUMOS CAFE', 'ORBIT ONE', 'ORBIT MUSIC'].map((text) => ({ text })));
  assert.deepEqual(g.map((x) => x.length).sort(), [1, 1, 1, 2]);
});
test('monthly with weekend drift and changing references', () => {
  const t = ['2026-01-05', '2026-02-05', '2026-03-05', '2026-04-07', '2026-05-05', '2026-06-05', '2026-07-06'].flatMap((d, i) => on(`LUMO FIT ${1000 + i * 37} TORONTO ON`, 1299, d));
  const { sure } = find(t);
  assert.equal(sure.length, 1);
  assert.deepEqual([sure[0].name, sure[0].cadence.key, sure[0].yearly, iso(sure[0].next)], ['Lumo Fit', 'month', 15588, '2026-08-05']);
});
test('end of month billing', () => {
  const { sure } = find(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'].flatMap((d) => on('Lumo', 500, d)));
  assert.equal(iso(sure[0].next), '2026-05-31');
});
test('price rise is one subscription, even when only the last charge changed', () => {
  const { sure } = find([...monthly('Lumo', 999, 5), ...monthly('Lumo', 1299, 1, 5, 6)]);
  assert.equal(sure.length, 1);
  assert.deepEqual([sure[0].cents, sure[0].change.from, sure[0].change.to, iso(sure[0].change.day)], [1299, 999, 1299, '2026-06-05']);
});
test('a skipped month is allowed', () => {
  const { sure } = find(monthly('Lumo', 999, 8).filter((_, i) => i !== 3));
  assert.equal(sure.length, 1);
  assert.equal(sure[0].items.length, 7);
});
test('a skipped month right at a price rise costs one miss, not two', () => {
  const { sure } = find([...monthly('Lumo', 299, 3), ...monthly('Lumo', 401, 7, 5, 5)]);
  assert.deepEqual([sure.length, sure[0].items.length], [1, 10]);
});
test('two subscriptions from one merchant stay two', () => {
  const { sure } = find([...monthly('Orbit store', 299, 6, 3), ...monthly('Orbit store', 1499, 6, 18)]);
  assert.deepEqual(sure.map((s) => s.cents).sort((a, b) => a - b), [299, 1499]);
});
test('weekly, every two weeks, quarterly, yearly', () => {
  const every = (days, n) => Array.from({ length: n }, (_, i) => ({ day: toDay(2026, 1, 6) + i * days, text: 'Lumo', cents: 2000 }));
  assert.equal(find(every(7, 12)).sure[0].cadence.key, 'week');
  assert.equal(find(every(14, 8)).sure[0].cadence.key, 'fortnight');
  assert.equal(find(on('Lumo', 2000, '2026-01-10', '2026-04-10', '2026-07-10', '2026-10-12')).sure[0].cadence.key, 'quarter');
  assert.equal(find(on('Lumo', 2000, '2025-01-10', '2026-01-12')).sure[0].cadence.key, 'year');
});
test('converted prices wobble but still count', () => {
  const { sure } = find([1347, 1361, 1355, 1339, 1370, 1352].flatMap((c, i) => monthly('Lumo', c, 1, 9, i + 1)));
  assert.equal(sure.length, 1);
  assert.equal(sure[0].change, null);
});
test('groceries, coffee and fares are not subscriptions', () => {
  const t = [];
  for (let d = 0; d < 330; d++) {
    if (d % 7 === 5 || d % 11 === 0) t.push({ day: 20500 + d, text: 'GREEN BASKET 21', cents: 3000 + (d * 7919) % 9000 });
    if (d % 3) t.push({ day: 20500 + d, text: 'BEAN SCENE', cents: [425, 525, 610][(d * 31) % 3] });
    if (d % 2) t.push({ day: 20500 + d, text: 'CITY TRANSIT', cents: 335 });
  }
  const { sure, maybe } = find(t);
  assert.deepEqual([sure.length, maybe.length], [0, 0]);
});
test('a weekly habit at one price that misses weeks is only maybe', () => {
  const t = Array.from({ length: 40 }, (_, i) => ({ day: 20000 + i * 7, text: 'FRIDAY FALAFEL', cents: 1495 })).filter((_, i) => i % 7 !== 3);
  const { sure, maybe } = find(t);
  assert.deepEqual([sure.length, maybe.length], [0, 1]);
});
test('a membership is found among purchases at the same shop', () => {
  const shop = Array.from({ length: 50 }, (_, i) => ({ day: toDay(2026, 1, 2) + i * 5, text: `RIVERBEND ONLINE*${i}A`, cents: 1500 + (i * 7919) % 12000 }));
  const { sure } = find([...monthly('RIVERBEND ONLINE*77B', 999, 8), ...shop]);
  assert.deepEqual(sure.map((s) => s.cents), [999]);
});
test('rent and variable bills are only maybe', () => {
  assert.equal(find(monthly('RENT 12 ELM ST', 145000, 8, 1)).maybe.length, 1);
  const { sure, maybe } = find([5012, 8133, 7420, 4100, 9035, 6210].flatMap((c, i) => monthly('Northlight Power', c, 1, 9, i + 1)));
  assert.deepEqual([sure.length, maybe.length], [0, 1]);
});
test('two matching charges are only maybe', () => assert.deepEqual(Object.values(find(monthly('Lumo', 999, 2))).map((l) => l.length), [0, 1, 0]));
test('one that ended is listed as stopped', () => {
  const { sure, stopped } = find(monthly('Lumo', 999, 4), on('Shop', 100, '2026-10-01'));
  assert.deepEqual([sure.length, stopped.length], [0, 1]);
});
test('refunds do not become charges', () => {
  const { sure } = find([...monthly('Lumo', 999, 5), ...on('Lumo', -999, '2026-03-09')]);
  assert.deepEqual([sure.length, sure[0].refunds], [1, 1]);
});
test('next date rolls past an old statement', () => {
  const { sure } = find(monthly('Lumo', 999, 5, 31 - 3));
  assert.equal(iso(nextAfter(sure[0], toDay(2027, 2, 27))), '2027-02-28');
});
