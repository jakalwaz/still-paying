import { parseCents } from './csv.js';
import { parseDate } from './dates.js';

export const isOfx = (text) => /<OFX>/i.test(text.slice(0, 5000));
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const unescape = (s) => s.replace(/&(#\d+|\w+);/g, (all, name) => ENTITY[name.toLowerCase()] ?? (name[0] === '#' && +name.slice(1) <= 0x10ffff ? String.fromCodePoint(+name.slice(1)) : all));

/** OFX and QFX, both the older kind with unclosed tags and the XML kind. Money out is negative by the standard. */
export function readOfx(text) {
  const blocks = text.split(/<STMTTRN>/i).slice(1).map((b) => b.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0]);
  const rows = blocks.map((block) => {
    const tag = (name) => unescape(new RegExp(`<${name}>([^<\\r\\n]*)`, 'i').exec(block)?.[1] ?? '').trim();
    const day = parseDate(tag('DTPOSTED').slice(0, 8));
    const cents = parseCents(tag('TRNAMT'));
    return { day, cents: cents === null ? null : -cents || 0, text: tag('NAME') || tag('MEMO') };
  });
  const txns = rows.filter((r) => r.day !== null && r.cents !== null && r.text);
  return { txns, skipped: rows.length - txns.length };
}
