// Weis Printing open items: the specific things holding a job up, and whose turn each one is.
// An item is one question, one missing detail, one change request, or one proof waiting for approval.
// It is always either waiting on the customer or waiting on Weis Printing, until it is closed.
//  - staff see and work them on the job page and on the dashboard
//  - the customer sees the ones meant for them on their order page and answers there
// The job's stage says where it is in production; the open items say what it is waiting for.
// A customer is only emailed when a staff member presses the button to send that one email.
'use strict';

module.exports = function (d) {
  const { db, esc, clean, melb, now, sendMail, sendTo, baseUrl, isEmail, csrfOf, money, order, dashCards, inbox, shell } = d;
  const IC = shell.ICON, AV = shell.avatar, SL = shell.slug;
  db.exec(`
CREATE TABLE IF NOT EXISTS items(
  id INTEGER PRIMARY KEY AUTOINCREMENT, job_id INTEGER NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'question',
  title TEXT NOT NULL, turn TEXT NOT NULL DEFAULT 'us', status TEXT NOT NULL DEFAULT 'open', visible INTEGER NOT NULL DEFAULT 1, mailed_at TEXT, closed_at TEXT);
CREATE TABLE IF NOT EXISTS item_msgs(id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, at TEXT NOT NULL, side TEXT NOT NULL, name TEXT DEFAULT '', text TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS items_job ON items(job_id);
CREATE INDEX IF NOT EXISTS items_open ON items(status, turn);
CREATE INDEX IF NOT EXISTS item_msgs_item ON item_msgs(item_id);`);

  const log = (jobId, who, text) => { db.prepare('INSERT INTO job_events(job_id,at,who,text) VALUES(?,?,?,?)').run(jobId, now(), who || '', text); db.prepare('UPDATE jobs SET updated=? WHERE id=?').run(now(), jobId); };
  const short = t => { const s = String(t).split('\n')[0].trim(); return s.length > 90 ? s.slice(0, 87) + '...' : s; };
  const days = iso => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 864e5));
  const waited = iso => { const n = days(iso); return n === 0 ? 'today' : n === 1 ? 'since yesterday' : n + ' days'; };
  const nl = t => esc(t).replace(/\n/g, '<br>');
  const msgsOf = id => db.prepare('SELECT * FROM item_msgs WHERE item_id=? ORDER BY id').all(id);
  const itemsOf = jobId => db.prepare("SELECT * FROM items WHERE job_id=? ORDER BY status='closed', CASE turn WHEN 'us' THEN 0 ELSE 1 END, updated DESC").all(jobId);

  function add(jobId, o) {
    const text = clean(o.text, 3000), t = now();
    const id = Number(db.prepare('INSERT INTO items(job_id,created,updated,kind,title,turn,visible) VALUES(?,?,?,?,?,?,?)').run(jobId, t, t, o.kind || 'question', clean(o.title, 120) || short(text), o.turn === 'customer' ? 'customer' : 'us', o.visible === 0 ? 0 : 1).lastInsertRowid);
    if (text) db.prepare('INSERT INTO item_msgs(item_id,at,side,name,text) VALUES(?,?,?,?,?)').run(id, t, o.side || 'staff', clean(o.name, 120), text);
    return id;
  }
  function say(it, side, name, text, turn) {
    db.prepare('INSERT INTO item_msgs(item_id,at,side,name,text) VALUES(?,?,?,?,?)').run(it.id, now(), side, clean(name, 120), clean(text, 3000));
    db.prepare("UPDATE items SET turn=?, updated=?, status='open', closed_at=NULL WHERE id=?").run(turn, now(), it.id);
  }
  const close = id => db.prepare("UPDATE items SET status='closed', closed_at=?, updated=? WHERE id=? AND status='open'").run(now(), now(), id);

  // ---------- what the proof steps do to items (called from orderlink.js and the job page) ----------
  function proofUploaded(jobId, n, note) {
    db.prepare("SELECT id FROM items WHERE job_id=? AND status='open' AND kind IN ('proof','change')").all(jobId).forEach(x => close(x.id));   // a new proof answers the old one and the changes asked for
    add(jobId, { kind: 'proof', title: `Proof version ${n} to approve`, turn: 'customer', text: note || `Proof version ${n} is ready to check.`, side: 'staff', name: 'Weis Printing' });
  }
  function approved(jobId) { db.prepare("SELECT id FROM items WHERE job_id=? AND status='open' AND kind IN ('proof','change')").all(jobId).forEach(x => close(x.id)); }
  function changes(jobId, n, text, name) {
    db.prepare("SELECT id FROM items WHERE job_id=? AND status='open' AND kind='proof'").all(jobId).forEach(x => close(x.id));
    add(jobId, { kind: 'change', title: `Changes to proof version ${n}`, turn: 'us', text, side: 'customer', name });
  }

  // ---------- one line per job for the board ----------
  function summary() {
    const m = new Map();
    db.prepare("SELECT job_id, turn, COUNT(*) n, MIN(updated) oldest FROM items WHERE status='open' GROUP BY job_id, turn").all().forEach(r => { const o = m.get(r.job_id) || { us: 0, customer: 0 }; o[r.turn] = r.n; o[r.turn + 'Since'] = r.oldest; m.set(r.job_id, o); });
    return m;
  }
  function badge(o) {
    if (!o) return '';
    return (o.us ? `<u class="tn us">Needs our reply${o.us > 1 ? ' · ' + o.us : ''}</u>` : '') + (o.customer ? `<u class="tn cu">Waiting on customer${o.customer > 1 ? ' · ' + o.customer : ''}</u>` : '');
  }

  const CSS = `<style>.tn{display:inline-block;text-decoration:none;font-size:.72rem;font-weight:700;border-radius:20px;padding:.08rem .6rem;margin:.35rem .3rem 0 0}.tn.us{background:#FEF3C7;color:#92400E}.tn.cu{background:#E0F2FE;color:#075985}.tn.cl{background:#E9EEF2;color:#64748b}
.it{border:1px solid #E2E8F0;border-radius:10px;margin:.6rem 0;background:#fff;overflow:hidden}.it[open]{border-color:#94A3B8;box-shadow:0 2px 10px rgba(15,23,42,.06)}.it.us{border-left:5px solid #F59E0B}.it.cu{border-left:5px solid #38BDF8}.it.cl{border-left:5px solid #CBD5E1;opacity:.8}
.it summary{list-style:none;cursor:pointer;padding:.7rem .9rem;display:flex;gap:.7rem;align-items:center;flex-wrap:wrap}.it summary::-webkit-details-marker{display:none}.it summary:hover{background:#F8FAFC}
.it summary b{flex:1;min-width:180px;font-size:.95rem}.it summary span{font-size:.8rem;color:#64748b}.it summary span.old{color:#B91C1C;font-weight:700}.it .in{padding:.2rem .9rem .9rem;border-top:1px solid #F1F5F9}
.msg{margin:.6rem 0;max-width:88%;padding:.55rem .75rem;border-radius:12px;font-size:.9rem;background:#F1F5F9}.msg.customer{margin-left:auto;background:#CCFBF1}.msg small{display:block;color:#64748b;font-size:.74rem;margin-bottom:.15rem}
.it textarea{width:100%;box-sizing:border-box;min-height:64px;padding:.5rem .6rem;border:1px solid #cbd5e1;border-radius:8px;font:inherit;margin:.4rem 0}.it .row button{font-size:.84rem;padding:.4rem .8rem}</style>`;

  // One item as an expandable row: the thread, a reply box, and what to do next. Used on the job page and the dashboard.
  function row(it, j, s, back, withJob) {
    const ms = msgsOf(it.id), cls = it.status === 'closed' ? 'cl' : it.turn === 'us' ? 'us' : 'cu', csrf = `<input type="hidden" name="csrf" value="${csrfOf(s)}"><input type="hidden" name="item" value="${it.id}"><input type="hidden" name="back" value="${back}">`;
    const state = it.status === 'closed' ? '<u class="tn cl">Closed</u>' : it.turn === 'us' ? '<u class="tn us">Needs our reply</u>' : '<u class="tn cu">Waiting on customer</u>';
    const age = it.status === 'closed' ? 'closed ' + melb(it.closed_at) : `<span class="${days(it.updated) >= 3 ? 'old' : ''}">waiting ${waited(it.updated)}</span>`;
    const act = `/admin/job/${it.job_id}`;
    const canMail = it.status === 'open' && it.turn === 'customer' && it.visible && isEmail(j.cemail);
    return `<details class="it ${cls}" id="item-${it.id}" data-who="${esc(j.assigned || '')}"><summary>${state}<b>${esc(it.title)}</b>${withJob ? `<span>${esc(j.title)} · ${esc(j.cname)}</span>` : ''}${it.visible ? '' : '<span>staff only</span>'}<span>${age}</span></summary><div class="in">
${ms.map(m => `<div class="msg ${m.side}"><small>${m.side === 'customer' ? esc(m.name || 'Customer') : esc(m.name || 'Weis Printing')} · ${melb(m.at)}</small>${nl(m.text)}</div>`).join('')}
${it.status === 'closed' ? `<form method="post" action="${act}" class="row">${csrf}<input type="hidden" name="action" value="item_reopen"><button class="ghost">Reopen</button>${withJob ? `<a href="${act}#items">Open the job</a>` : ''}</form>`
      : `<form method="post" action="${act}">${csrf}<textarea name="text" maxlength="3000" placeholder="${it.turn === 'us' ? 'Write the answer, or note what was agreed' : 'Add to this, or note what the customer said by phone'}"></textarea>
<div class="row">${it.visible ? '<button name="action" value="item_reply_customer">Reply, pass to the customer</button>' : ''}<button name="action" value="item_reply_us" class="ghost">Add a note, keep it with us</button><button name="action" value="item_close" class="ghost">Close, it is settled</button>${withJob ? `<a href="${act}#items" style="font-size:.85rem">Open the job</a>` : ''}</div></form>
${canMail ? `<form method="post" action="${act}" class="row" style="margin-top:.6rem">${csrf}<input type="hidden" name="action" value="item_mail"><button class="ghost" title="Sends one email to ${esc(j.cemail)} with this question and a link to answer it">Email this to the customer</button><span style="font-size:.8rem;color:#64748b">${it.mailed_at ? 'Emailed ' + melb(it.mailed_at) : 'Not emailed yet. They also see it on their order page.'}</span></form>` : ''}`}</div></details>`;
  }

  // ---------- staff: the card on the job page ----------
  function staffCard(j, s) {
    const all = itemsOf(j.id), open = all.filter(x => x.status === 'open'), shut = all.filter(x => x.status === 'closed');
    const csrf = `<input type="hidden" name="csrf" value="${csrfOf(s)}">`;
    return `${CSS}<div class="card" id="items"><h2 style="margin-top:0">Open items ${badge({ us: open.filter(x => x.turn === 'us').length, customer: open.filter(x => x.turn === 'customer').length })}</h2>
<p style="font-size:.85rem;color:#64748b;margin:0 0 .4rem">One line for each thing this job is waiting on: a question, a missing detail, a change. Each is either with the customer or with us until it is closed.</p>
${open.map(it => row(it, j, s, 'job', false)).join('') || '<p style="color:#64748b">Nothing is holding this job up.</p>'}
<form method="post" action="/admin/job/${j.id}" style="margin-top:1rem;border-top:1px solid #E9EEF2;padding-top:.9rem">${csrf}<input type="hidden" name="action" value="item_new"><input type="hidden" name="back" value="job">
<label>Add an item <textarea name="text" maxlength="3000" required placeholder="e.g. Which spelling of the surname do you want on the invitation?" style="min-height:64px"></textarea></label>
<div class="row" style="margin-top:.5rem"><button name="kind" value="ask">Ask the customer</button><button name="kind" value="us" class="ghost">Something we need to do</button><button name="kind" value="private" class="ghost">Staff-only note to follow up</button></div>
<p style="font-size:.8rem;color:#64748b;margin:.4rem 0 0">"Ask the customer" shows on their order page, where they can answer. Nothing is emailed unless you press the email button on the item.</p></form>
${shut.length ? `<details style="margin-top:.9rem"><summary style="cursor:pointer;font-size:.88rem;color:#475569">Closed items (${shut.length})</summary>${shut.map(it => row(it, j, s, 'job', false)).join('')}</details>` : ''}</div>`;
  }

  // POST from the job page or the dashboard. Returns where to go next.
  async function staffPost(j, f, s, req) {
    const a = f.get('action'), text = clean(f.get('text'), 3000), who = s.email, back = f.get('back') === 'dash' ? '/admin' : `/admin/job/${j.id}#items`;
    if (a === 'item_new') {
      if (!text) return back;
      const kind = f.get('kind');
      const id = add(j.id, { kind: kind === 'ask' ? 'question' : 'task', turn: kind === 'ask' ? 'customer' : 'us', visible: kind === 'ask' ? 1 : 0, text, side: 'staff', name: who });
      log(j.id, who, (kind === 'ask' ? 'Asked the customer: ' : 'Item added: ') + short(text));
      return f.get('back') === 'dash' ? back : `/admin/job/${j.id}#item-${id}`;
    }
    const it = db.prepare('SELECT * FROM items WHERE id=? AND job_id=?').get(+f.get('item'), j.id);
    if (!it) return back;
    if (a === 'item_reply_customer' && it.visible) { if (text) { say(it, 'staff', who, text, 'customer'); log(j.id, who, `Replied on "${it.title}", now waiting on the customer`); } }
    else if (a === 'item_reply_us' || a === 'item_reply_customer') { if (text) { say(it, 'staff', who, text, 'us'); log(j.id, who, `Note on "${it.title}"`); } }
    else if (a === 'item_close') { if (text) say(it, 'staff', who, text, it.turn); close(it.id); log(j.id, who, `Closed: ${it.title}`); }
    else if (a === 'item_reopen') { db.prepare("UPDATE items SET status='open', closed_at=NULL, turn='us', updated=? WHERE id=?").run(now(), it.id); log(j.id, who, `Reopened: ${it.title}`); }
    else if (a === 'item_mail' && it.status === 'open' && it.visible && isEmail(j.cemail)) {
      const link = order().linkFor(j, baseUrl(req), who), last = msgsOf(it.id).filter(m => m.side === 'staff').pop(), first = String(j.cname).trim().split(/\s+/)[0];
      const ok = await sendTo(j.cemail, `A question about your Weis Printing order`, `Hi ${first},\n\nWe have a question about your order (${j.title}):\n\n${last ? last.text : it.title}\n\nYou can answer on your order page:\n${link}\n\nOr call us on 0414 332 990.\n\nThank you,\nWeis Printing`);
      if (ok) db.prepare('UPDATE items SET mailed_at=? WHERE id=?').run(now(), it.id);
      log(j.id, who, ok ? `Emailed the customer about "${it.title}"` : `Could not email the customer about "${it.title}" (email is not set up)`);
    }
    return back;
  }

  // ---------- customer: the section on their order page ----------
  function customerHtml(j, base) {
    const list = db.prepare("SELECT * FROM items WHERE job_id=? AND visible=1 AND kind!='proof' AND (status='open' OR closed_at>?) ORDER BY status='closed', CASE turn WHEN 'customer' THEN 0 ELSE 1 END, updated DESC").all(j.id, new Date(Date.now() - 14 * 864e5).toISOString());
    const one = it => {
      const ms = msgsOf(it.id), mine = it.status === 'open' && it.turn === 'customer';
      return `<div class="q ${it.status === 'closed' ? 'shut' : mine ? 'mine' : ''}"><div class="qs">${it.status === 'closed' ? 'Sorted' : mine ? 'Waiting for your answer' : 'With Weis Printing. We will reply here.'}</div>
${ms.map(m => `<div class="qm ${m.side}"><small>${m.side === 'customer' ? 'You' : 'Weis Printing'} · ${melb(m.at)}</small>${nl(m.text)}</div>`).join('')}
${it.status === 'open' ? `<form method="post" action="${base}/item"><input type="hidden" name="item" value="${it.id}"><textarea name="text" maxlength="3000" required placeholder="${mine ? 'Type your answer' : 'Add something'}"></textarea><p style="margin:.5rem 0 0"><button${mine ? '' : ' class="ghost"'}>${mine ? 'Send answer' : 'Send'}</button></p></form>` : ''}</div>`;
    };
    return `<style>.q{border:1px solid #E2E8F0;border-radius:12px;padding:.8rem .9rem;margin:.7rem 0}.q.mine{border-color:#0F766E;box-shadow:0 0 0 3px #CCFBF1}.q.shut{opacity:.7}.qs{font-size:.78rem;font-weight:700;color:#64748B;text-transform:uppercase;letter-spacing:.04em}.q.mine .qs{color:#0F766E}
.qm{margin:.55rem 0;padding:.5rem .7rem;border-radius:10px;background:#F1F5F9;max-width:92%}.qm.customer{background:#CCFBF1;margin-left:auto}.qm small{display:block;font-size:.74rem;color:#64748B}</style>
<div class="card" id="questions"><h2>Questions and messages</h2>${list.map(one).join('')}
<form method="post" action="${base}/item" style="margin-top:${list.length ? '1rem' : '0'}"><label>${list.length ? 'Something else about this order?' : 'Have a question about this order? Ask it here and we will reply on this page.'}<textarea name="text" maxlength="3000" required></textarea></label><p style="margin:.6rem 0 0"><button class="ghost">Send to Weis Printing</button></p></form></div>`;
  }
  // Returns the word for the "done" banner.
  function customerPost(req, j, f) {
    const text = clean(f.get('text'), 3000), link = `${baseUrl(req)}/admin/job/${j.id}#items`;
    if (!text) return 'missing';
    const it = +f.get('item') ? db.prepare("SELECT * FROM items WHERE id=? AND job_id=? AND visible=1 AND status='open'").get(+f.get('item'), j.id) : null;
    if (+f.get('item') && !it) return 'stale';
    if (it) say(it, 'customer', j.cname, text, 'us'); else add(j.id, { kind: 'question', turn: 'us', text, side: 'customer', name: j.cname });
    log(j.id, 'customer, online', (it ? `Customer answered "${it.title}": ` : 'Customer asked: ') + text);
    sendMail(`${it ? 'Customer answered' : 'Customer question'}: ${j.title}`, `${j.cname} wrote on their order page for "${j.title}":\n\n${it ? 'About: ' + it.title + '\n\n' : ''}${text}\n\nOpen the job: ${link}`).catch(() => {});
    return 'sent';
  }

  // ---------- the staff dashboard ----------
  const JQ = 'SELECT j.*, c.name cname, c.email cemail, c.phone cphone FROM jobs j JOIN customers c ON c.id=j.customer_id';
  function dashboard(req, s, enqHtml) {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' }), wk = new Date(Date.now() + 7 * 864e5).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' });
    const nice = dd => new Date(dd + 'T12:00:00Z').toLocaleDateString('en-AU', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
    const jobs = db.prepare(JQ + " WHERE j.stage!='paid'").all().filter(j => s.can.all || (s.name && j.assigned === s.name)), byId = new Map(jobs.map(j => [j.id, j]));
    const open = db.prepare("SELECT * FROM items WHERE status='open' ORDER BY updated").all().filter(x => byId.has(x.job_id));
    const us = open.filter(x => x.turn === 'us'), cu = open.filter(x => x.turn === 'customer');
    const enq = db.prepare("SELECT * FROM enquiries WHERE status='new' ORDER BY id DESC LIMIT 8").all(), nEnq = db.prepare("SELECT COUNT(*) n FROM enquiries WHERE status='new'").get().n;
    const lateJ = j => j.due && j.due < today && !['ready', 'collected'].includes(j.stage);
    const due = jobs.filter(j => j.due && j.due <= wk && !['ready', 'collected'].includes(j.stage)).sort((a, b) => a.due.localeCompare(b.due));
    const ready = jobs.filter(j => j.stage === 'ready');
    const owed = jobs.filter(j => j.invoice_no).reduce((a, j) => a + (j.invoice_cents || 0), 0);
    const people = [...new Set(jobs.map(j => j.assigned).filter(Boolean))].sort();
    const STAGES = order().STAGES.filter(x => x !== 'paid');
    const mail = s.can.all && inbox && inbox() ? inbox().dash(s) : null;
    const tile = (href, n, label, kind, icon) => `<a class="tile k-${kind}${n ? '' : ' zero'}" href="${href}"><i>${IC[icon]}</i><b>${n}</b><span>${label}</span></a>`;
    const jrow = j => `<a class="jr" data-who="${esc(j.assigned || '')}" href="/admin/job/${j.id}">${AV(j.cname)}<span class="g"><b>${esc(j.title)}</b><span>${esc(j.cname)}</span></span><span class="st ${SL(j.stage)}">${esc(j.stage)}</span><i class="${lateJ(j) ? 'late' : ''}">${j.stage === 'ready' ? 'ready ' + waited(j.ready_at || j.updated) : (lateJ(j) ? 'Overdue, ' : 'Due ') + nice(j.due)}</i></a>`;
    const hello = String(s.email).split('@')[0].split(/[._]/)[0]; const hi = hello.charAt(0).toUpperCase() + hello.slice(1);
    const dateLine = new Date().toLocaleDateString('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'long', day: 'numeric', month: 'long' });
    return `${CSS}<style>main{max-width:1300px}.hd{display:flex;justify-content:space-between;align-items:end;gap:1rem;flex-wrap:wrap;margin-bottom:1rem}.hd h1{margin:0}.hd p{margin:.1rem 0 0;color:#64748b}.hd form{display:flex;gap:.4rem}.hd input{padding:.5rem .7rem;border:1px solid #cbd5e1;border-radius:8px;min-width:230px}
.btn{display:inline-block;background:#0F766E;color:#fff;text-decoration:none;border-radius:8px;padding:.5rem 1rem;font-size:.9rem;font-weight:600}button.ghost{background:#fff;color:#0F766E;border:1px solid #0F766E}.row{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(128px,1fr));gap:.8rem;margin-bottom:1.2rem}.tile{display:block;background:#fff;border:1px solid #E2E8F0;border-radius:14px;padding:.9rem 1rem;text-decoration:none;color:#0B1220;transition:transform .15s,box-shadow .15s}.tile:hover{transform:translateY(-2px);box-shadow:0 8px 20px rgba(15,23,42,.08)}
.tile b{display:block;font-size:1.9rem;line-height:1.1;font-family:Manrope,sans-serif}.tile span{font-size:.84rem;color:#475569}.tile.hot{background:#FFFBEB;border-color:#FCD34D}.tile.hot b{color:#B45309}.tile.zero b{color:#94A3B8}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:1.2rem;align-items:start}@media(max-width:1000px){.cols{grid-template-columns:1fr}}.pan{background:#fff;border:1px solid #E2E8F0;border-radius:14px;padding:1rem 1.1rem;margin-bottom:1.2rem}.pan h2{margin:0 0 .2rem;font-size:1.05rem;display:flex;align-items:center;gap:.5rem}.pan h2 em{font-style:normal;font-size:.8rem;background:#E9EEF2;border-radius:20px;padding:.05rem .6rem}.pan>p{margin:0 0 .5rem;font-size:.84rem;color:#64748b}
.none{padding:1rem;text-align:center;color:#64748b;background:#F8FAFC;border-radius:10px;font-size:.9rem}
.jr{display:flex;gap:.6rem;align-items:center;flex-wrap:wrap;padding:.55rem .2rem;border-bottom:1px solid #F1F5F9;text-decoration:none;color:#0B1220}.jr:last-child{border-bottom:0}.jr:hover{background:#F8FAFC}.jr b{flex:1;min-width:160px;font-size:.92rem}.jr span{font-size:.8rem;color:#64748b}.jr i{font-style:normal;font-size:.78rem;font-weight:700;color:#0F766E}.jr i.late{color:#B91C1C}
.pipe{display:flex;gap:.4rem;flex-wrap:wrap}.pipe a{flex:1;min-width:92px;text-align:center;text-decoration:none;color:#0B1220;background:#F1F5F9;border-radius:10px;padding:.55rem .3rem}.pipe a:hover{background:#CCFBF1}.pipe b{display:block;font-size:1.25rem}.pipe span{font-size:.74rem;color:#475569;text-transform:capitalize}.pipe a.z b{color:#94A3B8}
.who{display:flex;gap:.4rem;flex-wrap:wrap;margin-bottom:1rem}.who button{background:#fff;color:#334155;border:1px solid #CBD5E1;border-radius:20px;padding:.3rem .9rem;font-size:.84rem;font-weight:600}.who button.on{background:#0F766E;border-color:#0F766E;color:#fff}
.tile{position:relative;border:0;border-radius:20px;padding:1rem 1.1rem;box-shadow:var(--sh);overflow:hidden}.tile i{position:relative;z-index:1;display:inline-flex;width:2.3rem;height:2.3rem;border-radius:12px;align-items:center;justify-content:center;background:var(--tb);color:var(--tc);margin-bottom:.5rem}
.tile::after{content:"";position:absolute;right:-22px;top:-22px;width:84px;height:84px;border-radius:50%;background:var(--tb);opacity:.5}.tile b{position:relative;color:#101828}
.k-reply,.k-mail{--tb:#FEF3C7;--tc:#B45309}.k-cust{--tb:#E0F2FE;--tc:#0369A1}.k-enq{--tb:#EDE9FE;--tc:#6D28D9}.k-due{--tb:#FEE2E2;--tc:#B91C1C}.k-soon{--tb:#DBEAFE;--tc:#1D4ED8}.k-ready{--tb:#DCFCE7;--tc:#15803D}.k-money{--tb:#E2E8F0;--tc:#334155}
.tile.k-due b{color:#B91C1C}.tile.zero{box-shadow:none;background:#F8FAFC}.tile.zero i{background:#EEF2F6;color:#94A3B8}.tile.zero::after{background:#EEF2F6}.tile.zero b{color:#94A3B8}
.pan{border:0;border-radius:20px;box-shadow:var(--sh)}.pan h2 i{display:inline-flex;width:1.9rem;height:1.9rem;border-radius:10px;align-items:center;justify-content:center;background:var(--tb);color:var(--tc)}.pan h2 em{background:var(--tb);color:var(--tc);font-weight:700}
.jr{border-radius:12px;padding:.55rem .5rem;border-bottom:0}.jr .g{flex:1;min-width:150px}.jr .g b,.jr .g span{display:block}.jr span.st{color:var(--sc);font-size:.72rem}.jr span.ava{font-size:.72rem}
.pipe a{background:var(--sb);border-radius:14px}.pipe a b{color:var(--sc)}.pipe a:hover{background:var(--sb);filter:brightness(.96)}.pipe a.z{background:#F4F6F9}.pipe a.z b{color:#94A3B8}
.it{border-radius:14px}.none{border-radius:14px}.who button{border-radius:999px}</style>
<div class="hd"><div><h1>Hello ${esc(s.name ? String(s.name).split(' ')[0] : hi)}</h1><p>${dateLine}</p></div></div>
<div class="tiles">${tile('#reply', us.length, 'need our reply', 'reply', 'chat')}${mail ? tile('#mail', mail.n, 'emails to answer', 'mail', 'mail') : ''}${tile('#cust', cu.length, 'waiting on customers', 'cust', 'clock')}${s.can.all ? tile('#enq', nEnq, 'new enquiries', 'enq', 'inbox') : ''}${tile('#due', due.length, 'due in 7 days or overdue', due.some(lateJ) ? 'due' : 'soon', 'clock')}${tile('#ready', ready.length, 'ready to collect', 'ready', 'bag')}${s.can.money ? tile('/admin/jobs?view=unpaid', owed ? money(owed) : 0, 'invoiced, not yet paid', 'money', 'card') : ''}</div>
${people.length > 1 ? `<div class="who" id="who"><button type="button" class="on" data-w="">Everyone</button>${people.map(p => `<button type="button" data-w="${esc(p)}">${esc(p)}</button>`).join('')}</div>` : ''}
<div class="cols"><div>
<div class="pan k-reply" id="reply"><h2><i>${IC.chat}</i>Needs our reply <em>${us.length}</em></h2><p>The customer, or the job, is waiting on Weis Printing. Longest wait first. Click one to answer it here.</p>${us.map(it => row(it, byId.get(it.job_id), s, 'dash', true)).join('') || '<div class="none">Nothing is waiting on us.</div>'}</div>
${mail ? mail.panel : ''}
<div class="pan k-cust" id="cust"><h2><i>${IC.clock}</i>Waiting on customers <em>${cu.length}</em></h2><p>We asked, they have not answered. Red means three days or more, worth a call.</p>${cu.map(it => row(it, byId.get(it.job_id), s, 'dash', true)).join('') || '<div class="none">Nothing is waiting on a customer.</div>'}</div>
</div><div>
${!s.can.all ? '' : `<div class="pan k-enq" id="enq"><h2><i>${IC.inbox}</i>New enquiries <em>${nEnq}</em></h2><p>From the website, the help box and the phone. Open one to reply or turn it into a job.</p>${enq.map(e => `<a class="jr" href="/admin/enquiry/${e.id}">${AV(e.name)}<span class="g"><b>${esc(e.name)}</b><span>${esc(e.product || 'General enquiry')}</span></span><i>${melb(e.created)}</i></a>`).join('') || '<div class="none">No new enquiries.</div>'}${nEnq > enq.length ? `<p style="margin:.6rem 0 0"><a href="/admin/enquiries?status=new">See all ${nEnq}</a></p>` : ''}</div>`}
<div class="pan k-${due.some(lateJ) ? 'due' : 'soon'}" id="due"><h2><i>${IC.clock}</i>Due soon <em>${due.length}</em></h2><p>Jobs due in the next 7 days, and anything overdue.</p>${due.map(jrow).join('') || '<div class="none">Nothing due this week.</div>'}</div>
<div class="pan k-ready" id="ready"><h2><i>${IC.bag}</i>Ready to collect <em>${ready.length}</em></h2><p>Printed and waiting for the customer.</p>${ready.map(jrow).join('') || '<div class="none">Nothing waiting to be collected.</div>'}</div>
</div></div>
<div class="pan k-money"><h2><i>${IC.board}</i>Where every open job is</h2><p>Click a stage to see its jobs on the board.</p><div class="pipe">${STAGES.map(st => { const n = jobs.filter(j => j.stage === st).length; return `<a class="${SL(st)}${n ? '' : ' z'}" href="/admin/jobs#${SL(st)}"><b>${n}</b><span>${esc(st)}</span></a>`; }).join('')}</div></div>
${s.can.money ? dashCards() : ''}${enqHtml || ''}
<script>(function(){var w=document.getElementById('who');if(w)w.onclick=function(e){var b=e.target.closest('button');if(!b)return;[].forEach.call(w.children,function(x){x.className=x===b?'on':''});var v=b.getAttribute('data-w');[].forEach.call(document.querySelectorAll('[data-who]'),function(x){x.style.display=!v||x.getAttribute('data-who')===v?'':'none'})};
if(location.hash){var t=document.querySelector(location.hash);if(t&&t.tagName==='DETAILS')t.open=true}})()</script>`;
  }

  return { add, close, proofUploaded, approved, changes, summary, badge, staffCard, staffPost, customerHtml, customerPost, dashboard, CSS };
};
