import { askColumns, askOrder } from './ask.js';
import { decode } from './csv.js';
import { iso, todayHere } from './dates.js';
import { findSubscriptions, nextAfter } from './detect.js';
import { $, download } from './dom.js';
import { exampleCsv } from './example.js';
import { makeIcs } from './ics.js';
import { cancelText, listCsv } from './lists.js';
import { MAX_BYTES, mergeFiles, readStatement } from './statement.js';
import { drawLists, drawTotals } from './view.js';

const today = todayHere();
// Everything lives in this variable for the visit and nowhere else.
let state = { files: [], found: { sure: [], maybe: [], stopped: [] }, choices: {}, moved: [], example: false };

const say = (text) => { $('#status').textContent = text; };
const withChoice = (s) => ({ ...s, next: nextAfter(s, today), choice: state.choices[s.id] });
const isMoved = (s) => state.moved.includes(s.id);
const dearest = (list) => list.toSorted((a, b) => b.yearly - a.yearly);
const listed = () => {
  const { sure, maybe } = state.found;
  return {
    sure: dearest([...sure.filter((s) => !isMoved(s)), ...maybe.filter(isMoved)]).map(withChoice),
    maybe: dearest([...maybe.filter((s) => !isMoved(s)), ...sure.filter(isMoved)]).map(withChoice),
  };
};

const on = {
  choose(id, value) {
    state = { ...state, choices: { ...state.choices, [id]: value } };
    drawTotals(listed().sure);
  },
  move(id) {
    const moved = state.moved.includes(id) ? state.moved.filter((x) => x !== id) : [...state.moved, id];
    state = { ...state, moved };
    show();
    $('#headline').focus();
  },
};

function describeSource() {
  if (state.example) return 'Example statement. Every name and number in it is invented.';
  const rows = state.files.reduce((n, f) => n + f.read.txns.length, 0);
  const skipped = state.files.reduce((n, f) => n + f.read.skipped, 0);
  return `${state.files.map((f) => f.name).join(', ')}: ${rows} transactions read${skipped ? `, ${skipped} ${skipped === 1 ? 'line' : 'lines'} skipped` : ''}.`;
}

function show() {
  document.body.dataset.view = 'result';
  $('#fix').hidden = state.example || !state.files.some((f) => f.read.columns);
  drawLists({ ...listed(), stopped: state.found.stopped, today, source: describeSource() }, on);
}

/** Reads one file, asking the person only for what the file cannot settle. Null when they back out. */
async function readAsking(name, text, answers = {}) {
  const read = readStatement(text, { ...answers, today });
  if (!read.need) return { name, text, answers, read };
  const more = read.need === 'order' ? { order: await askOrder(name, read.sample) } : await askColumns(name, read.columns);
  return more && more.order !== '' ? readAsking(name, text, { ...answers, ...more }) : null;
}

function setFiles(files, example) {
  state = { ...state, files, example, found: findSubscriptions(mergeFiles(files.map((f) => f.read.txns))) };
  show();
  scrollTo(0, 0);
  $('#headline').focus({ preventScroll: true });
}

async function openFiles(list) {
  const added = [];
  const problems = [];
  for (const file of list) {
    try {
      if (file.size > MAX_BYTES) throw new Error('This file is over 10 MB. Export a shorter period.');
      const read = await readAsking(file.name, decode(new Uint8Array(await file.arrayBuffer())));
      if (read) added.push(read);
      else problems.push(`${file.name} was not opened.`);
    } catch (error) {
      problems.push(`${file.name}: ${error.message}`);
    }
  }
  if (added.length) setFiles([...(state.example ? [] : state.files), ...added], false);
  say(problems.join(' '));
}

async function fixColumns() {
  const fixed = [];
  for (const file of state.files) {
    const answers = file.read.columns ? await askColumns(file.name, file.read.columns) : null;
    try {
      fixed.push(answers ? (await readAsking(file.name, file.text, { ...file.answers, ...answers })) ?? file : file);
    } catch (error) {
      fixed.push(file);
      say(`${file.name}: ${error.message}`);
    }
  }
  setFiles(fixed, false);
}

const picker = $('#files');
let busy = false;
async function once(task) {
  if (busy) return;
  busy = true;
  say('');
  try { await task(); } catch (error) { say(`Something went wrong: ${error.message}`); } finally { busy = false; }
}
for (const button of document.querySelectorAll('.choose')) button.addEventListener('click', () => picker.click());
picker.addEventListener('change', () => once(async () => { const files = [...picker.files]; picker.value = ''; await openFiles(files); }));
$('#example').addEventListener('click', () => once(async () => setFiles([await readAsking('Example', exampleCsv(today))], true)));
$('#fix').addEventListener('click', () => once(fixColumns));
$('#hide').addEventListener('click', () => say(''));
$('#over').addEventListener('click', () => location.reload());

addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('over'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('over'); });
addEventListener('drop', (e) => {
  e.preventDefault();
  document.body.classList.remove('over');
  const files = [...e.dataTransfer.files];
  if (files.length) once(() => openFiles(files));
});

$('#ics').addEventListener('click', () => {
  const subs = listed().sure.filter((s) => s.choice !== 'keep');
  download('still-paying-reminders.ics', 'text/calendar', makeIcs(subs, today));
  say(`Reminders for ${subs.length} downloaded. Open the file to add them to your calendar.`);
});
$('#copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(cancelText(listed().sure.filter((s) => s.choice === 'cancel')));
    say('Cancel list copied.');
  } catch { say('The browser blocked copying. Save the whole list instead.'); }
});
$('#save').addEventListener('click', () => {
  download(`still-paying-${iso(today)}.csv`, 'text/csv', listCsv(listed().sure));
  say('List saved.');
});
