// Writes invented statements: the one on the page, and the ones the accuracy check reads.
import { addMonths, iso, parts } from './dates.js';

/** A small repeatable random source, so the same seed gives the same statement. */
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const onWorkday = (day) => { const w = (day + 4) % 7; return w === 6 ? day + 2 : w === 0 ? day + 1 : day; };

/** Charges for one subscription: { text, cents, months | days, first, rise: [charge number, cents], skip, from, until }. */
export function subscriptionRows(sub, start, end, rand) {
  const rows = [];
  for (let n = 0; ; n++) {
    const due = sub.months ? addMonths(start, sub.months * n, sub.day) + (sub.offset ?? 0) : start + sub.offset + sub.days * n;
    if (due > end) return rows;
    if (due < start || n < (sub.from ?? 0) || n === sub.skip || n > (sub.until ?? Infinity)) continue;
    const day = (sub.workday ? onWorkday(due) : due) + (rand() < (sub.late ?? 0) ? 1 : 0);
    const base = sub.rise && n >= sub.rise[0] ? sub.rise[1] : sub.cents;
    const cents = Math.round(base * (1 + (rand() - 0.5) * 2 * (sub.wobble ?? 0)));
    if (day <= end) rows.push({ day, cents, text: sub.text(rand) });
  }
}

/** Irregular spending: about `perWeek` visits, with prices from a list or a [low, high] range. */
export function visitRows({ text, perWeek, prices, range }, start, end, rand) {
  const rows = [];
  for (let day = start; day <= end; day++) {
    if (rand() >= perWeek / 7) continue;
    const cents = prices ? prices[Math.floor(rand() * prices.length)] : range[0] + Math.floor(rand() * (range[1] - range[0]));
    rows.push({ day, cents, text: text(rand) });
  }
  return rows;
}

const ref = (rand) => String(1000 + Math.floor(rand() * 9000));

export function exampleCsv(today) {
  const start = addMonths(today, -13);
  const rand = random(7);
  const { d } = parts(today);
  const soon = (n) => ((d + n - 1) % 28) + 1;
  const subs = [
    { text: (r) => `BRICK & RALLY GYM #${ref(r)} TORONTO ON`, cents: 2799, days: 14, offset: 4 },
    { text: () => 'LANTERNFLIX 866-555-0142', cents: 1599, months: 1, day: soon(6), rise: [9, 1899] },
    { text: (r) => `HUMDRUM MUSIC*${ref(r)}Q`, cents: 999, months: 1, day: soon(11), rise: [6, 1199], skip: 4 },
    { text: (r) => `PIXELPANTRY STUDIO ${ref(r)}`, cents: 3149, months: 1, day: soon(19), wobble: 0.015 },
    { text: () => 'ATTIC CLOUD 200GB', cents: 399, months: 1, day: soon(2) },
    { text: () => 'SNACKRATES BOX MONTREAL QC', cents: 3450, months: 3, day: soon(15) },
    { text: () => 'VAULTWREN PASSWORDS', cents: 4788, days: 365, offset: 12 },
    { text: (r) => `THE DAILY PIGEON ${ref(r)}`, cents: 600, months: 1, day: soon(23) },
    { text: () => 'YODELING WEEKLY', cents: 750, days: 7, offset: 3, until: 12 },
    { text: () => 'RENT 14 MAPLE COURT', cents: 98000, months: 1, day: 1 },
    { text: () => 'NORTHLIGHT POWER', cents: 6400, months: 1, day: 12, wobble: 0.35 },
  ];
  const visits = [
    { text: (r) => `GREEN BASKET GROCER #${ref(r)}`, perWeek: 1.6, range: [1800, 9200] },
    { text: () => 'SQ *BEAN SCENE TORONTO ON', perWeek: 2.4, prices: [425, 525, 610] },
    { text: () => 'CITY TRANSIT FARE', perWeek: 3, prices: [335] },
    { text: (r) => `NOODLE POST ${ref(r)}`, perWeek: 0.7, range: [1300, 2900] },
  ];
  const rows = [...subs.flatMap((s) => subscriptionRows(s, start, today, rand)), ...visits.flatMap((v) => visitRows(v, start, today, rand)),
    { day: today - 40, cents: -1899, text: 'LANTERNFLIX 866-555-0142' }].sort((a, b) => a.day - b.day);
  return ['Date,Description,Amount', ...rows.map((r) => `${iso(r.day)},"${r.text}",${(-r.cents / 100).toFixed(2)}`)].join('\n');
}
