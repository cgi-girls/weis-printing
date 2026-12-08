// Weis Printing admin: jobs board, customers, artwork versions, settings, morning summary, Claude connector.
// Staff-only. Nothing here emails a customer by itself: "ready" and "reminder" messages are drafts
// that the staff member sends from their own email.
'use strict';

const STAGES = ['enquiry', 'quote sent', 'approved', 'artwork', 'proof sent', 'printing', 'ready', 'collected', 'paid'];
const STAGE_HELP = {
  'enquiry': 'Customer has asked. No quote yet.',
  'quote sent': 'Quote sent. Waiting for a yes.',
  'approved': 'Customer said yes to the quote.',
  'artwork': 'Artwork is being made or fixed.',
  'proof sent': 'Proof sent. Waiting for sign-off.',
  'printing': 'Signed off and on the press.',
  'ready': 'Printed. Waiting for pick-up or delivery.',
  'collected': 'Picked up or delivered. Not paid yet.',
  'paid': 'Paid. Finished.',
};

module.exports = function (c) {
  const { db, esc, clean, send, json, adminShell, readBody, safeEq, csrfOf, melb, money, now, isEmail, baseUrl, sendMail, limited, ipOf, E } = c;
  const AV = c.shell.avatar, SL = c.shell.slug;

  db.exec(`
CREATE TABLE IF NOT EXISTS customers(
  id INTEGER PRIMARY KEY AUTOINCREMENT, created TEXT NOT NULL, name TEXT NOT NULL, org TEXT DEFAULT '',
  email TEXT DEFAULT '', phone TEXT DEFAULT '', notes TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS jobs(
  id INTEGER PRIMARY KEY AUTOINCREMENT, created TEXT NOT NULL, updated TEXT NOT NULL, customer_id INTEGER NOT NULL,
  title TEXT NOT NULL, details TEXT DEFAULT '', stage TEXT NOT NULL DEFAULT 'enquiry', due TEXT DEFAULT '',
  handover TEXT DEFAULT 'pickup', quote_cents INTEGER, invoice_no TEXT DEFAULT '', invoice_cents INTEGER,
  enquiry_id INTEGER, ready_at TEXT, paid_at TEXT);
CREATE TABLE IF NOT EXISTS job_events(
  id INTEGER PRIMARY KEY AUTOINCREMENT, job_id INTEGER NOT NULL, at TEXT NOT NULL, who TEXT, text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS artwork(
  id INTEGER PRIMARY KEY AUTOINCREMENT, job_id INTEGER NOT NULL, at TEXT NOT NULL, who TEXT, note TEXT DEFAULT '',
  link TEXT DEFAULT '', preview TEXT DEFAULT '', approved INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS projects(
  id INTEGER PRIMARY KEY AUTOINCREMENT, created TEXT NOT NULL, customer_id INTEGER NOT NULL, name TEXT NOT NULL,
  event_date TEXT DEFAULT '', notes TEXT DEFAULT '');
CREATE INDEX IF NOT EXISTS jobs_stage ON jobs(stage);
CREATE INDEX IF NOT EXISTS jobs_customer ON jobs(customer_id);
CREATE INDEX IF NOT EXISTS artwork_job ON artwork(job_id);
`);
  const addCol = (name, type) => { if (!db.prepare('PRAGMA table_info(jobs)').all().some(x => x.name === name)) db.exec(`ALTER TABLE jobs ADD COLUMN ${name} ${type}`); };
  addCol('assigned', "TEXT DEFAULT ''"); addCol('project_id', 'INTEGER'); addCol('invoiced_at', 'TEXT'); addCol('ready_mailed_at', 'TEXT');
  db.exec("UPDATE jobs SET invoiced_at=updated WHERE invoice_no!='' AND invoiced_at IS NULL");

  const getSet = (k, d = '') => { const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k); return r ? r.v : d; };
  const putSet = (k, v) => db.prepare('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, String(v));
  const staff = () => getSet('staff', 'Devorah, Berri').split(',').map(x => x.trim()).filter(Boolean);

  const cents = v => { const n = Math.round(parseFloat(String(v == null ? '' : v).replace(/[^0-9.]/g, '')) * 100); return Number.isFinite(n) && n >= 0 ? n : null; };
  const dollars = n => n == null ? '' : (n / 100).toFixed(2);
  const dayIn = ms => new Date(Date.now() + ms).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' });
  const today = () => dayIn(0);
  const niceDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }) : '';
  const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  const digits = s => String(s || '').replace(/\D/g, '');
  const samePhone = (a, b) => { a = digits(a).replace(/^61/, '0'); b = digits(b).replace(/^61/, '0'); return a.length >= 8 && a === b; };
  const needsInvoice = j => (j.stage === 'ready' || j.stage === 'collected') && !j.invoice_no;
  const unpaid = j => j.stage !== 'paid' && !!j.invoice_no;
  const late = j => j.due && j.due < today() && !['ready', 'collected', 'paid'].includes(j.stage);
  const daysSince = iso => iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 864e5) : null;
  const log = (jobId, who, text) => db.prepare('INSERT INTO job_events(job_id,at,who,text) VALUES(?,?,?,?)').run(jobId, now(), who || '', text);
  const tagClass = st => st === 'paid' ? 'paid' : st === 'ready' ? 'new' : '';
  const page = (res, title, body, s, code = 200) => send(res, code, adminShell(title, STYLE + body, s));
  const redirect = (res, to) => { res.writeHead(303, { Location: to }); res.end(); };
  const payLink = (base, j) => `${base}/pay?invoice=${encodeURIComponent(j.invoice_no)}${j.invoice_cents != null ? '&amount=' + dollars(j.invoice_cents) : ''}`;

  const STYLE = `<style>main{max-width:1500px}h1 .btn,.btn{display:inline-block;background:#0F766E;color:#fff;text-decoration:none;border-radius:6px;padding:.45rem 1rem;font-size:.9rem;font-weight:600;margin-left:.6rem;vertical-align:middle}
.btn.ghost{background:#fff;color:#0F766E;border:1px solid #0F766E}
.board{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:.8rem;padding-bottom:1rem;align-items:start}
.col{background:#E9EEF2;border-radius:10px;padding:.6rem;min-height:120px}.col h3{margin:.1rem .3rem .6rem;font-size:.78rem;text-transform:uppercase;letter-spacing:.06em;display:flex;justify-content:space-between}
.col h3 span{background:#fff;border-radius:20px;padding:0 .55rem;font-weight:700}.col p{margin:.3rem;font-size:.78rem;color:#64748b}
@media(max-width:900px){.col.empty{min-height:0;padding-bottom:.3rem}.col.empty p{display:none}.col.empty h3{margin-bottom:.2rem;color:#94A3B8}}
.jc{display:block;background:#fff;border-radius:8px;padding:.65rem .75rem;margin-bottom:.5rem;text-decoration:none;color:#111827;box-shadow:0 1px 2px rgba(0,0,0,.08);border-left:4px solid #2DD4BF}
.jc b{display:block;font-size:.92rem}.jc span{display:block;font-size:.82rem;color:#475569}.jc small{display:block;font-size:.78rem;color:#64748b;margin-top:.25rem}
.jc.late{border-left-color:#DC2626}.jc.late small{color:#B91C1C;font-weight:700}.jc em{display:inline-block;margin-top:.35rem;font-style:normal;font-size:.72rem;font-weight:700;background:#FECACA;color:#7F1D1D;border-radius:20px;padding:.05rem .55rem}
.jc i{float:right;font-style:normal;font-size:.7rem;background:#E0F2FE;color:#075985;border-radius:20px;padding:.05rem .5rem;margin-left:.3rem}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:.8rem 1.2rem}.grid2 .wide{grid-column:1/-1}@media(max-width:700px){.grid2{grid-template-columns:1fr}}
label{display:block;font-size:.82rem;font-weight:600;color:#334155}label input,label select,label textarea{display:block;width:100%;box-sizing:border-box;margin-top:.25rem;padding:.5rem .6rem;border:1px solid #cbd5e1;border-radius:6px;font-weight:400}
label.tick{display:flex;gap:.5rem;align-items:center}label.tick input{width:auto;margin:0}
.steps{display:flex;flex-wrap:wrap;gap:.35rem;margin:.6rem 0 1rem}.steps span{font-size:.75rem;padding:.2rem .7rem;border-radius:20px;background:#E9EEF2;color:#64748b}.steps span.done{background:#CCFBF1;color:#115E59}.steps span.on{background:#0F766E;color:#fff;font-weight:700}
.warn{border-left:5px solid #DC2626;background:#FEF2F2}.good{border-left:5px solid #0F766E;background:#F0FDFA}.row{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center}.row form{margin:0}
.hist{list-style:none;margin:0;padding:0}.hist li{padding:.5rem 0;border-bottom:1px solid #E9EEF2;font-size:.9rem}.hist small{color:#64748b;display:block}
button.ghost{background:#fff;color:#0F766E;border:1px solid #0F766E}h2{font-size:1.05rem}
.art{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:.8rem;margin-top:.8rem}.av{border:1px solid #E2E8F0;border-radius:8px;padding:.7rem;background:#fff;font-size:.86rem}
.av.latest{border-color:#0F766E;box-shadow:0 0 0 2px #CCFBF1}.av img{display:block;width:100%;height:140px;object-fit:contain;background:#F1F5F9;border-radius:6px;margin-bottom:.5rem}.av .none{height:140px;display:flex;align-items:center;justify-content:center;background:#F1F5F9;border-radius:6px;color:#94A3B8;margin-bottom:.5rem;font-size:.8rem}
.av small{color:#64748b;display:block;margin:.2rem 0}.av form{margin-top:.4rem}.av button{padding:.3rem .7rem;font-size:.78rem}
.conn{display:grid;grid-template-columns:auto 1fr;gap:.5rem 1rem;align-items:start;font-size:.9rem}.dot{display:inline-block;padding:.05rem .6rem;border-radius:20px;font-size:.72rem;font-weight:700;background:#E9EEF2;white-space:nowrap}.dot.on{background:#A7F3D0}.dot.off{background:#FDE68A}
.col{background:#fff;border-radius:18px;box-shadow:var(--sh);padding:.7rem;border-top:4px solid var(--sd);scroll-margin-top:1rem}.col h3{color:var(--sc);align-items:center}.col h3 span{background:var(--sb);color:var(--sc)}
.col.empty{background:transparent;box-shadow:none;border-top-color:#E2E8F0}.col.empty h3{color:#94A3B8}.col.empty h3 span{background:#EEF2F6;color:#94A3B8}.col:target{box-shadow:0 0 0 3px var(--sd)}
.jc{border-radius:14px;border:1px solid #EEF2F6;border-left:1px solid #EEF2F6;box-shadow:none;background:#FBFCFD;transition:transform .12s,box-shadow .12s}.jc:hover{background:#fff;box-shadow:var(--sh);transform:translateY(-1px)}
.jc.late{border-color:#FCA5A5;background:#FFF7F7}.jc .cu{display:flex;align-items:center;gap:.45rem;margin-top:.4rem}.jc .cu .ava{display:inline-flex;width:1.5rem;height:1.5rem;font-size:.58rem;color:inherit}.jc .cu span{font-size:.8rem}
.steps span{padding:.25rem .8rem}.av{border-radius:14px}.hist li{border-bottom-color:#EEF2F6}</style>`;

  // The message a customer gets when their job is ready (the one-click email, and the ready-to-send draft).
  function readyText(j, base) {
    const first = String(j.cname).trim().split(/\s+/)[0], amt = j.invoice_cents != null ? ' for ' + money(j.invoice_cents) : '';
    return `Hi ${first},\n\nYour order (${j.title}) is ready${j.handover === 'delivery' ? ' and we will be in touch about delivery' : ' to collect from Weis Printing, 296 Orrong Road, Caulfield North. We are open Monday to Thursday 9am to 5pm and Friday 9am to 3pm'}.${j.invoice_no ? `\n\nInvoice ${j.invoice_no}${amt} can be paid online here:\n${payLink(base, j)}` : ''}\n\nIf you have any questions, call us on 0414 332 990.\n\nThank you,\nWeis Printing`;
  }
  function findOrMakeCustomer(f) {
    const name = clean(f.get('cname'), 120), email = clean(f.get('cemail'), 200).toLowerCase(), phone = clean(f.get('cphone'), 40), org = clean(f.get('corg'), 120);
    let row = +f.get('customer_id') ? db.prepare('SELECT * FROM customers WHERE id=?').get(+f.get('customer_id')) : null;
    if (!row && isEmail(email)) row = db.prepare('SELECT * FROM customers WHERE lower(email)=?').get(email);
    if (!row && digits(phone).length >= 8) row = db.prepare('SELECT * FROM customers').all().find(x => samePhone(x.phone, phone)) || null;
    if (row) return row.id;
    if (!name) return null;
    return db.prepare('INSERT INTO customers(created,name,org,email,phone) VALUES(?,?,?,?,?)').run(now(), name, org, email, phone).lastInsertRowid;
  }

  function jobCard(j, sum) {
    return `<a class="jc${late(j) ? ' late' : ''}" href="/admin/job/${j.id}">${j.assigned ? `<i>${esc(j.assigned)}</i>` : ''}<b>${esc(j.title)}</b><span class="cu">${AV(j.cname)}<span>${esc(j.cname)}${j.corg && j.corg !== j.cname ? ' · ' + esc(j.corg) : ''}</span></span>${j.pname ? `<span style="color:#0F766E">${esc(j.pname)}</span>` : ''}${j.due ? `<small>${late(j) ? 'Overdue: was due ' : 'Due '}${niceDate(j.due)}</small>` : ''}${needsInvoice(j) ? '<em>Invoice not sent</em>' : ''}${sum ? c.items().badge(sum.get(j.id)) : ''}</a>`;
  }
  const JOBQ = 'SELECT j.*, c.name cname, c.org corg, c.email cemail, c.phone cphone, p.name pname FROM jobs j JOIN customers c ON c.id=j.customer_id LEFT JOIN projects p ON p.id=j.project_id';
  const openJobs = () => db.prepare(JOBQ + " WHERE j.stage!='paid' ORDER BY CASE WHEN j.due='' THEN 1 ELSE 0 END, j.due, j.id").all();
  function jobTable(rows, extraHead = '', extraCell = null) {
    return `<table><tr><th>Job</th><th>Customer</th><th>Stage</th><th>Due</th><th>Invoice</th>${extraHead}</tr>${rows.map(j => `<tr><td><a href="/admin/job/${j.id}">${esc(j.title)}</a>${j.pname ? '<br><small>Part of: <a href="/admin/project/' + j.project_id + '">' + esc(j.pname) + '</a></small>' : ''}${j.assigned ? '<br><small>' + esc(j.assigned) + '</small>' : ''}</td><td><span style="display:inline-flex;align-items:center;gap:.5rem">${AV(j.cname)}${esc(j.cname)}</span></td><td><span class="st ${SL(j.stage)}">${esc(j.stage)}</span></td><td>${niceDate(j.due)}</td><td>${j.invoice_no ? esc(j.invoice_no) + (j.invoice_cents != null ? ' · ' + money(j.invoice_cents) : '') : (needsInvoice(j) ? '<span class="tag spam">not sent</span>' : '')}</td>${extraCell ? extraCell(j) : ''}</tr>`).join('') || `<tr><td colspan="${extraHead ? 6 : 5}">Nothing here.</td></tr>`}</table>`;
  }

  function jobForm(j, s, extra = '') {
    const people = staff();
    return `<form class="card" method="post"><input type="hidden" name="csrf" value="${csrfOf(s)}"><input type="hidden" name="action" value="save">${extra}
<div class="grid2">
<label class="wide">What is the job? <input name="title" required maxlength="160" value="${esc(j.title || '')}" placeholder="e.g. 150 bar mitzvah invitations"></label>
<label class="wide">Details (size, paper, quantity, wording, anything agreed) <textarea name="details">${esc(j.details || '')}</textarea></label>
<label class="wide">Part of a bigger order? Give it a name to group this customer's jobs together (optional) <input name="project" maxlength="120" list="plist" value="${esc(j.pname || '')}" placeholder="e.g. Sample bar mitzvah, March"><datalist id="plist">${(j.customer_id ? db.prepare('SELECT name FROM projects WHERE customer_id=? ORDER BY id DESC').all(j.customer_id) : []).map(x => `<option value="${esc(x.name)}">`).join('')}</datalist></label>
<label>Needed by <input type="date" name="due" value="${esc(j.due || '')}"></label>
<label>Looked after by <select name="assigned"><option value="">Not set</option>${people.concat(j.assigned && !people.includes(j.assigned) ? [j.assigned] : []).map(x => `<option${x === j.assigned ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
<label>Pick-up or delivery <select name="handover"><option value="pickup"${j.handover !== 'delivery' ? ' selected' : ''}>Pick-up</option><option value="delivery"${j.handover === 'delivery' ? ' selected' : ''}>Delivery</option></select></label>
<label>Quote amount ($) <input name="quote" inputmode="decimal" value="${esc(dollars(j.quote_cents))}"></label>
<label>Invoice number <input name="invoice_no" maxlength="60" value="${esc(j.invoice_no || '')}"></label>
<label>Invoice amount ($, including GST) <input name="invoice" inputmode="decimal" value="${esc(dollars(j.invoice_cents))}"></label>
</div><p><button>Save</button></p></form>`;
  }
  const jobFields = f => ({
    title: clean(f.get('title'), 160), details: clean(f.get('details'), 5000), due: isDay(f.get('due')) ? f.get('due') : '',
    handover: f.get('handover') === 'delivery' ? 'delivery' : 'pickup', quote: cents(f.get('quote')), invoice_no: clean(f.get('invoice_no'), 60),
    invoice: cents(f.get('invoice')), assigned: clean(f.get('assigned'), 60), project: clean(f.get('project'), 120),
  });
  function projectId(cid, name) {
    if (!name) return null;
    const row = db.prepare('SELECT id FROM projects WHERE customer_id=? AND lower(name)=?').get(cid, name.toLowerCase());
    return row ? row.id : db.prepare('INSERT INTO projects(created,customer_id,name) VALUES(?,?,?)').run(now(), cid, name).lastInsertRowid;
  }
  function insertJob(cid, d, stage, enq) {
    return db.prepare('INSERT INTO jobs(created,updated,customer_id,title,details,stage,due,handover,quote_cents,invoice_no,invoice_cents,enquiry_id,assigned,project_id,invoiced_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(now(), now(), cid, d.title, d.details, stage, d.due, d.handover, d.quote, d.invoice_no, d.invoice, enq || null, d.assigned, projectId(cid, d.project), d.invoice_no ? now() : null).lastInsertRowid;
  }

  // ---------- morning summary (to staff only; off until switched on in Settings) ----------
  function summary(base) {
    const open = openJobs(), t = today();
    const line = j => `  - ${j.title} (${j.cname})${j.assigned ? ' [' + j.assigned + ']' : ''}${j.due ? ', due ' + niceDate(j.due) : ''}\n    ${base}/admin/job/${j.id}`;
    const sec = (title, list) => list.length ? `${title} (${list.length})\n${list.map(line).join('\n')}\n\n` : '';
    const owed = open.filter(unpaid);
    const newEnq = db.prepare("SELECT COUNT(*) n FROM enquiries WHERE status='new'").get().n;
    const body = sec('OVERDUE', open.filter(late)) + sec('DUE TODAY', open.filter(j => j.due === t && !late(j) && !['ready', 'collected'].includes(j.stage)))
      + sec('PRINTED, INVOICE NOT SENT', open.filter(needsInvoice)) + sec('READY, WAITING FOR THE CUSTOMER', open.filter(j => j.stage === 'ready'))
      + sec('INVOICED, NOT YET PAID' + (owed.length ? ': ' + money(owed.reduce((a, j) => a + (j.invoice_cents || 0), 0)) : ''), owed);
    return { counts: { open: open.length, overdue: open.filter(late).length, invoiceNotSent: open.filter(needsInvoice).length, ready: open.filter(j => j.stage === 'ready').length, unpaid: owed.length, newEnquiries: newEnq },
      text: `Weis Printing: ${open.length} open job${open.length === 1 ? '' : 's'}, ${newEnq} new website enquir${newEnq === 1 ? 'y' : 'ies'}.\n\n${body || 'Nothing needs chasing today.\n\n'}Jobs board: ${base}/admin/jobs` };
  }
  const siteBase = () => (E.SITE_URL || '').replace(/\/$/, '');
  setInterval(() => {
    try {
      if (getSet('digest_on') !== '1' || !siteBase()) return;
      const hour = +new Date().toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', hour: '2-digit', hour12: false });
      const dow = new Date().toLocaleDateString('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'short' });
      if (hour !== 7 || dow === 'Sat' || getSet('digest_last') === today()) return;
      const day = today(); putSet('digest_last', day);            // set first so two timers cannot both send
      sendMail('Weis Printing: today\'s jobs', summary(siteBase()).text).then(ok => { if (!ok) putSet('digest_last', ''); });
    } catch (e) { console.error('[summary]', e.message); }
  }, 10 * 60e3).unref();

  const MONEY = require('./admin-money.js')(Object.assign({}, c, { STYLE: () => STYLE, page, redirect, cents, dollars, niceDate, isDay, today, dayIn, JOBQ, unpaid, needsInvoice, staff }));

  // ---------- pages ----------
  async function route(req, res, url, s) {
    const p = url.pathname;
    let f = null;
    if (req.method === 'POST') {
      f = new URLSearchParams((await readBody(req, 700 * 1024)).toString());
      if (!safeEq(f.get('csrf') || '', csrfOf(s))) { page(res, 'Error', '<div class="card">This form expired. Go back and try again.</div>', s, 403); return true; }
    }
    const csrf = `<input type="hidden" name="csrf" value="${csrfOf(s)}">`;

    // ----- board -----
    if (p === '/admin/jobs') {
      const view = url.searchParams.get('view') || 'board', who = s.can.all ? clean(url.searchParams.get('who'), 60) : (s.name || '~nobody~'), q = clean(url.searchParams.get('q'), 80).toLowerCase();
      const tab = (v, label) => `<a class="${view === v ? 'on' : ''}" href="/admin/jobs${v === 'board' ? '' : '?view=' + v}">${label}</a>`;
      const tabs = `<div class="tabs">${tab('board', 'Board')}${tab('list', 'Open jobs as a list')}${tab('invoice', 'Invoice not sent')}${tab('unpaid', 'Invoiced, not paid')}${tab('done', 'Finished')}</div>`;
      const people = staff();
      const filter = `<form class="row" style="margin:-.3rem 0 1rem"><input type="hidden" name="view" value="${esc(view)}"><input name="q" value="${esc(q)}" placeholder="Search jobs, customers, invoice numbers" style="flex:1;max-width:340px;padding:.45rem .6rem;border:1px solid #cbd5e1;border-radius:6px"><select name="who"><option value="">Everyone</option>${people.map(x => `<option${x === who ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select><button class="ghost">Show</button></form>`;
      const head = `<h1>Jobs</h1>${tabs}${filter}`;
      const keep = j => (!who || j.assigned === who) && (!q || [j.title, j.details, j.cname, j.corg, j.invoice_no].join(' ').toLowerCase().includes(q));
      if (view === 'done') { page(res, 'Jobs', head + jobTable(db.prepare(JOBQ + " WHERE j.stage='paid' ORDER BY j.updated DESC LIMIT 500").all().filter(keep)), s); return true; }
      const open = openJobs().filter(keep);
      if (view === 'list') { page(res, 'Jobs', head + jobTable(open), s); return true; }
      if (view === 'invoice') { page(res, 'Jobs', head + '<p>These jobs are printed but have no invoice number recorded.</p>' + jobTable(open.filter(needsInvoice)), s); return true; }
      if (view === 'unpaid') {
        const owed = open.filter(unpaid).sort((a, b) => String(a.ready_at || a.updated).localeCompare(String(b.ready_at || b.updated)));
        page(res, 'Jobs', head + `<p>Invoiced and not yet paid: <b>${money(owed.reduce((a, j) => a + (j.invoice_cents || 0), 0))}</b> across ${owed.length} job${owed.length === 1 ? '' : 's'}. Oldest first. Open a job for a ready-to-send reminder.</p>` + jobTable(owed, '<th>Waiting</th>', j => { const d = daysSince(j.ready_at); return `<td>${d == null ? '' : d + ' day' + (d === 1 ? '' : 's') + ' since ready'}</td>`; }), s); return true;
      }
      const sum = c.items().summary();
      const board = `${c.items().CSS}<div class="board">${STAGES.filter(x => x !== 'paid').map(st => { const list = open.filter(j => j.stage === st); return `<div id="${SL(st)}" class="col ${SL(st)}${list.length ? "" : " empty"}"><h3>${esc(st)} <span>${list.length}</span></h3>${list.map(j => jobCard(j, sum)).join('') || `<p>${esc(STAGE_HELP[st])}</p>`}</div>`; }).join('')}</div>`;
      page(res, 'Jobs', head + board, s); return true;
    }

    // ----- new job -----
    if (p === '/admin/job/new') {
      if (f) {
        const cid = findOrMakeCustomer(f), d = jobFields(f);
        if (!s.can.all) d.assigned = s.name;            // someone who only sees their own jobs keeps the jobs they create
        if (!cid || !d.title) { page(res, 'New job', '<div class="card warn">A job needs a customer name and a title. Go back and fill those in.</div>', s, 400); return true; }
        const enq = +f.get('enquiry_id') || null;
        const id = insertJob(cid, d, 'enquiry', enq);
        log(id, s.email, enq ? 'Job created from website enquiry #' + enq : 'Job created');
        if (f.get('mail_key')) c.inbox().linkKey(f.get('mail_key'), id, s.email);
        if (enq) for (const u of db.prepare("SELECT id, name FROM uploads WHERE enquiry_id=? ORDER BY id").all(enq))
          db.prepare('INSERT INTO artwork(job_id,at,who,note,link,preview) VALUES(?,?,?,?,?,?)').run(id, now(), 'customer', 'Sent by the customer with the enquiry: ' + u.name, baseUrl(req) + '/admin/file/' + u.id, '');
        if (enq) db.prepare("UPDATE enquiries SET status='in progress' WHERE id=? AND status IN ('new','replied','quoted')").run(enq);
        redirect(res, '/admin/job/' + id); return true;
      }
      let cu = { name: '', org: '', email: '', phone: '' }, j = {}, extra = '';
      const cq = +url.searchParams.get('customer'), eq = +url.searchParams.get('enquiry');
      if (cq) cu = db.prepare('SELECT * FROM customers WHERE id=?').get(cq) || cu;
      const pq = +url.searchParams.get('project'); if (pq) { const pr = db.prepare('SELECT * FROM projects WHERE id=?').get(pq); if (pr) { j.pname = pr.name; j.customer_id = pr.customer_id; cu = db.prepare('SELECT * FROM customers WHERE id=?').get(pr.customer_id) || cu; } }
      if (eq) { const e = db.prepare('SELECT * FROM enquiries WHERE id=?').get(eq); if (e) { cu = { name: e.name, org: '', email: e.email, phone: e.phone }; j = { title: e.product || '', details: e.message || '' }; extra = `<input type="hidden" name="enquiry_id" value="${eq}">`; } }
      const mq = url.searchParams.get('mail'), mp = mq ? c.inbox().prefill(mq) : null;
      if (mp) { cu = { name: mp.name, org: '', email: mp.email, phone: '' }; j = { title: mp.title, details: mp.details }; extra = `<input type="hidden" name="mail_key" value="${esc(mq)}">`; }
      if (cu.id) extra += `<input type="hidden" name="customer_id" value="${cu.id}">`;
      extra += `<div class="grid2" style="margin-bottom:1rem"><label>Customer name <input name="cname" required maxlength="120" value="${esc(cu.name)}"></label><label>Business, school or shul (if any) <input name="corg" maxlength="120" value="${esc(cu.org)}"></label><label>Email <input name="cemail" type="email" value="${esc(cu.email)}"></label><label>Phone <input name="cphone" value="${esc(cu.phone)}"></label></div><p style="font-size:.82rem;color:#64748b;margin-top:-.4rem">If this email or phone already belongs to a customer, the job is added to that customer.</p>`;
      page(res, 'New job', '<p><a href="/admin/jobs">&larr; Jobs</a></p><h1>New job</h1>' + jobForm(j, s, extra), s); return true;
    }

    // ----- artwork preview image -----
    let m = p.match(/^\/admin\/artwork\/(\d+)\.jpg$/);
    if (m) {
      const a = db.prepare('SELECT preview FROM artwork WHERE id=?').get(+m[1]);
      if (!a || !a.preview) { send(res, 404, 'Not found', { 'Content-Type': 'text/plain' }); return true; }
      send(res, 200, Buffer.from(a.preview.split(',')[1], 'base64'), { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' }); return true;
    }

    // ----- one job -----
    m = p.match(/^\/admin\/job\/(\d+)$/);
    if (m) {
      const id = +m[1];
      const j = db.prepare(JOBQ + ' WHERE j.id=?').get(id);
      if (!j) { page(res, 'Not found', '<div class="card">No such job.</div>', s, 404); return true; }
      if (f) {
        const a = f.get('action');
        if (a && a.startsWith('item_')) { redirect(res, await c.items().staffPost(j, f, s, req)); return true; }
        if (a === 'sendready' && j.stage === 'ready' && isEmail(j.cemail)) {     // one click: tell the customer it is ready
          const ok = await c.sendTo(j.cemail, 'Your Weis Printing order is ready', readyText(j, baseUrl(req)));
          if (ok) db.prepare('UPDATE jobs SET ready_mailed_at=? WHERE id=?').run(now(), id);
          log(id, s.email, ok ? 'Ready email sent to ' + j.cemail : 'Could not send the ready email (email is not set up)');
          redirect(res, '/admin/job/' + id); return true;
        }
        if (a === 'stage' && STAGES.includes(f.get('stage')) && f.get('stage') !== j.stage) {
          const st = f.get('stage');
          db.prepare('UPDATE jobs SET stage=?, updated=?, ready_at=COALESCE(ready_at,?), paid_at=? WHERE id=?').run(st, now(), st === 'ready' ? now() : null, st === 'paid' ? now() : j.paid_at, id);
          log(id, s.email, `Moved from "${j.stage}" to "${st}"`);
        } else if (a === 'save') {
          const d = jobFields(f);
          db.prepare('UPDATE jobs SET title=?, details=?, due=?, handover=?, quote_cents=?, invoice_no=?, invoice_cents=?, assigned=?, project_id=?, invoiced_at=?, updated=? WHERE id=?')
            .run(d.title || j.title, d.details, d.due, d.handover, d.quote, d.invoice_no, d.invoice, d.assigned, projectId(j.customer_id, d.project), d.invoice_no ? (j.invoiced_at || now()) : null, now(), id);
          log(id, s.email, d.invoice_no && d.invoice_no !== j.invoice_no ? 'Invoice number recorded: ' + d.invoice_no : 'Details updated');
        } else if (a === 'note' && clean(f.get('note'), 2000)) {
          log(id, s.email, clean(f.get('note'), 2000));
          db.prepare('UPDATE jobs SET updated=? WHERE id=?').run(now(), id);
        } else if (a === 'repeat') {
          const nid = insertJob(j.customer_id, { title: j.title, details: j.details, due: '', handover: j.handover, quote: j.quote_cents, invoice_no: '', invoice: null, assigned: j.assigned || '' }, 'approved', null);
          log(nid, s.email, 'Repeat of job #' + id);
          redirect(res, '/admin/job/' + nid); return true;
        } else if (a === 'art') {
          const link = clean(f.get('link'), 600), prev = String(f.get('preview') || '');
          const okPrev = prev.length < 600000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(prev) ? prev : '';
          const okLink = /^https?:\/\/\S+$/i.test(link) ? link : '';
          if (okPrev || okLink || clean(f.get('anote'), 1000)) {
            db.prepare('INSERT INTO artwork(job_id,at,who,note,link,preview) VALUES(?,?,?,?,?,?)').run(id, now(), s.email, clean(f.get('anote'), 1000), okLink, okPrev);
            const n = db.prepare('SELECT COUNT(*) n FROM artwork WHERE job_id=?').get(id).n;
            log(id, s.email, 'Artwork version ' + n + ' added'); c.items().proofUploaded(id, n, clean(f.get('anote'), 1000));
            db.prepare('UPDATE jobs SET updated=? WHERE id=?').run(now(), id);
          }
        } else if (a === 'approve') {
          const aid = +f.get('art_id');
          if (db.prepare('SELECT id FROM artwork WHERE id=? AND job_id=?').get(aid, id)) {
            db.prepare('UPDATE artwork SET approved=CASE WHEN id=? THEN 1 ELSE 0 END WHERE job_id=?').run(aid, id);
            const n = db.prepare('SELECT COUNT(*) n FROM artwork WHERE job_id=? AND id<=?').get(id, aid).n;
            log(id, s.email, 'Customer approved artwork version ' + n); c.items().approved(id);
          }
        }
        redirect(res, '/admin/job/' + id); return true;
      }
      const i = STAGES.indexOf(j.stage), next = STAGES[i + 1];
      const steps = `<div class="steps">${STAGES.map((st, k) => `<span class="${k < i ? 'done' : k === i ? 'on' : ''}">${esc(st)}</span>`).join('')}</div>`;
      const move = `<div class="row">${next ? `<form method="post">${csrf}<input type="hidden" name="action" value="stage"><input type="hidden" name="stage" value="${esc(next)}"><button>Move to: ${esc(next)}</button></form>` : ''}
<form method="post" class="row">${csrf}<input type="hidden" name="action" value="stage"><select name="stage">${STAGES.map(st => `<option${st === j.stage ? ' selected' : ''}>${esc(st)}</option>`).join('')}</select><button class="ghost">Set stage</button></form>
<form method="post">${csrf}<input type="hidden" name="action" value="repeat"><button class="ghost" title="Start a new job for the same customer with the same details">Repeat this job</button></form></div>`;
      let alert = '';
      const first = String(j.cname).trim().split(/\s+/)[0];
      const sendReady = j.stage === 'ready' && isEmail(j.cemail) ? `<form method="post" class="row" style="margin-top:.7rem">${csrf}<input type="hidden" name="action" value="sendready"><button>${j.ready_mailed_at ? 'Send the ready email again' : 'Email the customer now: it is ready'}</button><span style="font-size:.84rem;color:#64748b">${j.ready_mailed_at ? 'Sent ' + melb(j.ready_mailed_at) + ' to ' + esc(j.cemail) : 'One click sends the message below to ' + esc(j.cemail)}</span></form>` : '';
      if (needsInvoice(j)) alert = `<div class="card warn"><b>This job is printed but no invoice has been recorded.</b><br>Send the invoice now, then enter its number and amount below. The customer can then pay online straight away.${sendReady}${sendReady ? `<pre style="margin-top:.8rem;font-size:.85rem;color:#334155">${esc(readyText(j, baseUrl(req)))}</pre>` : ''}</div>`;
      else if ((j.stage === 'ready' || j.stage === 'collected') && j.invoice_no) {
        const link = payLink(baseUrl(req), j), amt = j.invoice_cents != null ? ' for ' + money(j.invoice_cents) : '';
        const msg = readyText(j, baseUrl(req));
        const remind = `Hi ${first},\n\nA friendly reminder that invoice ${j.invoice_no}${amt} for your order (${j.title}) is still open.\n\nYou can pay online here:\n${link}\n\nIf you have already paid, thank you, and please ignore this. Any questions, call us on 0414 332 990.\n\nThank you,\nWeis Printing`;
        const mail = (subject, body, label, ghost) => `<a class="btn${ghost ? ' ghost' : ''}" style="margin-left:0" href="mailto:${esc(encodeURIComponent(j.cemail))}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}">${label}</a>`;
        const waited = daysSince(j.ready_at);
        alert = `<div class="card good"><b>${j.stage === 'ready' ? 'Ready. Tell the customer.' : 'Collected. Waiting for payment.'}</b>${waited != null ? ` <small style="color:#64748b">Ready ${waited} day${waited === 1 ? '' : 's'} ago.</small>` : ''}<p style="margin:.5rem 0">Payment link for this invoice: <a href="${esc(link)}">${esc(link)}</a></p>${isEmail(j.cemail) ? `<div class="row">${mail('Your Weis Printing order is ready', msg, 'Open a ready-to-send email')}${mail('Weis Printing invoice ' + j.invoice_no, remind, 'Open a payment reminder', true)}</div>` : '<span>No email on file for this customer. Call or text them.</span>'}${sendReady}<pre style="margin-top:.8rem;font-size:.85rem;color:#334155">${esc(msg)}</pre></div>`;
      }
      const arts = db.prepare('SELECT id,at,who,note,link,approved,(preview!=\'\') has FROM artwork WHERE job_id=? ORDER BY id').all(id);
      const artCard = `<div class="card"><h2 style="margin-top:0">Artwork versions</h2><p style="font-size:.85rem;color:#64748b;margin:0">Keep one line per version so everyone knows which is the latest. Paste the link to the email or file, and add a small picture if you have one.</p>
<div class="art">${arts.slice().reverse().map(a => { const n = arts.indexOf(a) + 1, latest = n === arts.length; return `<div class="av${latest ? ' latest' : ''}">${a.has ? `<a href="/admin/artwork/${a.id}.jpg" target="_blank"><img loading="lazy" src="/admin/artwork/${a.id}.jpg" alt="Version ${n}"></a>` : '<div class="none">No picture</div>'}<b>Version ${n}</b> ${latest ? '<span class="tag new">latest</span>' : ''} ${a.approved ? '<span class="tag paid">approved</span>' : ''}<small>${melb(a.at)}</small>${a.note ? `<div>${esc(a.note)}</div>` : ''}${a.link ? `<div><a href="${esc(a.link)}" target="_blank" rel="noopener">Open the email or file</a></div>` : ''}${(a.has || /\/admin\/file\/\d+$/.test(a.link || '')) ? c.check().button('artwork', a.id) : ''}${a.approved ? '' : `<form method="post">${csrf}<input type="hidden" name="action" value="approve"><input type="hidden" name="art_id" value="${a.id}"><button class="ghost">Customer approved this one</button></form>`}</div>`; }).join('')}</div>${c.check().script(s)}
<form method="post" style="margin-top:1rem" class="grid2">${csrf}<input type="hidden" name="action" value="art"><input type="hidden" name="preview">
<label>What changed in this version <input name="anote" maxlength="1000" placeholder="e.g. new date, names in silver"></label>
<label>Link to the email or file (Gmail, Dropbox, Drive) <input name="link" type="url" placeholder="https://"></label>
<label>Small picture of it (optional, a screenshot or photo) <input type="file" accept="image/*" onchange="wpPrev(this)"></label>
<div style="align-self:end"><button>Add version</button></div></form>
<script>function wpPrev(inp){var f=inp.files[0];if(!f)return;var r=new FileReader();r.onload=function(){var im=new Image();im.onload=function(){var s=Math.min(1,700/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.round(im.width*s);c.height=Math.round(im.height*s);var x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(im,0,0,c.width,c.height);inp.form.preview.value=c.toDataURL('image/jpeg',.72)};im.src=r.result};r.readAsDataURL(f)}</script></div>`;
      const hist = db.prepare('SELECT * FROM job_events WHERE job_id=? ORDER BY id DESC').all(id);
      page(res, j.title, `<p><a href="/admin/jobs">&larr; Jobs</a></p>
<div class="card"><h1 style="margin-top:0">${esc(j.title)} <span class="tag ${tagClass(j.stage)}">${esc(j.stage)}</span></h1>
<p>Job #${j.id}${j.pname ? ` · part of <a href="/admin/project/${j.project_id}"><b>${esc(j.pname)}</b></a>` : ''} · <a href="/admin/customer/${j.customer_id}">${esc(j.cname)}</a>${j.corg && j.corg !== j.cname ? ' · ' + esc(j.corg) : ''}${j.cphone ? ' · <a href="tel:' + esc(j.cphone) + '">' + esc(j.cphone) + '</a>' : ''}${j.cemail ? ' · <a href="mailto:' + esc(encodeURIComponent(j.cemail)) + '">' + esc(j.cemail) + '</a>' : ''}${j.assigned ? ' · looked after by ' + esc(j.assigned) : ''}${j.due ? ` · <b${late(j) ? ' style="color:#B91C1C"' : ''}>${late(j) ? 'Overdue, was due' : 'Due'} ${niceDate(j.due)}</b>` : ''}${j.enquiry_id ? ` · <a href="/admin/enquiry/${j.enquiry_id}">Original enquiry</a>` : ''}</p>
${steps}<p style="font-size:.85rem;color:#64748b;margin-top:-.5rem">${esc(STAGE_HELP[j.stage] || '')}</p>${move}</div>
${alert}${c.items().staffCard(j, s)}${c.inbox().jobCard(j, s)}${jobForm(j, s)}${artCard}${c.order().card(j, s, req)}
<div class="card"><h2 style="margin-top:0">Notes and history</h2><form method="post" class="row" style="margin-bottom:.8rem">${csrf}<input type="hidden" name="action" value="note"><input name="note" maxlength="2000" placeholder="Add a note, e.g. customer rang, wants gold foil" style="flex:1;min-width:220px;padding:.5rem .6rem;border:1px solid #cbd5e1;border-radius:6px"><button>Add note</button></form>
<ul class="hist">${hist.map(h => `<li>${esc(h.text)}<small>${melb(h.at)}${h.who ? ' · ' + esc(h.who) : ''}</small></li>`).join('')}</ul></div>`, s);
      return true;
    }

    // ----- customers -----
    if (p === '/admin/customers') {
      const q = clean(url.searchParams.get('q'), 80).toLowerCase();
      let rows = db.prepare("SELECT c.*, (SELECT COUNT(*) FROM jobs j WHERE j.customer_id=c.id) n, (SELECT COUNT(*) FROM jobs j WHERE j.customer_id=c.id AND j.stage!='paid') open FROM customers c ORDER BY c.name COLLATE NOCASE LIMIT 2000").all();
      if (q) rows = rows.filter(r => [r.name, r.org, r.email, r.phone].join(' ').toLowerCase().includes(q) || (digits(q).length >= 4 && digits(r.phone).includes(digits(q))));
      page(res, 'Customers', `<h1>Customers</h1><form class="row" style="margin-bottom:1rem"><input name="q" value="${esc(q)}" placeholder="Search by name, business, email or phone" style="flex:1;max-width:420px;padding:.5rem .6rem;border:1px solid #cbd5e1;border-radius:6px"><button>Search</button></form>
<table><tr><th>Name</th><th>Business, school or shul</th><th>Contact</th><th>Jobs</th></tr>${rows.map(r => `<tr><td><a href="/admin/customer/${r.id}">${esc(r.name)}</a></td><td>${esc(r.org)}</td><td>${esc(r.email)}${r.email && r.phone ? '<br>' : ''}${esc(r.phone)}</td><td>${r.n}${r.open ? ` <span class="tag new">${r.open} open</span>` : ''}</td></tr>`).join('') || '<tr><td colspan="4">No customers yet. They are added when you create a job.</td></tr>'}</table>`, s);
      return true;
    }
    m = p.match(/^\/admin\/customer\/(\d+)$/);
    if (m) {
      const id = +m[1];
      if (f) {
        const name = clean(f.get('name'), 120);
        if (name) db.prepare('UPDATE customers SET name=?, org=?, email=?, phone=?, notes=? WHERE id=?').run(name, clean(f.get('org'), 120), clean(f.get('email'), 200).toLowerCase(), clean(f.get('phone'), 40), clean(f.get('notes'), 5000), id);
        redirect(res, '/admin/customer/' + id); return true;
      }
      const cu = db.prepare('SELECT * FROM customers WHERE id=?').get(id);
      if (!cu) { page(res, 'Not found', '<div class="card">No such customer.</div>', s, 404); return true; }
      const jobs = db.prepare(JOBQ + ' WHERE j.customer_id=? ORDER BY j.id DESC').all(id);
      const owing = jobs.filter(j => unpaid(j) && j.invoice_cents != null);
      const pays = isEmail(cu.email) ? db.prepare("SELECT * FROM payments WHERE lower(email)=? AND status='paid' ORDER BY id DESC LIMIT 50").all(cu.email.toLowerCase()) : [];
      page(res, cu.name, `<p><a href="/admin/customers">&larr; Customers</a></p><h1>${esc(cu.name)} <a class="btn" href="/admin/job/new?customer=${id}">+ New job for this customer</a></h1>
${owing.length ? `<div class="card warn"><b>Invoiced and not yet paid: ${money(owing.reduce((a, j) => a + j.invoice_cents, 0))}</b><br>${owing.map(j => `Invoice ${esc(j.invoice_no)} · ${money(j.invoice_cents)} · <a href="/admin/job/${j.id}">${esc(j.title)}</a>`).join('<br>')}</div>` : ''}
<form class="card" method="post">${csrf}<div class="grid2"><label>Name <input name="name" required value="${esc(cu.name)}"></label><label>Business, school or shul <input name="org" value="${esc(cu.org)}"></label><label>Email <input name="email" type="email" value="${esc(cu.email)}"></label><label>Phone <input name="phone" value="${esc(cu.phone)}"></label><label class="wide">Notes about this customer, e.g. their usual order or agreed prices (only staff see these) <textarea name="notes">${esc(cu.notes)}</textarea></label></div><p><button>Save</button></p></form>
${(() => { const ps = db.prepare('SELECT * FROM projects WHERE customer_id=? ORDER BY id DESC').all(id); return ps.length ? '<h2>Projects</h2><div class="tabs">' + ps.map(x => `<a href="/admin/project/${x.id}">${esc(x.name)}</a>`).join('') + '</div>' : ''; })()}<h2>Jobs</h2>${jobTable(jobs)}
${pays.length ? `<h2>Paid online</h2><table><tr><th>When</th><th>Invoice</th><th>Amount</th></tr>${pays.map(r => `<tr><td>${melb(r.paid_at)}</td><td>${esc(r.invoice)}</td><td>${money(r.amount_cents)}</td></tr>`).join('')}</table>` : ''}`, s);
      return true;
    }

    // ----- projects: several jobs for one customer under one name -----
    if (p === '/admin/projects') {
      const rows = db.prepare('SELECT p.*, c.name cname FROM projects p JOIN customers c ON c.id=p.customer_id ORDER BY p.id DESC LIMIT 500').all().map(pr => {
        const js = db.prepare('SELECT stage, invoice_cents, quote_cents FROM jobs WHERE project_id=?').all(pr.id);
        return Object.assign(pr, { n: js.length, done: js.filter(x => ['ready', 'collected', 'paid'].includes(x.stage)).length, paid: js.filter(x => x.stage === 'paid').length, value: js.reduce((a, x) => a + (x.invoice_cents != null ? x.invoice_cents : (x.quote_cents || 0)), 0) });
      });
      page(res, 'Projects', `<h1>Projects</h1><p style="color:#5B6777;margin-top:-.6rem">A project groups several jobs for one customer, such as everything for one simcha. To start one, give a job a project name.</p>
<table><tr><th>Project</th><th>Customer</th><th>Date</th><th>Jobs</th><th>Printed</th><th>Paid</th><th>Value</th></tr>${rows.map(r => `<tr><td><a href="/admin/project/${r.id}">${esc(r.name)}</a></td><td>${esc(r.cname)}</td><td>${niceDate(r.event_date)}</td><td>${r.n}</td><td>${r.done} of ${r.n}</td><td>${r.paid} of ${r.n}</td><td>${money(r.value)}</td></tr>`).join('') || '<tr><td colspan="7">No projects yet.</td></tr>'}</table>`, s);
      return true;
    }
    m = p.match(/^\/admin\/project\/(\d+)$/);
    if (m) {
      const id = +m[1];
      if (f) {
        const name = clean(f.get('name'), 120);
        if (name) db.prepare('UPDATE projects SET name=?, event_date=?, notes=? WHERE id=?').run(name, isDay(f.get('event_date')) ? f.get('event_date') : '', clean(f.get('notes'), 5000), id);
        redirect(res, '/admin/project/' + id); return true;
      }
      const pr = db.prepare('SELECT p.*, c.name cname FROM projects p JOIN customers c ON c.id=p.customer_id WHERE p.id=?').get(id);
      if (!pr) { page(res, 'Not found', '<div class="card">No such project.</div>', s, 404); return true; }
      const js = db.prepare(JOBQ + ' WHERE j.project_id=? ORDER BY j.id').all(id);
      const sum = k => js.reduce((a, x) => a + (x[k] || 0), 0), paidSum = js.filter(x => x.stage === 'paid').reduce((a, x) => a + (x.invoice_cents || 0), 0);
      page(res, pr.name, `<p><a href="/admin/projects">&larr; Projects</a></p><h1>${esc(pr.name)} <a class="btn" href="/admin/job/new?project=${id}">+ Add a job to this project</a></h1>
<p style="margin-top:-.6rem"><a href="/admin/customer/${pr.customer_id}">${esc(pr.cname)}</a>${pr.event_date ? ' · ' + niceDate(pr.event_date) : ''}</p>
<div class="stats"><div class="card"><b>${js.length}</b>jobs in this project</div><div class="card"><b>${js.filter(x => ['ready', 'collected', 'paid'].includes(x.stage)).length} of ${js.length}</b>printed</div><div class="card"><b>${money(sum('quote_cents'))}</b>quoted</div><div class="card"><b>${money(sum('invoice_cents'))}</b>invoiced</div><div class="card"><b>${money(paidSum)}</b>paid</div><div class="card"><b>${money(sum('invoice_cents') - paidSum)}</b>still owed</div></div>
${jobTable(js)}
<form class="card" method="post" style="margin-top:1rem">${csrf}<div class="grid2"><label>Project name <input name="name" required maxlength="120" value="${esc(pr.name)}"></label><label>Date of the event (if there is one) <input type="date" name="event_date" value="${esc(pr.event_date)}"></label><label class="wide">Notes about the whole project <textarea name="notes">${esc(pr.notes)}</textarea></label></div><p><button>Save</button></p></form>`, s);
      return true;
    }

    if (await MONEY.route(req, res, url, s, f, csrf)) return true;

    // ----- settings and connections -----
    if (p === '/admin/settings') {
      if (f) {
        const a = f.get('action');
        if (a === 'save') {
          putSet('staff', clean(f.get('staff'), 300) || 'Devorah, Berri');
          putSet('digest_on', f.get('digest_on') === '1' ? '1' : '0');
          putSet('assist_public', f.get('assist_public') === '1' ? '1' : '0');
          putSet('help_public', f.get('help_public') === '1' ? '1' : '0');
          putSet('check_public', f.get('check_public') === '1' ? '1' : '0');
          putSet('account_on', f.get('account_on') === '1' ? '1' : '0');
        } else if (a === 'test') {
          const ok = await sendMail('Weis Printing: today\'s jobs (test)', summary(baseUrl(req)).text);
          putSet('digest_test', (ok ? 'Sent ' : 'Could not send ') + melb(now()));
        }
        redirect(res, '/admin/settings'); return true;
      }
      const AI = c.assist ? c.assist().usage() : { ready: false, month: [] };
      const aiUse = side => { const r = AI.month.find(x => x.side === side); return r ? r.n : 0; };
      const key = E.STRIPE_SECRET_KEY || '', mailOn = !!(E.RESEND_API_KEY && E.MAIL_FROM && E.NOTIFY_EMAILS);
      const row = (on, name, text) => `<span class="dot ${on === true ? 'on' : on === false ? 'off' : ''}">${on === true ? 'Connected' : on === false ? 'Not connected' : 'Not built yet'}</span><div><b>${name}</b><br>${text}</div>`;
      page(res, 'Settings', `<h1>Settings</h1>
<form class="card" method="post">${csrf}<input type="hidden" name="action" value="save"><div class="grid2">
<label>Staff names for "Looked after by" (separate with commas) <input name="staff" value="${esc(staff().join(', '))}"></label>
<div><label class="tick"><input type="checkbox" name="digest_on" value="1"${getSet('digest_on') === '1' ? ' checked' : ''}> Email a morning summary of jobs at 7 am, Sunday to Friday</label><p style="font-size:.82rem;color:#64748b;margin:.3rem 0 0">Goes to the same address as website enquiries${E.NOTIFY_EMAILS ? ' (' + esc(E.NOTIFY_EMAILS) + ')' : ''}. Staff only, never customers.</p></div>
</div>
<div style="margin-top:1rem"><label class="tick"><input type="checkbox" name="help_public" value="1"${getSet('help_public') === '1' ? ' checked' : ''}> Show the "Need a hand?" help box to customers on the website (no AI)</label><p style="font-size:.82rem;color:#64748b;margin:.3rem 0 0">Fixed answers (hours, artwork, paying, kesubos) and a few questions that end in a quote or call-back request sent to you as an enquiry, with any files the customer attaches. If the AI chat below is also on, customers get the AI chat instead.</p></div>
<div style="margin-top:1rem"><label class="tick"><input type="checkbox" name="assist_public" value="1"${getSet('assist_public') === '1' ? ' checked' : ''}${AI.ready ? '' : ' disabled'}> Show the assistant chat bubble to customers on the website</label><p style="font-size:.82rem;color:#64748b;margin:.3rem 0 0">${AI.ready ? `It answers from what is on the website, never gives prices, and offers to send the customer's request to you as an enquiry. Limit: ${AI.dailyMax} customer messages a day. This month: ${aiUse('public')} customer messages, ${aiUse('staff')} staff messages.` : 'Needs the assistant key first (see below). Try the staff assistant yourself before switching this on.'}</p></div>
<div style="margin-top:1rem"><label class="tick"><input type="checkbox" name="check_public" value="1"${getSet('check_public') === '1' ? ' checked' : ''}${AI.ready ? '' : ' disabled'}> Let customers have their artwork looked over by AI on the File Prep page</label><p style="font-size:.82rem;color:#64748b;margin:.3rem 0 0">${AI.ready ? 'The customer uploads a PDF or picture and gets a short list of things worth a second look, plus a question or two (such as borderless or white border). They can then send the file and their answers to you as an enquiry. It never says a file is approved, never gives a price and never changes the file. Limit: 4 checks an hour per visitor.' : 'Needs the assistant key first (see below).'}</p></div>
<div style="margin-top:1rem"><label class="tick"><input type="checkbox" name="account_on" value="1"${getSet('account_on') !== '0' ? ' checked' : ''}> Let customers sign in on the website to see their own orders</label><p style="font-size:.82rem;color:#64748b;margin:.3rem 0 0">The "Sign in" link is at the bottom of every page of the website. A customer types the email address on their customer record and the website emails them a sign-in link (no password). They see only their own jobs: where each is up to, the proof to approve, and the invoice to pay. That sign-in link is the only email this sends to a customer, and only when they ask for it. Staff sign in on the same page and land on this dashboard. Who counts as staff, and what each person can see, is set under <a href="/admin/users">People</a>.</p></div>
<p><button>Save</button></p></form>
<form class="card row" method="post">${csrf}<input type="hidden" name="action" value="test"><button class="ghost">Send the summary now as a test</button><span style="font-size:.85rem;color:#64748b">${esc(getSet('digest_test'))}</span></form>
<div class="card"><h2 style="margin-top:0">What is connected</h2><div class="conn">
${row(!!AI.ready, 'AI assistant', AI.ready ? `Staff assistant is on at <a href="/admin/assistant">Assistant</a>. The customer chat bubble is ${AI.publicOn ? 'showing on the website' : 'off (switch it on above)'}.` : 'Add an Anthropic API key in Railway as ANTHROPIC_API_KEY to switch on the staff assistant and, if you choose, the customer chat bubble.')}
${row(!!key, 'Online card payments (Stripe)', key ? (key.startsWith('sk_live') ? 'Live. Real cards are charged.' : 'Test mode. No real money moves.') : 'Customers cannot pay online.')}
${row(mailOn, 'Email alerts to staff', mailOn ? 'New enquiries and payments are emailed to ' + esc(E.NOTIFY_EMAILS) + '.' : 'Enquiries are saved here but nobody is emailed.')}
${row(!!E.GOOGLE_CLIENT_ID, 'Google sign-in for this dashboard', 'Only the email addresses on the admin list can sign in.')}
${row(!!E.GOOGLE_PLACES_KEY, 'Google reviews on the home page', E.GOOGLE_PLACES_KEY ? 'Reviews are pulled from Google once a day.' : 'The reviews section stays hidden until a Google Maps key is added.')}
${row((E.MCP_TOKEN || '').length >= 24, 'Claude connector', (E.MCP_TOKEN || '').length >= 24 ? (E.MCP_WRITE === '1' ? 'Claude can read jobs, customers and enquiries, and can add jobs, notes, artwork versions and move stages. It cannot email anyone or mark anything paid.' : 'Claude can read jobs, customers and enquiries. It cannot change anything.') : 'Lets you ask Claude about jobs and customers. Read-only. Off until a secret token is set.')}
${row(null, 'Xero (invoices and bills)', 'Planned: create the invoice automatically when a job is marked ready, and show what is owed. Needs Xero access.')}
${row(null, 'Email intake', 'Planned: turn customer emails into jobs and attach artwork versions automatically. Needs access to the mailbox.')}
${(() => { const P = c.phone ? c.phone().status() : {}; return row(!!P.on, 'Phone receptionist', P.on ? 'Answering calls. See <a href="/admin/phone">Phone</a> for the call log.' : 'Built, not answering calls yet. Try a practice call and see what it still needs at <a href="/admin/phone">Phone</a>.'); })()}
</div></div>`, s);
      return true;
    }
    return false;
  }

  // Called by the Stripe webhook when an online payment succeeds: close any job with that invoice number.
  function onPaid(invoiceText, amountCents) {
    const nums = [...new Set(String(invoiceText || '').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean))];
    const jobs = []; for (const inv of nums) for (const j of db.prepare("SELECT * FROM jobs WHERE invoice_no=? AND stage!='paid'").all(inv)) if (!jobs.some(x => x.id === j.id)) jobs.push(j);
    if (!jobs.length) return;
    const allPriced = jobs.every(j => j.invoice_cents != null && j.invoice_cents > 0), total = jobs.reduce((a, j) => a + (j.invoice_cents || 0), 0);
    if (allPriced && amountCents >= total) {
      for (const j of jobs) {
        db.prepare("UPDATE jobs SET stage='paid', paid_at=?, updated=? WHERE id=?").run(now(), now(), j.id);
        log(j.id, 'website', `Paid online (${money(amountCents)} received for invoice ${invoiceText})`);
      }
    } else {
      for (const j of jobs) {
        db.prepare('UPDATE jobs SET updated=? WHERE id=?').run(now(), j.id);
        log(j.id, 'website', `Online payment of ${money(amountCents)} received for invoice ${invoiceText}. ${allPriced ? 'That is less than the ' + money(total) + ' invoiced, so this job was NOT marked paid.' : 'This job has no invoice amount recorded, so it was NOT marked paid.'} Check it and mark it paid by hand if it is settled.`);
      }
    }
  }

  function dashCards() {
    const open = db.prepare("SELECT * FROM jobs WHERE stage!='paid'").all(), wk = dayIn(7 * 864e5);
    const card = (href, n, label) => `<a class="card" style="text-decoration:none;color:inherit" href="${href}"><b>${n}</b>${label}</a>`;
    return `<h2>Jobs</h2><div class="stats">${card('/admin/jobs', open.length, 'open jobs')}${card('/admin/jobs?view=list', open.filter(j => j.due && j.due >= today() && j.due <= wk && !['ready', 'collected'].includes(j.stage)).length, 'due in the next 7 days')}${card('/admin/jobs', open.filter(j => j.stage === 'ready').length, 'ready, waiting for the customer')}${card('/admin/jobs?view=invoice', open.filter(needsInvoice).length, 'printed, invoice not sent')}${card('/admin/jobs?view=unpaid', money(open.filter(unpaid).reduce((a, j) => a + (j.invoice_cents || 0), 0)), 'invoiced, not yet paid')}${MONEY.dashCard()}</div>`;
  }

  // ---------- Claude connector (MCP over HTTP). Read-only. Address: /mcp/<MCP_TOKEN> ----------
  const jobOut = (j, base) => ({ id: j.id, title: j.title, customer: j.cname, organisation: j.corg || undefined, stage: j.stage, due: j.due || undefined, overdue: late(j) || undefined, looked_after_by: j.assigned || undefined, handover: j.handover, quote: j.quote_cents != null ? money(j.quote_cents) : undefined, invoice_number: j.invoice_no || undefined, invoice_amount: j.invoice_cents != null ? money(j.invoice_cents) : undefined, invoice_not_sent: needsInvoice(j) || undefined, link: `${base}/admin/job/${j.id}` });
  const TOOLS = [
    { name: 'todays_summary', description: 'What needs attention today at Weis Printing: overdue jobs, jobs due today, printed jobs with no invoice, jobs ready for pick-up, unpaid invoices, new website enquiries.', inputSchema: { type: 'object', properties: {} } },
    { name: 'list_open_jobs', description: 'List open (unfinished) jobs. Optionally filter by stage or by the staff member looking after them.', inputSchema: { type: 'object', properties: { stage: { type: 'string', enum: STAGES }, looked_after_by: { type: 'string' } } } },
    { name: 'get_job', description: 'Full detail for one job: details, history notes and artwork versions.', inputSchema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] } },
    { name: 'search_customers', description: 'Find customers by name, business, email or phone, with their jobs.', inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
    { name: 'list_unpaid_invoices', description: 'Jobs that have been invoiced and not yet paid, oldest first, with the total owed.', inputSchema: { type: 'object', properties: {} } },
    { name: 'list_new_enquiries', description: 'Website enquiries that nobody has dealt with yet.', inputSchema: { type: 'object', properties: {} } },
    { name: 'lookup_caller', description: 'For the phone assistant: look up a caller by phone number. Returns who they are and their latest jobs. The balance owed is included only when the number matches the phone number on the customer record; otherwise say that the balance will be emailed to the address on file.', inputSchema: { type: 'object', properties: { phone: { type: 'string' } }, required: ['phone'] } },
  ];
  const WRITE_TOOLS = [
    { name: 'add_job_note', description: 'Add a note to a job\'s history, for example after a phone call or an email from the customer.', inputSchema: { type: 'object', properties: { id: { type: 'integer' }, note: { type: 'string' } }, required: ['id', 'note'] } },
    { name: 'create_job', description: 'Create a new job. The customer is matched by email or phone if they already exist. Use project to group several jobs for one customer.', inputSchema: { type: 'object', properties: { customer_name: { type: 'string' }, customer_email: { type: 'string' }, customer_phone: { type: 'string' }, organisation: { type: 'string' }, title: { type: 'string' }, details: { type: 'string' }, due: { type: 'string', description: 'YYYY-MM-DD' }, looked_after_by: { type: 'string' }, project: { type: 'string' }, quote: { type: 'number', description: 'dollars' } }, required: ['customer_name', 'title'] } },
    { name: 'move_job', description: 'Move a job to another stage. It cannot mark a job paid.', inputSchema: { type: 'object', properties: { id: { type: 'integer' }, stage: { type: 'string', enum: STAGES.filter(x => x !== 'paid') } }, required: ['id', 'stage'] } },
    { name: 'add_artwork_version', description: 'Record a new artwork version on a job: what changed and a link to the email or file.', inputSchema: { type: 'object', properties: { id: { type: 'integer' }, note: { type: 'string' }, link: { type: 'string' } }, required: ['id', 'note'] } },
  ];
  const canWrite = () => E.MCP_WRITE === '1';
  function writeTool(name, a, base, who = 'Claude') {
    if (name === 'create_job') {
      const f = new URLSearchParams({ cname: a.customer_name || '', cemail: a.customer_email || '', cphone: a.customer_phone || '', corg: a.organisation || '' });
      const cid = findOrMakeCustomer(f), title = clean(a.title, 160);
      if (!cid || !title) return { error: 'A job needs a customer name and a title.' };
      const id = insertJob(cid, { title, details: clean(a.details, 5000), due: isDay(a.due) ? a.due : '', handover: 'pickup', quote: a.quote != null ? cents(a.quote) : null, invoice_no: '', invoice: null, assigned: clean(a.looked_after_by, 60), project: clean(a.project, 120) }, 'enquiry', null);
      log(id, who, 'Job created');
      return { created: true, id, link: `${base}/admin/job/${id}` };
    }
    const j = db.prepare('SELECT * FROM jobs WHERE id=?').get(+a.id);
    if (!j) return { error: 'No job with that number.' };
    if (name === 'add_job_note') { const n = clean(a.note, 2000); if (!n) return { error: 'Empty note.' }; log(j.id, who, n); db.prepare('UPDATE jobs SET updated=? WHERE id=?').run(now(), j.id); return { saved: true }; }
    if (name === 'move_job') {
      if (!STAGES.includes(a.stage)) return { error: 'Unknown stage.' };
      if (a.stage === 'paid') return { error: 'A job is marked paid by staff in the dashboard, or by itself when the customer pays online in full. It cannot be done from here.' };
      if (a.stage !== j.stage) { db.prepare('UPDATE jobs SET stage=?, updated=?, ready_at=COALESCE(ready_at,?), paid_at=? WHERE id=?').run(a.stage, now(), a.stage === 'ready' ? now() : null, a.stage === 'paid' ? now() : j.paid_at, j.id); log(j.id, who, `Moved from "${j.stage}" to "${a.stage}"`); }
      return { saved: true, stage: a.stage, invoice_not_sent: needsInvoice(Object.assign({}, j, { stage: a.stage })) || undefined };
    }
    if (name === 'add_artwork_version') {
      const link = /^https?:\/\/\S+$/i.test(a.link || '') ? clean(a.link, 600) : '';
      db.prepare('INSERT INTO artwork(job_id,at,who,note,link,preview) VALUES(?,?,?,?,?,?)').run(j.id, now(), who, clean(a.note, 1000), link, '');
      const n = db.prepare('SELECT COUNT(*) n FROM artwork WHERE job_id=?').get(j.id).n; log(j.id, who, 'Artwork version ' + n + ' added');
      return { saved: true, version: n };
    }
    return null;
  }
  function callTool(name, a, base) {
    a = a || {};
    if (WRITE_TOOLS.some(x => x.name === name)) return canWrite() ? writeTool(name, a, base) : { error: 'Changes through Claude are switched off for this connector.' };
    if (name === 'todays_summary') return summary(base);
    if (name === 'list_open_jobs') return openJobs().filter(j => (!a.stage || j.stage === a.stage) && (!a.looked_after_by || String(j.assigned).toLowerCase() === String(a.looked_after_by).toLowerCase())).map(j => jobOut(j, base));
    if (name === 'get_job') {
      const j = db.prepare(JOBQ + ' WHERE j.id=?').get(+a.id); if (!j) return { error: 'No job with that number.' };
      return Object.assign(jobOut(j, base), { details: j.details, customer_email: j.cemail, customer_phone: j.cphone,
        artwork_versions: db.prepare('SELECT at,note,link,approved FROM artwork WHERE job_id=? ORDER BY id').all(j.id).map((x, k) => ({ version: k + 1, added: melb(x.at), note: x.note, link: x.link || undefined, approved: !!x.approved })),
        history: db.prepare('SELECT at,who,text FROM job_events WHERE job_id=? ORDER BY id').all(j.id).map(x => `${melb(x.at)}: ${x.text}`) });
    }
    if (name === 'search_customers') {
      const q = clean(a.query, 80).toLowerCase(); if (!q) return [];
      return db.prepare('SELECT * FROM customers').all().filter(r => [r.name, r.org, r.email, r.phone].join(' ').toLowerCase().includes(q) || (digits(q).length >= 4 && digits(r.phone).includes(digits(q)))).slice(0, 20)
        .map(r => ({ id: r.id, name: r.name, organisation: r.org, email: r.email, phone: r.phone, notes: r.notes, jobs: db.prepare(JOBQ + ' WHERE j.customer_id=? ORDER BY j.id DESC LIMIT 10').all(r.id).map(j => jobOut(j, base)) }));
    }
    if (name === 'list_unpaid_invoices') {
      const owed = openJobs().filter(unpaid);
      return { total_owed: money(owed.reduce((x, j) => x + (j.invoice_cents || 0), 0)), jobs: owed.map(j => Object.assign(jobOut(j, base), { days_since_ready: daysSince(j.ready_at) })) };
    }
    if (name === 'list_new_enquiries') return db.prepare("SELECT id,created,name,email,phone,product,message FROM enquiries WHERE status='new' ORDER BY id DESC LIMIT 50").all().map(e => ({ id: e.id, received: melb(e.created), name: e.name, email: e.email, phone: e.phone, about: e.product, message: e.message, link: `${base}/admin/enquiry/${e.id}` }));
    if (name === 'lookup_caller') {
      const cu = db.prepare('SELECT * FROM customers').all().find(r => samePhone(r.phone, a.phone));
      if (!cu) return { known_caller: false, guidance: 'This number is not on any customer record. Take their name, number and email. Do not read out any invoice or balance; offer to email it to the address on file.' };
      const jobs = db.prepare(JOBQ + ' WHERE j.customer_id=? ORDER BY j.id DESC LIMIT 5').all(cu.id), owed = jobs.filter(j => unpaid(j) && j.invoice_cents != null);
      const latest = jobs[0];
      return { known_caller: true, name: cu.name, organisation: cu.org, latest_jobs: jobs.map(j => ({ title: j.title, stage: j.stage, due: j.due || undefined })),
        likely_reason: latest ? (latest.stage === 'ready' ? 'Probably calling about collecting: ' + latest.title : latest.stage === 'proof sent' ? 'Probably calling about the proof for: ' + latest.title : 'Latest job: ' + latest.title + ' (' + latest.stage + ')') : 'No jobs on record.',
        balance_owed: money(owed.reduce((x, j) => x + j.invoice_cents, 0)), unpaid_invoices: owed.map(j => ({ invoice: j.invoice_no, amount: money(j.invoice_cents), for: j.title, pay_link: payLink(base, j) })) };
    }
    return null;
  }
  async function mcp(req, res, p) {
    const tok = E.MCP_TOKEN || '';
    if (limited('mcp:' + ipOf(req), 120, 60e3)) return json(res, 429, { error: 'slow down' });
    if (tok.length < 24 || !safeEq(p.slice(5), tok)) return json(res, 404, { error: 'not found' });
    if (req.method !== 'POST') return send(res, 405, '', { Allow: 'POST' });
    let msg; try { msg = JSON.parse((await readBody(req)).toString()); } catch { return json(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
    const base = siteBase() || baseUrl(req);
    const one = m => {
      if (!m || m.id === undefined || m.id === null) return null;                    // notifications need no answer
      const ok = result => ({ jsonrpc: '2.0', id: m.id, result });
      if (m.method === 'initialize') return ok({ protocolVersion: (m.params && m.params.protocolVersion) || '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'Weis Printing', version: '1' }, instructions: (canWrite() ? 'Weis Printing jobs, customers and website enquiries. You can read everything, and add jobs, notes and artwork versions and move jobs between stages. You cannot email anyone, mark anything paid or change money.' : 'Read-only view of Weis Printing jobs, customers and website enquiries.') + ' Amounts are Australian dollars.' });
      if (m.method === 'ping') return ok({});
      if (m.method === 'tools/list') return ok({ tools: canWrite() ? TOOLS.concat(WRITE_TOOLS) : TOOLS });
      if (m.method === 'tools/call') {
        const out = callTool(m.params && m.params.name, m.params && m.params.arguments, base);
        if (out === null) return { jsonrpc: '2.0', id: m.id, error: { code: -32602, message: 'Unknown tool' } };
        return ok({ content: [{ type: 'text', text: JSON.stringify(out, null, 1) }] });
      }
      return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } };
    };
    const out = Array.isArray(msg) ? msg.map(one).filter(Boolean) : one(msg);
    if (!out || (Array.isArray(out) && !out.length)) { res.writeHead(202); return res.end(); }
    json(res, 200, out);
  }

  return { route, onPaid, dashCards, mcp, TOOLS, WRITE_TOOLS, callTool, writeTool };
};
