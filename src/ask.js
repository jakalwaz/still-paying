import { parseDate, showDate } from './dates.js';
import { $, el } from './dom.js';

/** Shows the dialog and resolves with the pressed button's value, or '' when it is closed. */
function open(title, text, body, buttons) {
  const dialog = $('#ask');
  $('#ask-title').textContent = title;
  $('#ask-text').textContent = text;
  $('#ask-body').replaceChildren(...body);
  $('#ask-buttons').replaceChildren(...buttons);
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((done) => { dialog.addEventListener('close', () => done(dialog.returnValue), { once: true }); });
}

const button = (label, value, props = {}) => el('button', { value, ...props }, label);

/** Asks which reading of a date like 03/04/2026 is right. */
export function askOrder(file, sample) {
  const long = (order) => showDate(parseDate(sample, order), { day: 'numeric', month: 'long', year: 'numeric' });
  return open('Which day is this?', `${file} has dates such as ${sample}, and nothing in it settles which number is the month.`, [], [button(long('mdy'), 'mdy'), button(long('dmy'), 'dmy'), button('Close', '', { className: 'quiet' })]);
}

const ROLES = [['', 'Ignore'], ['date', 'Date'], ['text', 'Description'], ['amount', 'Amount'], ['out', 'Money out'], ['in', 'Money in'], ['kind', 'Debit or credit']];

/** Lets a person name the columns. Resolves with { roles, sign }, or null when they close the dialog. */
export async function askColumns(file, { names, rows, roles, width, sign }) {
  const pick = (i) => el('select', { ariaLabel: `Column ${i + 1}${names[i] ? `, ${names[i]}` : ''}` }, ROLES.map(([value, label]) => el('option', { value, selected: value === (roles[i] ?? '') }, label)));
  const columns = Array.from({ length: width }, (_, i) => pick(i));
  const signs = el('select', {}, [['', 'Work it out'], ['-1', 'Below zero'], ['1', 'Above zero']].map(([value, label]) => el('option', { value, selected: value === String(sign ?? '') }, label)));
  const table = el('div', { className: 'scroll', tabIndex: 0, role: 'region', ariaLabel: 'First rows of the file' }, el('table', {},
    el('thead', {}, el('tr', {}, columns.map((c) => el('th', {}, c))), names.length ? el('tr', {}, columns.map((_, i) => el('th', {}, names[i] ?? ''))) : null),
    el('tbody', {}, rows.map((r) => el('tr', {}, columns.map((_, i) => el('td', {}, r[i] ?? '')))))));
  const done = button('Read it this way', 'ok', { className: 'main' });
  const has = (role) => columns.some((c) => c.value === role);
  const check = () => { done.disabled = !(has('date') && has('text') && (has('amount') || has('out'))); };
  columns.forEach((c) => c.addEventListener('change', check));
  check();
  const answer = await open('What is in each column?', `Point out the date, the description and the amount in ${file}.`,
    [table, el('label', { className: 'sign' }, 'In the Amount column, purchases are ', signs)], [done, button('Close', '')]);
  return answer === 'ok' ? { roles: columns.map((c) => c.value), sign: signs.value ? Number(signs.value) : undefined } : null;
}
