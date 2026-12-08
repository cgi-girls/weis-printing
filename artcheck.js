// Weis Printing artwork check: staff press a button and Claude reads the file like a careful proofreader.
// It only flags things for a person to look at. It never changes a file, emails a customer or approves anything.
//  - /admin/check            drop a file to check, and the recent checks
//  - /admin/check/<id>       one result
//  - POST /admin/check/run   kind=adhoc (file in the body), kind=upload&id= (a file a customer sent), kind=artwork&id= (a job's artwork version)
//                            kind=gmail&key=<message>~<part> (an attachment in the connected Gmail inbox, see gmail.js)
//  - POST /api/artcheck      the customer's own check on the File Prep page. Off until its switch in Settings is on.
// Needs ANTHROPIC_API_KEY (same key as the assistant). Reads PDF, JPG, PNG and WebP.
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');

module.exports = function (d) {
  const { db, esc, clean, json, readBody, limited, safeEq, csrfOf, adminShell, send, melb, now, UP_DIR, assist, gmail, ipOf, stats } = d;
  db.exec(`CREATE TABLE IF NOT EXISTS art_checks(id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, who TEXT, kind TEXT NOT NULL, ref_id INTEGER, name TEXT DEFAULT '', context TEXT DEFAULT '', result TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS art_checks_ref ON art_checks(kind, ref_id);`);
  if (!db.prepare('PRAGMA table_info(art_checks)').all().some(x => x.name === 'ref_key')) db.exec("ALTER TABLE art_checks ADD COLUMN ref_key TEXT DEFAULT ''");   // for things without a number, such as an email attachment
  const TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  const MAX = 20 * 1024 * 1024;
  const extOf = name => (/\.([a-z0-9]{1,5})$/i.exec(name || '') || [, ''])[1].toLowerCase();
  const canCheck = ext => Object.hasOwn(TYPES, String(ext || '').toLowerCase());

  const SYSTEM = `You are checking a piece of artwork for Weis Printing, a family print business in Melbourne, before it is printed. Staff press "Check for mistakes" and read your notes before they proof the job themselves. A mistake that reaches the press costs the customer and the business a reprint, so your job is to catch what a careful proofreader with printing experience would catch. A person always makes the final decision; you only point things out.

Much of the work is for Jewish occasions: invitations, bentchers, signs and booklets in English and Hebrew, often with both an English and a Hebrew date. The rest is business, school and community printing.

Read everything on every page, then report with the report_check tool. Look for:
- Spelling and typing mistakes in English and in Hebrew, doubled or missing words, wrong punctuation, inconsistent capitals.
- Things that do not agree with each other: a date whose weekday is wrong for that date, an English date and a Hebrew date that are not the same day, a name spelled two different ways, times or addresses that differ between pieces, a year that looks like last year's.
- Things that do not agree with the job details you are given (names, dates, quantities, what was ordered). If no details are given, skip this.
- Things that look missing for this kind of item: no date, time, place, reply-by date, phone number or address where one would be expected.
- Printing problems you can see: text or important parts very close to the edge or cut off, artwork that runs to the edge with no sign of bleed, pictures or logos that look blurry or pixelated, text too small or too faint to read, text running out of its box, pages that look out of order or blank.

How to report:
- One finding per problem. Say where it is (page and the nearby words), what looks wrong in plain words, and what you think it should be if you can tell. Quote the exact text.
- Only report what you can actually see. If you are not sure, say so in the finding rather than leaving it out or stating it as fact. Do not pad the list: if the artwork looks clean, return no findings and say so in the summary.
- You cannot know how a family spells its own names, so do not call a name wrong. Flag a name only when it is inconsistent within the artwork or differs from the job details.
- If the artwork is a kesubah, check only that the names and date agree with the job details and with each other, and say in not_checked that the wording itself was not checked: that is for the officiating Rabbi.
- Where the right answer depends on what the customer wants, put a question in questions_for_customer for staff to ask, written the way staff would ask it. For example, when the design runs to the edge: "Your design goes right to the edge. Do you want it printed borderless (we will need 3 mm of extra background on each side), or with a white border?"
- In not_checked, say briefly what you could not judge from this file, for example exact trim size, bleed measurements, colour accuracy, or pages that were unreadable.
- Plain text, Australian spelling, no markdown. Write "Weis Printing" in full.`;

  const TOOL = {
    name: 'report_check',
    description: 'Report the result of checking this artwork. Call it exactly once.',
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: {
        summary: { type: 'string', description: 'One or two sentences: what the item is and the overall result.' },
        findings: { type: 'array', items: { type: 'object', additionalProperties: false, properties: {
          type: { type: 'string', enum: ['spelling', 'does not match', 'missing', 'layout', 'picture quality', 'other'] },
          where: { type: 'string', description: 'Page and nearby words.' },
          issue: { type: 'string', description: 'What looks wrong, quoting the exact text.' },
          suggestion: { type: 'string', description: 'What it probably should be, or empty if unclear.' },
        }, required: ['type', 'where', 'issue', 'suggestion'] } },
        questions_for_customer: { type: 'array', items: { type: 'string' } },
        not_checked: { type: 'string' },
      },
      required: ['summary', 'findings', 'questions_for_customer', 'not_checked'],
    },
  };

  async function run({ buf, ext, name, context, who, kind, ref, key }) {
    const A = assist();
    const media = TYPES[ext];
    const block = ext === 'pdf'
      ? { type: 'document', source: { type: 'base64', media_type: media, data: buf.toString('base64') } }
      : { type: 'image', source: { type: 'base64', media_type: media, data: buf.toString('base64') } };
    const ask = `File name: ${name || 'artwork'}\n\n${context ? 'Job details from the dashboard (the artwork should agree with these):\n' + context : 'No job details were given for this file.'}\n\nPlease check this artwork and report with the report_check tool.`;
    const msg = await A.callClaude({ max_tokens: 8000, output_config: { effort: 'medium' }, system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }], tools: [TOOL], messages: [{ role: 'user', content: [block, { type: 'text', text: ask }] }] });
    A.record('check', msg.usage);
    let result;
    const use = (msg.content || []).find(x => x.type === 'tool_use' && x.name === 'report_check' && x.input && typeof x.input === 'object');
    if (msg.stop_reason === 'refusal') result = { summary: 'The checker could not look at this file.', findings: [], questions: [], not_checked: 'Everything. Please check this one by hand.' };
    else if (use) {
      const i = use.input;
      result = { summary: clean(i.summary, 600), not_checked: clean(i.not_checked, 600),
        findings: (Array.isArray(i.findings) ? i.findings : []).slice(0, 60).map(f => ({ type: clean(f && f.type, 30), where: clean(f && f.where, 300), issue: clean(f && f.issue, 800), suggestion: clean(f && f.suggestion, 500) })).filter(f => f.issue),
        questions: (Array.isArray(i.questions_for_customer) ? i.questions_for_customer : []).slice(0, 12).map(q => clean(q, 500)).filter(Boolean) };
    } else result = { summary: clean(A.textOf(msg), 3000) || 'The checker did not return a result. Try again.', findings: [], questions: [], not_checked: '' };
    if (msg.stop_reason === 'max_tokens') result.not_checked = ('The check was cut short, so the list may be incomplete. ' + (result.not_checked || '')).trim();
    const r = db.prepare('INSERT INTO art_checks(at,who,kind,ref_id,ref_key,name,context,result) VALUES(?,?,?,?,?,?,?,?)').run(now(), who, kind, ref || null, key || '', clean(name, 200), clean(context, 2000), JSON.stringify(result));
    return Number(r.lastInsertRowid);
  }

  // ---------- where the file comes from ----------
  function fromUpload(id) {
    const u = db.prepare('SELECT * FROM uploads WHERE id=?').get(id), file = u && path.join(UP_DIR, u.token);
    if (!u || !fs.existsSync(file)) return { error: 'That file is no longer here.' };
    if (!canCheck(u.ext)) return { error: 'The checker reads PDF, JPG and PNG files. Save this one as a PDF and use the Check artwork page.' };
    if (u.size > MAX) return { error: 'That file is larger than 20 MB, which is too big to check here.' };
    const e = u.enquiry_id ? db.prepare('SELECT name, product, message FROM enquiries WHERE id=?').get(u.enquiry_id) : null;
    return { buf: fs.readFileSync(file), ext: u.ext === 'jpeg' ? 'jpg' : u.ext, name: u.name, context: e ? `Customer: ${e.name}\nAsked for: ${e.product || ''}\nTheir message:\n${String(e.message || '').split('\n--- ')[0].slice(0, 1200)}` : '' };
  }
  function jobContext(jobId) {
    const j = db.prepare('SELECT j.title, j.details, j.due, c.name cname, c.org FROM jobs j JOIN customers c ON c.id=j.customer_id WHERE j.id=?').get(jobId);
    return j ? `Job: ${j.title}\nCustomer: ${j.cname}${j.org ? ' (' + j.org + ')' : ''}\n${j.due ? 'Due: ' + j.due + '\n' : ''}Details:\n${String(j.details || '').slice(0, 1500)}` : '';
  }
  function fromArtwork(id) {
    const a = db.prepare('SELECT * FROM artwork WHERE id=?').get(id);
    if (!a) return { error: 'That artwork version is no longer here.' };
    const context = jobContext(a.job_id);
    const m = /\/admin\/file\/(\d+)$/.exec(a.link || '');
    if (m) { const f = fromUpload(+m[1]); if (!f.error) return Object.assign(f, { context }); if (!a.preview) return f; }
    if (a.preview) return { buf: Buffer.from(a.preview.split(',')[1], 'base64'), ext: 'jpg', name: 'Small picture of the artwork', context: context + '\n\nNote: this is only the small picture saved with the version, not the full file, so fine print may be unreadable. Say so in not_checked.' };
    return { error: 'This version has only a link, so there is no file here to check. Open the file, then drop it on the Check artwork page.' };
  }

  // ---------- pieces other pages use ----------
  const isKey = ref => typeof ref === 'string';
  const latest = (kind, ref) => db.prepare(`SELECT id, at, result FROM art_checks WHERE kind=? AND ${isKey(ref) ? 'ref_key' : 'ref_id'}=? ORDER BY id DESC LIMIT 1`).get(kind, ref);
  const count = r => { try { return JSON.parse(r).findings.length; } catch { return 0; } };
  // A "Check for mistakes" button plus a link to the last result, for an uploaded file or an artwork version.
  function button(kind, ref) {
    if (!assist().ready() && d.E.DEV_LOGIN !== '1') return '';        // no Check buttons until the checker is connected
    const l = latest(kind, ref), n = l ? count(l.result) : 0;
    return `<div class="ckb">${l ? `<a href="/admin/check/${l.id}" class="tag ${n ? 'new' : 'paid'}" style="text-decoration:none">${n ? n + (n === 1 ? ' thing' : ' things') + ' to look at' : 'Checked, nothing found'}</a> ` : ''}<button type="button" class="ghost" data-check="${kind}:${ref}" style="font-size:.8rem;padding:.35rem .7rem">${l ? 'Check again' : 'Check for mistakes'}</button><small class="ckm" style="display:block;color:#64748b"></small></div>`;
  }
  // The script that makes those buttons work. Add once to any page that shows them.
  const script = s => `<script>(function(){document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('button[data-check]');if(!b||b.disabled)return;e.preventDefault();var p=b.getAttribute('data-check').split(':'),m=b.parentNode.querySelector('.ckm'),t=b.textContent;b.disabled=true;b.textContent='Checking...';m.style.color='#64748b';m.textContent='Reading the file. This takes about half a minute.';
fetch('/admin/check/run?kind='+p[0]+(p[0]==='gmail'?'&key='+encodeURIComponent(p[1]):'&id='+p[1]),{method:'POST',headers:{'X-CSRF':${JSON.stringify(csrfOf(s))}}}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'That did not work.');location.href='/admin/check/'+j.id})}).catch(function(err){b.disabled=false;b.textContent=t;m.style.color='#991B1B';m.textContent=(err&&err.message&&err.message!=='Failed to fetch')?err.message:'Could not reach the server. Try again.'})})})()</script>`;

  // ---------- pages ----------
  function resultPage(res, s, row) {
    let r; try { r = JSON.parse(row.result); } catch { r = { summary: 'This result could not be read.', findings: [], questions: [] }; }
    const back = row.kind === 'artwork' ? (() => { const a = db.prepare('SELECT job_id FROM artwork WHERE id=?').get(row.ref_id); return a ? `<a href="/admin/job/${a.job_id}">&larr; Back to the job</a>` : ''; })()
      : row.kind === 'upload' ? (() => { const u = db.prepare('SELECT enquiry_id FROM uploads WHERE id=?').get(row.ref_id); return u && u.enquiry_id ? `<a href="/admin/enquiry/${u.enquiry_id}">&larr; Back to the enquiry</a>` : ''; })() : '';
    const body = `<p>${back || '<a href="/admin/check">&larr; Check artwork</a>'}</p>
<div class="card"><h1 style="margin-top:0">Artwork check <span class="tag ${r.findings.length ? 'new' : 'paid'}">${r.findings.length ? r.findings.length + (r.findings.length === 1 ? ' thing' : ' things') + ' to look at' : 'nothing found'}</span></h1>
<p style="color:#64748b;margin:.2rem 0 .8rem">${esc(row.name || 'Artwork')} · ${melb(row.at)} · checked for ${esc(row.who || '')}</p>
<p>${esc(r.summary)}</p>
<p style="font-size:.85rem;color:#64748b;margin:0">This is a first pass by AI. It can miss things and it can be wrong. A person still proofs the job before it is printed.</p></div>
${r.findings.length ? `<div class="card"><h2 style="margin-top:0">To look at</h2>${r.findings.map((f, i) => `<div style="padding:.7rem 0;${i ? 'border-top:1px solid var(--line)' : ''}"><span class="tag new">${esc(f.type)}</span> <b>${esc(f.where)}</b><div style="margin-top:.3rem">${esc(f.issue)}</div>${f.suggestion ? `<div style="margin-top:.2rem;color:#0F766E"><b>Suggestion:</b> ${esc(f.suggestion)}</div>` : ''}</div>`).join('')}</div>` : ''}
${(r.questions || []).length ? `<div class="card"><h2 style="margin-top:0">Questions to ask the customer</h2><ul style="margin:0 0 0 1.1rem">${r.questions.map(q => `<li style="margin:.3rem 0">${esc(q)}</li>`).join('')}</ul><p style="font-size:.82rem;color:#64748b;margin:.6rem 0 0">Nothing is sent to the customer. Copy what you want into your own email or message.</p></div>` : ''}
${r.not_checked ? `<div class="card"><h2 style="margin-top:0">Not checked</h2><p style="margin:0">${esc(r.not_checked)}</p></div>` : ''}
${row.context ? `<details class="card"><summary>Job details the checker was given</summary><pre style="font-size:.85rem">${esc(row.context)}</pre></details>` : ''}`;
    send(res, 200, adminShell('Artwork check', body, s));
  }
  const KEYRE = /^[A-Za-z0-9_-]{6,40}~[0-9.]{1,12}$/;
  const size = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  async function inboxCard(s, fresh) {
    const g = gmail.status(), csrf = `<input type="hidden" name="csrf" value="${csrfOf(s)}">`;
    const head = '<div class="card" id="inbox"><h2 style="margin-top:0">From the inbox</h2>';
    if (!g.configured) return '';
    if (!g.connected) return `${head}${g.note ? `<p style="color:#92400E">${esc(g.note)}</p>` : ''}<p>Connect the Gmail inbox where customers send artwork, and recent emails with attachments will be listed here with a Check button beside each file.</p>
<ul style="margin:0 0 .8rem 1.1rem;font-size:.9rem;color:#475569"><li>Read-only. The dashboard cannot send, delete or change any email.</li><li>It lists emails that have attachments, and opens a file only when someone presses Check.</li><li>Sign in on the Google screen with the inbox you want to connect, for example weisprinting@gmail.com.</li><li>You can disconnect it at any time, and add more inboxes on the Emails page.</li></ul><a class="btn" href="/admin/gmail/connect" style="display:inline-block;background:var(--tl);color:#fff;border-radius:8px;padding:.55rem 1.1rem;font-weight:600;text-decoration:none">Connect Gmail</a></div>`;
    let rows, err = '';
    try { rows = await gmail.list(fresh); } catch (e) { if (!e.gone) console.error('[gmail list]', e.message); err = e.gone ? 'Gmail is no longer connected. Reload this page to connect it again.' : 'Could not reach Gmail just now. Try again in a moment.'; rows = []; }
    return `${head}<p style="font-size:.85rem;color:#64748b;margin-top:0">Connected to <b>${esc(g.email)}</b>, read-only. Emails with attachments from the last 30 days. <a href="/admin/check?fresh=1#inbox">Refresh</a></p>
${err ? `<p style="color:#991B1B">${esc(err)}</p>` : rows.length ? rows.map((r, i) => `<div style="padding:.7rem 0;${i ? 'border-top:1px solid var(--line)' : ''}"><div><b>${esc(r.subject)}</b></div><div style="font-size:.82rem;color:#64748b">${esc(r.from)}${g.boxes.length > 1 ? ' · to ' + esc(r.box) : ''} · ${melb(new Date(r.at).toISOString())} · <a href="https://mail.google.com/mail/?authuser=${encodeURIComponent(r.box || g.first)}#all/${esc(r.thread)}" target="_blank" rel="noopener">Open in Gmail</a></div>
${r.files.map(f => `<div style="display:flex;flex-wrap:wrap;gap:.6rem;align-items:center;margin-top:.45rem"><span style="font-size:.9rem;overflow-wrap:anywhere">${esc(f.name)} <small style="color:#64748b">${size(f.size)}</small></span>${canCheck(f.ext) ? (f.size > MAX ? '<small style="color:#64748b">too large to check here</small>' : button('gmail', r.id + '~' + f.part)) : '<small style="color:#64748b">not a PDF or picture, so it cannot be checked here</small>'}</div>`).join('')}</div>`).join('') : '<p style="margin:0;color:#64748b">No emails with attachments in the last 30 days.</p>'}
<p style="margin:1rem 0 0;font-size:.85rem"><a href="/admin/inbox#boxes">Connect another inbox, or disconnect one</a></p></div>${script(s)}`;
  }
  async function homePage(res, s, fresh) {
    const off = !assist().ready(), inbox = await inboxCard(s, fresh);
    const rows = db.prepare('SELECT id, at, who, kind, name, result FROM art_checks ORDER BY id DESC LIMIT 30').all();
    const body = `<h1>Check artwork</h1>
${off ? '<div class="card"><b>Not connected yet.</b><p style="margin:.4rem 0 0">The checker needs the same Anthropic API key as the assistant. Add it in Railway as a variable called ANTHROPIC_API_KEY, then come back to this page.</p></div>' : ''}
<div class="card" style="max-width:760px"><p style="margin-top:0">Choose or drop a PDF, JPG or PNG (up to 20 MB). The checker reads it for spelling mistakes, dates and names that do not agree, things that look missing, and printing problems such as text too close to the edge. It only makes a list for you to look at.</p>
<div id="ck-drop" style="border:2px dashed #94A3B8;border-radius:12px;padding:1.6rem;text-align:center;background:#F8FAFC"><input type="file" id="ck-file" accept=".pdf,.jpg,.jpeg,.png,.webp"${off ? ' disabled' : ''}><div style="font-size:.85rem;color:#64748b;margin-top:.5rem">or drag a file onto this box. From Gmail, you can drag the attachment straight from the email.</div></div>
<p><label>What should it say? (optional: names, date, time, place, anything it must match)<textarea id="ck-notes" rows="3" maxlength="1500" placeholder="e.g. Bar mitzvah of Sample Name, Sunday 14 March 2027, 6:30pm at the hall"></textarea></label></p>
<button id="ck-go"${off ? ' disabled' : ''}>Check this file</button> <span id="ck-msg" style="font-size:.9rem;color:#64748b"></span></div>
${inbox}
<div class="card"><h2 style="margin-top:0">Recent checks</h2>${rows.length ? `<table><tr><th>When</th><th>File</th><th>Result</th><th>For</th></tr>${rows.map(r => { const n = count(r.result); return `<tr><td>${melb(r.at)}</td><td><a href="/admin/check/${r.id}">${esc(r.name || 'Artwork')}</a></td><td><span class="tag ${n ? 'new' : 'paid'}">${n ? n + ' to look at' : 'nothing found'}</span></td><td>${esc(r.who || '')}</td></tr>`; }).join('')}</table>` : '<p style="margin:0;color:#64748b">No checks yet.</p>'}</div>
<script>(function(){var f=document.getElementById('ck-file'),d=document.getElementById('ck-drop'),go=document.getElementById('ck-go'),m=document.getElementById('ck-msg'),picked=null;
function pick(x){if(!x)return;picked=x;m.style.color='#64748b';m.textContent=x.name+' is ready to check.'}
f.onchange=function(){pick(f.files[0])};
['dragover','dragenter'].forEach(function(n){d.addEventListener(n,function(e){e.preventDefault();d.style.background='#ECFDF5'})});
d.addEventListener('dragleave',function(){d.style.background='#F8FAFC'});
d.addEventListener('drop',function(e){e.preventDefault();d.style.background='#F8FAFC';pick(e.dataTransfer.files[0])});
go.onclick=function(){if(!picked){m.style.color='#991B1B';m.textContent='Choose a file first.';return}
if(picked.size>20*1024*1024){m.style.color='#991B1B';m.textContent='That file is larger than 20 MB.';return}
go.disabled=true;m.style.color='#64748b';m.textContent='Reading the file. This takes about half a minute.';
fetch('/admin/check/run?kind=adhoc',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-CSRF':${JSON.stringify(csrfOf(s))},'X-File-Name':encodeURIComponent(picked.name),'X-Notes':encodeURIComponent(document.getElementById('ck-notes').value)},body:picked})
.then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'That did not work.');location.href='/admin/check/'+j.id})})
.catch(function(err){go.disabled=false;m.style.color='#991B1B';m.textContent=(err&&err.message&&err.message!=='Failed to fetch')?err.message:'Could not reach the server. Try again.'})}})()</script>`;
    send(res, 200, adminShell('Check artwork', body, s));
  }

  async function apiRun(req, res, url, s) {
    if (!assist().ready()) return json(res, 503, { error: 'The checker is not connected yet. It needs the Anthropic key in Railway (see Settings).' });
    if (!safeEq(String(req.headers['x-csrf'] || ''), csrfOf(s))) return json(res, 403, { error: 'This page expired. Reload it and try again.' });
    if (limited('ck:' + s.email, 30, 10 * 60e3)) return json(res, 429, { error: 'That is a lot of checks. Try again in a few minutes.' });
    const kind = url.searchParams.get('kind'), id = +url.searchParams.get('id') || 0;
    let src;
    if (kind === 'upload') src = fromUpload(id);
    else if (kind === 'artwork') src = fromArtwork(id);
    else if (kind === 'gmail') {
      const key = String(url.searchParams.get('key') || '');
      if (!KEYRE.test(key) || !gmail.status().connected) return json(res, 400, { error: 'Gmail is not connected, or that attachment could not be found. Reload the page.' });
      try { src = await gmail.fetchAttachment(key.split('~')[0], key.split('~')[1], MAX); }
      catch (e) { if (!e.gone) console.error('[gmail fetch]', e.message); return json(res, 502, { error: e.gone ? 'Gmail is no longer connected. Reload the page to connect it again.' : e.status === 404 ? 'That email is no longer in the inbox.' : 'Could not fetch that attachment from Gmail just now. Try again.' }); }
      if (!src.error) { if (!canCheck(src.ext)) src = { error: 'The checker reads PDF, JPG and PNG files.' }; else { src.ext = src.ext === 'jpeg' ? 'jpg' : src.ext; src.key = key; } }
    }
    else if (kind === 'adhoc') {
      let name = '', notes = ''; try { name = decodeURIComponent(String(req.headers['x-file-name'] || '')); notes = decodeURIComponent(String(req.headers['x-notes'] || '')); } catch {}
      const ext = extOf(name);
      if (!canCheck(ext)) return json(res, 400, { error: 'The checker reads PDF, JPG and PNG files. Save it as a PDF and try again.' });
      let buf; try { buf = await readBody(req, MAX); } catch { return json(res, 413, { error: 'That file is larger than 20 MB.' }); }
      if (!buf.length) return json(res, 400, { error: 'That file is empty.' });
      src = { buf, ext: ext === 'jpeg' ? 'jpg' : ext, name: clean(name, 200), context: clean(notes, 1500) ? 'Staff say it should match this:\n' + clean(notes, 1500) : '' };
    } else return json(res, 400, { error: 'Bad request' });
    if (src.error) return json(res, 400, { error: src.error });
    try {
      const cid = await run(Object.assign(src, { who: s.email, kind, ref: kind === 'adhoc' ? null : id }));
      json(res, 200, { id: cid });
    } catch (e) {
      console.error('[artcheck]', e.message);
      json(res, 502, { error: e.status === 401 ? 'The Anthropic key was not accepted. Check ANTHROPIC_API_KEY in Railway.' : e.status === 413 || /too large|too many pages/i.test(e.message) ? 'That file is too large or has too many pages for the checker. Try a smaller PDF.' : 'The checker could not read that just now. Try again in a moment.' });
    }
  }

  // ---------- the customer's own check, on the File Prep page ----------
  // Same idea, written for the customer: plain words, a few questions with buttons, and never a promise that the file is ready.
  // The file is kept (like any file attached on the website) so the customer can send it on to Weis Printing with their answers.
  const PUB_MAX = +(d.E && d.E.CHECK_DAILY_MAX || 40);          // customer checks per day, a ceiling on cost
  const getSet = k => { const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k); return r ? r.v : ''; };
  const publicOn = () => assist().ready() && getSet('check_public') === '1';
  const melbDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' });
  const WHATS = ['Invitation', 'Business card', 'Flyer or poster', 'Booklet or bentcher', 'Sign or banner', 'Something else'];
  const PUB_SYSTEM = `You are the artwork checker on the Weis Printing website. Weis Printing is a family print business in Melbourne. A customer has just uploaded their own artwork on the File Prep page and pressed "Check my file". They are usually not a designer: often a parent who made an invitation in Canva, or someone from a small business or a school. You are writing to that customer directly, as "you" and "your".

Your job is a friendly first look, the kind a helpful person at the print counter gives when handed a file: point out the few things that would spoil the print or embarrass the customer, and ask the one or two questions the printer needs answered. A person at Weis Printing checks every file by hand before anything is printed, so you are not the last line of defence and you never tell the customer the file is approved or ready to print.

Look at every page, then report with the report_to_customer tool.

What to look for:
- Printing problems you can see: words or logos very close to the edge where they could be trimmed off, a background or picture that runs to the edge with no extra margin (bleed), pictures or logos that look blurry or pixelated, text that is very small or very faint, text running out of its box.
- Mistakes a proofreader would catch: spelling and typing mistakes in English or Hebrew, a weekday that does not match its date, an English date and a Hebrew date that are not the same day, a name spelled two ways, a year that looks like last year's.
- Things that look missing for this kind of item, such as no date, time or place on an invitation, or no phone number on a business card.

How to write:
- At most six findings, most important first. Each one says where it is, what you noticed in plain words, and what to do about it. No printing jargon without explaining it in the same sentence: say "extra background past the edge (called bleed)" rather than just "bleed".
- Be calm and kind. These are things worth a second look, not failures. If you are not sure, say "this may be". If the file looks fine, return no findings and say so warmly.
- You cannot know how a family spells its own names, so never call a name wrong; mention a name only if it appears two different ways.
- If it is a kesubah, do not comment on the wording at all; say that the text is for the officiating Rabbi to confirm.
- Ask at most three questions, only ones whose answer changes how the job is printed and that you cannot tell from the file. Give each two to four short answers to choose from, with "Not sure" as the last one. The most common one: when the design runs to the edge, ask whether they want it printed right to the edge (borderless) or with a white border. Others that can matter: single or double sided, the finished size, how many pages a booklet should have. Do not ask about quantity, paper or price; Weis Printing covers those in the quote.
- Never mention a price, a turnaround time or a promise. Do not offer to fix the file.
- Plain text, Australian spelling, no markdown, no emojis. Write "Weis Printing" in full.`;
  const PUB_TOOL = {
    name: 'report_to_customer',
    description: 'Report what you noticed to the customer. Call it exactly once.',
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: {
        summary: { type: 'string', description: 'One or two friendly sentences to the customer: what the item is and the overall picture.' },
        findings: { type: 'array', items: { type: 'object', additionalProperties: false, properties: {
          type: { type: 'string', enum: ['spelling', 'does not match', 'missing', 'layout', 'picture quality', 'other'] },
          where: { type: 'string', description: 'Where it is, e.g. "Bottom of page 1".' },
          issue: { type: 'string', description: 'What you noticed, to the customer, in plain words.' },
          suggestion: { type: 'string', description: 'What to do about it.' },
        }, required: ['type', 'where', 'issue', 'suggestion'] } },
        questions: { type: 'array', items: { type: 'object', additionalProperties: false, properties: {
          question: { type: 'string' }, options: { type: 'array', items: { type: 'string' } },
        }, required: ['question', 'options'] } },
        not_checked: { type: 'string', description: 'For staff: what you could not judge from this file.' },
      },
      required: ['summary', 'findings', 'questions', 'not_checked'],
    },
  };
  async function apiPublic(req, res) {
    const call = 'Please email it to weisprinting@gmail.com or call us on 0414 332 990.';
    if (!publicOn()) return json(res, 404, { error: 'Not available.' });
    if (limited('pck:' + ipOf(req), 4, 60 * 60e3)) return json(res, 429, { error: 'That is as many checks as we can do for now. ' + call });
    if (db.prepare("SELECT COUNT(*) n FROM assist_log WHERE day=? AND side='pubcheck'").get(melbDay()).n >= PUB_MAX) return json(res, 503, { error: 'The checker is resting for today. ' + call });
    let name = '', what = ''; try { name = decodeURIComponent(String(req.headers['x-file-name'] || '')); what = decodeURIComponent(String(req.headers['x-what'] || '')); } catch {}
    name = clean(name, 150).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_') || 'artwork';
    if (!WHATS.includes(what)) what = 'Something else';
    let ext = extOf(name);
    if (!canCheck(ext)) return json(res, 400, { error: 'The checker reads PDF, JPG and PNG files. For any other kind of file: ' + call });
    if (+req.headers['content-length'] > MAX) return json(res, 413, { error: 'That file is larger than 20 MB. ' + call });
    let buf; try { buf = await readBody(req, MAX); } catch { return json(res, 413, { error: 'That file is larger than 20 MB. ' + call }); }
    if (!buf.length) return json(res, 400, { error: 'That file looks empty.' });
    const isPdf = buf.subarray(0, 5).toString('latin1') === '%PDF-', isImg = (buf[0] === 0xff && buf[1] === 0xd8) || buf.subarray(1, 4).toString('latin1') === 'PNG' || buf.subarray(8, 12).toString('latin1') === 'WEBP';
    if (ext === 'pdf' ? !isPdf : !isImg) return json(res, 400, { error: 'That file could not be read as a ' + (ext === 'pdf' ? 'PDF' : 'picture') + '. ' + call });
    const token = crypto.randomBytes(18).toString('base64url');
    fs.writeFileSync(path.join(UP_DIR, token), buf, { mode: 0o600 });
    const up = Number(db.prepare('INSERT INTO uploads(token,created,name,ext,size,ip) VALUES(?,?,?,?,?,?)').run(token, now(), name, ext, buf.length, ipOf(req)).lastInsertRowid);
    if (ext === 'jpeg') ext = 'jpg';
    const byHand = { token, name, summary: 'We could not check this file automatically just now, but you can still send it to us and we will look at it by hand.', findings: [], questions: [] };
    try {
      const A = assist(), media = TYPES[ext];
      const block = { type: ext === 'pdf' ? 'document' : 'image', source: { type: 'base64', media_type: media, data: buf.toString('base64') } };
      const msg = await A.callClaude({ max_tokens: 6000, output_config: { effort: 'medium' }, system: [{ type: 'text', text: PUB_SYSTEM, cache_control: { type: 'ephemeral' } }], tools: [PUB_TOOL],
        messages: [{ role: 'user', content: [block, { type: 'text', text: `File name: ${name}\nThe customer says this is: ${what}\n\nPlease look over this artwork and report with the report_to_customer tool.` }] }] });
      A.record('pubcheck', msg.usage);
      if (stats) stats().record(req, 'Artwork checked on the website', what);
      const use = (msg.content || []).find(x => x.type === 'tool_use' && x.name === 'report_to_customer' && x.input && typeof x.input === 'object');
      if (!use || msg.stop_reason === 'refusal') return json(res, 200, byHand);
      const i = use.input;
      const findings = (Array.isArray(i.findings) ? i.findings : []).slice(0, 6).map(f => ({ type: clean(f && f.type, 30), where: clean(f && f.where, 200), issue: clean(f && f.issue, 600), suggestion: clean(f && f.suggestion, 400) })).filter(f => f.issue);
      const questions = (Array.isArray(i.questions) ? i.questions : []).slice(0, 3).map(q => ({ question: clean(q && q.question, 300), options: (Array.isArray(q && q.options) ? q.options : []).slice(0, 4).map(o => clean(o, 60)).filter(Boolean) })).filter(q => q.question && q.options.length > 1);
      const summary = clean(i.summary, 500);
      db.prepare('INSERT INTO art_checks(at,who,kind,ref_id,ref_key,name,context,result) VALUES(?,?,?,?,?,?,?,?)').run(now(), 'the customer, on the website', 'upload', up, '', name, 'The customer said this is: ' + what,
        JSON.stringify({ summary, findings, questions: questions.map(q => q.question + ' (offered: ' + q.options.join(' / ') + ')'), not_checked: clean(i.not_checked, 600) }));
      json(res, 200, { token, name, summary, findings: findings.map(f => ({ where: f.where, issue: f.issue, suggestion: f.suggestion })), questions });
    } catch (e) {
      console.error('[artcheck public]', e.message);
      json(res, 200, byHand);
    }
  }

  async function adminRoute(req, res, url, s) {
    const p = url.pathname;
    if (p === '/admin/check') { await homePage(res, s, url.searchParams.get('fresh') === '1'); return true; }
    if (p === '/admin/check/run' && req.method === 'POST') { await apiRun(req, res, url, s); return true; }
    const m = p.match(/^\/admin\/check\/(\d+)$/);
    if (m) { const row = db.prepare('SELECT * FROM art_checks WHERE id=?').get(+m[1]); if (!row) return false; resultPage(res, s, row); return true; }
    return false;
  }
  return { adminRoute, button, script, canCheck, apiPublic, publicOn };
};
