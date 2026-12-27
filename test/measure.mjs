// Counts how many planted subscriptions are found, and how many false alarms are raised, on invented statements.
// node test/measure.mjs [first seed] [statements] [days] [hard]
import { random, subscriptionRows, visitRows } from '../src/example.js';
import { iso, parts, toDay } from '../src/dates.js';
import { readStatement } from '../src/statement.js';
import { findSubscriptions } from '../src/detect.js';

const [first = 1001, statements = 200, days = 365] = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number);
const hard = process.argv.includes('hard');
const verbose = process.argv.includes('-v');
const CITIES = ['TORONTO ON', 'MONTREAL QC', 'GANDER NL', 'HALIFAX NS', 'SAN FRANCISCO CA', ''];
const NAMES = 'LUMOVISTA,HUMBOX MUSIC,CRATE & KALE,FERNPOST NEWS,1PASTURE,QUILLDESK,BRIGHTLING FIT,TALLYHO CLOUD,OAKEN YOGA,PIXEL MOOSE,WREN AUDIO,ZIPPLE,NIMBUS NINE,PAPERKITE,HEARTH TV,KOBOLD GAMES,SUDSY CLUB,MAPLE LINGO'.split(',');

function plant(rand) {
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const names = [...NAMES].sort(() => rand() - 0.5).slice(0, 9);
  const kinds = ['month', 'month', 'month', 'month', 'month', 'quarter', 'year', 'week', 'fortnight'];
  return names.map((name, i) => {
    const kind = kinds[i];
    const place = pick(CITIES);
    const style = pick([(r) => `${name} ${Math.floor(r() * 9e5)} ${place}`, () => `${name} ${place}`, (r) => `${name}*${Math.floor(r() * 1e9).toString(36).toUpperCase()}7 ${place}`, (r) => `PAYPAL *${name} ${r() < 0.5 ? place : pick(CITIES)}`, (r) => `POS PURCHASE ${name} #${Math.floor(r() * 999)}`]);
    const cents = 299 + Math.floor(rand() * 45) * 100;
    const span = { month: 1, quarter: 3, year: 12 }[kind];
    return {
      name, kind, text: style, cents, months: span, day: 1 + Math.floor(rand() * 31), days: { week: 7, fortnight: 14 }[kind],
      offset: span === 1 ? 0 : span ? Math.floor(rand() * 60) : Math.floor(rand() * 7), workday: rand() < 0.4, late: rand() < 0.3 ? 0.3 : 0,
      rise: kind === 'month' && rand() < 0.4 ? [2 + Math.floor(rand() * 9), Math.round(cents * (1.08 + rand() * 0.4))] : null,
      skip: kind === 'month' && rand() < 0.25 ? 2 + Math.floor(rand() * 8) : -1, wobble: rand() < 0.15 ? 0.02 : 0,
    };
  });
}

/** Awkward but real: shared merchants, a trial price, a recent start, billing every 28 days, a missed-then-late payer. */
function plantHard(rand) {
  const code = (r) => Math.floor(r() * 1e9).toString(36).toUpperCase();
  const day = () => 1 + Math.floor(rand() * 31);
  const base = { kind: 'month', months: 1, offset: 0 };
  return [
    { ...base, name: 'RIVERBEND', label: 'membership at a shop also used for purchases', text: (r) => `RIVERBEND ONLINE*${code(r)}2`, cents: 999, day: day() },
    { ...base, name: 'ORBIT STORE', label: 'first of two at one merchant', text: () => 'ORBIT STORE 866-555-0100 TORONTO ON', cents: 299, day: day() },
    { ...base, name: 'ORBIT STORE', label: 'second of two at one merchant', text: () => 'ORBIT STORE 866-555-0100 TORONTO ON', cents: 1299, day: day() },
    { ...base, name: 'GADGET GROVE', label: 'trial price first', text: () => 'GADGET GROVE', cents: 100, rise: [4, 2499], from: 3, day: day() },
    { ...base, name: 'TINKERBOX', label: 'started three charges ago', text: (r) => `TINKERBOX ${code(r)}9`, cents: 1650, from: Math.round(days / 30.4) - 3, day: day() },
    { name: 'PLUNK MOBILE', kind: 'month', label: 'every 28 days', text: () => 'PLUNK MOBILE', cents: 3500, days: 28, offset: Math.floor(rand() * 28) },
    { ...base, name: 'WOBBLY WIFI', label: 'dates slip up to 6 days', text: () => 'WOBBLY WIFI', cents: 5500, day: day(), slip: 6 },
  ];
}

const NOISE = [
  { name: 'GREENLEAF', text: (r) => `GREENLEAF #${Math.floor(r() * 9999)} TORONTO ON`, perWeek: 1.8, range: [1500, 14000] },
  { name: 'BEAN SCENE', text: () => 'SQ *BEAN SCENE TORONTO ON', perWeek: 3, prices: [425, 475, 525, 610] },
  { name: 'METROLOOP', text: () => 'METROLOOP FARE', perWeek: 5, prices: [335] },
  { name: 'TOPUP TILE', text: () => 'TOPUP TILE', perWeek: 0.6, prices: [2000] },
  { name: 'NOODLE POST', text: (r) => `NOODLE POST ${Math.floor(r() * 999)}`, perWeek: 0.8, range: [1200, 4000] },
  { name: 'SANDWICH HATCH', text: () => 'SANDWICH HATCH OTTAWA ON', perWeek: 1, prices: [1195, 1295] },
  { name: 'PETROLIA', text: (r) => `PETROLIA ${Math.floor(r() * 999)} BARRIE ON`, perWeek: 0.5, range: [3500, 8000] },
  { name: 'HOPALONG RIDES', text: () => 'HOPALONG RIDES', perWeek: 1.2, range: [800, 4200] },
  { name: 'RIVERBEND ONLINE', text: (r) => `RIVERBEND ONLINE*${Math.floor(r() * 1e9).toString(36)}2`, perWeek: 1, range: [900, 16000] },
  { name: 'PILLBOX', text: () => 'PILLBOX DRUGS 0043', perWeek: 0.4, range: [400, 5000] },
];

/** Habits that look most like subscriptions: same price at loosely regular times, rent, and a changing bill. */
function habits(start, end, rand) {
  const rows = [];
  for (let day = start + Math.floor(rand() * 20); day <= end; day += 26 + Math.floor(rand() * 17)) rows.push({ day, cents: 3200, text: 'SHARP CUTS STUDIO', name: 'SHARP CUTS' });
  for (let day = start; day <= end; day++) {
    if (parts(day).d === 1) rows.push({ day, cents: 145000, text: 'E-TRANSFER RENT', name: 'RENT' });
    if (parts(day).d === 14) rows.push({ day, cents: 4000 + Math.floor(rand() * 9000), text: 'NORTHLIGHT UTILITY', name: 'NORTHLIGHT' });
  }
  // Lunch at one price most Fridays.
  for (let day = start + ((8 - ((start + 4) % 7) + 4) % 7); day <= end; day += 7) if (rand() < 0.85) rows.push({ day, cents: 1495, text: 'FRIDAY FALAFEL', name: 'FRIDAY FALAFEL' });
  return rows;
}

const tally = {};
const falseSure = {};
const falseMaybe = {};
let clean = 0;
let priceRight = 0;
let priceAll = 0;
const add = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
for (let seed = first; seed < first + statements; seed++) {
  const rand = random(seed);
  const end = toDay(2026, 1, 1) + Math.floor(rand() * 330);
  const start = end - days + 1;
  const subs = hard ? plantHard(rand) : plant(rand);
  const slip = (s, rows) => (s.slip ? rows.map((r) => ({ ...r, day: Math.min(end, r.day + Math.floor(rand() * (s.slip + 1))) })) : rows);
  const planted = subs.map((s) => ({ ...s, rows: slip(s, subscriptionRows(s, start, end, rand)) }));
  const rows = [...planted.flatMap((s) => s.rows), ...NOISE.flatMap((v) => visitRows(v, start, end, rand)), ...habits(start, end, rand)].sort((a, b) => a.day - b.day);
  const csv = ['Date,Description,Amount', ...rows.map((r) => `${iso(r.day)},"${r.text}",${(-r.cents / 100).toFixed(2)}`)].join('\n');
  const { sure, maybe } = findSubscriptions(readStatement(csv, { today: end }).txns);
  // Shared merchants are told apart by price, so shop purchases that pass as a subscription count as false.
  const mine = (s, p) => s.items.at(-1).text.includes(p.name) && (!hard || p.rows.some((r) => r.cents === s.cents));
  const owner = (s) => planted.find((p) => mine(s, p));
  let alarms = 0;
  for (const p of planted) {
    const hit = sure.filter((s) => owner(s) === p);
    const right = hit.length === 1 && hit[0].cadence.key === p.kind;
    const spot = right ? 'sure' : maybe.some((s) => owner(s) === p) ? 'maybe' : hit.length ? 'wrong' : 'missed';
    add(tally[p.label ?? p.kind] ??= {}, p.rows.length < 2 ? 'one charge only' : spot);
    if (spot !== 'sure' && p.rows.length > 1 && verbose) process.stdout.write(`${seed} ${spot} ${p.name} ${p.kind} ${p.rows.map((r) => `${iso(r.day).slice(2)}:${r.cents}`).join(' ')}\n`);
    alarms += Math.max(0, hit.length - 1);
    if (right) { priceAll++; if (Math.abs(hit[0].cents - p.rows.at(-1).cents) <= p.rows.at(-1).cents * 0.05) priceRight++; }
  }
  for (const s of sure) if (!owner(s)) { alarms++; add(falseSure, s.name); }
  for (const s of maybe) if (!owner(s)) add(falseMaybe, s.name);
  if (!alarms) clean++;
}
process.stdout.write(`${statements} statements of ${days} days, seeds ${first} to ${first + statements - 1}\n${JSON.stringify({ planted: tally, falseSure, falseMaybe, statementsWithNoFalseAlarm: clean, priceRight: `${priceRight}/${priceAll}` }, null, 1)}\n`);
