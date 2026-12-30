// One place for business facts. Hours come from /hours.json (edit that file;
// every page, the open/closed badge and the Google schema update on the next build).
import hours from '../../hours.json';

export type Range = [string, string] | null;
export const HOURS = hours as unknown as {
  weekdays: [string, string];
  saturday: [string, string];
  sunday: Range;
  special: Record<string, Range>;
  /** Dates where one store differs from `special` (keys are store ids). */
  special_by_store: Record<string, Record<string, Range>>;
};

/** "06:30" -> "6:30am", "19:00" -> "7:00pm" */
export function long(t: string) {
  let [h, m] = t.split(':').map(Number);
  const ap = h >= 12 ? 'pm' : 'am';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')}${ap}`;
}
/** "6:30am", "7pm" */
export const short = (t: string) => long(t).replace(':00', '');
const mins = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

export const hoursRows = [
  { day: 'Mon – Fri', time: `${long(HOURS.weekdays[0])} – ${long(HOURS.weekdays[1])}` },
  { day: 'Sat', time: `${long(HOURS.saturday[0])} – ${long(HOURS.saturday[1])}` },
  { day: 'Sun', time: HOURS.sunday ? `${long(HOURS.sunday[0])} – ${long(HOURS.sunday[1])}` : 'Closed' },
];
export const hoursShort = `Mon–Fri ${short(HOURS.weekdays[0])}–${short(HOURS.weekdays[1])}, Sat ${short(HOURS.saturday[0])}–${short(HOURS.saturday[1])}`;

export const business = {
  name: 'Custom Cleaners',
  legalName: 'Evrest, Inc',
  site: 'https://customcleanersbaytown.com',
  since: 1996,
  portal: 'https://customcleanersbaytown.smrtapp.com/custx/login',
  rewards: 'https://customcleanersbaytown.smrtapp.com/customer/',
  facebook: 'https://www.facebook.com/profile.php?id=61597272206494',
  instagram: 'https://www.instagram.com/customcleanersbaytown/',
  areas: [
    { name: 'Mont Belvieu', href: '/dry-cleaners-mont-belvieu-tx.html' },
    { name: 'Highlands', href: '/dry-cleaners-highlands-tx.html' },
    { name: 'Crosby', href: '/dry-cleaners-crosby-tx.html' },
  ],
};

export const stores = [
  {
    id: 'garth-rd', name: 'Garth Rd', page: '/garth-rd.html',
    street: '4517 Garth Rd', city: 'Baytown, TX 77521',
    phone: '(832) 323-3745', tel: '+18323233745',
    map: 'https://maps.app.goo.gl/kSd9vx5YRgdE4gKD6',
    review: 'https://g.page/r/CfH8hs_ker60EBE/review',
    note: 'Same day service, Mon–Fri',
  },
  {
    id: 'hwy-146', name: 'Hwy 146', page: '/hwy-146.html',
    street: '7123 N Highway 146', city: 'Baytown, TX 77523',
    phone: '(281) 783-6669', tel: '+12817836669',
    map: 'https://maps.app.goo.gl/hkLWmWnWRLvZUa238',
    review: 'https://g.page/r/CbUT8xrM39G-EAE/review',
    note: '',
  },
];

/** Same rewrite rules the old tools/sync_hours.py used, applied at build time
 *  to the ported page fragments so their prose, tables and schema match hours.json. */
export function applyHours(html: string) {
  const wk = HOURS.weekdays, sa = HOURS.saturday;
  const T = String.raw`\d{1,2}:\d{2}(?:am|pm)`;
  const S = String.raw`\d{1,2}(?::\d{2})?(?:am|pm)`;
  let n = html;
  n = n.replace(new RegExp(`Mon-Fri ${S}-${S}, Sat ${S}-${S}`, 'g'),
    `Mon-Fri ${short(wk[0])}-${short(wk[1])}, Sat ${short(sa[0])}-${short(sa[1])}`);
  const row = (label: string, r: [string, string]) => {
    n = n.replace(new RegExp(`(${label}</th><td>)([^<]*)(</td>)`, 'g'), (_m, a, b, c) => {
      const sep = b.includes('&ndash;') ? ' &ndash; ' : ' – ';
      return a + long(r[0]) + sep + long(r[1]) + c;
    });
  };
  row(String.raw`Mon(?: &ndash; |\s*–\s*)Fri`, wk);
  row('Sat', sa);
  n = n.replace(new RegExp(`(Monday through Friday(?:,| from) )${T} to ${T}(,? and |, and )(Saturday(?:,| from) )${T} to ${T}`, 'g'),
    (_m, a, b, c) => `${a}${long(wk[0])} to ${long(wk[1])}${b}${c}${long(sa[0])} to ${long(sa[1])}`);
  n = n.replace(new RegExp(`from ${T} on weekdays`, 'g'), `from ${long(wk[0])} on weekdays`);
  n = n.replace(/("Friday"\s*\],\s*"opens": ")\d\d:\d\d(",\s*"closes": ")\d\d:\d\d/g, `$1${wk[0]}$2${wk[1]}`);
  n = n.replace(/("dayOfWeek": "Saturday",\s*"opens": ")\d\d:\d\d(",\s*"closes": ")\d\d:\d\d/g, `$1${sa[0]}$2${sa[1]}`);
  return n;
}

/** Hours table for status.js (minutes from midnight). */
export function statusData() {
  const d = (v: Range) => (v ? [mins(v[0]), mins(v[1])] : null);
  const wk = d(HOURS.weekdays), sa = d(HOURS.saturday);
  const days = (o: Record<string, Range> = {}) =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, d(v)]));
  const badgeStores = stores.map(({ id, name }) => ({
    id, name,
    special: { ...days(HOURS.special), ...days(HOURS.special_by_store[id]) },
  }));
  return { hours: { 0: d(HOURS.sunday), 1: wk, 2: wk, 3: wk, 4: wk, 5: wk, 6: sa }, stores: badgeStores };
}
