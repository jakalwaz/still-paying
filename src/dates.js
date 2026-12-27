// Dates are whole day numbers since 1970, so gaps are plain subtraction and time zones never matter.
const DAY = 864e5;
const MONTHS = [/^jan/, /^f[e\u00e9][bv]/, /^mar/, /^a[pv][rv]/, /^ma[iy]/, /^jun|^juin/, /^jul|^juil/, /^aug|^ao[u\u00fb]/, /^sep/, /^oct/, /^nov/, /^d[e\u00e9]c/];

export const toDay = (y, m, d) => Date.UTC(y, m - 1, d) / DAY;
export const parts = (day) => { const t = new Date(day * DAY); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }; };
export const iso = (day) => new Date(day * DAY).toISOString().slice(0, 10);
export const todayHere = () => { const t = new Date(); return toDay(t.getFullYear(), t.getMonth() + 1, t.getDate()); };
export const showDate = (day, options = { day: 'numeric', month: 'long' }) => new Intl.DateTimeFormat('en-CA', { ...options, timeZone: 'UTC' }).format(day * DAY);

/** The same day of the month, `months` later, pulled back when that month is shorter. */
export function addMonths(day, months, dayOfMonth = parts(day).d) {
  const { y, m } = parts(day);
  const last = parts(toDay(y, m + months + 1, 0)).d;
  return toDay(y, m + months, Math.min(dayOfMonth, last));
}

function checked(y, m, d) {
  const year = y < 100 ? 2000 + y : y;
  if (year < 1990 || year > 2100 || m < 1 || m > 12 || d < 1) return null;
  const day = toDay(year, m, d);
  return parts(day).d === d ? day : null;
}

const NUMERIC = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4}|\d{2})(?:[ T,].*)?$/;

/** Reads one date. `order` settles 03/04/2026: 'mdy' or 'dmy'. Returns a day number or null. */
export function parseDate(text, order = 'mdy') {
  const s = text.trim().toLowerCase();
  let m = /^(\d{4})[/.\- ]?(\d{1,2})[/.\- ]?(\d{1,2})(?:[ t].*)?$/.exec(s);
  if (m && (/^\d{8}\b/.test(s) || /\D/.test(s))) return checked(+m[1], +m[2], +m[3]);
  m = NUMERIC.exec(s);
  if (m) return order === 'mdy' ? checked(+m[3], +m[1], +m[2]) : checked(+m[3], +m[2], +m[1]);
  m = /^(\d{1,2})[ \-/.]*(\p{L}{3,9})\.?[ \-/,.]*(\d{4}|\d{2})\b/u.exec(s);
  const n = m ? null : /^(\p{L}{3,9})\.?[ \-]*(\d{1,2})(?:st|nd|rd|th)?[ ,\-]+(\d{4}|\d{2})\b/u.exec(s);
  if (!m && !n) return null;
  const [d, name, y] = m ? [m[1], m[2], m[3]] : [n[2], n[1], n[3]];
  return checked(+y, MONTHS.findIndex((r) => r.test(name)) + 1, +d);
}

/** Works out day/month order from every date in a file. Returns null when it truly cannot be known. */
export function findOrder(texts, today) {
  const seen = texts.map((t) => t.trim()).filter((t) => NUMERIC.test(t));
  const read = (order) => seen.map((t) => parseDate(t, order));
  const mdy = read('mdy');
  const dmy = read('dmy');
  const bad = (days) => days.filter((d) => d === null).length;
  if (bad(mdy) !== bad(dmy)) return bad(mdy) < bad(dmy) ? 'mdy' : 'dmy';
  if (mdy.every((d, i) => d === dmy[i])) return 'mdy';
  const future = (days) => days.some((d) => d > today + 1);
  if (future(mdy) !== future(dmy)) return future(mdy) ? 'dmy' : 'mdy';
  const inOrder = (days) => {
    const steps = days.slice(1).map((d, i) => d - days[i]);
    return steps.every((s) => s >= 0) || steps.every((s) => s <= 0);
  };
  if (inOrder(mdy) !== inOrder(dmy)) return inOrder(mdy) ? 'mdy' : 'dmy';
  return null;
}
