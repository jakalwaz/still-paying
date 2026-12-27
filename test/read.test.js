import test from 'node:test';
import assert from 'node:assert/strict';
import { readRows, parseCents, decode } from '../src/csv.js';
import { parseDate, toDay, iso, findOrder } from '../src/dates.js';
import { readStatement, mergeFiles } from '../src/statement.js';

const today = toDay(2026, 12, 1);
const read = (text, opts) => readStatement(text, { today, ...opts });
const brief = (r) => r.txns.map((t) => [iso(t.day), t.text, t.cents]);

test('csv: quotes, commas, doubled quotes, line breaks, BOM', () => {
  assert.deepEqual(readRows('\uFEFFa,"b, c","d ""e"""\r\n1,"two\nlines",3\n\n'), [['a', 'b, c', 'd "e"'], ['1', 'two\nlines', '3']]);
});
test('csv: semicolons and tabs', () => {
  assert.deepEqual(readRows('a;b;c\n1;2,50;3'), [['a', 'b', 'c'], ['1', '2,50', '3']]);
  assert.deepEqual(readRows('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
});
test('money is read into whole cents', () => {
  const cases = { '12.99': 1299, '-12.99': -1299, '$1,234.56': 123456, '(4.50)': -450, '1.234,56': 123456, '1 234,56 $': 123456, '12,9': 1290, '1,234': 123400, '7.00-': -700, '\u22127.00': -700, '9.99 CR': -999, 'CAD 0.29': 29, '1,234,567.89': 123456789, '12': 1200, '-$5.00': -500, '.99': 99, '1\u00a0234,56': 123456 };
  for (const [text, cents] of Object.entries(cases)) assert.equal(parseCents(text), cents, text);
  for (const text of ['', 'abc', '2026-01-02', '4500********1234', '12.34.56', '416-555-0100', '4500123412341234', '-']) assert.equal(parseCents(text), null, text);
});
test('bytes: utf-8, windows-1252 and utf-16', () => {
  assert.equal(decode(new Uint8Array([0x43, 0xe9])), 'C\u00e9');
  assert.equal(decode(new TextEncoder().encode('C\u00e9')), 'C\u00e9');
  assert.equal(decode(new Uint8Array([0xff, 0xfe, 0x43, 0, 0xe9, 0])), 'C\u00e9');
});
test('dates in the shapes banks use', () => {
  for (const s of ['2026-03-04', '20260304', '2026/3/4', 'Mar 4, 2026', '4 Mar 2026', '04-Mar-26', '4 mars 2026', '2026-03-04T10:00:00', 'March 4 2026']) assert.equal(iso(parseDate(s)), '2026-03-04', s);
  assert.equal(iso(parseDate('03/04/2026', 'mdy')), '2026-03-04');
  assert.equal(iso(parseDate('04/03/26', 'dmy')), '2026-03-04');
  assert.equal(parseDate('2026-02-30'), null);
  assert.equal(parseDate('31/02/2026', 'dmy'), null);
  assert.equal(parseDate('hello'), null);
});
test('day and month order is worked out from the file', () => {
  assert.equal(findOrder(['03/04/2026', '03/25/2026'], today), 'mdy');
  assert.equal(findOrder(['03/04/2026', '25/04/2026'], today), 'dmy');
  assert.equal(findOrder(['01/02/2026', '05/02/2026', '02/03/2026', '07/03/2026'], today), 'dmy', 'only dmy is in order');
  assert.equal(findOrder(['11/12/2026'], toDay(2026, 11, 20)), 'mdy', 'the other reading is in the future');
  assert.equal(findOrder(['04/04/2026'], today), 'mdy', 'both readings are the same');
  assert.equal(findOrder(['03/04/2026', '03/05/2026'], today), null);
});
test('header, signed amounts, negative is money out', () => {
  const r = read('Date,Description,Amount\n2026-01-05,"Lumo, Inc",-9.99\n2026-01-06,Corner shop,-4.10\n2026-01-07,PAYROLL,900.00');
  assert.deepEqual(brief(r), [['2026-01-05', 'Lumo, Inc', 999], ['2026-01-06', 'Corner shop', 410], ['2026-01-07', 'PAYROLL', -90000]]);
});
test('card export where charges are positive', () => {
  const r = read('Date,Description,Amount\n2026-01-05,Lumo,9.99\n2026-01-06,Shop,4.10\n2026-01-07,PAYMENT THANK YOU,-14.09');
  assert.deepEqual(r.txns.map((t) => t.cents), [999, 410, -1409]);
});
test('no header, separate out and in columns, running balance', () => {
  const r = read('01/25/2026,LUMO,9.99,,500.01\n01/26/2026,PAY,,900.00,1400.01\n01/27/2026,SHOP,4.10,,1395.91');
  assert.deepEqual(brief(r), [['2026-01-25', 'LUMO', 999], ['2026-01-26', 'PAY', -90000], ['2026-01-27', 'SHOP', 410]]);
});
test('no header, one amount and a balance told apart by arithmetic', () => {
  const r = read('2026-01-25,LUMO,500.01,-9.99\n2026-01-26,SHOP,490.01,-10.00\n2026-01-27,SHOP,485.91,-4.10');
  assert.deepEqual(r.txns.map((t) => t.cents), [999, 1000, 410]);
});
test('account details above the header, compact dates, two descriptions', () => {
  const r = read('Account: 1234\nExported today\n\nCard,Transaction Type,Date Posted,Transaction Amount,Description 1,Description 2\n12,DEBIT,20260105,-9.99,LUMO,TORONTO\n12,CREDIT,20260106,50.00,PAY,');
  assert.deepEqual(brief(r), [['2026-01-05', 'LUMO TORONTO', 999], ['2026-01-06', 'PAY', -5000]]);
});
test('unsigned amounts with a debit or credit word', () => {
  const r = read('Date,Type,Description,Amount\n2026-01-05,Debit,Lumo,9.99\n2026-01-06,Credit,Lumo refund,9.99');
  assert.deepEqual(r.txns.map((t) => t.cents), [999, -999]);
});
test('semicolon file with French headers and comma decimals', () => {
  const r = read('Date;Libell\u00e9;D\u00e9bit;Cr\u00e9dit;Solde\n25/01/2026;Lumo;9,99;;1 000,00\n26/01/2026;Paie;;900,00;1 900,00');
  assert.deepEqual(brief(r), [['2026-01-25', 'Lumo', 999], ['2026-01-26', 'Paie', -90000]]);
});
test('layouts used by Canadian banks', () => {
  const first = (text) => { const r = read(text); return r.need ?? brief(r)[0]; };
  const lumo = ['2026-01-25', 'LUMO', 999];
  assert.deepEqual(first('"Account Type","Account Number","Transaction Date","Cheque Number","Description 1","Description 2","CAD$","USD$"\nVisa,4500123412341234,1/25/2026,,"LUMO",,-9.99,\nVisa,4500123412341234,1/26/2026,,"SHOP","X",-4.00,'), lumo);
  assert.deepEqual(first('2026-01-25,LUMO,9.99,,4500********1234\n2026-01-26,PAYMENT THANK YOU,,50.00,4500********1234'), lumo);
  assert.deepEqual(first('1/25/2026,-9.99,-,"POS","LUMO"\n1/26/2026,-4.00,-,"POS","SHOP"\n1/27/2026,-4.10,-,"POS","OTHER"'), lumo);
  assert.deepEqual(first('Date,Transaction,Name,Memo,Amount\n1/25/2026,DEBIT,LUMO,,-9.99\n1/26/2026,CREDIT,PAY,,50'), lumo);
  assert.deepEqual(first('Item #,Card #,Transaction Date,Posting Date,Transaction Amount,Description\n1,\'5191\',20260125,20260126,9.99,LUMO\n2,\'5191\',20260126,20260127,4,SHOP'), lumo);
  assert.deepEqual(first('Date,Date Processed,Description,Amount\n25 Jan 2026,26 Jan 2026,LUMO,$9.99\n26 Jan 2026,26 Jan 2026,PAYMENT RECEIVED - THANK YOU,-$50.00'), lumo);
  assert.deepEqual(first('Filter,Date,Description,Sub-description,Status,Type of Transaction,Amount\nAll,2026-01-25,LUMO,,posted,Debit,9.99\nAll,2026-01-26,PAY,,posted,Credit,50.00'), lumo);
});
test('asks about dates only when they cannot be known', () => {
  const text = 'Date,Description,Amount\n03/04/2026,Lumo,-9.99\n03/05/2026,Lumo,-9.99';
  assert.equal(read(text).need, 'order');
  assert.equal(iso(read(text, { order: 'dmy' }).txns[0].day), '2026-04-03');
});
test('asks for columns when it cannot tell, then accepts them', () => {
  const text = 'x,y,z\n2026-01-01,5.00,8.00\n2026-01-02,6.00,9.00';
  assert.equal(read(text).need, 'columns');
  assert.equal(read(text, { roles: ['date', 'text', 'out'] }).txns[1].cents, 900);
});
test('bad rows are counted, wrong files are refused clearly', () => {
  assert.equal(read('Date,Description,Amount\n2026-01-05,Lumo,-9.99\n2026-01-06,Shop,-1.00\n2026-01-07,Shop,-1.00\n2026-01-08,Shop,-1.00\n2026-01-09,Shop,-1.00\nTotal,,').skipped, 1);
  assert.throws(() => read('%PDF-1.7 blah'), /PDF/);
  assert.throws(() => read('PK\u0003\u0004 blah'), /spreadsheet/);
  assert.throws(() => read(''), /empty/);
});
test('ofx: unclosed tags, entities, spec sign', () => {
  const r = read('OFXHEADER:100\n<OFX><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260105120000[-5:EST]<TRNAMT>-9.99<FITID>1<NAME>Lumo &amp; Co\n<MEMO>ref 1</STMTTRN><STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20260106</DTPOSTED><TRNAMT>5.00</TRNAMT><NAME>Pay</NAME></STMTTRN></OFX>');
  assert.deepEqual(brief(r), [['2026-01-05', 'Lumo & Co', 999], ['2026-01-06', 'Pay', -500]]);
});
test('overlapping files are not counted twice, real repeats are kept', () => {
  const a = [{ day: 1, text: 'x', cents: 5 }, { day: 1, text: 'x', cents: 5 }];
  assert.equal(mergeFiles([a, [a[0], { day: 2, text: 'x', cents: 5 }]]).length, 3);
});
