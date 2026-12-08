// Weis Printing — site server. Node 22 built-ins only (no npm packages).
// Serves the public site with a real address per page, saves enquiries,
// takes invoice payments through Stripe Checkout, and has a private /admin.
//
// Settings (environment variables):
//   PORT, DATA_DIR            where to listen / where the database file lives
//   SITE_URL                  e.g. https://weisprinting.com.au (used in links and redirects)
//   SITE_INDEX=1              allow search engines (leave unset while this is a draft)
//   SESSION_SECRET            optional; if unset the server creates its own and keeps it in DATA_DIR
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, ADMIN_EMAILS (comma separated)
//   RESEND_API_KEY, MAIL_FROM, NOTIFY_EMAILS (comma separated)
//   STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET
//   GOOGLE_PLACES_KEY         optional; shows Google reviews on the home page (GOOGLE_PLACE_ID optional)
//   DRAFT_FEATURES=1          show unfinished public pages (the Our Story page)
//   MCP_TOKEN                 optional, 24+ characters; switches on the read-only Claude connector at /mcp/<token>
//   GA_ID                     Google Analytics measurement id, e.g. G-XXXXXXX
//   DEV_LOGIN=1               local testing only: sign in without Google on localhost
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { DatabaseSync } = require('node:sqlite');

const ROOT = __dirname;
const PORT = +(process.env.PORT || 8770);
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const E = process.env;
const ADMINS = (E.ADMIN_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
const FEE_PCT = 0, FEE_FIX = 0;   // no card surcharge: customers pay the invoice amount only
const MIN_PAY = 10, MAX_PAY = 20000;
const DRAFT = E.DRAFT_FEATURES === '1' || E.DEV_LOGIN === '1';   // unfinished features stay off the live site

fs.mkdirSync(DATA_DIR, { recursive: true });
// Sign-in secret: use SESSION_SECRET if given, otherwise make one once and keep it beside the database.
const SECRET = E.SESSION_SECRET || (() => {
  const f = path.join(DATA_DIR, 'session.key');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(48).toString('base64url'), { mode: 0o600 });
  return fs.readFileSync(f, 'utf8').trim();
})();
const db = new DatabaseSync(path.join(DATA_DIR, 'weis.db'));
db.exec(`
CREATE TABLE IF NOT EXISTS enquiries(
  id INTEGER PRIMARY KEY AUTOINCREMENT, created TEXT NOT NULL, name TEXT, email TEXT, phone TEXT,
  product TEXT, message TEXT, source TEXT, status TEXT NOT NULL DEFAULT 'new', notes TEXT DEFAULT '', ip TEXT);
CREATE TABLE IF NOT EXISTS payments(
  id INTEGER PRIMARY KEY AUTOINCREMENT, created TEXT NOT NULL, name TEXT, email TEXT, phone TEXT,
  invoice TEXT, amount_cents INTEGER NOT NULL, fee_cents INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'started', stripe_session TEXT, stripe_intent TEXT, paid_at TEXT);
`);

// Files customers attach to an enquiry. Kept beside the database, never public: only signed-in staff can open them.
const UP_DIR = path.join(DATA_DIR, 'uploads'); fs.mkdirSync(UP_DIR, { recursive: true });
db.exec('CREATE TABLE IF NOT EXISTS uploads(id INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT UNIQUE NOT NULL, created TEXT NOT NULL, enquiry_id INTEGER, name TEXT, ext TEXT, size INTEGER, ip TEXT)');
const UP_MAX = 25 * 1024 * 1024, UP_PER = 5, UP_TOTAL = +(E.UPLOAD_TOTAL_MB || 1500) * 1024 * 1024;
const UP_EXT = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'tif', 'tiff', 'ai', 'eps', 'psd', 'indd', 'idml', 'doc', 'docx', 'pub', 'ppt', 'pptx', 'xls', 'xlsx', 'txt'];
const UP_INLINE = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

// ---------- site pages ----------
const DETAIL = (() => {            // read the page list out of pages.js
  const ctx = { document: { addEventListener() {} }, window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'pages.js'), 'utf8') + '\nthis.__D=DETAIL;', ctx);
  return ctx.__D;
})();
const CORE = {
  '': ['Weis Printing | Melbourne Print House | Est. 1968', 'Weis Printing is a family-owned Melbourne print business in Caulfield North. Business printing, simcha invitations, bentchers, signs and community printing.'],
  services: ['Printing Services | Weis Printing', 'Business cards, letterheads, flyers, booklets, signage, calendars, stickers and school and community printing in Melbourne.'],
  jewish: ['Simcha Printing | Weis Printing', 'Printing for bar and bas mitzvahs (bat mitzvahs), weddings, l\'chaim, Sheva Brochos and Yom Tov, in Hebrew and English.'],
  work: ['Our Work | Weis Printing', 'Photos of real Weis Printing jobs: name signs, bentchers, labels, welcome boards and seating charts.'],
  fileprep: ['File Prep | Weis Printing', 'How to set up your artwork for print: sizes, bleed, file types and a free artwork checker.'],
  process: ['How It Works | Weis Printing', 'How ordering from Weis Printing works, from first call to finished print.'],
  contact: ['Contact & Quotes | Weis Printing', 'Call, email or send a quote request to Weis Printing, 296 Orrong Road, Caulfield North.'],
  pay: ['Make a Payment | Weis Printing', 'Pay a Weis Printing invoice securely by card.'],
};
CORE.kesubah = ['Kesubos | Weis Printing', 'How Weis Printing prepares a kesubah (ketubah) with your Rabbi and the Beis Din, and what to have ready before we begin.'];
if (DRAFT) CORE.story = ['Our Story | Weis Printing', 'Weis Printing is a family-owned print business in Caulfield North, Melbourne, printing since 1968.'];
function pageMeta(slug) {
  if (Object.hasOwn(CORE, slug)) return CORE[slug];
  const d = Object.hasOwn(DETAIL, slug) && DETAIL[slug];
  if (d) return [`${d.title}${d.em ? ' ' + d.em : ''} | Weis Printing`, d.intro];
  return null;
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function sitePage(slug) {
  const [title, desc] = pageMeta(slug);
  const site = (E.SITE_URL || '').replace(/\/$/, '');
  let h = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  if (!DRAFT) h = h.replace(/<!--DRAFT:\w+-->[\s\S]*?<!--\/DRAFT:\w+-->/g, '');     // unfinished pages never leave the server
  h = h.replace(/<title>.*?<\/title>/, `<title>${esc(title)}</title>`)
       .replace(/(<meta name="description" content=")[^"]*(")/, (m, a, b) => a + esc(desc) + b)
       .replace(/(<meta property="og:title" content=")[^"]*(")/, (m, a, b) => a + esc(title) + b)
       .replace(/(<meta property="og:description" content=")[^"]*(")/, (m, a, b) => a + esc(desc) + b)
       .replace(/(<meta property="og:url" content=")[^"]*(")/, (m, a, b) => a + esc((site || 'https://weisprinting.com.au') + '/' + slug) + b)
       .replace(/<meta name="robots"[^>]*>/, `<meta name="robots" content="${E.SITE_INDEX === '1' ? 'index, follow' : 'noindex, nofollow'}">`);
  let head = `<base href="/"><script>window.WP_SERVER=1;window.WP_STATS=1;window.WP_PAY=${E.STRIPE_SECRET_KEY ? 1 : 0};window.WP_STORY=${DRAFT ? 1 : 0};window.WP_ASSIST=${ASSIST ? ASSIST.bubbleMode() : 0};window.WP_CHECK=${CHECK && CHECK.publicOn() ? 1 : 0};window.WP_ACCT=${ACCOUNT && ACCOUNT.on() ? 1 : 0};window.WP_FEE=${JSON.stringify([FEE_PCT, FEE_FIX])}</script>`;
  if (site) head += `<link rel="canonical" href="${esc(site + '/' + slug)}">`;
  if (/^G-[A-Z0-9]+$/.test(E.GA_ID || '')) head += `<script async src="https://www.googletagmanager.com/gtag/js?id=${E.GA_ID}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${E.GA_ID}')</script>`;
  return h.replace('<head>', '<head>' + head);
}

// ---------- helpers ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp' };
function send(res, code, body, headers = {}) {
  res.writeHead(code, Object.assign({
    'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  }, headers));
  res.end(body);
}
const json = (res, code, obj) => send(res, code, JSON.stringify(obj), { 'Content-Type': 'application/json' });
function readBody(req, limit = 100 * 1024) {
  return new Promise((ok, bad) => {
    let n = 0; const parts = [];
    req.on('data', c => { n += c.length; if (n > limit) { bad(new Error('too large')); req.destroy(); } else parts.push(c); });
    req.on('end', () => ok(Buffer.concat(parts))); req.on('error', bad);
  });
}
const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
const ipOf = req => String(req.headers['x-real-ip'] || '').trim() || String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress || '';   // set by the host's proxy, not by the visitor
const isLocal = req => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');
const baseUrl = req => (E.SITE_URL || '').replace(/\/$/, '') || `${isLocal(req) ? 'http' : 'https'}://${req.headers.host}`;
const hits = new Map();
function limited(key, max, ms) {       // simple per-IP limit
  const now = Date.now(), a = (hits.get(key) || []).filter(t => now - t < ms);
  a.push(now); hits.set(key, a); return a.length > max;
}
setInterval(() => { const now = Date.now(); for (const [k, a] of hits) if (!a.some(t => now - t < 15 * 60e3)) hits.delete(k); }, 15 * 60e3).unref();
const hmac = s => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
function cookies(req) { const o = {}; String(req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = p.slice(i + 1).trim(); }); return o; }
function setCookie(res, req, name, val, maxAge) {
  const c = `${name}=${val}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isLocal(req) ? '' : '; Secure'}`;
  const prev = res.getHeader('Set-Cookie'); res.setHeader('Set-Cookie', prev ? [].concat(prev, c) : c);
}
function sessionOf(req) {
  if (!SECRET) return null;
  const [body, sig] = String(cookies(req).wp_s || '').split('.');
  if (!body || !sig || !safeEq(sig, hmac(body))) return null;
  try { const s = JSON.parse(Buffer.from(body, 'base64url').toString()); return s.exp > Date.now() && ADMINS.includes(s.email) ? s : null; } catch { return null; }
}
const csrfOf = s => hmac('csrf:' + s.email + ':' + s.exp);
async function sendMail(subject, text, replyTo) {
  const to = (E.NOTIFY_EMAILS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!E.RESEND_API_KEY || !E.MAIL_FROM || !to.length) { console.log('[mail not configured] ' + subject); return false; }
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + E.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: E.MAIL_FROM, to, subject: String(subject).replace(/[\r\n]+/g, ' ').slice(0, 200), text, reply_to: replyTo || undefined }) });
    if (!r.ok) console.error('[mail failed]', r.status, await r.text());
    return r.ok;
  } catch (e) { console.error('[mail failed]', e.message); return false; }
}
// One email to one person who asked for it (the customer sign-in link). Never used for anything unprompted.
async function sendTo(to, subject, text, replyTo) {
  replyTo = replyTo || (E.NOTIFY_EMAILS || '').split(',')[0].trim() || undefined;      // replies come back to the shop inbox
  if (!E.RESEND_API_KEY || !E.MAIL_FROM || !isEmail(to)) { console.log('[mail not configured] ' + subject); return false; }
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + E.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: E.MAIL_FROM, to: [to], subject: String(subject).replace(/[\r\n]+/g, ' ').slice(0, 200), text, reply_to: replyTo }) });
    if (!r.ok) console.error('[mail failed]', r.status, await r.text());
    return r.ok;
  } catch (e) { console.error('[mail failed]', e.message); return false; }
}
const now = () => new Date().toISOString();
const melb = iso => iso ? new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', dateStyle: 'medium', timeStyle: 'short' }) : '';
const money = c => '$' + (c / 100).toFixed(2);

// ---------- public API ----------
async function apiEnquiry(req, res) {
  if (limited('enq:' + ipOf(req), 5, 10 * 60e3)) return json(res, 429, { error: 'Too many requests. Please call us on 0414 332 990.' });
  let b; try { b = JSON.parse((await readBody(req)).toString() || '{}'); } catch { return json(res, 400, { error: 'Bad request' }); }
  if (clean(b.website, 200)) return json(res, 200, { ok: true });               // hidden field: bots fill it in
  const d = { name: clean(b.name, 120), email: clean(b.email, 200), phone: clean(b.phone, 40), product: clean(b.product, 120), message: clean(b.message, 5000), source: clean(b.source, 60) || 'contact' };
  if (!d.name) return json(res, 400, { error: 'Please enter your name.' });
  if (!isEmail(d.email) && d.phone.replace(/\D/g, '').length < 8) return json(res, 400, { error: 'Please enter an email address or phone number so we can reply.' });
  const r = db.prepare('INSERT INTO enquiries(created,name,email,phone,product,message,source,ip) VALUES(?,?,?,?,?,?,?,?)')
    .run(now(), d.name, d.email, d.phone, d.product, d.message, d.source, ipOf(req));
  STATS.record(req, d.source === 'assistant' ? 'Help box request sent' : d.source === 'artwork check' ? 'Artwork check sent to us' : 'Contact form sent', d.source === 'assistant' ? d.product.replace(/^(Website help|Assistant): /, '') : '');
  let nFiles = 0;
  for (const tok of (Array.isArray(b.files) ? b.files : []).slice(0, UP_PER)) nFiles += db.prepare('UPDATE uploads SET enquiry_id=? WHERE token=? AND enquiry_id IS NULL').run(r.lastInsertRowid, clean(tok, 60)).changes;
  sendMail(`New enquiry from ${d.name}${d.product ? ' - ' + d.product : ''}`,
    `Name: ${d.name}\nEmail: ${d.email}\nPhone: ${d.phone}\nProduct: ${d.product}\n\n${d.message}\n\n${nFiles ? nFiles + (nFiles === 1 ? ' file is' : ' files are') + ' attached. Open the enquiry in the dashboard to see ' + (nFiles === 1 ? 'it' : 'them') + '.\n\n' : ''}Open in the dashboard: ${baseUrl(req)}/admin/enquiry/${r.lastInsertRowid}`, isEmail(d.email) ? d.email : null);
  json(res, 200, { ok: true });
}
async function apiUpload(req, res) {
  const sorry = 'Please email it to weisprinting@gmail.com instead.';
  if (!ASSIST.bubbleMode()) return json(res, 404, { error: 'Not available.' });
  if (limited('up:' + ipOf(req), 12, 10 * 60e3)) return json(res, 429, { error: 'That is a lot of files. ' + sorry });
  let name = ''; try { name = decodeURIComponent(String(req.headers['x-file-name'] || '')); } catch {}
  name = clean(name, 150).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_') || 'file';
  const ext = (/\.([a-z0-9]{1,5})$/i.exec(name) || [])[1], e = ext ? ext.toLowerCase() : '';
  if (!UP_EXT.includes(e)) return json(res, 400, { error: 'That type of file cannot be attached here (PDF, JPG, PNG and design files are fine). ' + sorry });
  if (+req.headers['content-length'] > UP_MAX) return json(res, 413, { error: 'That file is larger than 25 MB. ' + sorry });
  if (db.prepare('SELECT COALESCE(SUM(size),0) n FROM uploads').get().n > UP_TOTAL) return json(res, 503, { error: 'We cannot take more files here right now. ' + sorry });
  let buf; try { buf = await readBody(req, UP_MAX); } catch { return json(res, 413, { error: 'That file is larger than 25 MB. ' + sorry }); }
  if (!buf.length) return json(res, 400, { error: 'That file looks empty.' });
  const token = crypto.randomBytes(18).toString('base64url');
  fs.writeFileSync(path.join(UP_DIR, token), buf, { mode: 0o600 });
  db.prepare('INSERT INTO uploads(token,created,name,ext,size,ip) VALUES(?,?,?,?,?,?)').run(token, now(), name, e, buf.length, ipOf(req));
  json(res, 200, { token, name, size: buf.length });
}
setInterval(() => {                       // files that were uploaded but never sent with a request are removed after a day
  try { for (const u of db.prepare('SELECT id, token FROM uploads WHERE enquiry_id IS NULL AND job_id IS NULL AND created<?').all(new Date(Date.now() - 24 * 3600e3).toISOString())) { fs.rmSync(path.join(UP_DIR, u.token), { force: true }); db.prepare('DELETE FROM uploads WHERE id=?').run(u.id); } } catch (e) { console.error('[uploads]', e.message); }
}, 3600e3).unref();
const fileSize = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
function filesHtml(enquiryId) {
  const rows = db.prepare('SELECT * FROM uploads WHERE enquiry_id=? ORDER BY id').all(enquiryId);
  if (!rows.length) return '';
  return `<div class="card"><h2 style="margin-top:0">Files from the customer</h2><div style="display:flex;flex-wrap:wrap;gap:.8rem">${rows.map(u => `<div style="width:150px"><a href="/admin/file/${u.id}" style="display:block;width:150px;text-decoration:none;color:inherit;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:#fff">${UP_INLINE[u.ext] ? `<img src="/admin/file/${u.id}?view=1" alt="" loading="lazy" style="display:block;width:100%;height:110px;object-fit:cover">` : `<div style="height:110px;display:flex;align-items:center;justify-content:center;background:#F1F5F9;font-weight:700;color:#0F766E;font-size:1.1rem">${esc(u.ext.toUpperCase())}</div>`}<div style="padding:.5rem .6rem;font-size:.8rem;overflow-wrap:anywhere"><b>${esc(u.name)}</b><br><span style="color:#64748b">${fileSize(u.size)} · download</span></div></a>${CHECK.canCheck(u.ext) ? '<div style="margin-top:.4rem">' + CHECK.button('upload', u.id) + '</div>' : ''}</div>`).join('')}</div><p style="font-size:.8rem;color:#64748b;margin:.7rem 0 0">Only signed-in staff can open these. Files come from the public website, so open them with the usual care.</p></div>`;
}
const feeFor = cents => (FEE_PCT || FEE_FIX) ? Math.round(cents * FEE_PCT / 100 + FEE_FIX * 100) : 0;
async function apiPay(req, res) {
  if (!E.STRIPE_SECRET_KEY) return json(res, 503, { error: 'Online payment is not switched on yet. Please call us on 0414 332 990.' });
  if (limited('pay:' + ipOf(req), 10, 10 * 60e3)) return json(res, 429, { error: 'Too many attempts. Please call us on 0414 332 990.' });
  let b; try { b = JSON.parse((await readBody(req)).toString() || '{}'); } catch { return json(res, 400, { error: 'Bad request' }); }
  const d = { name: clean(b.name, 120), email: clean(b.email, 200), phone: clean(b.phone, 40), invoice: clean(b.invoice, 120) };
  const amount = Math.round(parseFloat(String(b.amount).replace(/[^0-9.]/g, '')) * 100);
  if (!d.name || !isEmail(d.email)) return json(res, 400, { error: 'Please enter your name and email address.' });
  if (!d.invoice) return json(res, 400, { error: 'Please enter your invoice number.' });
  if (!Number.isFinite(amount) || amount < MIN_PAY * 100 || amount > MAX_PAY * 100) return json(res, 400, { error: `Please enter an amount between $${MIN_PAY} and $${MAX_PAY}. For larger amounts, call us.` });
  const fee = feeFor(amount);
  STATS.record(req, 'Card payment started', '');
  const id = db.prepare('INSERT INTO payments(created,name,email,phone,invoice,amount_cents,fee_cents) VALUES(?,?,?,?,?,?,?)').run(now(), d.name, d.email, d.phone, d.invoice, amount, fee).lastInsertRowid;
  const p = new URLSearchParams({ mode: 'payment', customer_email: d.email, client_reference_id: String(id),
    success_url: baseUrl(req) + '/pay?done=1', cancel_url: baseUrl(req) + '/pay?cancelled=1',
    'metadata[payment_id]': String(id), 'metadata[invoice]': d.invoice, 'payment_intent_data[description]': 'Weis Printing invoice ' + d.invoice,
    'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'aud', 'line_items[0][price_data][unit_amount]': String(amount),
    'line_items[0][price_data][product_data][name]': 'Weis Printing invoice ' + d.invoice });
  if (fee) { p.set('line_items[1][quantity]', '1'); p.set('line_items[1][price_data][currency]', 'aud'); p.set('line_items[1][price_data][unit_amount]', String(fee)); p.set('line_items[1][price_data][product_data][name]', 'Card fee'); }
  try {
    const r = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { Authorization: 'Bearer ' + E.STRIPE_SECRET_KEY, 'Content-Type': 'application/x-www-form-urlencoded' }, body: p });
    const s = await r.json();
    if (!r.ok || !s.url) { console.error('[stripe]', r.status, s.error && s.error.message); return json(res, 502, { error: 'We could not start the payment. Please try again or call us.' }); }
    db.prepare('UPDATE payments SET stripe_session=? WHERE id=?').run(s.id, id);
    json(res, 200, { url: s.url });
  } catch (e) { console.error('[stripe]', e.message); json(res, 502, { error: 'We could not start the payment. Please try again or call us.' }); }
}
function stripeSigOk(raw, header, secret, tolerance = 300) {
  const parts = Object.fromEntries(String(header || '').split(',').map(p => p.split('=')));
  if (!parts.t || !parts.v1 || Math.abs(Date.now() / 1000 - +parts.t) > tolerance) return false;
  return safeEq(parts.v1, crypto.createHmac('sha256', secret).update(parts.t + '.' + raw).digest('hex'));
}
async function apiStripeHook(req, res) {
  if (!E.STRIPE_WEBHOOK_SECRET) return json(res, 503, { error: 'not configured' });
  const raw = (await readBody(req, 512 * 1024)).toString('utf8');
  if (!stripeSigOk(raw, req.headers['stripe-signature'], E.STRIPE_WEBHOOK_SECRET)) return json(res, 400, { error: 'bad signature' });
  const ev = JSON.parse(raw), s = ev.data && ev.data.object;
  if (s && ((ev.type === 'checkout.session.completed' && s.payment_status === 'paid') || ev.type === 'checkout.session.async_payment_succeeded')) {
    const row = db.prepare('SELECT * FROM payments WHERE stripe_session=?').get(s.id);
    if (row && row.status !== 'paid') {
      db.prepare("UPDATE payments SET status='paid', stripe_intent=?, paid_at=? WHERE id=?").run(String(s.payment_intent || ''), now(), row.id);
      if (JOBS) JOBS.onPaid(row.invoice, row.amount_cents);
      sendMail(`Payment received: ${money(row.amount_cents)} for invoice ${row.invoice}`, `From: ${row.name} (${row.email})\nInvoice: ${row.invoice}\nAmount: ${money(row.amount_cents)}${row.fee_cents ? ' + ' + money(row.fee_cents) + ' card fee' : ''}\n\n${baseUrl(req)}/admin/payments`, row.email);
    }
  } else if (ev.type === 'checkout.session.expired' && s) {
    db.prepare("UPDATE payments SET status='abandoned' WHERE stripe_session=? AND status='started'").run(s.id);
  }
  json(res, 200, { received: true });
}

// ---------- admin ----------
const STATUSES = ['new', 'replied', 'quoted', 'in progress', 'done', 'spam'];
const ADMIN_NAV = [['/admin', 'Dashboard'], ['/admin/inbox', 'Emails'], ['/admin/assistant', 'Assistant'], ['/admin/check', 'Check artwork'], ['/admin/phone', 'Phone'], ['/admin/jobs', 'Jobs'], ['/admin/projects', 'Projects'], ['/admin/customers', 'Customers'], ['/admin/enquiries', 'Enquiries'], ['/admin/payments', 'Payments in'], ['/admin/bills', 'Bills to pay'], ['/admin/reports', 'Reports'], ['/admin/analytics', 'Website stats'], ['/admin/settings', 'Settings']];
const ADMIN_CSS = `:root{--nv:#0B1220;--tl:#0F766E;--tl2:#2DD4BF;--bg:#F3F6F9;--line:#E3E9EF;--mt:#5B6777;--ink:#111827}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 'DM Sans',system-ui,Segoe UI,sans-serif;background:var(--bg);color:var(--ink)}a{color:var(--tl)}
h1,h2,h3,.brand,.stats b{font-family:'Manrope',system-ui,sans-serif}h1{font-size:1.5rem;margin:.2rem 0 1rem;letter-spacing:-.01em}h2{font-size:1.05rem;margin:1.6rem 0 .7rem}
.side{position:fixed;inset:0 auto 0 0;width:224px;background:var(--nv);color:#fff;display:flex;flex-direction:column;padding:1.1rem .8rem;z-index:50;overflow-y:auto}
.brand{display:flex;align-items:center;gap:.55rem;color:#fff;text-decoration:none;font-weight:800;font-size:1.15rem;padding:.2rem .5rem 1.1rem}.brand img{width:30px;height:30px}.brand b{color:#29B6E8}
.side nav{display:flex;flex-direction:column;gap:.15rem}.side nav a{color:#B6C2D2;text-decoration:none;font-weight:500;padding:.55rem .8rem;border-radius:8px;font-size:.93rem}
.side nav a:hover{background:rgba(255,255,255,.06);color:#fff}.side nav a.on{background:linear-gradient(90deg,#0F766E,#0E8FA3);color:#fff;font-weight:600}
.side .who{margin-top:auto;padding:1rem .6rem 0;font-size:.78rem;color:#8391A5;word-break:break-all}.side .who a{color:#99F6E4;display:block;margin-top:.3rem}
.topbar,.tabbar{display:none}
main{margin-left:224px;padding:1.6rem 2rem 3rem;max-width:1500px}
table{width:100%;border-collapse:collapse;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 1px 2px rgba(11,18,32,.06),0 0 0 1px var(--line)}
th,td{text-align:left;padding:.7rem .9rem;border-bottom:1px solid var(--line);vertical-align:top;font-size:.9rem}th{background:#F8FAFC;font-size:.72rem;text-transform:uppercase;letter-spacing:.06em;color:var(--mt)}tr:last-child td{border-bottom:0}
.tag{display:inline-block;padding:.12rem .65rem;border-radius:20px;font-size:.74rem;font-weight:700;background:#E9EEF2;color:#334155}.tag.new{background:#FEF3C7;color:#92400E}.tag.paid,.tag.done{background:#D1FAE5;color:#065F46}.tag.spam,.tag.abandoned{background:#FEE2E2;color:#991B1B}
.card{background:#fff;border-radius:12px;padding:1.2rem 1.4rem;box-shadow:0 1px 2px rgba(11,18,32,.06),0 0 0 1px var(--line);margin-bottom:1rem}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:.9rem;margin-bottom:1.4rem}.stats .card{margin:0;font-size:.86rem;color:var(--mt);border-top:3px solid var(--tl2)}.stats b{display:block;font-size:1.7rem;color:var(--ink);line-height:1.2;margin-bottom:.15rem}
pre{white-space:pre-wrap;font:inherit;margin:0}small{color:var(--mt)}
button,select,textarea,input{font:inherit}button{background:var(--tl);color:#fff;border:0;border-radius:8px;padding:.55rem 1.1rem;font-weight:600;cursor:pointer}button:hover{filter:brightness(1.08)}
textarea{width:100%;min-height:110px;padding:.6rem;border:1px solid #cbd5e1;border-radius:8px}select{padding:.5rem;border:1px solid #cbd5e1;border-radius:8px;background:#fff}
input:focus,select:focus,textarea:focus{outline:2px solid var(--tl2);outline-offset:1px}
.tabs{display:flex;flex-wrap:wrap;gap:.4rem;margin-bottom:1rem}.tabs a{padding:.35rem .9rem;border-radius:20px;background:#fff;text-decoration:none;font-size:.85rem;font-weight:500;box-shadow:0 0 0 1px var(--line)}.tabs a.on{background:var(--tl);color:#fff;box-shadow:none}
.plain{max-width:460px;margin:12vh auto;padding:0 1rem}
@media(max-width:900px){
 .side{transform:translateX(-100%);transition:transform .2s;width:min(280px,82vw);padding-top:calc(1.1rem + env(safe-area-inset-top,0px))}.side.open{transform:none;box-shadow:0 0 0 100vmax rgba(11,18,32,.5)}
 .topbar{display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;z-index:40;background:var(--nv);padding:calc(.6rem + env(safe-area-inset-top,0px)) 1rem .6rem;border-bottom:3px solid var(--tl2)}.topbar .brand{padding:0;font-size:1.05rem}.topbar span{color:#B6C2D2;font-size:.85rem;font-weight:600}
 main{margin-left:0;padding:1rem max(1rem,env(safe-area-inset-left,0px)) 6rem}
 .tabbar{display:grid;grid-template-columns:repeat(5,1fr);position:fixed;inset:auto 0 0 0;z-index:45;background:#fff;border-top:1px solid var(--line);padding-bottom:env(safe-area-inset-bottom,0px)}
 .tabbar a,.tabbar button{display:block;text-align:center;padding:.75rem .2rem;font-size:.74rem;font-weight:600;color:var(--mt);text-decoration:none;background:none;border:0;border-radius:0}.tabbar a.on{color:var(--tl);box-shadow:inset 0 3px 0 var(--tl)}
 table{display:block;overflow-x:auto;white-space:nowrap}table td{white-space:normal;min-width:110px}
 h1{font-size:1.3rem}
}`;
// Menu entries for things that are not connected yet stay out of the live menu: the AI pages until the key is set, Emails until an inbox is connected.
const navOn = ([h]) => DRAFT || (h === '/admin/check' || h === '/admin/phone' ? !!E.ANTHROPIC_API_KEY : h === '/admin/inbox' ? GMAIL.boxes().length > 0 : true);
function adminShell(title, body, s) {
  const head = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><link rel="icon" href="/img/favicon-32.png" type="image/png"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@600;700;800&family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600;9..40,700&display=swap"><title>${esc(title)} | Weis Printing admin</title><style>${ADMIN_CSS}</style></head><body>`;
  const brand = '<a class="brand" href="/admin"><img src="/img/favicon-192.png" alt=""><span><b>Weis</b> Printing</span></a>';
  if (!s) return `${head}<div class="plain">${brand.replace('class="brand"', 'class="brand" style="color:#0B1220"')}${body}</div></body></html>`;
  return `${head}<div class="topbar">${brand}<span>${esc(title)}</span></div>
<aside class="side" id="side">${brand}<nav>${ADMIN_NAV.filter(navOn).map(([h, l]) => `<a href="${h}">${l}</a>`).join('')}<a href="/" target="_blank">View the website</a></nav><div class="who">${esc(s.email)}<a href="/admin/logout">Sign out</a></div></aside>
<main>${body}</main>
<nav class="tabbar"><a href="/admin">Home</a><a href="/admin/jobs">Jobs</a><a href="/admin/customers">Customers</a><a href="/admin/assistant">Ask</a><button type="button" onclick="document.getElementById('side').classList.toggle('open')">More</button></nav>
<script>(function(){var p=location.pathname,m={'/admin/job':'/admin/jobs','/admin/project':'/admin/projects','/admin/customer':'/admin/customers','/admin/enquiry':'/admin/enquiries'};for(var k in m)if(p.indexOf(k+'/')===0)p=m[k];[].forEach.call(document.querySelectorAll('.side nav a,.tabbar a'),function(a){if(a.getAttribute('href')===p)a.className='on'});document.addEventListener('click',function(e){var s=document.getElementById('side');if(s.classList.contains('open')&&!s.contains(e.target)&&!e.target.closest('.tabbar'))s.classList.remove('open')})})()</script></body></html>`;
}
function startSession(req, res, email) {
  const body = Buffer.from(JSON.stringify({ email, exp: Date.now() + 12 * 3600e3 })).toString('base64url');
  setCookie(res, req, 'wp_s', body + '.' + hmac(body), 12 * 3600);
}
async function admin(req, res, url) {
  const p = url.pathname, devOk = E.DEV_LOGIN === '1' && isLocal(req) && !req.headers['x-forwarded-for'] && /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || '');
  if (!SECRET || !ADMINS.length) return send(res, 503, adminShell('Not set up', '<div class="card"><h1>Admin is not set up yet</h1><p>Set ADMIN_EMAILS to switch it on.</p></div>'));
  if (p === '/admin/login') {
    if (devOk && url.searchParams.get('dev') === '1') { startSession(req, res, ADMINS[0]); res.writeHead(302, { Location: '/admin' }); return res.end(); }
    if (!E.GOOGLE_CLIENT_ID) return send(res, 200, adminShell('Sign in', `<div class="card"><h1>Sign in</h1><p>Google sign-in is not connected yet.</p>${devOk ? '<p><a href="/admin/login?dev=1">Local test sign-in</a></p>' : ''}</div>`));
    const state = crypto.randomBytes(16).toString('hex'); setCookie(res, req, 'wp_o', state, 600);
    const q = new URLSearchParams({ client_id: E.GOOGLE_CLIENT_ID, redirect_uri: baseUrl(req) + '/admin/callback', response_type: 'code', scope: 'openid email', state, prompt: 'select_account' });
    res.writeHead(302, { Location: 'https://accounts.google.com/o/oauth2/v2/auth?' + q }); return res.end();
  }
  if (p === '/admin/callback') {
    const state = url.searchParams.get('state'), code = url.searchParams.get('code');
    if (!code || !state || !safeEq(state, cookies(req).wp_o || '')) return send(res, 400, adminShell('Sign in', '<div class="card"><p>Sign-in could not be completed. <a href="/admin/login">Try again</a>.</p></div>'));
    try {
      const t = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ code, client_id: E.GOOGLE_CLIENT_ID, client_secret: E.GOOGLE_CLIENT_SECRET, redirect_uri: baseUrl(req) + '/admin/callback', grant_type: 'authorization_code' }) })).json();
      const u = await (await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: 'Bearer ' + t.access_token } })).json();
      const email = String(u.email || '').toLowerCase();
      if (u.email_verified && !ADMINS.includes(email) && ACCOUNT.on()) { ACCOUNT.startCustomer(req, res, email); res.writeHead(302, { Location: '/account' }); return res.end(); }   // a customer who chose Google
      if (!u.email_verified || !ADMINS.includes(email)) return send(res, 403, adminShell('No access', `<div class="card"><h1>No access</h1><p>${esc(email || 'That account')} is not on the admin list.</p></div>`));
      startSession(req, res, email); res.writeHead(302, { Location: '/admin' }); return res.end();
    } catch (e) { console.error('[login]', e.message); return send(res, 502, adminShell('Sign in', '<div class="card"><p>Sign-in failed. <a href="/admin/login">Try again</a>.</p></div>')); }
  }
  if (p === '/admin/logout') { setCookie(res, req, 'wp_s', '', 0); res.writeHead(302, { Location: '/signin' }); return res.end(); }
  const s = sessionOf(req);
  if (!s) { res.writeHead(302, { Location: '/signin' }); return res.end(); }

  if (p === '/admin') {
    if (JOBS && ITEMS) return send(res, 200, adminShell('Dashboard', ITEMS.dashboard(req, s), s));
    const c = q => db.prepare(q).get().n;
    const week = new Date(Date.now() - 7 * 864e5).toISOString();
    const paid = db.prepare("SELECT COALESCE(SUM(amount_cents),0) n FROM payments WHERE status='paid' AND paid_at>?").get(week).n;
    const rows = db.prepare('SELECT * FROM enquiries ORDER BY id DESC LIMIT 8').all();
    return send(res, 200, adminShell('Dashboard', `<h1>Dashboard</h1><div class="stats">
<div class="card"><b>${c("SELECT COUNT(*) n FROM enquiries WHERE status='new'")}</b>new enquiries</div>
<div class="card"><b>${db.prepare('SELECT COUNT(*) n FROM enquiries WHERE created>?').get(week).n}</b>enquiries in the last 7 days</div>
<div class="card"><b>${money(paid)}</b>paid online in the last 7 days</div>
<div class="card"><b>${c('SELECT COUNT(*) n FROM enquiries')}</b>enquiries in total</div></div>
${JOBS ? JOBS.dashCards() : ''}<h2>Latest enquiries</h2>${enqTable(rows)}<p><a href="/admin/enquiries">All enquiries</a> · <a href="/admin/payments">All payments</a></p>`, s));
  }
  if (p === '/admin/enquiries') {
    const f = url.searchParams.get('status') || '';
    const rows = STATUSES.includes(f) ? db.prepare('SELECT * FROM enquiries WHERE status=? ORDER BY id DESC LIMIT 500').all(f) : db.prepare("SELECT * FROM enquiries WHERE status!='spam' ORDER BY id DESC LIMIT 500").all();
    const tabs = '<div class="tabs"><a class="' + (f ? '' : 'on') + '" href="/admin/enquiries">All</a>' + STATUSES.map(x => `<a class="${f === x ? 'on' : ''}" href="/admin/enquiries?status=${encodeURIComponent(x)}">${x}</a>`).join('') + '</div>';
    return send(res, 200, adminShell('Enquiries', `<h1>Enquiries</h1>${tabs}${enqTable(rows)}`, s));
  }
  const fm = p.match(/^\/admin\/file\/(\d+)$/);
  if (fm) {
    const u = db.prepare('SELECT * FROM uploads WHERE id=?').get(+fm[1]), file = u && path.join(UP_DIR, u.token);
    if (!u || !fs.existsSync(file)) return send(res, 404, adminShell('Not found', '<div class="card">That file is no longer here.</div>', s));
    const inline = url.searchParams.get('view') === '1' && UP_INLINE[u.ext];
    res.writeHead(200, { 'Content-Type': inline || 'application/octet-stream', 'Content-Length': u.size, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600', 'Content-Security-Policy': "default-src 'none'; sandbox",
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(u.name)}` });
    return fs.createReadStream(file).pipe(res);
  }
  const m = p.match(/^\/admin\/enquiry\/(\d+)$/);
  if (m) {
    const id = +m[1];
    if (req.method === 'POST') {
      const f = new URLSearchParams((await readBody(req)).toString());
      if (!safeEq(f.get('csrf') || '', csrfOf(s))) return send(res, 403, adminShell('Error', '<div class="card">This form expired. Go back and try again.</div>', s));
      const st = STATUSES.includes(f.get('status')) ? f.get('status') : 'new';
      db.prepare('UPDATE enquiries SET status=?, notes=? WHERE id=?').run(st, clean(f.get('notes'), 5000), id);
      res.writeHead(303, { Location: '/admin/enquiry/' + id }); return res.end();
    }
    const e = db.prepare('SELECT * FROM enquiries WHERE id=?').get(id);
    if (!e) return send(res, 404, adminShell('Not found', '<div class="card">No such enquiry.</div>', s));
    const toJob = JOBS ? ` · <a href="/admin/job/new?enquiry=${e.id}">Turn into a job</a>` : '';
    const reply = isEmail(e.email) ? `<a href="mailto:${esc(encodeURIComponent(e.email))}?subject=${encodeURIComponent('Your Weis Printing enquiry')}">Reply by email</a>` : '';
    return send(res, 200, adminShell('Enquiry', `<p><a href="/admin/enquiries">&larr; All enquiries</a></p><div class="card"><h1>${esc(e.name)} <span class="tag ${esc(e.status)}">${esc(e.status)}</span></h1>
<p>${melb(e.created)} · ${esc(e.product || 'No product chosen')} · from the ${esc(e.source)} form</p>
<p>${esc(e.email)} ${e.phone ? '· <a href="tel:' + esc(e.phone) + '">' + esc(e.phone) + '</a>' : ''} ${reply ? '· ' + reply : ''}${toJob}</p><pre>${esc(e.message).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`)}</pre></div>
${filesHtml(e.id)}${CHECK.script(s)}<form class="card" method="post"><input type="hidden" name="csrf" value="${csrfOf(s)}"><p><label>Status <select name="status">${STATUSES.map(x => `<option${x === e.status ? ' selected' : ''}>${x}</option>`).join('')}</select></label></p>
<p><label>Notes (only admins see these)<textarea name="notes">${esc(e.notes)}</textarea></label></p><button>Save</button></form>`, s));
  }
  if (p === '/admin/payments') {
    const rows = db.prepare('SELECT * FROM payments ORDER BY id DESC LIMIT 500').all();
    return send(res, 200, adminShell('Payments', `<h1>Payments</h1><p>Payments made through the website. Stripe remains the official record.</p><table><tr><th>When</th><th>Name</th><th>Invoice</th><th>Amount</th><th>Status</th></tr>${rows.map(r => `<tr><td>${melb(r.paid_at || r.created)}</td><td>${esc(r.name)}<br><small>${esc(r.email)}</small></td><td>${esc(r.invoice)}</td><td>${money(r.amount_cents)}${r.fee_cents ? '<br><small>+ ' + money(r.fee_cents) + ' fee</small>' : ''}</td><td><span class="tag ${esc(r.status)}">${esc(r.status)}</span></td></tr>`).join('') || '<tr><td colspan="5">No payments yet.</td></tr>'}</table>`, s));
  }
  if (await ORDER.adminRoute(req, res, url, s)) return;
  if (await GMAIL.route(req, res, url, s)) return;
  if (await INBOX.route(req, res, url, s)) return;
  if (await CHECK.adminRoute(req, res, url, s)) return;
  if (await PHONE.adminRoute(req, res, url, s)) return;
  if (await STATS.adminRoute(req, res, url, s)) return;
  if (await ASSIST.adminRoute(req, res, url, s)) return;
  if (JOBS && await JOBS.route(req, res, url, s)) return;
  send(res, 404, adminShell('Not found', '<div class="card">Page not found.</div>', s));
}
function enqTable(rows) {
  return `<table><tr><th>When</th><th>Name</th><th>About</th><th>Message</th><th>Status</th></tr>${rows.map(e => `<tr><td>${melb(e.created)}</td><td><a href="/admin/enquiry/${e.id}">${esc(e.name)}</a><br><small>${esc(e.email || e.phone)}</small></td><td>${esc(e.product)}</td><td>${esc(String(e.message || '').slice(0, 110))}</td><td><span class="tag ${esc(e.status)}">${esc(e.status)}</span></td></tr>`).join('') || '<tr><td colspan="5">Nothing here yet.</td></tr>'}</table>`;
}

// ---------- Google reviews (official Places API), refreshed once a day ----------
let revCache = { at: 0, id: '', data: { reviews: [] } };
const DEV_REVIEWS = { url: '', reviews: [
  { name: 'Sample Customer', stars: 5, when: '2 weeks ago', text: 'Sample review for the local preview only. The invitations arrived early and looked exactly like the proof.' },
  { name: 'Example School', stars: 5, when: 'a month ago', text: 'Sample review for the local preview only. Our yearbooks were printed on time and the staff were easy to deal with.' },
  { name: 'Test Family', stars: 5, when: '3 months ago', text: 'Sample review for the local preview only. Bentchers and table numbers for our simcha, all done in one visit.' }] };
async function getReviews() {
  if (!E.GOOGLE_PLACES_KEY) return E.DEV_LOGIN === '1' ? DEV_REVIEWS : { reviews: [] };
  if (Date.now() - revCache.at < 24 * 3600e3) return revCache.data;
  revCache.at = Date.now() - 23 * 3600e3;            // if this attempt fails, try again in an hour
  try {
    const H = { 'X-Goog-Api-Key': E.GOOGLE_PLACES_KEY, 'Content-Type': 'application/json' };
    let id = E.GOOGLE_PLACE_ID || revCache.id;
    if (!id) {
      const s = await (await fetch('https://places.googleapis.com/v1/places:searchText', { method: 'POST', headers: { ...H, 'X-Goog-FieldMask': 'places.id' }, body: JSON.stringify({ textQuery: 'Weis Printing, 296 Orrong Rd, Caulfield North VIC' }) })).json();
      id = s.places && s.places[0] && s.places[0].id;
      if (!id) throw new Error('place not found');
      revCache.id = id;
    }
    const d = await (await fetch('https://places.googleapis.com/v1/places/' + encodeURIComponent(id), { headers: { ...H, 'X-Goog-FieldMask': 'googleMapsUri,reviews' } })).json();
    if (d.error) throw new Error(d.error.message);
    const reviews = (d.reviews || []).filter(r => r.text && r.text.text).map(r => ({ name: clean(r.authorAttribution && r.authorAttribution.displayName, 80), stars: +r.rating || 5, when: clean(r.relativePublishTimeDescription, 40), text: clean(r.text.text, 1200) }));
    revCache = { at: Date.now(), id, data: { reviews, url: clean(d.googleMapsUri, 300) } };
  } catch (e) { console.error('[reviews]', e.message); }
  return revCache.data;
}

// ---------- jobs board, customers, settings, Claude connector (staff only) ----------
const JOBS = require('./admin-jobs.js')({ db, esc, clean, send, json, adminShell, readBody, safeEq, csrfOf, melb, money, now, isEmail, baseUrl, sendMail, limited, ipOf, E, assist: () => ASSIST, check: () => CHECK, order: () => ORDER, phone: () => PHONE, items: () => ITEMS, sendTo, inbox: () => INBOX });
const ASSIST = require('./assistant.js')({ db, esc, clean, json, readBody, limited, ipOf, E, DETAIL, safeEq, csrfOf, adminShell, send, baseUrl, melb, now, jobs: () => JOBS });
const ORDER = require('./orderlink.js')({ db, esc, clean, send, json, readBody, safeEq, csrfOf, limited, ipOf, baseUrl, sendMail, melb, now, UP_DIR, items: () => ITEMS });
const ITEMS = require('./items.js')({ db, esc, clean, melb, now, sendMail, sendTo, baseUrl, isEmail, csrfOf, money, order: () => ORDER, dashCards: () => JOBS.dashCards(), inbox: () => INBOX });
const GMAIL = require('./gmail.js')({ db, E, SECRET, cookies, setCookie, baseUrl, safeEq, csrfOf, adminShell, send, esc, clean, readBody, inbox: () => INBOX });
const INBOX = require('./inbox.js')({ db, esc, clean, melb, now, csrfOf, safeEq, readBody, adminShell, send, json, gmail: GMAIL, items: () => ITEMS, staffEmails: ADMINS });
const CHECK = require('./artcheck.js')({ db, esc, clean, json, readBody, limited, safeEq, csrfOf, adminShell, send, melb, now, UP_DIR, assist: () => ASSIST, gmail: GMAIL, ipOf, E, stats: () => STATS });
const PHONE = require('./phone.js')({ db, esc, clean, json, send, readBody, limited, safeEq, csrfOf, adminShell, baseUrl, sendMail, melb, now, E, DETAIL, assist: () => ASSIST, jobs: () => JOBS });
const ACCOUNT = require('./account.js')({ db, esc, clean, send, readBody, limited, ipOf, baseUrl, melb, now, isEmail, isLocal, E, SECRET, ADMINS, cookies, setCookie, safeEq, sessionOf, sendTo, order: () => ORDER, stats: () => STATS });
const STATS = require('./analytics.js')({ db, esc, clean, json, send, readBody, limited, ipOf, adminShell, sessionOf, pageMeta, DETAIL });

// ---------- router ----------
const OLD = { '/contact-us': '/contact', '/payment': '/pay', '/print-setup-guide': '/fileprep', '/faq': '/process', '/areas-we-service': '/contact', '/estimate': '/contact' };
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    let p = decodeURIComponent(url.pathname);
    if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
    if (p === '/health') return json(res, 200, { ok: true });
    if (p === '/api/reviews') return json(res, 200, await getReviews());
    if (req.method === 'POST' && p === '/api/t') return await STATS.api(req, res);
    if (req.method === 'POST' && p === '/api/enquiry') return await apiEnquiry(req, res);
    if (req.method === 'POST' && p === '/api/pay') return await apiPay(req, res);
    if (req.method === 'POST' && p === '/api/upload') return await apiUpload(req, res);
    if (req.method === 'POST' && p === '/api/artcheck') return await CHECK.apiPublic(req, res);
    if (req.method === 'POST' && p === '/api/assistant') return await ASSIST.apiPublic(req, res);
    if (req.method === 'POST' && p === '/api/stripe/webhook') return await apiStripeHook(req, res);
    if (p.startsWith('/mcp/')) return await JOBS.mcp(req, res, p);
    if (p === '/admin' || p.startsWith('/admin/')) return await admin(req, res, url);
    if (p.startsWith('/order/')) return await ORDER.publicRoute(req, res, url);
    if (p === '/signin' || p.startsWith('/signin/') || p === '/account' || p.startsWith('/account/')) return await ACCOUNT.route(req, res, url);
    if (p.startsWith('/phone/')) return await PHONE.publicRoute(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    if (OLD[p]) { res.writeHead(301, { Location: OLD[p] }); return res.end(); }
    if (p === '/robots.txt') return send(res, 200, E.SITE_INDEX === '1' ? `User-agent: *\nDisallow: /admin\nSitemap: ${baseUrl(req)}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n', { 'Content-Type': 'text/plain' });
    if (p === '/sitemap.xml') return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.keys(CORE).concat(Object.keys(DETAIL)).map(s => `<url><loc>${esc(baseUrl(req) + '/' + s)}</loc></url>`).join('')}</urlset>`, { 'Content-Type': 'application/xml' });
    const slug = p.slice(1);
    if (p === '/index.html') { res.writeHead(301, { Location: '/' }); return res.end(); }
    if (pageMeta(slug)) return send(res, 200, sitePage(slug), { 'Cache-Control': 'no-cache' });
    // static files: only pages.js and anything under /img
    if (p === '/pages.js' || p === '/favicon.ico' || /^\/img\/[\w\-./ ]+$/.test(p)) {
      const file = path.join(ROOT, p);
      if (file.startsWith(ROOT + path.sep) && !p.includes('..') && fs.existsSync(file) && fs.statSync(file).isFile()) {
        const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', size = fs.statSync(file).size, range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
        const h = { 'Content-Type': type, 'Cache-Control': p === '/pages.js' ? 'no-cache' : 'public, max-age=86400', 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' };
        if (range) { const a = +range[1], b = range[2] ? Math.min(+range[2], size - 1) : size - 1; if (a > b) { res.writeHead(416); return res.end(); }
          res.writeHead(206, Object.assign(h, { 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': b - a + 1 })); return fs.createReadStream(file, { start: a, end: b }).pipe(res); }
        res.writeHead(200, Object.assign(h, { 'Content-Length': size })); return fs.createReadStream(file).pipe(res);
      }
    }
    send(res, 404, sitePage('').replace('<body', '<body data-404="1"'));
  } catch (e) { console.error(e); if (!res.headersSent) send(res, 500, 'Something went wrong.'); else res.end(); }
});
if (require.main === module) server.listen(PORT, () => console.log(`Weis Printing running on http://localhost:${PORT}`));
module.exports = { server, stripeSigOk, feeFor };
