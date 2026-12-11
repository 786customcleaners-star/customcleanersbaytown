// Cloudflare Worker: creates an Autobooks invoice for a wedding gown order and returns the pay link.
// It also remembers each "Mail in Kit" order and, on a schedule (Cron Trigger, e.g. every 30 minutes),
// checks that exact invoice in Autobooks. Fully paid -> emails the order to env.NOTIFY_TO once.
// Partly paid -> emails the shop once to review. Store drop-off orders are never sent.
// Secrets (set in Cloudflare, never in this file): AUTOBOOKS_CLIENT_ID, AUTOBOOKS_API_KEY
// Bindings: ORDERS (KV namespace, already used for the order counter)
// Variables (set in Cloudflare > Settings > Variables, not in this public file):
//   NOTIFY_TO  = email that gets fully paid Mail in Kit orders
//   SHOP_EMAIL = email that gets partial-payment review notices
const API = 'https://app.autobooks.co/platform/v1';
const SITE = 'https://customcleanersbaytown.com/';
const KEEP_DAYS = 60;                       // stop checking unpaid orders after this many days
const UA = 'CustomCleaners-GownOrders/1.0';
const ORIGINS = ['https://customcleanersbaytown.com', 'https://www.customcleanersbaytown.com'];

// Prices in cents. The browser sends only choices; prices are decided here.
const PACKAGES = {
  'Clean Only - $260': ['Wedding Gown Cleaning Only', 26000],
  'Clean Only + Preservation - $360': ['Wedding Gown Clean Only + Preservation Kit', 36000],
  'Traditional Cleaning + Preservation - $360': ['Traditional Wedding Gown Preservation Kit', 36000],
  'Celebrity Cleaning + Preservation - $435': ['Celebrity Wedding Gown Preservation Kit', 43500],
  'Restoration - $460': ['Wedding Gown Restoration Kit', 46000],
  'Flower Girl / Christening - $175': ['Flower Girl / Christening Gown Preservation Kit', 17500],
};
const DECLARED = {
  'Included with package': 0,
  '$1,000 higher (+$50)': 5000,
  '$2,000 higher (+$100)': 10000,
  '$3,000 higher (+$150)': 15000,
};
const ADDONS = ['Silk flowers', 'Shoes', 'Slip', 'Accessories box', 'Gown overlay', 'Detachable skirt', 'Photo documentation'];
const TAX_RATE = 8.25; // percent, applied to taxable lines (kits and add-ons)
const HANDOFF = ['Option 1: Mail me the kit', 'Option 2: I will drop off my gown at the store'];

function cors(req) {
  const o = req.headers.get('Origin');
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
  };
}
function json(req, obj, status) {
  return new Response(JSON.stringify(obj), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json' }, cors(req)) });
}
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

// ---------- Spam shield for the Notes field ----------
export const NOTES_MAX_WORDS = 40, NOTES_MAX_CHARS = 300;
const SPAM_RE = /(https?:|www\.|@|\b[a-z0-9-]{2,}\.(com|net|org|io|co|biz|info|ru|xyz|shop|online|site|app|ai|us|dev|top|club)\b|\b(seo|backlinks?|web ?design|marketing|leads?|traffic|guarantee[sd]?|click here|unsubscribe|crypto|bitcoin|casino|loan|investment|free trial|discount code|promotion|promote|outreach|sales team|booking|rank(ing)? (higher|first)|google ranking)\b)/i;
export function notesProblem(n) {
  const t = String(n == null ? '' : n).trim();
  if (!t) return null;
  if (t.length > NOTES_MAX_CHARS || t.split(/\s+/).length > NOTES_MAX_WORDS) return 'notes too long';
  if (SPAM_RE.test(t)) return 'notes not allowed';
  return null;
}
async function turnstileOk(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true; // not configured yet: do not block orders
  if (!token) return false;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: String(token).slice(0, 2048), remoteip: ip || '' }),
    });
    const j = await r.json();
    return j && j.success === true;
  } catch (e) { console.log('turnstile error', e.message); return false; }
}

async function api(env, token, method, path, body) {
  const r = await fetch(API + path, {
    method,
    headers: Object.assign({ 'User-Agent': UA, 'Authorization': 'Bearer ' + token }, body ? { 'Content-Type': 'application/json' } : {}),
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let data = null;
  try { data = JSON.parse(text); } catch (e) {}
  if (!r.ok) { console.log('Autobooks error', method, path, r.status, text.slice(0, 500)); throw new Error('autobooks ' + r.status); }
  return data;
}
async function getToken(env) {
  const r = await fetch(API + '/token', {
    method: 'POST',
    headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env.AUTOBOOKS_CLIENT_ID, client_secret: env.AUTOBOOKS_API_KEY }),
  });
  if (!r.ok) { console.log('token error', r.status); throw new Error('token ' + r.status); }
  return (await r.json()).access_token;
}

export function buildOrder(d) {
  const pkg = PACKAGES[d.package];
  if (!pkg) throw new Error('bad package');
  if (!(d.declared in DECLARED)) throw new Error('bad declared value');
  const items = [{ product: { name: pkg[0], price: pkg[1] }, quantity: 1, taxable: true }];
  if (DECLARED[d.declared]) items.push({ product: { name: 'Higher declared value (' + d.declared.split(' (')[0] + ')', price: DECLARED[d.declared] }, quantity: 1, taxable: false });
  const adds = Array.isArray(d.addons) ? d.addons.filter(a => ADDONS.includes(a)) : [];
  adds.forEach(a => items.push({ product: { name: 'Add-on: ' + a, price: 5000 }, quantity: 1, taxable: true }));
  const subtotal = items.reduce((s, i) => s + i.product.price, 0);
  return { items, subtotal, packageName: pkg[0] };
}

// ---------- Paid-order notifications ----------

const money = (cents) => '$' + (Number(cents || 0) / 100).toFixed(2);
const toNum = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v));

// Autobooks field names for paid/balance aren't confirmed yet, so check the likely ones.
// Amounts are treated as cents, the same unit this worker uses to create invoices.
export function paymentState(inv, expectedTotal) {
  const total = toNum(inv.total) ?? toNum(inv.amount) ?? expectedTotal;
  const paid = toNum(inv.amountPaid) ?? toNum(inv.paidAmount) ?? toNum(inv.amount_paid) ?? toNum(inv.totalPaid);
  const due = toNum(inv.amountDue) ?? toNum(inv.balanceDue) ?? toNum(inv.balance) ?? toNum(inv.amount_due) ?? toNum(inv.remainingBalance);
  const status = String(inv.status || inv.state || '').toLowerCase();
  let state = 'unpaid';
  if (/partial/.test(status)) state = 'partial';
  else if (/paid|complete|closed|settled/.test(status) && !/unpaid/.test(status)) state = 'paid';
  if (due != null && total) state = due <= 0 ? 'paid' : (due < total ? 'partial' : 'unpaid');
  else if (paid != null && total) state = paid >= total ? 'paid' : (paid > 0 ? 'partial' : 'unpaid');
  const paidAmount = paid != null ? paid : (due != null && total != null ? total - due : (state === 'paid' ? total : null));
  return { state, total, paid: paidAmount, due };
}

async function sendEmail(env, to, subject, fields) {
  // Preferred: the shop's Google Apps Script mailer (secrets MAILER_URL + MAILER_KEY). Sends from the shop Gmail.
  if (env.MAILER_URL && env.MAILER_KEY) {
    try {
      const r = await fetch(env.MAILER_URL, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
        body: JSON.stringify({ key: env.MAILER_KEY, to, subject, fields }),
      });
      const text = await r.text();
      let data = null;
      try { data = JSON.parse(text); } catch (e) {}
      const ok = r.ok && data && data.ok === true;
      if (!ok) console.log('email not sent (mailer)', r.status, (data ? JSON.stringify(data) : text).slice(0, 300));
      return ok;
    } catch (e) { console.log('email not sent (mailer)', e.message); return false; }
  }
  // Fallback: FormSubmit. Note: FormSubmit rate-limits requests from Cloudflare, so the mailer above is preferred.
  const r = await fetch('https://formsubmit.co/ajax/' + to, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Origin': SITE.slice(0, -1), 'Referer': SITE, 'User-Agent': UA },
    body: JSON.stringify(Object.assign({ _subject: subject, _template: 'table', _captcha: 'false' }, fields)),
  });
  let data = null;
  try { data = await r.json(); } catch (e) {}
  const ok = r.ok && data && String(data.success) === 'true';
  if (!ok) console.log('email not sent', to, r.status, JSON.stringify(data || {}).slice(0, 300));
  return ok;
}

function orderFields(o, p, showPayment, env) {
  const f = {};
  // Paid email to NOTIFY_TO starts with the business name and account number (account # is a Cloudflare secret, not in this public file).
  if (!showPayment) {
    f['Business'] = 'Custom Cleaners Baytown';
    if (env && env.BUSINESS_ACCOUNT) f['Account #'] = env.BUSINESS_ACCOUNT;
  }
  Object.assign(f, {
    'Order Number': o.orderNumber,
    'Customer': o.name,
    'Phone': o.phone,
    'Email': o.email,
    'Ship Kit To': o.address,
    'Gown Handoff': 'Mail in Kit',
    'Package': o.packageName,
    'Declared Value': o.declared,
    'Add-ons': o.addons || 'None',
    'Notes': o.notes || '',
    'Order Date': o.orderDate,
    'Autobooks Invoice ID': o.invoiceId,
  });
  // Prices (invoice total, amount paid, balance) only go in the shop's partial-payment review email, never the paid email.
  if (showPayment) {
    f['Invoice Total'] = money(p.total);
    f['Amount Paid'] = p.paid != null ? money(p.paid) : 'Unknown';
    f['Balance Due'] = p.due != null ? money(p.due) : (p.total != null && p.paid != null ? money(p.total - p.paid) : 'Unknown');
  }
  return f;
}

async function checkPaidOrders(env) {
  if (!env.NOTIFY_TO || !env.SHOP_EMAIL) { console.log('NOTIFY_TO / SHOP_EMAIL not set; skipping paid check'); return; }
  let token = null;
  let cursor;
  do {
    const page = await env.ORDERS.list({ prefix: 'order:', cursor });
    cursor = page.list_complete ? null : page.cursor;
    for (const k of page.keys) {
      let o;
      try { o = JSON.parse(await env.ORDERS.get(k.name)); } catch (e) { continue; }
      if (!o || o.status === 'sent') continue;
      if (Date.now() - o.createdAt > KEEP_DAYS * 864e5) { await env.ORDERS.delete(k.name); continue; }
      try {
        if (!token) token = await getToken(env);
        const inv = await api(env, token, 'GET', '/invoices/' + o.invoiceId);
        if (!o.loggedFields) { console.log('invoice fields', Object.keys(inv || {}).join(','), 'status=', inv && inv.status); o.loggedFields = true; }
        const p = paymentState(inv || {}, o.total);
        console.log('paid check', o.orderNumber, JSON.stringify(p));
        // Test switch: with TEST_MODE = "true", a partial payment counts as full, but ONLY for orders whose Notes contain "TEST".
        const isTest = env.TEST_MODE === 'true' && /\btest\b/i.test(o.notes || '');
        if (isTest && p.state === 'partial') p.state = 'paid';
        if (p.state === 'paid') {
          if (await sendEmail(env, env.NOTIFY_TO, (isTest ? 'TEST - ' : '') + 'PAID - Gown Order ' + o.orderNumber + ' - ' + o.name + ' - Mail in Kit', orderFields(o, p, false, env))) {
            o.status = 'sent';
            o.sentAt = new Date().toISOString();
          }
        } else if (p.state === 'partial' && !o.partialNotified) {
          if (await sendEmail(env, env.SHOP_EMAIL, 'Partial payment - review Gown Order ' + o.orderNumber + ' - ' + o.name, orderFields(o, p, true, env))) {
            o.partialNotified = true; // keep checking; it will still go to NOTIFY_TO once fully paid
          }
        }
        await env.ORDERS.put(k.name, JSON.stringify(o));
      } catch (e) {
        console.log('check failed', o.orderNumber, e.message);
      }
    }
  } while (cursor);
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(checkPaidOrders(env));
  },

  async fetch(req, env) {
    if (new URL(req.url).pathname === '/track') {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
      if (req.method !== 'POST' || !ORIGINS.includes(req.headers.get('Origin'))) return json(req, { error: 'bad' }, 403);
      let t;
      try { t = await req.json(); } catch (e) { return json(req, { error: 'json' }, 400); }
      const sn = String(t.serial || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 20);
      if (sn.length < 4) return json(req, { error: 'serial' }, 400);
      try {
        const r = await fetch('https://www.gownpreservation.com/gown-status-2/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA }, body: 'OrderNumber=' + encodeURIComponent(sn) });
        const h = await r.text();
        const i = h.indexOf('<div id="gown-status-results">');
        if (i < 0) return json(req, { error: 'none' }, 502);
        let depth = 0, j = h.length;
        const re = /<\/?div\b[^>]*>/g;
        re.lastIndex = i;
        let x;
        while ((x = re.exec(h))) { depth += x[0][1] === '/' ? -1 : 1; if (depth === 0) { j = re.lastIndex; break; } }
        return json(req, { html: h.slice(i, j).slice(0, 20000) });
      } catch (e) { return json(req, { error: 'track' }, 502); }
    }
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
    if (req.method !== 'POST') return json(req, { error: 'method' }, 405);
    if (!ORIGINS.includes(req.headers.get('Origin'))) return json(req, { error: 'origin' }, 403);
    let d;
    try { d = await req.json(); } catch (e) { return json(req, { error: 'json' }, 400); }
    if (d.website) return json(req, { error: 'spam' }, 400); // honeypot
    const np = notesProblem(d.notes);
    if (np) return json(req, { error: np }, 400);
    if (!(await turnstileOk(env, d.turnstile, req.headers.get('CF-Connecting-IP')))) return json(req, { error: 'verification' }, 400);
    const first = clean(d.first, 50), last = clean(d.last, 50), email = clean(d.email, 120), phone = clean(d.phone, 30);
    if (!first || !last || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !phone) return json(req, { error: 'missing details' }, 400);
    if (!HANDOFF.includes(d.handoff)) return json(req, { error: 'handoff' }, 400);
    let order;
    try { order = buildOrder(d); } catch (e) { return json(req, { error: e.message }, 400); }
    let orderNumber = 'G' + Date.now().toString(36).toUpperCase().slice(-6); // fallback if the counter is unavailable
    try { const n = parseInt((await env.ORDERS.get('seq')) || '1000', 10) + 1; await env.ORDERS.put('seq', String(n)); orderNumber = 'CC-' + n; } catch (e) {}
    const fmt = (tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const nice = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
    const orderDate = fmt('America/Chicago'), dueDate = fmt('America/New_York');
    const digits = phone.replace(/\D/g, '');
    const phoneFmt = digits.length === 10 ? '(' + digits.slice(0, 3) + ') ' + digits.slice(3, 6) + '-' + digits.slice(6) : phone;
    const stZip = [clean(d.state, 30), clean(d.zip, 12)].filter(Boolean).join(' ');
    const address = [clean(d.street, 80), clean(d.street2, 40), clean(d.city, 40), stZip].filter(Boolean).join(', ') || 'Not provided';
    const memo = (d.handoff === HANDOFF[0] ? 'Option 1 - mail kit to customer' : 'Option 2 - Drop gown to store');
    try {
      const token = await getToken(env);
      const body = { customer: { email, name: first + ' ' + last }, lineItems: order.items, taxRate: TAX_RATE, memo };
      let inv;
      try { inv = await api(env, token, 'POST', '/invoices', Object.assign({ dueAt: dueDate + 'T00:00:00Z' }, body)); }
      catch (e) { inv = await api(env, token, 'POST', '/invoices', body); }
      let paymentUrl = null, total = null, num = null;
      for (let i = 0; i < 8 && !paymentUrl; i++) {
        if (i) await new Promise(r => setTimeout(r, 800));
        if (i === 0) await api(env, token, 'POST', '/invoices/' + inv.id + '/send', {}); // the pay link only exists once the invoice is sent
        const cur = await api(env, token, 'GET', '/invoices/' + inv.id);
        paymentUrl = cur.paymentUrl || null;
        if (cur.total != null) total = cur.total; else if (cur.amount != null) total = cur.amount; // Autobooks calls the invoice total "amount"
        num = cur.invoiceNumber || cur.number || cur.invoice_number || cur.displayId || num;
      }
      // Remember Mail in Kit orders so the scheduled check can send them once fully paid.
      // Order number matches the one the page shows and emails: CC-<sequence>-<phone digits>.
      const returnedNumber = num ? String(num) : orderNumber;
      const fullOrderNumber = (/^CC-\d+$/.test(returnedNumber) ? returnedNumber : orderNumber) + '-' + digits;
      if (d.handoff === HANDOFF[0]) {
        try {
          const adds = Array.isArray(d.addons) ? d.addons.filter(a => ADDONS.includes(a)) : [];
          await env.ORDERS.put('order:' + inv.id, JSON.stringify({
            invoiceId: inv.id,
            orderNumber: fullOrderNumber,
            name: first + ' ' + last,
            email, phone: phoneFmt, address,
            packageName: order.packageName,
            declared: clean(d.declared, 40),
            addons: adds.join(', '),
            notes: clean(d.notes, NOTES_MAX_CHARS),
            total,
            orderDate,
            createdAt: Date.now(),
            status: 'open',
          }));
        } catch (e) { console.log('could not save order for paid check', e.message); }
      }
      // Order-received email to the shop (replaces the old FormSubmit email, so the shop address is no longer in the page).
      const sentOk = await sendEmail(env, env.SHOP_EMAIL || env.NOTIFY_TO, 'Gown Order ' + fullOrderNumber + ' - ' + first + ' ' + last, {
        'Order Number': fullOrderNumber, 'First Name': first, 'Last Name': last, 'Email': email, 'Phone': phoneFmt,
        'Gown Handoff': d.handoff === HANDOFF[0] ? 'Mail in Kit' : 'Store Drop-off Kit',
        'Package': order.packageName, 'Declared Value': clean(d.declared, 40),
        'Add-ons': (Array.isArray(d.addons) ? d.addons.filter(a => ADDONS.includes(a)).join(', ') : '') || 'None',
        'Address': address, 'Notes': clean(d.notes, NOTES_MAX_CHARS), 'Invoice Created': 'Yes. Invoice ' + inv.id + (paymentUrl ? '' : ' (pay link pending)'),
      });
      return json(req, { ok: true, emailed: sentOk, orderNumber: returnedNumber, invoiceId: inv.id, paymentUrl, subtotal: order.subtotal, total });
    } catch (e) {
      console.log('order failed', e.message);
      return json(req, { error: 'invoice' }, 502);
    }
  },
};
