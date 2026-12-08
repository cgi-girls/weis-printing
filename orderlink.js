// Weis Printing customer order page: a private link staff can give a customer for one job.
// The customer sees where the order is up to and the latest proof, and can approve it or ask for changes.
//  - /order/<token>                 the page (no sign-in; the long random token is the key)
//  - /order/<token>/art/<id>.jpg    the small picture of a version      /order/<token>/file/<id>  the proof file
//  - POST /order/<token>/proof      approve, or ask for changes (recorded on the job and emailed to staff)
//  - POST /admin/job/<id>/link      staff switch the link on or off     POST /admin/job/<id>/proof  staff upload a proof file
// Nothing is ever emailed to the customer from here. Staff copy the link into their own email or message.
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');

module.exports = function (d) {
  const { db, esc, clean, send, json, readBody, safeEq, csrfOf, limited, ipOf, baseUrl, sendMail, melb, now, UP_DIR, items } = d;
  const addCol = (t, name, type) => { if (!db.prepare(`PRAGMA table_info(${t})`).all().some(x => x.name === name)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${name} ${type}`); };
  addCol('jobs', 'share_token', 'TEXT'); addCol('uploads', 'job_id', 'INTEGER');
  const STAGES = ['enquiry', 'quote sent', 'approved', 'artwork', 'proof sent', 'printing', 'ready', 'collected', 'paid'];
  const STEPS = [['Request received', 0], ['Artwork and proof', 3], ['Printing', 5], ['Ready', 6], ['Collected', 7]];   // customer wording, and the first staff stage of each step
  const PROOF = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }, MAX = 25 * 1024 * 1024;
  const log = (jobId, who, text) => { db.prepare('INSERT INTO job_events(job_id,at,who,text) VALUES(?,?,?,?)').run(jobId, now(), who, text); db.prepare('UPDATE jobs SET updated=? WHERE id=?').run(now(), jobId); };
  const jobBy = tok => /^[a-f0-9]{32}$/.test(tok || '') ? db.prepare('SELECT j.*, c.name cname, c.email cemail FROM jobs j JOIN customers c ON c.id=j.customer_id WHERE j.share_token=?').get(tok) : null;
  const arts = jobId => db.prepare('SELECT id,at,who,note,link,approved,(preview!=\'\') has FROM artwork WHERE job_id=? ORDER BY id').all(jobId);
  // The stored file behind a version, only if it belongs to this job (a proof staff uploaded, or the customer's own file).
  function fileOf(j, a) {
    const m = /\/admin\/file\/(\d+)$/.exec((a && a.link) || ''); if (!m) return null;
    const u = db.prepare('SELECT * FROM uploads WHERE id=?').get(+m[1]);
    if (!u || !PROOF[u.ext] || !(u.job_id === j.id || (j.enquiry_id && u.enquiry_id === j.enquiry_id))) return null;
    return fs.existsSync(path.join(UP_DIR, u.token)) ? u : null;
  }
  const HEAD = { 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'private, no-store' };

  function shell(title, body) {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><title>${esc(title)} | Weis Printing</title><link rel="icon" href="/img/favicon-32.png" type="image/png">
<style>*{box-sizing:border-box}body{margin:0;font:16px/1.55 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:#F1F5F9;color:#0B1220}a{color:#0F766E}
.top{background:#0B1220;color:#fff;padding:1rem max(1rem,env(safe-area-inset-left,0px));display:flex;align-items:center;gap:.6rem;font-weight:700;font-size:1.1rem}.top img{width:30px;height:30px;border-radius:7px}.top span{color:#38BDF8}
main{max-width:680px;margin:0 auto;padding:1.2rem max(1rem,env(safe-area-inset-left,0px)) 3rem}.card{background:#fff;border:1px solid #E2E8F0;border-radius:14px;padding:1.2rem 1.3rem;margin-bottom:1rem}
h1{font-size:1.45rem;margin:.1rem 0 .2rem;line-height:1.25}h2{font-size:1.05rem;margin:0 0 .6rem}.mt{color:#64748B;font-size:.9rem}
.steps{list-style:none;margin:.4rem 0 0;padding:0}.steps li{position:relative;padding:0 0 1.1rem 2.1rem;color:#94A3B8}.steps li:last-child{padding-bottom:0}
.steps li::before{content:'';position:absolute;left:.35rem;top:.2rem;width:.95rem;height:.95rem;border-radius:50%;border:2px solid #CBD5E1;background:#fff}
.steps li::after{content:'';position:absolute;left:.78rem;top:1.3rem;bottom:-.1rem;width:2px;background:#E2E8F0}.steps li:last-child::after{display:none}
.steps li.done{color:#334155}.steps li.done::before{background:#0F766E;border-color:#0F766E}.steps li.done::after{background:#0F766E}
.steps li.on{color:#0B1220;font-weight:700}.steps li.on::before{border-color:#0F766E;box-shadow:0 0 0 4px #CCFBF1}.steps small{display:block;font-weight:400;color:#475569;font-size:.88rem}
img.proof{display:block;max-width:100%;border:1px solid #E2E8F0;border-radius:10px;margin:.6rem 0}
button,.btn{font:inherit;font-weight:600;background:#0F766E;color:#fff;border:0;border-radius:9px;padding:.7rem 1.2rem;cursor:pointer;text-decoration:none;display:inline-block}button.ghost{background:#fff;color:#0F766E;border:1.5px solid #0F766E}
label{display:block;font-size:.9rem;margin:.7rem 0 .2rem;color:#334155}input[type=text],textarea{width:100%;font:inherit;padding:.6rem .7rem;border:1px solid #CBD5E1;border-radius:8px}textarea{min-height:90px}
.ok{background:#ECFDF5;border-color:#A7F3D0}.note{background:#FFFBEB;border-color:#FDE68A}.tick{display:flex;gap:.5rem;align-items:flex-start;font-size:.95rem;color:#0B1220}.tick input{margin-top:.3rem}
hr{border:0;border-top:1px solid #E2E8F0;margin:1.1rem 0}</style></head><body><div class="top"><img src="/img/favicon-192.png" alt=""><div><span>Weis</span> Printing</div></div><main>${body}
<p class="mt" style="text-align:center;margin-top:1.4rem">Questions? Call Weis Printing on <a href="tel:+61414332990">0414 332 990</a><br>296 Orrong Road, Caulfield North</p></main></body></html>`;
  }

  function page(req, res, url, j, base, top) {
    const i = Math.max(0, STAGES.indexOf(j.stage)), all = arts(j.id), a = all[all.length - 1], n = all.length;
    let cur = 0; STEPS.forEach((s, k) => { if (i >= s[1]) cur = k; });
    const hint = [i >= 1 ? (i === 1 ? 'We have sent your quote. Let us know when you are happy to go ahead.' : 'Quote approved. We are getting your artwork ready.') : 'We have your request and will be in touch.',
      a && a.approved ? 'Proof approved.' : i === 4 || (a && a.who !== 'customer') ? 'Your proof is ready to check below.' : 'We are preparing your artwork.',
      'Your order is being printed.', j.handover === 'delivery' ? 'Your order is ready and we will be in touch about delivery.' : 'Your order is ready to collect from 296 Orrong Road, Caulfield North. Monday to Thursday 9am to 5pm, Friday 9am to 3pm.', 'Thank you for your order.'];
    const steps = `<ul class="steps">${STEPS.map((s, k) => `<li class="${k < cur ? 'done' : k === cur ? 'on' : ''}">${s[0]}${k === cur ? `<small>${esc(hint[k])}</small>` : ''}</li>`).join('')}</ul>`;
    const done = url.searchParams.get('done');
    const banner = done === 'approved' ? '<div class="card ok"><b>Thank you. Your approval has been sent to Weis Printing.</b></div>' : done === 'changes' ? '<div class="card ok"><b>Thank you. Your changes have been sent to Weis Printing.</b> We will send a new proof.</div>' : done === 'stale' ? '<div class="card note"><b>A newer proof has been added.</b> Please check the one below.</div>' : done === 'sent' ? '<div class="card ok"><b>Thank you. Your message has been sent to Weis Printing.</b> We will reply on this page.</div>' : done === 'missing' ? '<div class="card note"><b>Nothing was sent.</b> Please tick the box and type your name to approve, or describe the changes you need.</div>' : '';
    let proof = '';
    if (a) {
      const u = fileOf(j, a), img = a.has ? `${base}/art/${a.id}.jpg` : (u && u.ext !== 'pdf' ? `${base}/file/${a.id}` : '');
      const mine = a.who === 'customer', canAct = !mine && !a.approved && i <= 4;
      proof = `<div class="card"><h2>${mine ? 'The file you sent us' : 'Your proof'} <span class="mt" style="font-weight:400">· version ${n}, ${melb(a.at)}</span></h2>
${a.note && !mine ? `<p style="margin:.2rem 0">${esc(a.note)}</p>` : ''}${img ? `<a href="${u ? `${base}/file/${a.id}` : img}" target="_blank" rel="noopener"><img class="proof" src="${img}" alt="Proof, version ${n}"></a>` : ''}
${u ? `<p style="margin:.4rem 0"><a class="btn" href="${base}/file/${a.id}" target="_blank" rel="noopener">Open the ${u.ext === 'pdf' ? 'PDF' : 'full-size file'}</a></p>` : (!img ? '<p class="mt">We will send the proof to you directly.</p>' : '')}
${a.approved ? '<p style="color:#0F766E;font-weight:700;margin:.6rem 0 0">You have approved this proof. Thank you.</p>' : ''}
${canAct ? `<hr><p style="margin:0 0 .4rem"><b>Please check it carefully.</b> Read every name, date, time and address, in Hebrew and in English. Once you approve, this is what we print.</p>
<form method="post" action="${base}/proof"><input type="hidden" name="art" value="${a.id}"><input type="hidden" name="action" value="approve">
<label class="tick"><input type="checkbox" name="ok" value="1" required> I have checked the proof and everything on it is correct.</label>
<label>Your name<input type="text" name="name" maxlength="120" required autocomplete="name"></label><p style="margin:.8rem 0 0"><button>Approve this proof</button></p></form>
<hr><form method="post" action="${base}/proof"><input type="hidden" name="art" value="${a.id}"><input type="hidden" name="action" value="changes">
<label>Something needs changing? Tell us exactly what, and where.<textarea name="text" maxlength="3000" required placeholder="e.g. The time should be 6:30pm, not 6:00pm."></textarea></label><p style="margin:.6rem 0 0"><button class="ghost">Send changes</button></p></form>` : ''}</div>`;
    }
    const pay = j.invoice_no && (j.stage === 'ready' || j.stage === 'collected') ? `<div class="card"><h2>Invoice ${esc(j.invoice_no)}</h2><p style="margin:.2rem 0 .7rem">You can pay this invoice online by card.</p><a class="btn" href="/pay?invoice=${encodeURIComponent(j.invoice_no)}${j.invoice_cents != null ? '&amount=' + (j.invoice_cents / 100).toFixed(2) : ''}">Pay online</a></div>` : '';
    send(res, 200, shell('Your order', `${top || ''}${banner}<div class="card"><div class="mt">Your order with Weis Printing</div><h1>${esc(j.title)}</h1><div class="mt">For ${esc(j.cname)}</div>${steps}</div>${proof}${items().customerHtml(j, base)}${pay}`), HEAD);
  }

  const gone = res => send(res, 404, shell('Not found', '<div class="card"><h1>This link is not active</h1><p>It may have been switched off, or the address may be incomplete. Please call Weis Printing and we will help.</p></div>'), HEAD);
  async function publicRoute(req, res, url) {
    const m = url.pathname.match(/^\/order\/([a-f0-9]{32})(?:\/(.+))?$/);
    const j = m && jobBy(m[1]);
    if (!j) { if (limited('ordmiss:' + ipOf(req), 30, 10 * 60e3)) return send(res, 429, 'Too many tries', { 'Content-Type': 'text/plain' }); return gone(res); }
    return serve(req, res, url, j, m[2] || '', '/order/' + j.share_token);
  }
  // One order, for whoever is allowed to see it: the private link above, or the signed-in customer (account.js).
  const jobFor = (id, email) => db.prepare("SELECT j.*, c.name cname, c.email cemail FROM jobs j JOIN customers c ON c.id=j.customer_id WHERE j.id=? AND c.email!='' AND lower(c.email)=?").get(id, String(email).toLowerCase());
  async function serve(req, res, url, j, sub, base, top) {
    const m = /^(?:()|(proof|item|art\/(\d+)\.jpg|file\/(\d+)))$/.exec(sub);
    if (!m) return gone(res);
    if (!m[2]) return page(req, res, url, j, base, top);
    const all = arts(j.id), last = all[all.length - 1];
    if (m[3]) {
      const a = db.prepare('SELECT preview FROM artwork WHERE id=? AND job_id=?').get(+m[3], j.id);
      if (!a || !a.preview) return gone(res);
      return send(res, 200, Buffer.from(a.preview.split(',')[1], 'base64'), Object.assign({ 'Content-Type': 'image/jpeg' }, HEAD));
    }
    if (m[4]) {
      const a = all.find(x => x.id === +m[4]), u = a && fileOf(j, a);
      if (!u) return gone(res);
      res.writeHead(200, Object.assign({ 'Content-Type': PROOF[u.ext], 'Content-Length': u.size, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(u.name)}` }, HEAD));
      return fs.createReadStream(path.join(UP_DIR, u.token)).pipe(res);
    }
    // approve, or ask for changes
    if (req.method !== 'POST') return gone(res);
    const back = why => { res.writeHead(303, Object.assign({ Location: `${base}?done=${why}` }, HEAD)); res.end(); };
    if (limited('ordpost:' + ipOf(req), 10, 10 * 60e3)) return send(res, 429, shell('Slow down', '<div class="card">That is a lot of messages. Please call Weis Printing on 0414 332 990.</div>'), HEAD);
    let f; try { f = new URLSearchParams((await readBody(req, 16 * 1024)).toString()); } catch { return back('missing'); }
    if (m[2] === 'item') return back(items().customerPost(req, j, f) + '#questions');
    if (!last || +f.get('art') !== last.id) return back('stale');
    if (last.who === 'customer' || last.approved || STAGES.indexOf(j.stage) > 4) return back('stale');
    const n = all.length, link = `${baseUrl(req)}/admin/job/${j.id}`;
    if (f.get('action') === 'approve') {
      const name = clean(f.get('name'), 120);
      if (f.get('ok') !== '1' || !name) return back('missing');
      db.prepare('UPDATE artwork SET approved=CASE WHEN id=? THEN 1 ELSE 0 END WHERE job_id=?').run(last.id, j.id);
      log(j.id, 'customer, online', `Customer approved artwork version ${n} on their order page. Name typed: ${name}`); items().approved(j.id);
      sendMail(`Proof approved: ${j.title}`, `${j.cname} approved artwork version ${n} for "${j.title}" on their order page.\nName typed: ${name}\n\nOpen the job: ${link}`).catch(() => {});
      return back('approved');
    }
    if (f.get('action') === 'changes') {
      const text = clean(f.get('text'), 3000);
      if (!text) return back('missing');
      log(j.id, 'customer, online', `Customer asked for changes to artwork version ${n}: ${text}`); items().changes(j.id, n, text, j.cname);
      sendMail(`Changes requested: ${j.title}`, `${j.cname} asked for changes to artwork version ${n} for "${j.title}":\n\n${text}\n\nOpen the job: ${link}`).catch(() => {});
      return back('changes');
    }
    back('missing');
  }

  // ---------- staff side ----------
  async function adminRoute(req, res, url, s) {
    const m = url.pathname.match(/^\/admin\/job\/(\d+)\/(link|proof)$/);
    if (!m || req.method !== 'POST') return false;
    const id = +m[1], j = db.prepare('SELECT id, share_token FROM jobs WHERE id=?').get(id);
    if (!j) { json(res, 404, { error: 'No such job.' }); return true; }
    if (m[2] === 'link') {
      const f = new URLSearchParams((await readBody(req, 4096)).toString());
      if (!safeEq(f.get('csrf') || '', csrfOf(s))) { send(res, 403, 'This page expired. Go back and try again.', { 'Content-Type': 'text/plain' }); return true; }
      if (f.get('action') === 'off') { db.prepare('UPDATE jobs SET share_token=NULL WHERE id=?').run(id); log(id, s.email, 'Customer link switched off'); }
      else if (!j.share_token) { db.prepare('UPDATE jobs SET share_token=? WHERE id=?').run(crypto.randomBytes(16).toString('hex'), id); log(id, s.email, 'Customer link created'); }
      res.writeHead(302, { Location: `/admin/job/${id}#custlink` }); res.end(); return true;
    }
    if (!safeEq(String(req.headers['x-csrf'] || ''), csrfOf(s))) { json(res, 403, { error: 'This page expired. Reload it and try again.' }); return true; }
    let name = '', note = ''; try { name = decodeURIComponent(String(req.headers['x-file-name'] || '')); note = decodeURIComponent(String(req.headers['x-note'] || '')); } catch {}
    name = clean(name, 150).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_') || 'proof';
    const ext = ((/\.([a-z0-9]{1,5})$/i.exec(name) || [])[1] || '').toLowerCase();
    if (!PROOF[ext]) { json(res, 400, { error: 'A proof needs to be a PDF, JPG or PNG so the customer can open it.' }); return true; }
    let buf; try { buf = await readBody(req, MAX); } catch { json(res, 413, { error: 'That file is larger than 25 MB.' }); return true; }
    if (!buf.length) { json(res, 400, { error: 'That file looks empty.' }); return true; }
    const token = crypto.randomBytes(18).toString('base64url');
    fs.writeFileSync(path.join(UP_DIR, token), buf, { mode: 0o600 });
    const up = db.prepare('INSERT INTO uploads(token,created,name,ext,size,ip,job_id) VALUES(?,?,?,?,?,?,?)').run(token, now(), name, ext, buf.length, 'staff', id);
    db.prepare('INSERT INTO artwork(job_id,at,who,note,link,preview) VALUES(?,?,?,?,?,?)').run(id, now(), s.email, clean(note, 1000) || 'Proof: ' + name, `${baseUrl(req)}/admin/file/${Number(up.lastInsertRowid)}`, '');
    const ver = db.prepare('SELECT COUNT(*) n FROM artwork WHERE job_id=?').get(id).n;
    log(id, s.email, 'Proof uploaded as artwork version ' + ver + ': ' + name); items().proofUploaded(id, ver, clean(note, 1000));
    json(res, 200, { ok: true }); return true;
  }

  // The card on the staff job page.
  function card(j, s, req) {
    const csrf = `<input type="hidden" name="csrf" value="${csrfOf(s)}">`, link = j.share_token ? `${baseUrl(req)}/order/${j.share_token}` : '';
    const first = String(j.cname || '').trim().split(/\s+/)[0];
    const body = `Hi ${first},\n\nYou can follow your order (${j.title}) and check your proof on this page:\n${link}\n\nPlease read the proof carefully before approving it. Any questions, call us on 0414 332 990.\n\nWeis Printing`;
    return `<div class="card" id="custlink"><h2 style="margin-top:0">Customer page</h2>
<p style="font-size:.85rem;color:#64748b;margin:0 0 .8rem">A private page for this customer: where the order is up to, the latest artwork version as their proof, and buttons to approve it or ask for changes. Their answer is recorded in the history below and emailed to you. Nothing is sent to the customer until you send them the link yourself.</p>
<div class="row" style="align-items:end"><label style="flex:1;min-width:220px">Upload a proof for the customer (PDF, JPG or PNG) <input type="file" id="pf-file" accept=".pdf,.jpg,.jpeg,.png,.webp"></label><label style="flex:1;min-width:200px">What changed <input id="pf-note" maxlength="300" placeholder="e.g. Second proof, new time"></label><button type="button" id="pf-go" class="ghost">Upload proof</button></div><small id="pf-msg" style="display:block;color:#64748b;margin:.3rem 0 .8rem"></small>
${link ? `<div class="row"><input id="cl-url" readonly value="${esc(link)}" style="flex:1;min-width:240px;padding:.5rem .6rem;border:1px solid #cbd5e1;border-radius:6px;font-size:.85rem"><button type="button" id="cl-copy">Copy link</button><a class="btn ghost" href="${esc(link)}" target="_blank" rel="noopener">See what they see</a>${j.cemail ? `<a class="btn ghost" href="mailto:${esc(encodeURIComponent(j.cemail))}?subject=${encodeURIComponent('Your Weis Printing order')}&body=${encodeURIComponent(body)}">Open a ready-to-send email</a>` : ''}
<form method="post" action="/admin/job/${j.id}/link">${csrf}<input type="hidden" name="action" value="off"><button class="ghost" title="The link stops working straight away">Switch the link off</button></form></div>`
      : `<form method="post" action="/admin/job/${j.id}/link">${csrf}<input type="hidden" name="action" value="on"><button>Create a customer link</button></form>`}
<script>(function(){var c=document.getElementById('cl-copy');if(c)c.onclick=function(){var u=document.getElementById('cl-url');u.select();(navigator.clipboard?navigator.clipboard.writeText(u.value):Promise.reject()).then(function(){c.textContent='Copied'},function(){try{document.execCommand('copy');c.textContent='Copied'}catch(e){}})};
var go=document.getElementById('pf-go'),m=document.getElementById('pf-msg');go.onclick=function(){var f=document.getElementById('pf-file').files[0];if(!f){m.style.color='#991B1B';m.textContent='Choose a file first.';return}if(f.size>25*1024*1024){m.style.color='#991B1B';m.textContent='That file is larger than 25 MB.';return}
go.disabled=true;m.style.color='#64748b';m.textContent='Uploading...';fetch('/admin/job/${j.id}/proof',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-CSRF':${JSON.stringify(csrfOf(s))},'X-File-Name':encodeURIComponent(f.name),'X-Note':encodeURIComponent(document.getElementById('pf-note').value)},body:f}).then(function(r){return r.json().then(function(x){if(!r.ok)throw new Error(x.error||'That did not work.');location.reload()})}).catch(function(e){go.disabled=false;m.style.color='#991B1B';m.textContent=(e&&e.message&&e.message!=='Failed to fetch')?e.message:'Could not reach the server. Try again.'})}})()</script></div>`;
  }
  // The customer's private link for a job, made if it does not exist yet (used when staff email the customer).
  function linkFor(j, base, who) {
    let t = j.share_token;
    if (!t) { t = crypto.randomBytes(16).toString('hex'); db.prepare('UPDATE jobs SET share_token=? WHERE id=?').run(t, j.id); log(j.id, who, 'Customer link created'); }
    return `${base}/order/${t}`;
  }
  return { linkFor, publicRoute, adminRoute, card, serve, jobFor, shell, arts, STAGES, STEPS, HEAD };
};
