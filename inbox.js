// Weis Printing: the Emails page. Several Gmail inboxes in one list, each conversation matched to a customer and a job.
// It keeps a small copy of recent mail (who, subject, first line, how many attachments) so staff can see, per job and overall,
// which conversations are waiting on Weis Printing and which are waiting on the customer. The whole text of an email is
// fetched from Gmail only when someone presses "Show the whole email", and is not stored.
// Read-only: replies are written in Gmail itself ("Reply in Gmail"). Nothing here sends, deletes or changes an email.
//  - /admin/inbox                 the list, by tab; connect and disconnect inboxes
//  - POST /admin/inbox            attach to a job, no reply needed, not a customer email, check now
//  - /admin/inbox/body?m=<id>     the whole text of one email, fetched live
// An inbox connected as "customers only" keeps nothing about emails from people who are not customers in the dashboard.
'use strict';

module.exports = function (d) {
  const { db, esc, clean, melb, now, csrfOf, safeEq, readBody, adminShell, send, json, gmail, items, staffEmails, shell } = d;
  const oursNow = () => new Set(gmail.boxes().map(b => b.email).concat(staffEmails || []));
  db.exec(`
CREATE TABLE IF NOT EXISTS mails(id INTEGER PRIMARY KEY AUTOINCREMENT, box_id INTEGER NOT NULL, gid TEXT NOT NULL, thread TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL DEFAULT 0,
  out INTEGER NOT NULL DEFAULT 0, skip INTEGER NOT NULL DEFAULT 0, from_name TEXT DEFAULT '', from_email TEXT DEFAULT '', other TEXT DEFAULT '', subject TEXT DEFAULT '', snippet TEXT DEFAULT '', files INTEGER DEFAULT 0, UNIQUE(box_id, gid));
CREATE TABLE IF NOT EXISTS mail_threads(box_id INTEGER NOT NULL, thread TEXT NOT NULL, customer_id INTEGER, job_id INTEGER, pin INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0,
  done_at INTEGER NOT NULL DEFAULT 0, last_at INTEGER NOT NULL DEFAULT 0, last_out INTEGER NOT NULL DEFAULT 0, n INTEGER NOT NULL DEFAULT 0, subject TEXT DEFAULT '', other TEXT DEFAULT '', other_name TEXT DEFAULT '', PRIMARY KEY(box_id, thread));
CREATE INDEX IF NOT EXISTS mails_thread ON mails(box_id, thread);
CREATE INDEX IF NOT EXISTS mail_threads_job ON mail_threads(job_id);`);

  const Q = 'newer_than:21d -in:chats -in:spam -in:trash -in:drafts -category:promotions -category:social -category:forums';
  const NOISE = /^(no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|notifications?|newsletter|bounces?|alerts?)[^@]*@/i;
  const EMAILRE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
  const emails = s => (String(s || '').toLowerCase().match(EMAILRE) || []);
  const unent = s => String(s || '').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const addr = s => { const e = emails(s)[0] || ''; return { email: e, name: clean(String(s || '').replace(/<[^>]*>/g, '').replace(/"/g, '').trim(), 120) || e }; };
  const custByEmail = e => e ? db.prepare("SELECT * FROM customers WHERE lower(email)=? AND email!=''").get(String(e).toLowerCase()) : null;
  const label = email => String(email).split('@')[0];
  const KEYRE = /^(\d{1,9})\.([A-Za-z0-9_-]{4,40})$/;
  const jlog = (jobId, who, text) => db.prepare('INSERT INTO job_events(job_id,at,who,text) VALUES(?,?,?,?)').run(jobId, now(), who || '', text);

  // ---------- reading the inboxes ----------
  function store(mb, m, ours) {
    const from = addr(gmail.hdr(m, 'from')), tos = emails(gmail.hdr(m, 'to') + ',' + gmail.hdr(m, 'cc'));
    const out = (m.labelIds || []).includes('SENT') || from.email === mb.email ? 1 : 0;
    const other = out ? (tos.find(e => !ours.has(e)) || '') : (ours.has(from.email) ? '' : from.email);
    const thread = String(m.threadId || m.id), at = +m.internalDate || Date.now();
    const known = db.prepare('SELECT 1 FROM mail_threads WHERE box_id=? AND thread=?').get(mb.id, thread);
    if (mb.mode === 'customers' && !known && !custByEmail(other)) {            // not a customer: remember only that it was looked at
      db.prepare('INSERT OR IGNORE INTO mails(box_id,gid,at,skip) VALUES(?,?,?,1)').run(mb.id, String(m.id), at); return null;
    }
    db.prepare('INSERT OR IGNORE INTO mails(box_id,gid,thread,at,out,from_name,from_email,other,subject,snippet,files) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run(mb.id, String(m.id), thread, at, out, from.name, from.email, other, clean(gmail.hdr(m, 'subject'), 200) || '(no subject)', clean(unent(m.snippet), 300), gmail.attachments(m).length);
    return thread;
  }
  function refresh(boxId, thread) {
    const ms = db.prepare('SELECT * FROM mails WHERE box_id=? AND thread=? AND skip=0 ORDER BY at').all(boxId, thread);
    if (!ms.length) return;
    const last = ms[ms.length - 1], inc = ms.filter(x => !x.out).pop();
    const other = inc ? inc.other : (ms.map(x => x.other).filter(Boolean).pop() || ''), name = inc ? (inc.from_name || inc.other) : other;
    const subject = ms[0].subject.replace(/^((re|fwd?|fw)\s*:\s*)+/i, '') || '(no subject)';
    if (db.prepare('SELECT 1 FROM mail_threads WHERE box_id=? AND thread=?').get(boxId, thread))
      db.prepare('UPDATE mail_threads SET last_at=?, last_out=?, n=?, other=?, other_name=? WHERE box_id=? AND thread=?').run(last.at, last.out, ms.length, other, name, boxId, thread);
    else db.prepare('INSERT INTO mail_threads(box_id,thread,hidden,last_at,last_out,n,subject,other,other_name) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(boxId, thread, (!other || NOISE.test(other)) && !custByEmail(other) ? 1 : 0, last.at, last.out, ms.length, subject, other, name);
  }
  async function syncBox(mb) {
    const l = await gmail.api(mb, '/messages?maxResults=100&q=' + encodeURIComponent(Q));
    const have = new Set(db.prepare('SELECT gid FROM mails WHERE box_id=?').all(mb.id).map(x => x.gid));
    const ids = (l.messages || []).map(x => String(x.id)).filter(id => !have.has(id));
    const ours = oursNow(), touched = new Set();
    for (let i = 0; i < ids.length; i += 8) {
      const got = await Promise.all(ids.slice(i, i + 8).map(id => gmail.api(mb, '/messages/' + encodeURIComponent(id) + '?format=full').catch(e => { if (e.gone) throw e; return null; })));
      for (const m of got) if (m) { const th = store(mb, m, ours); if (th) touched.add(th); }
    }
    touched.forEach(th => refresh(mb.id, th));
    db.prepare("UPDATE mailboxes SET last_sync=?, last_error='' WHERE id=?").run(now(), mb.id);
  }
  // Give each conversation a customer (by email address) and, where there is no doubt, a job.
  function matchAll() {
    const ours = oursNow();                      // mail between ourselves is not a customer conversation, even if that inbox was connected later
    for (const t of db.prepare('SELECT * FROM mail_threads WHERE hidden=0 AND pin=0 AND customer_id IS NULL').all()) if (ours.has(t.other)) db.prepare('UPDATE mail_threads SET hidden=1 WHERE box_id=? AND thread=?').run(t.box_id, t.thread);
    for (const t of db.prepare('SELECT * FROM mail_threads WHERE job_id IS NULL AND hidden=0 AND pin=0').all()) {
      let cid = t.customer_id, jid = null;
      if (!cid) { const c = custByEmail(t.other); if (c) cid = c.id; }
      const num = /\bjob\s*(?:no\.?|number)?\s*#?\s*(\d{1,6})\b/i.exec(t.subject);
      if (num) { const j = db.prepare('SELECT id, customer_id FROM jobs WHERE id=?').get(+num[1]); if (j && (!cid || j.customer_id === cid)) { jid = j.id; cid = j.customer_id; } }
      if (!jid && cid) { const open = db.prepare("SELECT id FROM jobs WHERE customer_id=? AND stage NOT IN ('paid','collected')").all(cid); if (open.length === 1) jid = open[0].id; }
      if (cid !== t.customer_id || jid) db.prepare('UPDATE mail_threads SET customer_id=?, job_id=? WHERE box_id=? AND thread=?').run(cid || null, jid, t.box_id, t.thread);
    }
  }
  function prune() {
    const old = Date.now() - 60 * 864e5;
    db.prepare('DELETE FROM mails WHERE at<? AND (skip=1 OR NOT EXISTS (SELECT 1 FROM mail_threads t WHERE t.box_id=mails.box_id AND t.thread=mails.thread AND t.job_id IS NOT NULL))').run(old);
    db.prepare('DELETE FROM mail_threads WHERE NOT EXISTS (SELECT 1 FROM mails m WHERE m.box_id=mail_threads.box_id AND m.thread=mail_threads.thread)').run();
  }
  let running = null;
  function syncAll() {
    if (running) return running;
    running = (async () => {
      for (const mb of gmail.live()) {
        try { await syncBox(mb); }
        catch (e) { if (!e.gone) { console.error('[inbox]', mb.email, e.message); db.prepare('UPDATE mailboxes SET last_error=? WHERE id=?').run('Could not reach Gmail when last tried, ' + melb(now()), mb.id); } }
      }
      matchAll(); prune();
    })().finally(() => { running = null; });
    return running;
  }
  setInterval(() => { if (gmail.live().length) syncAll().catch(() => {}); }, 5 * 60e3).unref();
  function dropBox(id) { db.prepare('DELETE FROM mails WHERE box_id=?').run(id); db.prepare('DELETE FROM mail_threads WHERE box_id=?').run(id); }

  // ---------- lists ----------
  const WHERE = {
    reply: 'hidden=0 AND last_out=0 AND done_at<last_at',
    waiting: 'hidden=0 AND last_out=1 AND done_at<last_at AND customer_id IS NOT NULL',
    unmatched: 'hidden=0 AND job_id IS NULL',
    all: 'hidden=0',
    other: 'hidden=1',
  };
  const TABS = [['reply', 'Needs our reply'], ['waiting', 'Waiting on them'], ['unmatched', 'Not attached to a job'], ['all', 'All conversations'], ['other', 'Other mail']];
  const recent = () => Date.now() - 45 * 864e5;
  const count = (tab, boxId) => db.prepare(`SELECT COUNT(*) n FROM mail_threads WHERE ${WHERE[tab]} AND last_at>?${boxId ? ' AND box_id=' + (+boxId) : ''}`).get(recent()).n;
  const rows = (tab, boxId) => db.prepare(`SELECT * FROM mail_threads WHERE ${WHERE[tab]} AND last_at>?${boxId ? ' AND box_id=' + (+boxId) : ''} ORDER BY ${tab === 'reply' || tab === 'waiting' ? 'last_at' : 'last_at DESC'} LIMIT 150`).all(recent());
  const stateOf = t => t.hidden ? 'cl' : t.done_at >= t.last_at ? 'cl' : t.last_out ? 'cu' : 'us';
  const ago = ms => { const n = Math.max(0, Math.floor((Date.now() - ms) / 864e5)); return n === 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago'; };
  const when = ms => melb(new Date(ms).toISOString());

  const CSS = `<style>.it summary span.nojob{color:#92400E;font-weight:600}.msg .lk{background:none;border:0;color:#0F766E;padding:0;font-size:.78rem;text-decoration:underline;cursor:pointer;display:block;margin-top:.25rem}.msg .full{white-space:pre-wrap;overflow-wrap:anywhere}
.mact{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin-top:.7rem}.mact select{max-width:260px;padding:.4rem;border:1px solid #cbd5e1;border-radius:8px}.mact button{font-size:.84rem;padding:.4rem .8rem}.mact a.go{display:inline-block;background:#0F766E;color:#fff;border-radius:8px;padding:.42rem .9rem;font-size:.84rem;font-weight:600;text-decoration:none}
.boxes{display:flex;flex-wrap:wrap;gap:.7rem}.bx{flex:1;min-width:240px;border:1px solid #E2E8F0;border-radius:12px;padding:.7rem .9rem;background:#fff}.bx b{display:block;overflow-wrap:anywhere}.bx small{display:block;color:#64748b}.bx.off{border-color:#FCD34D;background:#FFFBEB}
.mtabs{display:flex;gap:.4rem;flex-wrap:wrap;margin:1rem 0}.mtabs a{background:#fff;border:1px solid #CBD5E1;border-radius:20px;padding:.3rem .9rem;font-size:.86rem;font-weight:600;color:#334155;text-decoration:none}.mtabs a.on{background:#0F766E;border-color:#0F766E;color:#fff}.mtabs a em{font-style:normal;opacity:.8;margin-left:.3rem}</style>`;
  const SCRIPT = `<script>(function(){var T=document.getElementById('joblist');
document.addEventListener('toggle',function(e){var d=e.target;if(!d.open||!d.classList||!d.classList.contains('mt'))return;var s=d.querySelector('select[data-jobs]');if(!s||s.options.length>1||!T)return;var c=s.getAttribute('data-c'),o=T.content.querySelectorAll('option'),a=[],b=[];[].forEach.call(o,function(x){(c&&x.getAttribute('data-c')===c?a:b).push(x.cloneNode(true))});a.concat(b).forEach(function(x){s.appendChild(x)});if(a.length)s.selectedIndex=1},true);
document.addEventListener('click',function(e){var b=e.target.closest('[data-full]');if(!b)return;b.disabled=true;b.textContent='Fetching from Gmail...';fetch('/admin/inbox/body?m='+b.getAttribute('data-full')).then(function(r){return r.json()}).then(function(j){var p=b.previousElementSibling;if(j.error){b.textContent=j.error;return}p.className='full';p.textContent=j.text+(j.files&&j.files.length?'\\n\\nAttached: '+j.files.join(', '):'');b.remove()}).catch(function(){b.disabled=false;b.textContent='Could not fetch it. Try again'})});
if(location.hash){var t=document.getElementById(location.hash.slice(1));if(t&&t.tagName==='DETAILS')t.open=true}})()</script>`;
  const jobList = () => `<template id="joblist">${db.prepare("SELECT j.id, j.title, j.customer_id, c.name cname FROM jobs j JOIN customers c ON c.id=j.customer_id WHERE j.stage!='paid' ORDER BY j.id DESC LIMIT 300").all().map(j => `<option value="${j.id}" data-c="${j.customer_id}">#${j.id} ${esc(j.title)} · ${esc(j.cname)}</option>`).join('')}</template>`;

  // One conversation as an expandable row. Used on the Emails page, the job page and the dashboard.
  function row(t, s, back, o = {}) {
    const bx = gmail.box(t.box_id) || { email: '' }, ms = db.prepare('SELECT * FROM mails WHERE box_id=? AND thread=? AND skip=0 ORDER BY at').all(t.box_id, t.thread);
    const st = stateOf(t), job = t.job_id ? db.prepare('SELECT j.id, j.title, j.assigned FROM jobs j WHERE j.id=?').get(t.job_id) : null;
    const pill = t.hidden ? '<u class="tn cl">Other mail</u>' : st === 'us' ? '<u class="tn us">Needs our reply</u>' : st === 'cu' ? '<u class="tn cu">Waiting on them</u>' : '<u class="tn cl">No reply needed</u>';
    const hid = `<input type="hidden" name="csrf" value="${csrfOf(s)}"><input type="hidden" name="box" value="${t.box_id}"><input type="hidden" name="thread" value="${esc(t.thread)}"><input type="hidden" name="back" value="${esc(back)}">`;
    const old = st === 'us' && Date.now() - t.last_at > 2 * 864e5;
    const link = `https://mail.google.com/mail/?authuser=${encodeURIComponent(bx.email)}#all/${encodeURIComponent(t.thread)}`;
    return `<details class="it mt ${st}" id="mail-${t.box_id}-${esc(t.thread)}" data-who="${esc(job && job.assigned || '')}"><summary>${pill}<b>${esc(t.subject)}</b><span>${esc(t.other_name || t.other || 'Unknown sender')} · ${esc(label(bx.email))} inbox</span>${o.noJob ? '' : job ? `<span>Job #${job.id} ${esc(job.title)}</span>` : t.hidden ? '' : '<span class="nojob">Not attached to a job</span>'}<span class="${old ? 'old' : ''}">${ago(t.last_at)}</span></summary><div class="in">
${ms.map(m => `<div class="msg ${m.out ? '' : 'customer'}"><small>${m.out ? 'Weis Printing' : esc(m.from_name || m.from_email)} · ${when(m.at)}${m.files ? ` · ${m.files} attachment${m.files > 1 ? 's' : ''}` : ''}</small><span>${esc(m.snippet)}${m.snippet.length >= 150 ? '...' : ''}</span><button type="button" class="lk" data-full="${m.id}">Show the whole email</button></div>`).join('')}
<form method="post" action="/admin/inbox" class="mact">${hid}<a class="go" href="${link}" target="_blank" rel="noopener">Reply in Gmail</a>
${t.hidden ? '<button name="action" value="unhide" class="ghost">This is a customer email, bring it back</button>' : `${st === 'cl' ? '<button name="action" value="undone" class="ghost">Reopen</button>' : `<button name="action" value="done" class="ghost">${st === 'us' ? 'No reply needed' : 'Stop waiting on this'}</button>`}
<select name="job" data-jobs data-c="${t.customer_id || ''}"><option value="">Choose a job...</option></select><button name="action" value="link" class="ghost">${job ? 'Move to that job' : 'Attach to that job'}</button>
${job ? `<a href="/admin/job/${job.id}#emails" style="font-size:.85rem">Open the job</a><button name="action" value="unlink" class="ghost">Detach from the job</button>` : `<a href="/admin/job/new?mail=${t.box_id}.${encodeURIComponent(t.thread)}" style="font-size:.85rem">New job from this email</a>`}
<button name="action" value="hide" class="ghost">Not a customer email</button>`}</form></div></details>`;
  }

  // ---------- the Emails page ----------
  function boxesHtml(s) {
    const st = gmail.status(), csrf = `<input type="hidden" name="csrf" value="${csrfOf(s)}">`;
    const one = b => `<div class="bx${b.live ? '' : ' off'}"><b>${esc(b.email)}</b><small>${b.live ? (b.mode === 'customers' ? 'Customers only: emails from anyone else are not kept' : 'Everything in the inbox, except promotions and spam') : esc(b.note || 'Not connected')}</small>
<small>${b.live ? (b.last_error ? esc(b.last_error) : b.last_sync ? 'Checked ' + melb(b.last_sync) : 'Not checked yet') + ' · connected by ' + esc(b.by) : ''}</small>
<div class="mact" style="margin-top:.5rem">${b.live ? '' : `<a class="go" href="/admin/gmail/connect?from=inbox&mode=${b.mode}">Connect again</a>`}<form method="post" action="/admin/gmail/disconnect">${csrf}<input type="hidden" name="box" value="${b.id}"><input type="hidden" name="back" value="inbox"><button class="ghost" style="font-size:.8rem" title="Removes the connection and the copies of its emails kept here. Nothing changes in Gmail.">Disconnect</button></form></div></div>`;
    const connect = st.configured ? `<form action="/admin/gmail/connect" style="margin-top:1rem"><input type="hidden" name="from" value="inbox">
<p style="margin:0 0 .4rem;font-weight:600">Connect ${st.boxes.length ? 'another' : 'an'} inbox</p>
<label style="display:block;font-weight:400;margin:.2rem 0"><input type="radio" name="mode" value="all" checked style="width:auto"> Everything in the inbox. Best for a shop inbox such as weisprinting@gmail.com.</label>
<label style="display:block;font-weight:400;margin:.2rem 0"><input type="radio" name="mode" value="customers" style="width:auto"> Only emails to and from customers already in the dashboard. Best for an inbox that also has personal mail.</label>
<p style="margin:.6rem 0 0"><button>Connect a Gmail inbox</button></p>
<p style="font-size:.82rem;color:#64748b;margin:.5rem 0 0">On the Google screen, sign in with the inbox you want to add. Read-only: the dashboard cannot send, delete or change any email. Everyone who can sign in to this dashboard will see the sender, subject and first line of the emails kept from it.</p></form>`
      : '<p style="color:#92400E">Google sign-in is not set up on this site yet, so an inbox cannot be connected.</p>';
    return `<div class="boxes">${st.boxes.map(one).join('')}</div>${connect}`;
  }
  async function pageHtml(url, s) {
    const st = gmail.status(), live = st.boxes.filter(b => b.live);
    if (live.length && (url.searchParams.get('fresh') === '1' || live.some(b => !b.last_sync))) await Promise.race([syncAll().catch(() => {}), new Promise(r => setTimeout(r, 25e3))]);
    else if (live.some(b => Date.now() - new Date(b.last_sync).getTime() > 2 * 60e3)) syncAll().catch(() => {});
    if (!st.boxes.length) return `${CSS}<h1>Emails</h1><div class="card"><h2 style="margin-top:0">See every inbox in one place</h2>
<p>Connect the Gmail inboxes that customers write to. Each conversation is then matched to its customer and job, and this page shows which ones are waiting on Weis Printing and which are waiting on the customer.</p>${boxesHtml(s)}</div>`;
    const boxId = st.boxes.some(b => b.id === +url.searchParams.get('box')) ? +url.searchParams.get('box') : 0;
    const tab = WHERE[url.searchParams.get('tab')] ? url.searchParams.get('tab') : 'reply', list = rows(tab, boxId), q = boxId ? '&box=' + boxId : '';
    const blurb = { reply: 'The last word was theirs. Longest wait first. Reply in Gmail, or press "No reply needed".', waiting: 'The last word was ours and they have not written back.', unmatched: 'Conversations that are not on a job yet. Attach each to a job, start a new job from it, or mark it as not a customer email.', all: 'Every customer conversation from the last 45 days, newest first.', other: 'Automatic senders, internal mail, and anything marked as not a customer email.' }[tab];
    return `${items().CSS}${CSS}<div style="display:flex;justify-content:space-between;align-items:end;gap:1rem;flex-wrap:wrap"><div><h1 style="margin-bottom:.2rem">Emails</h1><p style="margin:0;color:#64748b">${live.length} inbox${live.length === 1 ? '' : 'es'} connected, read-only. Checked every 5 minutes.</p></div>
<form method="post" action="/admin/inbox" class="mact" style="margin:0"><input type="hidden" name="csrf" value="${csrfOf(s)}"><input type="hidden" name="back" value="tab:${tab}"><button name="action" value="sync" class="ghost">Check for new mail now</button></form></div>
<div class="mtabs">${TABS.map(([k, l]) => `<a class="${k === tab ? 'on' : ''}" href="/admin/inbox?tab=${k}${q}">${l}<em>${count(k, boxId)}</em></a>`).join('')}</div>
${st.boxes.length > 1 ? `<div class="mtabs" style="margin-top:-.4rem"><a class="${boxId ? '' : 'on'}" href="/admin/inbox?tab=${tab}">Every inbox</a>${st.boxes.map(b => `<a class="${boxId === b.id ? 'on' : ''}" href="/admin/inbox?tab=${tab}&box=${b.id}">${esc(label(b.email))}</a>`).join('')}</div>` : ''}
<p style="font-size:.86rem;color:#64748b;margin:0 0 .4rem">${blurb}</p>
${list.map(t => row(t, s, 'tab:' + tab)).join('') || '<div class="card" style="text-align:center;color:#64748b">Nothing here.</div>'}
<details class="card" id="boxes" style="margin-top:1.4rem"${st.boxes.some(b => !b.live) ? ' open' : ''}><summary style="cursor:pointer;font-weight:700">Connected inboxes (${st.boxes.length})</summary><div style="margin-top:.8rem">${boxesHtml(s)}</div></details>
${jobList()}${SCRIPT}`;
  }

  const backTo = b => { const m = /^job:(\d+)$/.exec(b || ''); if (m) return `/admin/job/${m[1]}#emails`; if (b === 'dash') return '/admin#mail'; const t = /^tab:([a-z]+)$/.exec(b || ''); return '/admin/inbox' + (t && WHERE[t[1]] ? '?tab=' + t[1] : ''); };
  function linkThread(t, jobId, who) {
    const j = db.prepare('SELECT id, customer_id FROM jobs WHERE id=?').get(+jobId);
    if (!j) return false;
    db.prepare('UPDATE mail_threads SET job_id=?, customer_id=?, hidden=0, pin=1 WHERE box_id=? AND thread=?').run(j.id, j.customer_id, t.box_id, t.thread);
    jlog(j.id, who, `Email conversation attached: ${t.subject} (${t.other_name || t.other})`);
    return true;
  }
  const byKey = key => { const m = KEYRE.exec(String(key || '')); return m ? db.prepare('SELECT * FROM mail_threads WHERE box_id=? AND thread=?').get(+m[1], m[2]) : null; };

  async function route(req, res, url, s) {
    const p = url.pathname;
    if (p === '/admin/inbox/body') {
      const m = db.prepare('SELECT * FROM mails WHERE id=? AND skip=0').get(+url.searchParams.get('m')), mb = m && gmail.live().find(b => b.id === m.box_id);
      if (!m || !mb) { json(res, 404, { error: 'That inbox is no longer connected.' }); return true; }
      try { const full = await gmail.api(mb, '/messages/' + encodeURIComponent(m.gid) + '?format=full'); json(res, 200, { text: gmail.bodyText(full, 8000), files: gmail.attachments(full).map(f => f.name) }); }
      catch (e) { if (!e.gone) console.error('[inbox body]', e.message); json(res, 502, { error: e.status === 404 ? 'That email is no longer in Gmail.' : 'Could not fetch it from Gmail just now.' }); }
      return true;
    }
    if (p !== '/admin/inbox') return false;
    if (req.method === 'POST') {
      const f = new URLSearchParams((await readBody(req, 8192)).toString());
      if (!safeEq(f.get('csrf') || '', csrfOf(s))) { send(res, 403, adminShell('Expired', '<div class="card">This page expired. Go back and try again.</div>', s)); return true; }
      const a = f.get('action'), t = db.prepare('SELECT * FROM mail_threads WHERE box_id=? AND thread=?').get(+f.get('box'), String(f.get('thread') || ''));
      const set = (sql, ...v) => db.prepare(`UPDATE mail_threads SET ${sql} WHERE box_id=? AND thread=?`).run(...v, t.box_id, t.thread);
      if (a === 'sync') await Promise.race([syncAll().catch(() => {}), new Promise(r => setTimeout(r, 25e3))]);
      else if (t) {
        if (a === 'done') set('done_at=?', t.last_at);
        else if (a === 'undone') set('done_at=0');
        else if (a === 'hide') set('hidden=1, pin=1');
        else if (a === 'unhide') { set('hidden=0, pin=0'); matchAll(); }
        else if (a === 'link' && +f.get('job')) linkThread(t, +f.get('job'), s.email);
        else if (a === 'unlink' && t.job_id) { set('job_id=NULL, pin=1'); jlog(t.job_id, s.email, `Email conversation detached: ${t.subject}`); }
      }
      res.writeHead(303, { Location: backTo(f.get('back')) }); res.end(); return true;
    }
    send(res, 200, adminShell('Emails', await pageHtml(url, s), s)); return true;
  }

  // ---------- on the job page ----------
  function jobCard(j, s) {
    if (!gmail.boxes().length) return '';
    const mine = db.prepare('SELECT * FROM mail_threads WHERE job_id=? ORDER BY last_at DESC').all(j.id);
    const loose = db.prepare('SELECT * FROM mail_threads WHERE customer_id=? AND job_id IS NULL AND hidden=0 AND last_at>? ORDER BY last_at DESC LIMIT 10').all(j.customer_id, recent());
    const us = mine.filter(t => stateOf(t) === 'us').length, cu = mine.filter(t => stateOf(t) === 'cu').length;
    const hid = t => `<input type="hidden" name="csrf" value="${csrfOf(s)}"><input type="hidden" name="box" value="${t.box_id}"><input type="hidden" name="thread" value="${esc(t.thread)}"><input type="hidden" name="back" value="job:${j.id}"><input type="hidden" name="job" value="${j.id}">`;
    return `${CSS}<div class="card" id="emails"><h2 style="margin-top:0">Emails ${us ? `<u class="tn us">Needs our reply${us > 1 ? ' · ' + us : ''}</u>` : ''}${cu ? `<u class="tn cu">Waiting on them${cu > 1 ? ' · ' + cu : ''}</u>` : ''}</h2>
${mine.map(t => row(t, s, 'job:' + j.id, { noJob: true })).join('') || `<p style="color:#64748b;margin:.2rem 0">No email conversation is attached to this job${j.cemail ? '' : '. Add the customer\'s email address and their emails will be matched automatically'}.</p>`}
${loose.length ? `<p style="font-size:.86rem;color:#475569;margin:1rem 0 .3rem">Other recent emails from this customer, not on a job yet:</p>${loose.map(t => `<form method="post" action="/admin/inbox" class="mact" style="margin:.3rem 0">${hid(t)}<span style="flex:1;min-width:180px;font-size:.9rem"><b>${esc(t.subject)}</b> <small style="color:#64748b">${ago(t.last_at)}</small></span><button name="action" value="link" class="ghost">Attach to this job</button></form>`).join('')}` : ''}
<p style="font-size:.8rem;color:#64748b;margin:.8rem 0 0">Read-only copies from the connected inboxes. <a href="/admin/inbox">All emails</a></p>${jobList()}${SCRIPT}</div>`;
  }
  // For "New job from this email": what to put in the form, and the link once the job exists.
  function prefill(key) {
    const t = byKey(key); if (!t) return null;
    const first = db.prepare('SELECT * FROM mails WHERE box_id=? AND thread=? AND skip=0 AND out=0 ORDER BY at LIMIT 1').get(t.box_id, t.thread);
    return { name: t.other_name && !/@/.test(t.other_name) ? t.other_name : '', email: t.other, title: t.subject === '(no subject)' ? '' : t.subject, details: first ? first.snippet : '' };
  }
  function linkKey(key, jobId, who) { const t = byKey(key); return t ? linkThread(t, jobId, who) : false; }

  // ---------- on the dashboard ----------
  function dash(s) {
    if (!gmail.boxes().length) return null;
    const list = rows('reply', 0), loose = count('unmatched', 0);
    return { n: list.length, panel: `${CSS}<div class="pan k-mail" id="mail"><h2><i>${shell.ICON.mail}</i>Emails to answer <em>${list.length}</em></h2><p>Conversations in the connected inboxes where the last word was theirs. <a href="/admin/inbox">All emails</a>${loose ? ` · <a href="/admin/inbox?tab=unmatched">${loose} not attached to a job</a>` : ''}</p>
${list.slice(0, 6).map(t => row(t, s, 'dash')).join('') || '<div class="none">No email is waiting on us.</div>'}${list.length > 6 ? `<p style="margin:.6rem 0 0"><a href="/admin/inbox">See all ${list.length}</a></p>` : ''}${jobList()}${SCRIPT}</div>` };
  }

  return { route, jobCard, dash, prefill, linkKey, dropBox, syncAll };
};
