import { parseCents } from './csv.js';
import { parseDate } from './dates.js';

// Roles: date, text, amount (signed), out, in, kind (the word debit or credit), or '' to ignore.
const HEADERS = [
  ['', /balance|solde|cheque|card|account|number|categor|status|currency|devise|^#|reference|\bid\b/],
  ['date', /date|^jour/],
  ['out', /debit|withdraw|retrait|paid out|money out|spent/],
  ['in', /credit|deposit|depot|paid in|money in/],
  ['amount', /amount|montant|^cad\$?$|^value$|^sum$/],
  ['text', /desc|merchant|payee|^name|^nom|detail|libelle|narrative|^memo|^transaction$|marchand/],
];
const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const isDate = (s) => (parseDate(s, 'mdy') ?? parseDate(s, 'dmy')) !== null;
const KIND = /^(debit|credit|dr|cr|d|c)$/i;
const share = (cells, test) => { const full = cells.filter(Boolean); return full.length ? full.filter(test).length / full.length : 0; };

function headerRoles(row) {
  return row.map((cell) => {
    const s = plain(cell);
    if (/^(transaction )?amount|montant/.test(s) && !/debit|credit/.test(s)) return 'amount';
    return HEADERS.find(([, r]) => r.test(s))?.[0] ?? '';
  });
}

function findHeader(rows) {
  return rows.slice(0, 25).findIndex((row) => {
    const roles = headerRoles(row);
    return !row.some((c) => isDate(c) || (parseCents(c) !== null && /\d/.test(c))) && roles.includes('date') && row.filter(Boolean).length > 2;
  });
}

const keepFirst = (roles, role) => roles.map((r, i) => (r === role && roles.indexOf(role) !== i ? '' : r));

/** True when column b is a running balance of column a. */
function isBalance(rows, a, b) {
  let hits = 0;
  let tries = 0;
  for (let i = 1; i < Math.min(rows.length, 200); i++) {
    const [amount, before, now, prev] = [rows[i][a], rows[i - 1][b], rows[i][b], rows[i - 1][a]].map((s) => parseCents(s ?? ''));
    if ([amount, before, now, prev].includes(null)) continue;
    tries++;
    if ([amount, prev].some((x) => Math.abs(now - before) === Math.abs(x))) hits++;
  }
  return tries > 0 && hits / tries > 0.8;
}

function moneyRoles(rows, cols) {
  const money = cols.filter((c) => c.money);
  if (money.length === 1) return { [money[0].i]: 'amount' };
  for (const a of money) for (const b of money) {
    if (a === b) continue;
    const both = rows.filter((r) => r[a.i] && r[b.i]).length;
    const either = rows.filter((r) => r[a.i] || r[b.i]).length;
    if (a.i < b.i && both === 0 && either > 0.8 * rows.length) return a.full >= b.full ? { [a.i]: 'out', [b.i]: 'in' } : { [a.i]: 'in', [b.i]: 'out' };
  }
  const full = money.filter((c) => c.full > 0.8);
  if (full.length === 1) return { [full[0].i]: 'amount' };
  for (const a of full) for (const b of full) if (a !== b && isBalance(rows, a.i, b.i)) return { [a.i]: 'amount' };
  return {};
}

function contentRoles(rows, width) {
  const cols = Array.from({ length: width }, (_, i) => {
    const cells = rows.slice(0, 500).map((r) => r[i] ?? '');
    const full = cells.filter(Boolean).length / cells.length;
    return {
      i, full,
      date: full > 0.8 && share(cells, isDate) > 0.8,
      money: share(cells, (c) => parseCents(c) !== null) > 0.9 && cells.some((c) => /[.,]\d{1,2}\b/.test(c)),
      kind: share(cells, (c) => KIND.test(c)) > 0.9,
      letters: new Set(cells.filter((c) => /\p{L}{2}/u.test(c))).size,
    };
  });
  const money = moneyRoles(rows.slice(0, 500), cols);
  const date = cols.find((c) => c.date)?.i;
  const words = cols.filter((c) => !c.date && !c.money && !c.kind && c.letters).sort((a, b) => b.letters - a.letters)[0]?.i;
  return cols.map(({ i, kind }) => (i === date ? 'date' : i === words ? 'text' : money[i] ?? (kind ? 'kind' : '')));
}

export const complete = (roles) => roles.includes('date') && roles.includes('text') && ['amount', 'out'].some((r) => roles.includes(r));

/** Works out what each column holds. Returns the data rows, a role per column and any header names. */
export function guessColumns(rows) {
  const at = findHeader(rows);
  const width = Math.max(...rows.slice(0, 500).map((r) => r.length));
  const names = at >= 0 ? rows[at] : [];
  const data = rows.slice(at + 1);
  if (!data.length) return { data, roles: [], names, width };
  const seen = contentRoles(data, width);
  if (at < 0) return { data, roles: seen, names, width };

  const named = headerRoles(names);
  const usable = (i, test) => share(data.slice(0, 500).map((r) => r[i] ?? ''), test) > 0.6;
  let roles = Array.from({ length: width }, (_, i) => {
    const role = named[i] ?? '';
    if (role === 'date' && !usable(i, isDate)) return '';
    if (['amount', 'out', 'in'].includes(role) && !usable(i, (c) => parseCents(c) !== null)) return '';
    if (seen[i] === 'kind') return 'kind';
    return role;
  });
  const main = names.findIndex((n, i) => roles[i] === 'date' && /trans/.test(plain(n)));
  if (main >= 0) roles = roles.map((r, i) => (r === 'date' && i !== main ? '' : r));
  if (roles.includes('out')) roles = roles.map((r) => (r === 'amount' ? '' : r));
  else roles = roles.map((r) => (r === 'in' ? '' : r));
  roles = ['date', 'amount', 'out', 'in', 'kind'].reduce(keepFirst, roles);
  if (!roles.includes('date')) roles = roles.map((r, i) => (seen[i] === 'date' ? 'date' : r));
  if (!roles.includes('text')) roles = roles.map((r, i) => (r === '' && seen[i] === 'text' ? 'text' : r));
  if (!complete(roles) && !roles.includes('amount') && !roles.includes('out')) roles = roles.map((r, i) => (r === '' && ['amount', 'out', 'in'].includes(seen[i]) ? seen[i] : r));
  return { data, roles, names, width };
}
