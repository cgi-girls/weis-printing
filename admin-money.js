// Weis Printing admin: bills to pay (suppliers) and reports. Loaded by admin-jobs.js. Staff only.
'use strict';

module.exports = function (c) {
  const { db, esc, clean, money, now, melb, page, redirect, cents, niceDate, isDay, today, dayIn, JOBQ, unpaid, staff } = c;

  db.exec(`
CREATE TABLE IF NOT EXISTS suppliers(id INTEGER PRIMARY KEY AUTOINCREMENT, created TEXT NOT NULL, name TEXT NOT NULL, contact TEXT DEFAULT '', notes TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS bills(
  id INTEGER PRIMARY KEY AUTOINCREMENT, created TEXT NOT NULL, supplier_id INTEGER NOT NULL, ref TEXT DEFAULT '',
  amount_cents INTEGER NOT NULL, due TEXT DEFAULT '', paid_at TEXT, job_id INTEGER, note TEXT DEFAULT '');
`);
  const BILLQ = 'SELECT b.*, s.name sname, j.title jtitle FROM bills b JOIN suppliers s ON s.id=b.supplier_id LEFT JOIN jobs j ON j.id=b.job_id';
  const owedBills = () => db.prepare(BILLQ + " WHERE b.paid_at IS NULL ORDER BY CASE WHEN b.due='' THEN 1 ELSE 0 END, b.due, b.id").all();
  const sum = (list, k) => list.reduce((a, x) => a + (x[k] || 0), 0);
  const mday = iso => iso ? new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' }) : '';
  const CSS = `<style>.bars{display:grid;grid-template-columns:repeat(6,1fr);gap:.8rem;align-items:end;height:190px;margin:1rem 0 .3rem}.bars>div{display:flex;gap:3px;align-items:flex-end;height:100%;justify-content:center}
.bars i{display:block;width:26%;border-radius:4px 4px 0 0;min-height:2px}.b1{background:#38BDF8}.b2{background:#0F766E}.b3{background:#F472B6}
.barl{display:grid;grid-template-columns:repeat(6,1fr);gap:.8rem;text-align:center;font-size:.78rem;color:#5B6777}.key{display:flex;flex-wrap:wrap;gap:1rem;font-size:.82rem;color:#5B6777;margin-top:.8rem}.key i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:.35rem}
.how{font-size:.8rem;color:#5B6777;margin:-.6rem 0 1.2rem}.over{color:#B91C1C;font-weight:700}.two{display:grid;grid-template-columns:1fr 1fr;gap:1rem}@media(max-width:900px){.two{grid-template-columns:1fr}}</style>`;

  function dashCard() {
    const owed = owedBills();
    return `<a class="card" style="text-decoration:none;color:inherit" href="/admin/bills"><b>${money(sum(owed, 'amount_cents'))}</b>bills we still have to pay</a>`;
  }

  async function route(req, res, url, s, f, csrf) {
    const p = url.pathname;

    // ----- bills to pay -----
    if (p === '/admin/bills') {
      if (f) {
        const a = f.get('action');
        if (a === 'add') {
          const name = clean(f.get('supplier'), 120), amt = cents(f.get('amount'));
          if (name && amt) {
            const row = db.prepare('SELECT id FROM suppliers WHERE lower(name)=?').get(name.toLowerCase());
            const sid = row ? row.id : db.prepare('INSERT INTO suppliers(created,name) VALUES(?,?)').run(now(), name).lastInsertRowid;
            const jid = +String(f.get('job') || '').replace(/\D/g, '') || null;
            db.prepare('INSERT INTO bills(created,supplier_id,ref,amount_cents,due,job_id,note) VALUES(?,?,?,?,?,?,?)').run(now(), sid, clean(f.get('ref'), 60), amt, isDay(f.get('due')) ? f.get('due') : '', jid && db.prepare('SELECT id FROM jobs WHERE id=?').get(jid) ? jid : null, clean(f.get('note'), 500));
          }
        } else if (a === 'pay') db.prepare('UPDATE bills SET paid_at=? WHERE id=? AND paid_at IS NULL').run(now(), +f.get('id'));
        else if (a === 'unpay') db.prepare('UPDATE bills SET paid_at=NULL WHERE id=?').run(+f.get('id'));
        redirect(res, '/admin/bills' + (a === 'unpay' ? '?view=paid' : '')); return true;
      }
      const view = url.searchParams.get('view') || 'owed', owed = owedBills(), t = today();
      const overdue = owed.filter(b => b.due && b.due < t), week = owed.filter(b => b.due && b.due >= t && b.due <= dayIn(7 * 864e5));
      const rows = view === 'paid' ? db.prepare(BILLQ + ' WHERE b.paid_at IS NOT NULL ORDER BY b.paid_at DESC LIMIT 300').all() : owed;
      const names = db.prepare('SELECT name FROM suppliers ORDER BY name COLLATE NOCASE').all();
      page(res, 'Bills to pay', `${CSS}<h1>Bills to pay</h1>
<div class="stats"><div class="card"><b>${money(sum(owed, 'amount_cents'))}</b>owed to suppliers (${owed.length} bill${owed.length === 1 ? '' : 's'})</div><div class="card"><b class="${overdue.length ? 'over' : ''}">${money(sum(overdue, 'amount_cents'))}</b>overdue</div><div class="card"><b>${money(sum(week, 'amount_cents'))}</b>due in the next 7 days</div></div>
<form class="card" method="post">${csrf}<input type="hidden" name="action" value="add"><h2 style="margin-top:0">Add a bill</h2><div class="grid2">
<label>Supplier <input name="supplier" required maxlength="120" list="sup" placeholder="e.g. paper supplier"><datalist id="sup">${names.map(x => `<option value="${esc(x.name)}">`).join('')}</datalist></label>
<label>Their invoice number <input name="ref" maxlength="60"></label>
<label>Amount ($, including GST) <input name="amount" required inputmode="decimal"></label>
<label>Due date <input type="date" name="due"></label>
<label>For job number (optional, so the job shows its cost) <input name="job" inputmode="numeric" placeholder="e.g. 12"></label>
<label>Note <input name="note" maxlength="500"></label></div><p><button>Add bill</button></p></form>
<div class="tabs"><a class="${view === 'owed' ? 'on' : ''}" href="/admin/bills">To pay</a><a class="${view === 'paid' ? 'on' : ''}" href="/admin/bills?view=paid">Paid</a></div>
<table><tr><th>Supplier</th><th>Their invoice</th><th>Amount</th><th>${view === 'paid' ? 'Paid' : 'Due'}</th><th>For</th><th></th></tr>${rows.map(b => `<tr><td>${esc(b.sname)}${b.note ? '<br><small>' + esc(b.note) + '</small>' : ''}</td><td>${esc(b.ref)}</td><td>${money(b.amount_cents)}</td><td>${view === 'paid' ? melb(b.paid_at) : (b.due ? `<span class="${b.due < t ? 'over' : ''}">${b.due < t ? 'Overdue: ' : ''}${niceDate(b.due)}</span>` : '')}</td><td>${b.job_id ? `<a href="/admin/job/${b.job_id}">${esc(b.jtitle || 'Job #' + b.job_id)}</a>` : ''}</td><td><form method="post" style="margin:0">${csrf}<input type="hidden" name="id" value="${b.id}"><input type="hidden" name="action" value="${view === 'paid' ? 'unpay' : 'pay'}"><button class="ghost" style="padding:.3rem .8rem;font-size:.8rem">${view === 'paid' ? 'Undo' : 'Mark as paid'}</button></form></td></tr>`).join('') || '<tr><td colspan="6">Nothing here.</td></tr>'}</table>`, s);
      return true;
    }

    // ----- reports -----
    if (p === '/admin/reports') {
      const r = url.searchParams.get('r') || 'month', t = today(), y = t.slice(0, 4), ym = t.slice(0, 7);
      const prevMonth = (() => { const d = new Date(ym + '-15T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
      const lastDay = k => { const d = new Date(k + '-01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.toISOString().slice(0, 10); };
      const RANGES = { month: ['This month', ym + '-01', t], last: ['Last month', prevMonth + '-01', lastDay(prevMonth)], q: ['Last 90 days', dayIn(-90 * 864e5), t], year: ['This year', y + '-01-01', t], all: ['All time', '0000-01-01', t] };
      const [label, from, to] = RANGES[r] || RANGES.month;
      const inR = iso => { const d = mday(iso); return !!d && d >= from && d <= to; };
      const jobs = db.prepare(JOBQ).all(), bills = db.prepare(BILLQ).all();
      const invoiced = jobs.filter(j => j.invoice_no && inR(j.invoiced_at)), received = jobs.filter(j => j.stage === 'paid' && inR(j.paid_at));
      const jobInv = new Set(jobs.map(j => j.invoice_no).filter(Boolean));
      const webOnly = db.prepare("SELECT * FROM payments WHERE status='paid'").all().filter(x => inR(x.paid_at) && !String(x.invoice).split(/[,;\s]+/).some(n => jobInv.has(n.trim())));
      const billsIn = bills.filter(b => inR(b.created)), billsPaid = bills.filter(b => inR(b.paid_at));
      const started = jobs.filter(j => inR(j.created)), readyIn = jobs.filter(j => inR(j.ready_at));
      const days = (a, b) => (new Date(b) - new Date(a)) / 864e5;
      const avg = list => list.length ? (list.reduce((a, x) => a + x, 0) / list.length).toFixed(1) + ' days' : 'No jobs yet';
      const toReady = readyIn.map(j => days(j.created, j.ready_at)), toPaid = received.filter(j => j.ready_at).map(j => days(j.ready_at, j.paid_at));
      const openJ = jobs.filter(j => j.stage !== 'paid'), owedUs = openJ.filter(unpaid), weOwe = bills.filter(b => !b.paid_at);
      // last six months
      const months = []; for (let i = 5; i >= 0; i--) { const d = new Date(ym + '-15T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - i); months.push(d.toISOString().slice(0, 7)); }
      const mk = (list, dateKey, amtKey) => months.map(m => list.filter(x => mday(x[dateKey]).slice(0, 7) === m).reduce((a, x) => a + (x[amtKey] || 0), 0));
      const s1 = mk(jobs.filter(j => j.invoice_no), 'invoiced_at', 'invoice_cents'), s2 = mk(jobs.filter(j => j.stage === 'paid'), 'paid_at', 'invoice_cents'), s3 = mk(bills, 'created', 'amount_cents');
      const top = Math.max(1, ...s1, ...s2, ...s3), h = v => Math.round(v / top * 100);
      const mname = m => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-AU', { month: 'short', timeZone: 'UTC' });
      // by customer and by staff
      const byCust = {}; invoiced.forEach(j => { (byCust[j.customer_id] = byCust[j.customer_id] || { name: j.cname, n: 0, v: 0 }); byCust[j.customer_id].n++; byCust[j.customer_id].v += j.invoice_cents || 0; });
      const custRows = Object.entries(byCust).sort((a, b) => b[1].v - a[1].v).slice(0, 10);
      const people = [...new Set(staff().concat(jobs.map(j => j.assigned || ''), ['']))];
      const staffRows = people.map(n => ({ n: n || 'Not set', open: openJ.filter(j => (j.assigned || '') === n).length, fin: received.filter(j => (j.assigned || '') === n).length })).filter(x => x.open || x.fin);
      // jobs with costs recorded
      const costed = jobs.filter(j => j.invoice_cents != null && inR(j.invoiced_at)).map(j => ({ j, cost: sum(bills.filter(b => b.job_id === j.id), 'amount_cents') })).filter(x => x.cost > 0);
      const stat = (n, text) => `<div class="card"><b>${n}</b>${text}</div>`;
      page(res, 'Reports', `${CSS}<h1>Reports</h1><div class="tabs">${Object.entries(RANGES).map(([k, v]) => `<a class="${k === (RANGES[r] ? r : 'month') ? 'on' : ''}" href="/admin/reports?r=${k}">${v[0]}</a>`).join('')}</div>
<h2>Money: ${esc(label.toLowerCase())}</h2><div class="stats">${stat(money(sum(invoiced, 'invoice_cents')), `invoiced (${invoiced.length} job${invoiced.length === 1 ? '' : 's'})`)}${stat(money(sum(received, 'invoice_cents')), `received (${received.length} job${received.length === 1 ? '' : 's'} paid)`)}${stat(money(sum(billsIn, 'amount_cents')), 'supplier bills entered')}${stat(money(sum(billsPaid, 'amount_cents')), 'supplier bills paid')}${webOnly.length ? stat(money(sum(webOnly, 'amount_cents')), 'paid on the website with no matching job') : ''}</div>
<p class="how">Invoiced counts a job on the day its invoice number was entered. Received counts a job's invoice amount on the day it was marked paid. Supplier bills are counted on the day they were typed in. Amounts include GST. The accounting system stays the official record.</p>
<h2>Right now</h2><div class="stats">${stat(money(sum(owedUs, 'invoice_cents')), `customers owe us (${owedUs.length} invoice${owedUs.length === 1 ? '' : 's'})`)}${stat(money(sum(weOwe, 'amount_cents')), `we owe suppliers (${weOwe.length} bill${weOwe.length === 1 ? '' : 's'})`)}${stat(openJ.length, 'open jobs')}</div>
<h2>Jobs: ${esc(label.toLowerCase())}</h2><div class="stats">${stat(started.length, 'jobs started')}${stat(received.length, 'jobs finished and paid')}${stat(avg(toReady), 'average from start to ready')}${stat(avg(toPaid), 'average from ready to paid')}</div>
<div class="card"><h2 style="margin-top:0">Last six months</h2><div class="bars">${months.map((m, i) => `<div title="${mname(m)}: invoiced ${money(s1[i])}, received ${money(s2[i])}, bills ${money(s3[i])}"><i class="b1" style="height:${h(s1[i])}%"></i><i class="b2" style="height:${h(s2[i])}%"></i><i class="b3" style="height:${h(s3[i])}%"></i></div>`).join('')}</div><div class="barl">${months.map((m, i) => `<div><b>${mname(m)}</b><br>${money(s1[i])}</div>`).join('')}</div>
<div class="key"><span><i class="b1"></i>Invoiced (figure shown)</span><span><i class="b2"></i>Received</span><span><i class="b3"></i>Supplier bills</span></div></div>
<div class="two"><div><h2>Biggest customers: ${esc(label.toLowerCase())}</h2><table><tr><th>Customer</th><th>Jobs invoiced</th><th>Invoiced</th></tr>${custRows.map(([id, x]) => `<tr><td><a href="/admin/customer/${id}">${esc(x.name)}</a></td><td>${x.n}</td><td>${money(x.v)}</td></tr>`).join('') || '<tr><td colspan="3">Nothing invoiced in this period.</td></tr>'}</table></div>
<div><h2>By staff member</h2><table><tr><th>Looked after by</th><th>Open now</th><th>Finished: ${esc(label.toLowerCase())}</th></tr>${staffRows.map(x => `<tr><td>${esc(x.n)}</td><td>${x.open}</td><td>${x.fin}</td></tr>`).join('') || '<tr><td colspan="3">No jobs yet.</td></tr>'}</table></div></div>
<h2>Jobs with supplier costs recorded: ${esc(label.toLowerCase())}</h2><table><tr><th>Job</th><th>Invoiced</th><th>Supplier bills</th><th>Left over</th></tr>${costed.map(x => `<tr><td><a href="/admin/job/${x.j.id}">${esc(x.j.title)}</a><br><small>${esc(x.j.cname)}</small></td><td>${money(x.j.invoice_cents)}</td><td>${money(x.cost)}</td><td><b>${money(x.j.invoice_cents - x.cost).replace('$-', '-$')}</b></td></tr>`).join('') || '<tr><td colspan="4">Link a supplier bill to a job number to see what each job really made.</td></tr>'}</table>
<p class="how" style="margin-top:.8rem">"Left over" is the invoice amount minus the supplier bills linked to that job. It does not include labour, rent or other running costs.</p>`, s);
      return true;
    }
    return false;
  }
  return { route, dashCard };
};
