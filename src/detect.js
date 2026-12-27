import { addMonths, parts } from './dates.js';
import { groupByMerchant, showName } from './merchant.js';

// lo and hi bound the gap between charges in days; enough is how many charges make it certain.
export const CADENCES = [
  { key: 'week', label: 'Weekly', step: 7, lo: 5, hi: 9, enough: 8, perYear: 52 },
  { key: 'fortnight', label: 'Every 2 weeks', step: 14, lo: 12, hi: 16, enough: 6, perYear: 26 },
  { key: 'month', label: 'Monthly', months: 1, lo: 26, hi: 35, enough: 3, perYear: 12 },
  { key: 'quarter', label: 'Every 3 months', months: 3, lo: 86, hi: 97, enough: 3, perYear: 4 },
  { key: 'year', label: 'Yearly', months: 12, lo: 358, hi: 372, enough: 2, perYear: 1 },
];
const EVERYDAY = /\b(RENT|MORTGAGE|LOAN|LEASE|PROPERTY|PROPERTIES|LANDLORD|TRANSFERS?|TFR|E-?TFR|VIREMENT|INSURANCE|ASSURANCE|TAX|TRANSIT|PRESTO|PARKING|GROCER\w*|MARKET|SUPERMARKET|FOODS?|COFFEE|CAFE|ESPRESSO|BAKERY|RESTAURANT|PIZZA|GAS|FUEL|HYDRO|POWER|ELECTRIC\w*|WATER|FEES?|ATM|ABM|CASH|PAYMENT|BARBER\w*|SALON|LAUNDR\w*|PHARMACY|DAYCARE|TUITION)\b/;
const NEAR = 0.12;
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const gapsOf = (items) => items.slice(1).map((t, i) => t.day - items[i].day);
const fits = (gap, c) => gap >= c.lo && gap <= c.hi;
const fitsSkipped = (gap, c) => c.key !== 'year' && gap >= c.lo * 2 + 1 && gap <= c.hi * 2 - 1;

/** The longest run of charges spaced one period apart. One missed period costs half a point. */
function longestRun(list, cadence) {
  if (!list.length) return { cadence, items: [], score: 0 };
  const best = list.map(() => ({ score: 1, from: -1 }));
  for (let j = 1; j < list.length; j++) {
    for (let i = j - 1; i >= 0; i--) {
      const gap = list[j].day - list[i].day;
      if (gap > cadence.hi * 2) break;
      const gain = fits(gap, cadence) ? 1 : fitsSkipped(gap, cadence) ? 0.5 : 0;
      if (gain && best[i].score + gain > best[j].score) best[j] = { score: best[i].score + gain, from: i };
    }
  }
  const top = best.reduce((t, b, i) => (b.score >= best[t].score ? i : t), 0);
  const items = [];
  for (let at = top; at >= 0; at = best[at].from) items.unshift(list[at]);
  return { cadence, items, score: best[top].score };
}

/** Buckets charges whose prices sit within `slack` of their neighbour. */
function byPrice(items, slack) {
  const buckets = [];
  let last = null;
  for (const t of [...items].sort((a, b) => a.cents - b.cents)) {
    if (last !== null && t.cents <= last * (1 + slack)) buckets.at(-1).push(t);
    else buckets.push([t]);
    last = t.cents;
  }
  return buckets.map((b) => b.sort((x, y) => x.day - y.day));
}

function runsIn(items, slack, least, cover) {
  return byPrice(items, slack).flatMap((bucket) => {
    const found = CADENCES.map((cadence) => longestRun(bucket, cadence))
      .filter((r) => r.items.length >= least && r.items.length / bucket.length >= cover)
      .sort((a, b) => b.score - a.score)[0];
    return found ? [found] : [];
  });
}

const without = (items, runs) => { const used = new Set(runs.flatMap((r) => r.items)); return items.filter((t) => !used.has(t)); };
const closePrice = (a, b) => Math.max(a, b) / Math.min(a, b) <= 1.7;

/** Joins runs, and single loose charges, that carry on where another stopped at a new price. */
function joinRuns(runs, loose) {
  const pieces = [...runs, ...loose.map((t) => ({ items: [t] }))];
  const links = runs.flatMap((run) => pieces.flatMap((other) => {
    const { cadence } = run;
    if (other === run || (other.cadence ?? cadence) !== cadence) return [];
    const [a, b] = run.items[0].day < other.items[0].day ? [run, other] : [other, run];
    const [end, start] = [a.items.at(-1), b.items[0]];
    const gap = start.day - end.day;
    return (fits(gap, cadence) || fitsSkipped(gap, cadence)) && closePrice(end.cents, start.cents) ? [{ a, b, gap, cadence }] : [];
  }));
  if (!links.length) return runs;
  // Nearest first, so a charge in between is not jumped over.
  const { a, b, cadence } = links.reduce((x, y) => (y.gap < x.gap ? y : x));
  const joined = { cadence, items: [...a.items, ...b.items] };
  return joinRuns([...runs.filter((r) => r !== a && r !== b), joined], loose.filter((t) => t !== a.items[0] && t !== b.items[0]));
}

/** Largest distance, in days, from a steady calendar rhythm. One odd charge in a long run is forgiven. */
function wobble({ cadence, items }) {
  const gaps = gapsOf(items);
  const usual = median(gaps);
  const even = gaps.map((g) => Math.abs(g - usual * Math.max(1, Math.round(g / usual))));
  const days = items.map((t) => parts(t.day).d);
  const fromAnchor = (anchor) => days.map((d) => Math.abs(((d - anchor + 45.6) % 30.4) - 15.2));
  const worst = (xs) => [...xs].sort((a, b) => b - a)[items.length > 6 ? 1 : 0];
  const calendar = cadence.months ? Math.min(...days.map((d) => worst(fromAnchor(d)))) : Infinity;
  return Math.min(worst(even), calendar);
}

function usualDay(items) {
  const counts = Map.groupBy(items.map((t) => parts(t.day).d), (d) => d);
  return [...counts].sort((a, b) => b[1].length - a[1].length || b[0] - a[0])[0][0];
}

function stepOn({ cadence, items }, day, n = 1) {
  const gaps = gapsOf(items);
  if (cadence.step) return day + cadence.step * n;
  const everyThirty = cadence.months === 1 && gaps.length > 3 && gaps.every((g) => g === gaps[0]);
  if (everyThirty) return day + gaps[0] * n;
  // Weekend drift can push a charge past the month's end, so aim at the month nearest one period on.
  const { d } = parts(day);
  const usual = usualDay(items);
  const slip = d - usual > 15 ? 1 : usual - d > 15 && d < 10 ? -1 : 0;
  return addMonths(addMonths(day, 0, 1), cadence.months * n + slip, usual);
}

/** The first expected charge on or after `today`. */
export function nextAfter(sub, today) {
  const last = sub.items.at(-1).day;
  for (let n = 1; n < 2000; n++) { const day = stepOn(sub, last, n); if (day >= today) return day; }
  return stepOn(sub, last);
}

/** The latest lasting price change, unless prices simply wobble with the exchange rate. */
function priceOf(items) {
  const runs = items.reduce((all, t) => (all.at(-1)?.cents === t.cents ? all : [...all, { cents: t.cents, day: t.day }]), []);
  const steady = runs.length <= 1 + Math.floor(items.length / 4) || items.length < 3 || runs.length === 2;
  if (!steady) return { cents: median(items.slice(-3).map((t) => t.cents)), change: null, varies: true };
  const [before, now] = runs.slice(-2);
  return { cents: items.at(-1).cents, change: now ? { from: before.cents, to: now.cents, day: now.day } : null, varies: false };
}

/** Real price rises are rare. Many big steps mean a metered bill or ordinary shopping. */
function jumpy(items) {
  const jumps = items.slice(1).filter((t, i) => Math.max(t.cents, items[i].cents) > Math.min(t.cents, items[i].cents) * (1 + NEAR)).length;
  return jumps > 1 + Math.floor(items.length / 8);
}

function describe(run, group, end) {
  const { cadence, items } = run;
  const alone = items.length / (group.length || 1);
  const drift = wobble(run);
  const price = priceOf(items);
  const missed = gapsOf(items).filter((g) => g > cadence.hi).length;
  const why = EVERYDAY.test(items[0].text.toUpperCase()) ? 'Regular, but it looks like a household bill or everyday spending.'
    : jumpy(items) ? 'It comes regularly, but the amount changes each time.'
      : items.length < cadence.enough ? `Only ${items.length} charges so far.`
        : missed > 1 + Math.floor(items.length / 20) ? 'It misses too many turns for a subscription.'
        : drift > (cadence.months > 1 ? 5 : cadence.months ? 3 : 1) ? 'The dates wander more than a subscription usually does.'
          : alone < 0.6 && (items.length < 5 || price.varies || drift > 2) ? 'You also buy other things here.' : '';
  const next = stepOn(run, items.at(-1).day);
  const period = cadence.hi;
  return {
    ...run, ...price, why, next,
    name: showName(items.map((t) => t.text)),
    yearly: price.cents * cadence.perYear,
    stopped: end - items.at(-1).day > period * 1.5 + 5,
  };
}

function subscriptionsIn(all, end) {
  const charges = all.filter((t) => t.cents > 0).sort((a, b) => a.day - b.day);
  const refunded = all.filter((t) => t.cents < 0).map((t) => -t.cents);
  const take = (items, slack, least, cover) => { const runs = runsIn(items, slack, least, cover); return joinRuns(runs, without(items, runs)); };
  // Prices that only wobble first, so chance repeats inside them are not mistaken for something separate.
  let runs = take(charges, NEAR, 4, 0.9);
  for (const [slack, least] of [[0, 3], [NEAR, 3], [0, 2]]) runs = [...runs, ...take(without(charges, runs), slack, least, 0.75)];
  const lonePair = without(charges, runs);
  if (!runs.length && lonePair.length === 2) runs = joinYearly(lonePair);
  // A bill that comes on time at any price can look steady in part. Judge it whole.
  const whole = CADENCES.filter((c) => c.months).map((c) => longestRun(charges, c)).sort((x, y) => y.score - x.score)[0];
  const covered = charges.length - without(charges, runs).length;
  const changing = whole.items.length >= 4 && whole.items.length / charges.length >= 0.9 && (covered < 0.8 * charges.length || runs.some((r) => jumpy(r.items)));
  return (changing ? [whole] : runs).map((run) => ({
    ...describe(run, charges, end),
    refunds: refunded.filter((c) => run.items.some((t) => t.cents === c)).length,
  }));
}

/** Two charges a year apart at a slightly different price. */
function joinYearly([a, b]) {
  const cadence = CADENCES.at(-1);
  return fits(b.day - a.day, cadence) && closePrice(a.cents, b.cents) ? [{ cadence, items: [a, b] }] : [];
}

/** Splits the repeating charges in a statement into sure, maybe and stopped, dearest first. */
export function findSubscriptions(txns) {
  const end = txns.reduce((d, t) => Math.max(d, t.day), 0);
  const found = groupByMerchant(txns).flatMap((g) => subscriptionsIn(g, end))
    .sort((a, b) => b.yearly - a.yearly).map((s) => ({ ...s, id: `${s.items[0].day}|${s.items[0].text}|${s.items[0].cents}` }));
  return {
    sure: found.filter((s) => !s.why && !s.stopped),
    maybe: found.filter((s) => s.why && !s.stopped),
    stopped: found.filter((s) => !s.why && s.stopped),
  };
}
