const PREFIX = /^(?:(?:SQ|TST|PP|PAYPAL|SP|ZLR|LS|EB|PY|CKO|FS) ?\*|PAYPAL (?=\S)|(?:POS|OPOS|IDP|CONTACTLESS|INTERAC|VISA|MASTERCARD|MC|DEBIT|CREDIT|CARD|RECURRING|ONLINE|INTERNET|PRE-?AUTH(?:ORI[SZ]ED)?|PAD|MISC|E-?COMMERCE|RETAIL|ACHAT|PAIEMENT) (?:(?:DEBIT|CARD|PURCHASE|PAYMENT|PMT|ACHAT|WITHDRAWAL|DEBITS?) ?)*[-:*]?(?=.*\p{L})|(?:PURCHASE|PMT) [-:]? ?|WWW\.)\s*/u;
const REGION = new Set('AB BC MB NB NL NS NT NU ON PE QC SK YT CA CAN CANADA US USA GB IE NL WA NY TX MA FL GA NJ UT AZ NC VA'.split(' '));
const COUNTRY = new Set(['CA', 'CAN', 'CANADA', 'US', 'USA', 'GB', 'IE']);
const CITIES = 'NORTH YORK|QUEBEC CITY|RICHMOND HILL|THUNDER BAY|ST CATHARINES|SAINT JOHN|ST JOHNS|NEW YORK|SAN FRANCISCO|SAN JOSE|LOS ANGELES|MOUNTAIN VIEW|LOS GATOS|TORONTO|MONTREAL|VANCOUVER|CALGARY|EDMONTON|OTTAWA|WINNIPEG|QUEBEC|HAMILTON|KITCHENER|WATERLOO|LONDON|HALIFAX|VICTORIA|WINDSOR|OSHAWA|SASKATOON|REGINA|MISSISSAUGA|BRAMPTON|MARKHAM|VAUGHAN|SCARBOROUGH|ETOBICOKE|SURREY|BURNABY|RICHMOND|LAVAL|GATINEAU|LONGUEUIL|SHERBROOKE|KINGSTON|GUELPH|BARRIE|KELOWNA|MONCTON|FREDERICTON|CHARLOTTETOWN|OAKVILLE|BURLINGTON|SEATTLE|AUSTIN|CHICAGO|BOSTON|DUBLIN|STOCKHOLM|AMSTERDAM';
const CITY = new RegExp(` (?:${CITIES})$`);

/** Strips what changes between charges. `full` keeps a possible town name, `short` drops it. */
export function cleanName(text) {
  let s = text.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/\s+/g, ' ').trim();
  for (let before = ''; before !== s;) { before = s; s = s.replace(PREFIX, ''); }
  s = s.replace(/\.(COM|CA|NET|ORG|IO|TV|CO|APP)\b(\/\S*)?/g, ' ').replace(/['\u2019.]/g, '').replace(/[^\p{L}\p{N}&+]+/gu, ' ').trim();
  // Reference numbers hold digits. A first word such as 1PASTURE or 24HOUR is a name.
  const words = s.split(' ').filter((w, i) => !/\d/.test(w) || (i === 0 && (/\p{L}{3}/u.test(w) || w.length < 4)));
  let region = false;
  while (words.length > 1 && REGION.has(words.at(-1))) region = !COUNTRY.has(words.pop()) || region;
  const full = words.join(' ') || s || text.trim().toUpperCase();
  const known = full.replace(CITY, '');
  const short = known !== full ? known : region && words.length > 1 ? words.slice(0, -1).join(' ') : full;
  return { full, short };
}

const LONG_ENOUGH_TO_BE_CUT = 12;
function sameMerchant(name, head) {
  if (name === head || name.startsWith(`${head} `)) return true;
  if (head.length >= LONG_ENOUGH_TO_BE_CUT && name.startsWith(head)) return true;
  const [a, b] = [name.split(' '), head.split(' ')];
  return b.length > 1 && a[0] === b[0] && a[1] === b[1];
}

/** Splits transactions into one list per merchant. Sorting puts a name right before its longer forms. */
export function groupByMerchant(txns) {
  const cleaned = new Map([...new Set(txns.map((t) => t.text))].map((text) => [text, cleanName(text)]));
  // "LUMO FIT ON" names no town, so keep the longer name when it also appears by itself.
  const whole = new Set([...cleaned.values()].filter((n) => n.short === n.full).map((n) => n.full));
  const label = (n) => (whole.has(n.full) ? n.full : n.short);
  const byLabel = Map.groupBy(txns, (t) => label(cleaned.get(t.text)));
  const groups = [];
  let head = null;
  for (const name of [...byLabel.keys()].sort()) {
    if (head === null || !sameMerchant(name, head)) { head = name; groups.push([]); }
    groups.push([...groups.pop(), ...byLabel.get(name)]);
  }
  return groups;
}

export function showName(texts) {
  const names = texts.map((t) => cleanName(t).short).sort((a, b) => a.length - b.length);
  return names[0].toLowerCase().replace(/(^|[\s&])\p{L}/gu, (c) => c.toUpperCase());
}
