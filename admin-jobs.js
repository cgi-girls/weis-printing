// Weis Printing admin: jobs board and customers.
// Work in progress. Loaded by server.js only when DRAFT_FEATURES=1 (or in the local preview).
// Nothing here emails a customer by itself: the "ready" message is a draft the staff member sends from their own email.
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
  const { db, esc, clean, send, adminShell, readBody, safeEq, csrfOf, melb, money, now, isEmail, baseUrl } = c;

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
CREATE INDEX IF NOT EXISTS jobs_stage ON jobs(stage);
CREATE INDEX IF NOT EXISTS jobs_customer ON jobs(customer_id);
`);

  const cents = v => { const n = Math.round(parseFloat(String(v == null ? '' : v).replace(/[^0-9.]/g, '')) * 100); return Number.isFinite(n) && n >= 0 ? n : null; };
  const dollars = n => n == null ? '' : (n / 100).toFixed(2);
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' });
  const niceDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }) : '';
  const digits = s => String(s || '').replace(/\D/g, '');
  const needsInvoice = j => (j.stage === 'ready' || j.stage === 'collected') && !j.invoice_no;
  const late = j => j.due && j.due < today() && !['ready', 'collected', 'paid'].includes(j.stage);
  const log = (jobId, who, text) => db.prepare('INSERT INTO job_events(job_id,at,who,text) VALUES(?,?,?,?)').run(jobId, now(), who || '', text);
  const tagClass = st => st === 'paid' ? 'paid' : st === 'ready' ? 'new' : '';
  const page = (res, title, body, s, code = 200) => send(res, code, adminShell(title, STYLE + body, s));
  const redirect = (res, to) => { res.writeHead(303, { Location: to }); res.end(); };

  const STYLE = `<style>main{max-width:1500px}h1 .btn,.btn{display:inline-block;background:#0F766E;color:#fff;text-decoration:none;border-radius:6px;padding:.45rem 1rem;font-size:.9rem;font-weight:600;margin-left:.6rem;vertical-align:middle}
.btn.ghost{background:#fff;color:#0F766E;border:1px solid #0F766E}
.board{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:.8rem;padding-bottom:1rem;align-items:start}
.col{background:#E9EEF2;border-radius:10px;padding:.6rem;min-height:120px}.col h3{margin:.1rem .3rem .6rem;font-size:.78rem;text-transform:uppercase;letter-spacing:.06em;display:flex;justify-content:space-between}
.col h3 span{background:#fff;border-radius:20px;padding:0 .55rem;font-weight:700}.col p{margin:.3rem;font-size:.78rem;color:#64748b}
.jc{display:block;background:#fff;border-radius:8px;padding:.65rem .75rem;margin-bottom:.5rem;text-decoration:none;color:#111827;box-shadow:0 1px 2px rgba(0,0,0,.08);border-left:4px solid #2DD4BF}
.jc b{display:block;font-size:.92rem}.jc span{display:block;font-size:.82rem;color:#475569}.jc small{display:block;font-size:.78rem;color:#64748b;margin-top:.25rem}
.jc.late{border-left-color:#DC2626}.jc.late small{color:#B91C1C;font-weight:700}.jc em{display:inline-block;margin-top:.35rem;font-style:normal;font-size:.72rem;font-weight:700;background:#FECACA;color:#7F1D1D;border-radius:20px;padding:.05rem .55rem}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:.8rem 1.2rem}.grid2 .wide{grid-column:1/-1}@media(max-width:700px){.grid2{grid-template-columns:1fr}}
label{display:block;font-size:.82rem;font-weight:600;color:#334155}label input,label select,label textarea{display:block;width:100%;box-sizing:border-box;margin-top:.25rem;padding:.5rem .6rem;border:1px solid #cbd5e1;border-radius:6px;font-weight:400}
.steps{display:flex;flex-wrap:wrap;gap:.35rem;margin:.6rem 0 1rem}.steps span{font-size:.75rem;padding:.2rem .7rem;border-radius:20px;background:#E9EEF2;color:#64748b}.steps span.done{background:#CCFBF1;color:#115E59}.steps span.on{background:#0F766E;color:#fff;font-weight:700}
.warn{border-left:5px solid #DC2626;background:#FEF2F2}.good{border-left:5px solid #0F766E;background:#F0FDFA}.row{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center}.row form{margin:0}
.hist{list-style:none;margin:0;padding:0}.hist li{padding:.5rem 0;border-bottom:1px solid #E9EEF2;font-size:.9rem}.hist small{color:#64748b;display:block}
button.ghost{background:#fff;color:#0F766E;border:1px solid #0F766E}.draft{background:#FEF9C3;border-radius:6px;padding:.4rem .8rem;font-size:.82rem;margin-bottom:1rem}</style>
<div class="draft">Jobs and customers are a work in progress. Only signed-in staff can see this.</div>`;

  function findOrMakeCustomer(f) {
    const name = clean(f.get('cname'), 120), email = clean(f.get('cemail'), 200).toLowerCase(), phone = clean(f.get('cphone'), 40), org = clean(f.get('corg'), 120);
    let row = null;
    if (isEmail(email)) row = db.prepare('SELECT * FROM customers WHERE lower(email)=?').get(email);
    if (!row && digits(phone).length >= 8) row = db.prepare('SELECT * FROM customers').all().find(x => digits(x.phone) === digits(phone)) || null;
    if (row) return row.id;
    if (!name) return null;
    return db.prepare('INSERT INTO customers(created,name,org,email,phone) VALUES(?,?,?,?,?)').run(now(), name, org, email, phone).lastInsertRowid;
  }

  function jobCard(j) {
    return `<a class="jc${late(j) ? ' late' : ''}" href="/admin/job/${j.id}"><b>${esc(j.title)}</b><span>${esc(j.cname)}${j.corg ? ' · ' + esc(j.corg) : ''}</span>${j.due ? `<small>${late(j) ? 'Overdue: was due ' : 'Due '}${niceDate(j.due)}</small>` : ''}${needsInvoice(j) ? '<em>Invoice not sent</em>' : ''}</a>`;
  }
  const JOBQ = 'SELECT j.*, c.name cname, c.org corg, c.email cemail, c.phone cphone FROM jobs j JOIN customers c ON c.id=j.customer_id';
  function jobTable(rows) {
    return `<table><tr><th>Job</th><th>Customer</th><th>Stage</th><th>Due</th><th>Invoice</th></tr>${rows.map(j => `<tr><td><a href="/admin/job/${j.id}">${esc(j.title)}</a></td><td>${esc(j.cname)}</td><td><span class="tag ${tagClass(j.stage)}">${esc(j.stage)}</span></td><td>${niceDate(j.due)}</td><td>${j.invoice_no ? esc(j.invoice_no) + (j.invoice_cents != null ? ' · ' + money(j.invoice_cents) : '') : (needsInvoice(j) ? '<span class="tag spam">not sent</span>' : '')}</td></tr>`).join('') || '<tr><td colspan="5">Nothing here yet.</td></tr>'}</table>`;
  }

  function jobForm(j, s, extra = '') {
    return `<form class="card" method="post"><input type="hidden" name="csrf" value="${csrfOf(s)}"><input type="hidden" name="action" value="save">${extra}
<div class="grid2">
<label class="wide">What is the job? <input name="title" required maxlength="160" value="${esc(j.title || '')}" placeholder="e.g. 150 bar mitzvah invitations"></label>
<label class="wide">Details (size, paper, quantity, wording, anything agreed) <textarea name="details">${esc(j.details || '')}</textarea></label>
<label>Needed by <input type="date" name="due" value="${esc(j.due || '')}"></label>
<label>Pick-up or delivery <select name="handover"><option value="pickup"${j.handover !== 'delivery' ? ' selected' : ''}>Pick-up</option><option value="delivery"${j.handover === 'delivery' ? ' selected' : ''}>Delivery</option></select></label>
<label>Quote amount ($) <input name="quote" inputmode="decimal" value="${esc(dollars(j.quote_cents))}"></label>
<label>Invoice number <input name="invoice_no" maxlength="60" value="${esc(j.invoice_no || '')}"></label>
<label>Invoice amount ($, including GST) <input name="invoice" inputmode="decimal" value="${esc(dollars(j.invoice_cents))}"></label>
</div><p><button>Save</button></p></form>`;
  }

  async function route(req, res, url, s) {
    const p = url.pathname;
    let f = null;
    if (req.method === 'POST') {
      f = new URLSearchParams((await readBody(req)).toString());
      if (!safeEq(f.get('csrf') || '', csrfOf(s))) { page(res, 'Error', '<div class="card">This form expired. Go back and try again.</div>', s, 403); return true; }
    }

    // ----- board -----
    if (p === '/admin/jobs') {
      const view = url.searchParams.get('view') || 'board';
      const tabs = `<div class="tabs"><a class="${view === 'board' ? 'on' : ''}" href="/admin/jobs">Board</a><a class="${view === 'list' ? 'on' : ''}" href="/admin/jobs?view=list">Open jobs as a list</a><a class="${view === 'invoice' ? 'on' : ''}" href="/admin/jobs?view=invoice">Invoice not sent</a><a class="${view === 'done' ? 'on' : ''}" href="/admin/jobs?view=done">Finished</a></div>`;
      const head = `<h1>Jobs <a class="btn" href="/admin/job/new">+ New job</a></h1>${tabs}`;
      if (view === 'done') { page(res, 'Jobs', head + jobTable(db.prepare(JOBQ + " WHERE j.stage='paid' ORDER BY j.updated DESC LIMIT 300").all()), s); return true; }
      const open = db.prepare(JOBQ + " WHERE j.stage!='paid' ORDER BY CASE WHEN j.due='' THEN 1 ELSE 0 END, j.due, j.id").all();
      if (view === 'list') { page(res, 'Jobs', head + jobTable(open), s); return true; }
      if (view === 'invoice') { page(res, 'Jobs', head + '<p>These jobs are printed but have no invoice number recorded.</p>' + jobTable(open.filter(needsInvoice)), s); return true; }
      const board = `<div class="board">${STAGES.filter(x => x !== 'paid').map(st => { const list = open.filter(j => j.stage === st); return `<div class="col"><h3>${esc(st)} <span>${list.length}</span></h3>${list.map(jobCard).join('') || `<p>${esc(STAGE_HELP[st])}</p>`}</div>`; }).join('')}</div>`;
      page(res, 'Jobs', head + board, s); return true;
    }

    // ----- new job -----
    if (p === '/admin/job/new') {
      if (f) {
        const cid = findOrMakeCustomer(f), title = clean(f.get('title'), 160);
        if (!cid || !title) { page(res, 'New job', '<div class="card warn">A job needs a customer name and a title. Go back and fill those in.</div>', s, 400); return true; }
        const enq = +f.get('enquiry_id') || null;
        const id = db.prepare('INSERT INTO jobs(created,updated,customer_id,title,details,stage,due,handover,quote_cents,invoice_no,invoice_cents,enquiry_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(now(), now(), cid, title, clean(f.get('details'), 5000), 'enquiry', /^\d{4}-\d{2}-\d{2}$/.test(f.get('due') || '') ? f.get('due') : '', f.get('handover') === 'delivery' ? 'delivery' : 'pickup', cents(f.get('quote')), clean(f.get('invoice_no'), 60), cents(f.get('invoice')), enq).lastInsertRowid;
        log(id, s.email, enq ? 'Job created from website enquiry #' + enq : 'Job created');
        if (enq) db.prepare("UPDATE enquiries SET status='in progress' WHERE id=? AND status IN ('new','replied','quoted')").run(enq);
        redirect(res, '/admin/job/' + id); return true;
      }
      let cu = { name: '', org: '', email: '', phone: '' }, j = {}, extra = '';
      const cq = +url.searchParams.get('customer'), eq = +url.searchParams.get('enquiry');
      if (cq) cu = db.prepare('SELECT * FROM customers WHERE id=?').get(cq) || cu;
      if (eq) { const e = db.prepare('SELECT * FROM enquiries WHERE id=?').get(eq); if (e) { cu = { name: e.name, org: '', email: e.email, phone: e.phone }; j = { title: e.product || '', details: e.message || '' }; extra = `<input type="hidden" name="enquiry_id" value="${eq}">`; } }
      extra += `<div class="grid2" style="margin-bottom:1rem"><label>Customer name <input name="cname" required maxlength="120" value="${esc(cu.name)}"></label><label>Business, school or shul (if any) <input name="corg" maxlength="120" value="${esc(cu.org)}"></label><label>Email <input name="cemail" type="email" value="${esc(cu.email)}"></label><label>Phone <input name="cphone" value="${esc(cu.phone)}"></label></div><p style="font-size:.82rem;color:#64748b;margin-top:-.4rem">If this email or phone already belongs to a customer, the job is added to that customer.</p>`;
      page(res, 'New job', '<p><a href="/admin/jobs">&larr; Jobs</a></p><h1>New job</h1>' + jobForm(j, s, extra), s); return true;
    }

    // ----- one job -----
    let m = p.match(/^\/admin\/job\/(\d+)$/);
    if (m) {
      const id = +m[1];
      let j = db.prepare(JOBQ + ' WHERE j.id=?').get(id);
      if (!j) { page(res, 'Not found', '<div class="card">No such job.</div>', s, 404); return true; }
      if (f) {
        const a = f.get('action');
        if (a === 'stage' && STAGES.includes(f.get('stage')) && f.get('stage') !== j.stage) {
          const st = f.get('stage');
          db.prepare('UPDATE jobs SET stage=?, updated=?, ready_at=COALESCE(ready_at,?), paid_at=? WHERE id=?').run(st, now(), st === 'ready' ? now() : null, st === 'paid' ? now() : j.paid_at, id);
          log(id, s.email, `Moved from "${j.stage}" to "${st}"`);
        } else if (a === 'save') {
          const title = clean(f.get('title'), 160) || j.title;
          db.prepare('UPDATE jobs SET title=?, details=?, due=?, handover=?, quote_cents=?, invoice_no=?, invoice_cents=?, updated=? WHERE id=?')
            .run(title, clean(f.get('details'), 5000), /^\d{4}-\d{2}-\d{2}$/.test(f.get('due') || '') ? f.get('due') : '', f.get('handover') === 'delivery' ? 'delivery' : 'pickup', cents(f.get('quote')), clean(f.get('invoice_no'), 60), cents(f.get('invoice')), now(), id);
          const inv = clean(f.get('invoice_no'), 60);
          if (inv && inv !== j.invoice_no) log(id, s.email, 'Invoice number recorded: ' + inv);
          else log(id, s.email, 'Details updated');
        } else if (a === 'note' && clean(f.get('note'), 2000)) {
          log(id, s.email, clean(f.get('note'), 2000));
          db.prepare('UPDATE jobs SET updated=? WHERE id=?').run(now(), id);
        }
        redirect(res, '/admin/job/' + id); return true;
      }
      const i = STAGES.indexOf(j.stage), next = STAGES[i + 1];
      const csrf = `<input type="hidden" name="csrf" value="${csrfOf(s)}">`;
      const steps = `<div class="steps">${STAGES.map((st, k) => `<span class="${k < i ? 'done' : k === i ? 'on' : ''}">${esc(st)}</span>`).join('')}</div>`;
      const move = `<div class="row">${next ? `<form method="post">${csrf}<input type="hidden" name="action" value="stage"><input type="hidden" name="stage" value="${esc(next)}"><button>Move to: ${esc(next)}</button></form>` : ''}
<form method="post" class="row">${csrf}<input type="hidden" name="action" value="stage"><select name="stage">${STAGES.map(st => `<option${st === j.stage ? ' selected' : ''}>${esc(st)}</option>`).join('')}</select><button class="ghost">Set stage</button></form></div>`;
      let alert = '';
      if (needsInvoice(j)) alert = `<div class="card warn"><b>This job is printed but no invoice has been recorded.</b><br>Send the invoice now, then enter its number and amount below. The customer can then pay online straight away.</div>`;
      else if ((j.stage === 'ready' || j.stage === 'collected') && j.invoice_no) {
        const link = `${baseUrl(req)}/pay?invoice=${encodeURIComponent(j.invoice_no)}${j.invoice_cents != null ? '&amount=' + dollars(j.invoice_cents) : ''}`;
        const first = String(j.cname).trim().split(/\s+/)[0];
        const msg = `Hi ${first},\n\nYour order (${j.title}) is ready${j.handover === 'delivery' ? ' and we will be in touch about delivery' : ' to collect from Weis Printing, 296 Orrong Road, Caulfield North'}.\n\nInvoice ${j.invoice_no}${j.invoice_cents != null ? ' for ' + money(j.invoice_cents) : ''} can be paid online here:\n${link}\n\nIf you have any questions, call us on 0414 332 990.\n\nThank you,\nWeis Printing`;
        alert = `<div class="card good"><b>Ready. Tell the customer.</b><p style="margin:.5rem 0">Payment link for this invoice: <a href="${esc(link)}">${esc(link)}</a></p>${isEmail(j.cemail) ? `<a class="btn" style="margin-left:0" href="mailto:${esc(j.cemail)}?subject=${encodeURIComponent('Your Weis Printing order is ready')}&body=${encodeURIComponent(msg)}">Open a ready-to-send email</a>` : '<span>No email on file for this customer. Call or text them.</span>'}<pre style="margin-top:.8rem;font-size:.85rem;color:#334155">${esc(msg)}</pre></div>`;
      }
      const hist = db.prepare('SELECT * FROM job_events WHERE job_id=? ORDER BY id DESC').all(id);
      page(res, j.title, `<p><a href="/admin/jobs">&larr; Jobs</a></p>
<div class="card"><h1 style="margin-top:0">${esc(j.title)} <span class="tag ${tagClass(j.stage)}">${esc(j.stage)}</span></h1>
<p><a href="/admin/customer/${j.customer_id}">${esc(j.cname)}</a>${j.corg ? ' · ' + esc(j.corg) : ''}${j.cphone ? ' · <a href="tel:' + esc(j.cphone) + '">' + esc(j.cphone) + '</a>' : ''}${j.cemail ? ' · <a href="mailto:' + esc(j.cemail) + '">' + esc(j.cemail) + '</a>' : ''}${j.due ? ` · <b${late(j) ? ' style="color:#B91C1C"' : ''}>${late(j) ? 'Overdue, was due' : 'Due'} ${niceDate(j.due)}</b>` : ''}${j.enquiry_id ? ` · <a href="/admin/enquiry/${j.enquiry_id}">Original enquiry</a>` : ''}</p>
${steps}<p style="font-size:.85rem;color:#64748b;margin-top:-.5rem">${esc(STAGE_HELP[j.stage] || '')}</p>${move}</div>
${alert}${jobForm(j, s)}
<div class="card"><h2 style="margin-top:0;font-size:1.05rem">Notes and history</h2><form method="post" class="row" style="margin-bottom:.8rem">${csrf}<input type="hidden" name="action" value="note"><input name="note" maxlength="2000" placeholder="Add a note, e.g. customer rang, wants gold foil" style="flex:1;min-width:220px;padding:.5rem .6rem;border:1px solid #cbd5e1;border-radius:6px"><button>Add note</button></form>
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
      const owing = jobs.filter(j => j.stage !== 'paid' && j.invoice_no && j.invoice_cents != null);
      const pays = isEmail(cu.email) ? db.prepare("SELECT * FROM payments WHERE lower(email)=? AND status='paid' ORDER BY id DESC LIMIT 50").all(cu.email.toLowerCase()) : [];
      page(res, cu.name, `<p><a href="/admin/customers">&larr; Customers</a></p><h1>${esc(cu.name)} <a class="btn" href="/admin/job/new?customer=${id}">+ New job for this customer</a></h1>
${owing.length ? `<div class="card warn"><b>Invoiced and not yet paid: ${money(owing.reduce((a, j) => a + j.invoice_cents, 0))}</b><br>${owing.map(j => `Invoice ${esc(j.invoice_no)} · ${money(j.invoice_cents)} · <a href="/admin/job/${j.id}">${esc(j.title)}</a>`).join('<br>')}</div>` : ''}
<form class="card" method="post"><input type="hidden" name="csrf" value="${csrfOf(s)}"><div class="grid2"><label>Name <input name="name" required value="${esc(cu.name)}"></label><label>Business, school or shul <input name="org" value="${esc(cu.org)}"></label><label>Email <input name="email" type="email" value="${esc(cu.email)}"></label><label>Phone <input name="phone" value="${esc(cu.phone)}"></label><label class="wide">Notes about this customer (only staff see these) <textarea name="notes">${esc(cu.notes)}</textarea></label></div><p><button>Save</button></p></form>
<h2>Jobs</h2>${jobTable(jobs)}
${pays.length ? `<h2>Paid online</h2><table><tr><th>When</th><th>Invoice</th><th>Amount</th></tr>${pays.map(r => `<tr><td>${melb(r.paid_at)}</td><td>${esc(r.invoice)}</td><td>${money(r.amount_cents)}</td></tr>`).join('')}</table>` : ''}`, s);
      return true;
    }
    return false;
  }

  // Called by the Stripe webhook when an online payment succeeds: close any job with that invoice number.
  function onPaid(invoiceText, amountCents) {
    for (const inv of String(invoiceText || '').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean)) {
      for (const j of db.prepare("SELECT id FROM jobs WHERE invoice_no=? AND stage!='paid'").all(inv)) {
        db.prepare("UPDATE jobs SET stage='paid', paid_at=?, updated=? WHERE id=?").run(now(), now(), j.id);
        log(j.id, 'website', `Paid online (${money(amountCents)} received for invoice ${invoiceText})`);
      }
    }
  }

  function dashCards() {
    const open = db.prepare("SELECT * FROM jobs WHERE stage!='paid'").all();
    const wk = new Date(Date.now() + 7 * 864e5).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' });
    return `<h2>Jobs</h2><div class="stats">
<a class="card" style="text-decoration:none;color:inherit" href="/admin/jobs"><b>${open.length}</b>open jobs</a>
<a class="card" style="text-decoration:none;color:inherit" href="/admin/jobs?view=list"><b>${open.filter(j => j.due && j.due <= wk && !['ready', 'collected'].includes(j.stage)).length}</b>due in the next 7 days</a>
<a class="card" style="text-decoration:none;color:inherit" href="/admin/jobs"><b>${open.filter(j => j.stage === 'ready').length}</b>ready, waiting for the customer</a>
<a class="card" style="text-decoration:none;color:inherit" href="/admin/jobs?view=invoice"><b>${open.filter(needsInvoice).length}</b>printed, invoice not sent</a></div>`;
  }

  return { route, onPaid, dashCards, navLinks: '<a href="/admin/jobs">Jobs</a><a href="/admin/customers">Customers</a>' };
};
