/** Bytes to text: UTF-16 by its mark, UTF-8 when valid, otherwise the Windows set older bank exports use. */
export function decode(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

function split(text, comma) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const endCell = () => { row.push(cell.trim()); cell = ''; };
  const endRow = () => { endCell(); if (row.some(Boolean)) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === comma) endCell();
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  endRow();
  return rows;
}

/** Splits on whichever of comma, semicolon, tab or bar gives the most rows of one same width. */
export function readRows(text) {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const sample = clean.slice(0, 20000);
  const score = (comma) => {
    const widths = Map.groupBy(split(sample, comma).filter((r) => r.length > 1), (r) => r.length);
    return Math.max(0, ...[...widths].map(([width, rows]) => rows.length + width / 100));
  };
  const best = [',', ';', '\t', '|'].map((c) => [score(c), c]).sort((a, b) => b[0] - a[0])[0][1];
  return split(clean, best);
}

/** "$1,234.56", "(4.50)", "1 234,56 $", "7.00-", "9.99 CR" to whole cents. Null when it is not money. */
export function parseCents(text) {
  let s = text.trim().toUpperCase().replace(/\u2212/g, '-');
  const negative = /^\(.*\)$/.test(s) || /^[^\d]*-/.test(s) || /-$/.test(s) || /\bCR$/.test(s);
  s = s.replace(/^\((.*)\)$/, '$1').replace(/\b(CAD|USD|EUR|GBP|CR|DR)\b/g, '').replace(/[$\u20ac\u00a3\s']/g, '').replace(/^[+-]+|-$/g, '');
  const m = /^(\d{1,9}|\d{1,3}(?:([.,])\d{3})(?:\2\d{3})*)?(?:([.,])(\d{1,4}))?$/.exec(s);
  if (!m || !/\d/.test(s) || (m[2] && m[2] === m[3])) return null;
  const thousands = m[3] === ',' && m[4].length === 3 && !m[2];
  const whole = (m[1] ?? '').replace(/[.,]/g, '') + (thousands ? m[4] : '');
  const part = thousands ? '' : (m[4] ?? '');
  const cents = Number(whole || 0) * 100 + Math.round(Number(part.padEnd(4, '0')) / 100);
  return negative ? -cents || 0 : cents;
}
