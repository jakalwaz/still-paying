import { showDate } from './dates.js';
import { $, el, wheel } from './dom.js';
import { money } from './lists.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const dollars = (cents) => Math.round(cents / 100) * 100;
const whole = (cents) => money(dollars(cents)).slice(0, -3);
const inDays = (n) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);
const price = (s) => `${s.varies ? 'About ' : ''}${money(s.cents)} ${s.cadence.label.toLowerCase()}`;

function charges(s, action) {
  return el('details', {}, el('summary', {}, plural(s.items.length, 'charge')),
    el('ol', {}, s.items.toReversed().map((t) => el('li', {}, el('span', {}, showDate(t.day, { day: 'numeric', month: 'short', year: 'numeric' })), el('span', {}, t.text), el('span', {}, money(t.cents))))),
    action);
}

function facts(s, today) {
  return [
    el('p', {}, `${price(s)}. Next around ${showDate(s.next)}, ${inDays(s.next - today)}.`),
    s.change ? el('p', { className: s.change.to > s.change.from ? 'rise' : '' }, `Was ${money(s.change.from)}, now ${money(s.change.to)} since ${showDate(s.change.day, { month: 'long', year: 'numeric' })}.`) : null,
    s.refunds ? el('p', {}, `${plural(s.refunds, 'refund')} of the same amount.`) : null,
  ];
}

function sureRow(s, n, most, today, on) {
  const option = (value, label) => el('label', {}, el('input', { type: 'radio', name: `choice-${n}`, value, checked: s.choice === value, onchange: () => on.choose(s.id, value) }), el('span', {}, label));
  const row = el('li', { className: 'line' },
    el('div', { className: 'pipe' }, wheel()),
    el('div', { className: 'what' }, el('h3', {}, s.name), facts(s, today)),
    el('p', { className: 'yearly' }, el('strong', {}, whole(s.yearly)), ' a year'),
    el('fieldset', {}, el('legend', { className: 'unseen' }, `Keep or cancel ${s.name}`), option('keep', 'Keep'), option('cancel', 'Cancel')),
    charges(s, el('button', { type: 'button', className: 'quiet', onclick: () => on.move(s.id) }, 'This is not a subscription')));
  row.dataset.id = s.id;
  row.style.setProperty('--bore', `${Math.round(8 + 30 * Math.sqrt(s.yearly / most))}px`);
  return row;
}

const maybeRow = (s, today, on) => el('li', {},
  el('div', { className: 'what' }, el('h4', {}, s.name), el('p', {}, s.why || 'You moved it here.'), facts(s, today)),
  el('p', { className: 'yearly' }, el('strong', {}, whole(s.yearly)), ' a year'),
  el('button', { type: 'button', onclick: () => on.move(s.id) }, 'Count it', el('span', { className: 'unseen' }, ` (${s.name})`)),
  charges(s, null));

const stoppedRow = (s) => el('li', {}, el('div', { className: 'what' }, el('h4', {}, s.name),
  el('p', {}, `${price(s)}. Last charge ${showDate(s.items.at(-1).day, { day: 'numeric', month: 'long', year: 'numeric' })}.`)));

export function drawLists({ sure, maybe, stopped, today, source }, on) {
  $('#source').textContent = source;
  const total = sure.reduce((sum, s) => sum + s.yearly, 0);
  $('#headline').textContent = sure.length ? `${plural(sure.length, 'subscription')} ${sure.length === 1 ? 'takes' : 'take'} ${whole(total)} a year` : 'No subscriptions stand out in this statement';
  const most = Math.max(1, ...sure.map((s) => s.yearly));
  $('#sure').replaceChildren(...sure.map((s, n) => sureRow(s, n, most, today, on)));
  $('#maybe').replaceChildren(...maybe.map((s) => maybeRow(s, today, on)));
  $('#stopped').replaceChildren(...stopped.map(stoppedRow));
  $('#maybes').hidden = !maybe.length;
  $('aside').hidden = !sure.length;
  $('#ended').hidden = !stopped.length;
  drawTotals(sure);
}

/** Moves the valves and the water level to match the choices, without rebuilding the list. */
export function drawTotals(sure) {
  const sum = (list) => list.reduce((n, s) => n + s.yearly, 0);
  const cancelled = sure.filter((s) => s.choice === 'cancel');
  const [all, saved] = [sum(sure), sum(cancelled)];
  for (const row of $('#sure').children) row.classList.toggle('shut', cancelled.some((s) => s.id === row.dataset.id));
  $('#water').style.transform = `translateY(${all ? (saved / all) * 100 : 100}%)`;
  $('#saved').replaceChildren(...(saved ? [el('strong', {}, whole(saved)), ' a year saved'] : ['Mark what you would cancel and watch this drop.']));
  $('#running').replaceChildren(el('strong', {}, whole(dollars(all) - dollars(saved))), ' a year still running');
  $('#ics').disabled = !sure.some((s) => s.choice !== 'keep');
  $('#copy').disabled = !cancelled.length;
  $('#save').disabled = !sure.length;
}
