import { readRows, parseCents } from './csv.js';
import { complete, guessColumns } from './columns.js';
import { findOrder, parseDate, todayHere } from './dates.js';
import { isOfx, readOfx } from './ofx.js';

export const MAX_BYTES = 10 * 1024 * 1024;
const MAX_ROWS = 50000;
const MONEY_IN = /thank you|merci|payroll|\bpay(cheque|check)?\b|deposit|refund|salary|interest paid|received|remise/i;

/** Which sign means money out: rows that name themselves as money in decide, otherwise the commoner sign. */
function outSign(rows) {
  const score = rows.reduce((sum, { text, cents }) => sum + Math.sign(cents) * (MONEY_IN.test(text) ? -5 : 1), 0);
  return score >= 0 ? 1 : -1;
}

function toTxns(data, roles, order, sign) {
  const at = (role) => roles.indexOf(role);
  const texts = roles.flatMap((r, i) => (r === 'text' ? [i] : []));
  const rows = data.map((r) => {
    const money = (role) => (at(role) < 0 ? null : parseCents(r[at(role)] ?? ''));
    const [amount, out, into] = ['amount', 'out', 'in'].map(money);
    const split = at('amount') < 0;
    const cents = split ? (out || into ? Math.abs(out ?? 0) - Math.abs(into ?? 0) : out ?? into) : amount;
    return { day: parseDate(r[at('date')] ?? '', order), text: texts.map((i) => r[i]).filter(Boolean).join(' '), cents, kind: r[at('kind')] ?? '', split };
  });
  const good = rows.filter((r) => r.day !== null && r.cents !== null && r.text);
  const unsigned = at('kind') >= 0 && good.every((r) => r.cents >= 0);
  const factor = sign ?? outSign(good);
  return good.map(({ day, text, cents, kind, split }) => ({
    day, text,
    cents: split ? cents : unsigned ? (/^c/i.test(kind) ? -cents : cents) : cents * factor || 0,
  }));
}

/**
 * Reads one statement. Gives { txns, skipped, columns }, or { need: 'columns' | 'order', ... } when a person has to decide.
 * In txns, positive cents are money out. Options `roles`, `order` and `sign` carry that person's answers.
 */
export function readStatement(text, { roles, order, sign, today = todayHere() } = {}) {
  if (!text.trim()) throw new Error('This file is empty.');
  if (text.startsWith('%PDF')) throw new Error('This is a PDF. Ask your bank site for a CSV, OFX or QFX export of the same statement.');
  if (/^(PK\u0003|\u00d0\u00cf\u0011)/.test(text)) throw new Error('This is a spreadsheet file. Open it and save it as CSV first.');
  if (isOfx(text)) {
    const read = readOfx(text);
    if (!read.txns.length) throw new Error('No transactions were found in this file.');
    return read;
  }
  const rows = readRows(text);
  if (rows.length > MAX_ROWS) throw new Error(`This file has more than ${MAX_ROWS.toLocaleString('en-CA')} rows. Export a shorter period.`);
  const guess = guessColumns(rows);
  if (!guess.data.length || guess.width < 3) throw new Error('No table of transactions was found. Export the statement as CSV, OFX or QFX.');
  const columns = { names: guess.names, rows: guess.data.slice(0, 5), roles: roles ?? guess.roles, width: guess.width, sign };
  if (!complete(columns.roles)) return { need: 'columns', columns };

  const dates = guess.data.map((r) => r[columns.roles.indexOf('date')] ?? '');
  const known = order ?? findOrder(dates, today);
  if (!known) return { need: 'order', sample: dates.find((d) => parseDate(d, 'mdy') !== parseDate(d, 'dmy')), columns };
  const txns = toTxns(guess.data, columns.roles, known, sign);
  if (!txns.length) return { need: 'columns', columns };
  return { txns, skipped: guess.data.length - txns.length, columns };
}

/** Joins files. A row that appears in two overlapping files counts once; a repeat inside one file stays. */
export function mergeFiles(files) {
  const most = new Map();
  for (const txns of files) {
    for (const [key, same] of Map.groupBy(txns, (t) => `${t.day}|${t.cents}|${t.text}`)) {
      if (same.length > (most.get(key)?.length ?? 0)) most.set(key, same);
    }
  }
  return [...most.values()].flat().sort((a, b) => a.day - b.day);
}
