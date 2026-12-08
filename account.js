// Weis Printing sign-in for everyone, and the customer's own "My orders" page.
//  - /signin                    one sign-in page. Staff continue with Google and land on the dashboard.
//                               A customer types their email and is sent a link (no password to remember).
//  - /signin/link/<token>       the emailed link. It shows a button; pressing it signs the customer in.
//                               (A button, so a mail scanner that opens the link cannot use it up.)
//  - /account                   the customer's orders, newest first      /account/order/<id>  one order (same page as the private link)
//  - POST /account/signout
// A customer only ever sees jobs whose customer record carries the email address they proved they own.
// Staff (see users.js) use the same page: Google or the emailed link, and they land on the dashboard instead.
// The customer side is on unless "Let customers sign in" is unticked in Settings. The only email this sends is the
// sign-in link, and only to an address already on a customer record or a staff user, when that person asks for it.
//  - POST /account/order/<id>/again   "order this again": makes a new job at the enquiry stage and tells staff
'use strict';
const crypto = require('node:crypto');

module.exports = function (d) {
  const { db, esc, clean, send, readBody, limited, ipOf, baseUrl, melb, now, isEmail, isLocal, E, SECRET, ADMINS, cookies, setCookie, safeEq, sessionOf, sendTo, sendMail, limited: lim, startSession, users, order, stats } = d;
  db.exec('CREATE TABLE IF NOT EXISTS signin_links(hash TEXT PRIMARY KEY, email TEXT NOT NULL, created TEXT NOT NULL, expires INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0)');
  ['code TEXT', 'tries INTEGER NOT NULL DEFAULT 0'].forEach(c => { if (!db.prepare('PRAGMA table_info(signin_links)').all().some(x => x.name === c.split(' ')[0])) db.exec('ALTER TABLE signin_links ADD COLUMN ' + c); });
  const getSet = k => { const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k); return r ? r.v : ''; };
  const on = () => !!SECRET && getSet('account_on') !== '0';
  const DAYS = 30, LINK_MIN = 30;
  const sig = s => crypto.createHmac('sha256', SECRET).update('cust:' + s).digest('base64url');
  const sha = s => crypto.createHash('sha256').update(s).digest('hex');
  const dev = req => E.DEV_LOGIN === '1' && isLocal(req) && !req.headers['x-forwarded-for'];

  function custOf(req) {
    if (!on()) return null;
    const [body, mac] = String(cookies(req).wp_c || '').split('.');
    if (!body || !mac || !safeEq(mac, sig(body))) return null;
    try { const s = JSON.parse(Buffer.from(body, 'base64url').toString()); return s.exp > Date.now() && isEmail(s.email) ? s : null; } catch { return null; }
  }
  function startCustomer(req, res, email) {
    const body = Buffer.from(JSON.stringify({ email: String(email).toLowerCase(), exp: Date.now() + DAYS * 864e5 })).toString('base64url');
    setCookie(res, req, 'wp_c', body + '.' + sig(body), DAYS * 86400);
    stats().record(req, 'Customer signed in', '');
  }
  const hasOrders = email => !!db.prepare("SELECT 1 FROM customers WHERE email!='' AND lower(email)=? LIMIT 1").get(String(email).toLowerCase());
  const go = (res, to) => { res.writeHead(303, { Location: to, 'Cache-Control': 'no-store' }); res.end(); };
  const page = (res, code, title, body) => send(res, code, order().shell(title, body), order().HEAD);
  const CSS = '<style>.or{display:flex;align-items:center;gap:.8rem;color:#64748B;font-size:.85rem;margin:1.1rem 0}.or::before,.or::after{content:"";flex:1;border-top:1px solid #E2E8F0}input[type=email]{width:100%;font:inherit;padding:.65rem .7rem;border:1px solid #CBD5E1;border-radius:8px}.gbtn{background:#fff;color:#0B1220;border:1.5px solid #CBD5E1;width:100%;text-align:center}.full{width:100%}.job{display:block;text-decoration:none;color:inherit;border:1px solid #E2E8F0;border-radius:12px;padding:.9rem 1rem;margin:.6rem 0;background:#fff}.job:hover{border-color:#0F766E}.job b{display:block;font-size:1.02rem}.pill{display:inline-block;font-size:.78rem;font-weight:700;border-radius:99px;padding:.15rem .6rem;margin-top:.35rem;background:#F1F5F9;color:#334155}.pill.act{background:#CCFBF1;color:#0F766E}.bar{display:flex;justify-content:space-between;align-items:center;gap:.6rem;flex-wrap:wrap}.link{background:none;border:0;color:#0F766E;padding:0;font-weight:600;text-decoration:underline;cursor:pointer}.arts{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:.8rem}.arts a{display:block;text-decoration:none;color:inherit;background:#fff;border:1px solid #E2E8F0;border-radius:12px;padding:.6rem}.arts a:hover{border-color:#0F766E}.arts img,.arts .ph{display:flex;align-items:center;justify-content:center;width:100%;height:110px;object-fit:contain;background:#F1F5F9;border-radius:8px;margin-bottom:.4rem;color:#94A3B8;font-size:.8rem}.arts b{display:block;font-size:.86rem}textarea{width:100%;font:inherit;padding:.6rem .7rem;border:1px solid #CBD5E1;border-radius:8px;min-height:80px}</style>';

  function signinPage(req, res, msg) {
    const google = E.GOOGLE_CLIENT_ID || dev(req);
    if (!on()) return page(res, 200, 'Sign in', `${CSS}${msg || ''}<div class="card"><h1>Staff sign-in</h1><p class="mt">This page is for the Weis Printing team.</p><form method="post" action="/signin" style="margin-top:1rem"><label for="em">Your email address</label><input type="email" id="em" name="email" required maxlength="200" autocomplete="email"><p style="margin:.9rem 0 0"><button class="full">Email me a sign-in link</button></p></form>${google ? `<div class="or">or</div><a class="btn gbtn" href="/admin/login${dev(req) && !E.GOOGLE_CLIENT_ID ? '?dev=1' : ''}">Continue with Google</a>` : ''}</div>`);
    page(res, 200, 'Sign in', `${CSS}${msg || ''}<div class="card"><h1>Sign in</h1><p class="mt" style="margin:0 0 1rem">See your orders and your artwork, check a proof, pay an invoice, or order something again.</p>
<form method="post" action="/signin"><label for="em">Your email address</label><input type="email" id="em" name="email" required maxlength="200" autocomplete="email" placeholder="The one you gave us with your order">
<p style="margin:.9rem 0 0"><button class="full">Email me a sign-in link</button></p><p class="mt" style="margin:.6rem 0 0">No password needed. We send a link to your inbox and it signs you in.</p></form>
${google ? `<div class="or">or</div><a class="btn gbtn" href="/admin/login${dev(req) && !E.GOOGLE_CLIENT_ID ? '?dev=1' : ''}">Continue with Google</a><p class="mt" style="margin:.6rem 0 0">Weis Printing staff sign in on this page too.</p>` : ''}</div>`);
  }

  async function askLink(req, res) {
    let f; try { f = new URLSearchParams((await readBody(req, 4096)).toString()); } catch { return go(res, '/signin'); }
    const email = clean(f.get('email'), 200).toLowerCase(), staff = users().isStaff(email);
    if (!isEmail(email)) return signinPage(req, res, '<div class="card note"><b>That does not look like an email address.</b> Please check it and try again.</div>');
    const tooMany = limited('sgn:' + ipOf(req), 6, 10 * 60e3) || limited('sgn:' + email, 3, 60 * 60e3);
    let devLink = '', devCode = '';
    if (!tooMany && (staff || (on() && hasOrders(email)))) {
      const tok = crypto.randomBytes(32).toString('hex');
      db.prepare('DELETE FROM signin_links WHERE expires<?').run(Date.now() - 864e5);
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');      // staff get the link only: a 6-digit code is too short a key for the dashboard
      db.prepare('UPDATE signin_links SET used=1 WHERE email=? AND used=0').run(email);          // only the newest link and code work
      db.prepare('INSERT INTO signin_links(hash,email,created,expires,code) VALUES(?,?,?,?,?)').run(sha(tok), email, now(), Date.now() + LINK_MIN * 60e3, staff ? null : sha(email + ':' + code));
      const link = `${baseUrl(req)}/signin/link/${tok}`;
      const sent = await sendTo(email, 'Your Weis Printing sign-in link', `Hello,\n\nHere is your link to sign in to Weis Printing:\n${link}\n${staff ? '' : `\nOr type this code on the sign-in page: ${code}\n`}\nThe link ${staff ? 'works' : 'and the code work'} once, for the next ${LINK_MIN} minutes. If you did not ask for it, you can ignore this email.\n\nWeis Printing\n296 Orrong Road, Caulfield North\n0414 332 990`);
      if (!sent && dev(req)) { devLink = link; devCode = staff ? '(staff: link only)' : code; }
    }
    // The same answer whether or not the address is on file, so nobody can use this to find out who our customers are.
    page(res, 200, 'Check your email', `${CSS}<div class="card ok"><h1>Check your email</h1><p>If <b>${esc(email)}</b> is the address we have for your orders, a sign-in link and a 6-digit code are on their way. They work for ${LINK_MIN} minutes.</p>
${codeForm(email, '')}
<p class="mt">Nothing after a few minutes? Look in your junk folder, or you may have given us a different address. Call Weis Printing on <a href="tel:+61414332990">0414 332 990</a> and we will sort it out.</p>
${devLink ? `<p class="mt">Local preview only (no email is set up here): <a href="${esc(devLink)}">open the sign-in link</a>, or use code ${devCode}</p>` : ''}<p style="margin:1rem 0 0"><a href="/signin">Use a different address</a></p></div>`);
  }

  const codeForm = (email, msg) => `<form method="post" action="/signin/code" style="margin:1rem 0"><input type="hidden" name="email" value="${esc(email)}"><label for="cd">Have the code? Type it here</label><div style="display:flex;gap:.5rem"><input type="text" id="cd" name="code" inputmode="numeric" pattern="[0-9 ]*" maxlength="7" autocomplete="one-time-code" required placeholder="6 digits" style="letter-spacing:.2em;font-size:1.1rem"><button>Sign in</button></div>${msg ? `<p style="color:#B91C1C;font-weight:600;margin:.5rem 0 0">${msg}</p>` : ''}</form>`;
  async function useCode(req, res) {
    if (!on()) return go(res, '/signin');
    let f; try { f = new URLSearchParams((await readBody(req, 4096)).toString()); } catch { return go(res, '/signin'); }
    const email = clean(f.get('email'), 200).toLowerCase(), code = String(f.get('code') || '').replace(/\D/g, '');
    const again = msg => page(res, 200, 'Check your email', `${CSS}<div class="card"><h1>Type your code</h1><p class="mt">Sent to ${esc(email)}.</p>${codeForm(email, msg)}<p style="margin:1rem 0 0"><a href="/signin">Send me a new one</a></p></div>`);
    if (!isEmail(email)) return go(res, '/signin');
    if (limited('sgc:' + ipOf(req), 20, 10 * 60e3)) return send(res, 429, 'Too many tries', { 'Content-Type': 'text/plain' });
    const r = db.prepare('SELECT * FROM signin_links WHERE email=? AND used=0 AND expires>? ORDER BY expires DESC LIMIT 1').get(email, Date.now());
    if (!r || !r.code || r.tries >= 5) return again('That code has expired. Please ask for a new one.');
    if (code.length !== 6 || !safeEq(sha(email + ':' + code), r.code)) { db.prepare('UPDATE signin_links SET tries=tries+1 WHERE hash=?').run(r.hash); return again('That code is not right. Please check it and try again.'); }
    if (!db.prepare('UPDATE signin_links SET used=1 WHERE hash=? AND used=0').run(r.hash).changes) return again('That code has expired. Please ask for a new one.');
    startCustomer(req, res, email); go(res, '/account');
  }

  async function useLink(req, res, tok) {
    const bad = () => page(res, 410, 'Link expired', `${CSS}<div class="card note"><h1>This link has expired</h1><p>Sign-in links work once, for ${LINK_MIN} minutes.</p><p style="margin:1rem 0 0"><a class="btn" href="/signin">Send me a new one</a></p></div>`);
    if (limited('sgl:' + ipOf(req), 30, 10 * 60e3)) return send(res, 429, 'Too many tries', { 'Content-Type': 'text/plain' });
    const r = db.prepare('SELECT * FROM signin_links WHERE hash=?').get(sha(tok));
    if (!r || r.used || r.expires < Date.now()) return bad();
    if (req.method !== 'POST') return page(res, 200, 'Sign in', `${CSS}<div class="card"><h1>Sign in</h1><p>Signing in as <b>${esc(r.email)}</b>.</p><form method="post"><button class="full">Continue</button></form></div>`);
    if (!db.prepare('UPDATE signin_links SET used=1 WHERE hash=? AND used=0').run(r.hash).changes) return bad();
    if (users().isStaff(r.email)) { startSession(req, res, r.email); return go(res, '/admin'); }
    if (!on()) return go(res, '/signin');
    startCustomer(req, res, r.email); go(res, '/account');
  }

  function listPage(req, res, c) {
    const O = order(), rows = db.prepare("SELECT j.*, c.name cname FROM jobs j JOIN customers c ON c.id=j.customer_id WHERE c.email!='' AND lower(c.email)=? ORDER BY j.updated DESC LIMIT 200").all(c.email);
    const item = j => {
      const i = Math.max(0, O.STAGES.indexOf(j.stage)), all = O.arts(j.id), a = all[all.length - 1];
      let step = O.STEPS[0][0]; O.STEPS.forEach(s => { if (i >= s[1]) step = s[0]; });
      const proof = a && a.who !== 'customer' && !a.approved && i <= 4;
      const bill = j.invoice_no && (j.stage === 'ready' || j.stage === 'collected');
      const pill = proof ? '<span class="pill act">Proof ready to check</span>' : bill ? `<span class="pill act">Invoice ${esc(j.invoice_no)} to pay</span>` : j.stage === 'ready' ? `<span class="pill act">${j.handover === 'delivery' ? 'Ready' : 'Ready to collect'}</span>` : `<span class="pill">${esc(j.stage === 'paid' ? 'Finished' : step)}</span>`;
      const done = i >= 7 && !bill;
      return { past: done, html: `<div class="job"><a href="/account/order/${j.id}" style="text-decoration:none;color:inherit;display:block"><b>${esc(j.title)}</b><span class="mt">Last update ${esc(melb(j.updated))}</span><br>${pill}</a>${done ? `<p style="margin:.6rem 0 0"><a href="/account/order/${j.id}#again">Order this again</a></p>` : ''}</div>` };
    };
    const items = rows.map(item), cur = items.filter(x => !x.past), past = items.filter(x => x.past);
    const name = rows[0] ? String(rows[0].cname).trim().split(/\s+/)[0] : '';
    const byJob = new Map(rows.map(j => [j.id, j]));
    const art = rows.length ? db.prepare(`SELECT a.id, a.job_id, a.approved, (a.preview!='') has FROM artwork a WHERE a.who!='customer' AND a.job_id IN (${rows.map(j => j.id).join(',')}) ORDER BY a.id DESC`).all() : [];
    const seen = new Set(), saved = art.filter(a => a.approved || !art.some(b => b.job_id === a.job_id && b.approved)).filter(a => !seen.has(a.job_id) && seen.add(a.job_id)).slice(0, 12);
    const done = new URL(req.url, 'http://x').searchParams.get('done');
    page(res, 200, 'My orders', `${CSS}${done === 'again' ? '<div class="card ok"><b>Thank you, we have your request.</b> We will check the details and the price and be in touch before anything is printed.</div>' : done === 'slow' ? '<div class="card note"><b>That is a lot of requests in a short time.</b> Please call Weis Printing on 0414 332 990.</div>' : ''}<div class="card"><div class="bar"><div><div class="mt">Signed in as ${esc(c.email)}</div><h1>${name ? 'Hello ' + esc(name) : 'My orders'}</h1></div><form method="post" action="/account/signout"><button class="link">Sign out</button></form></div></div>
${rows.length ? `${cur.length ? `<h2 style="margin:1.2rem 0 0">Current orders</h2>${cur.map(x => x.html).join('')}` : ''}${past.length ? `<h2 style="margin:1.4rem 0 0">Past orders</h2>${past.map(x => x.html).join('')}` : ''}`
      : '<div class="card"><h2>No orders under this email yet</h2><p>If you have an order with us, it may be under a different email address. Call Weis Printing and we will link it for you.</p></div>'}
${saved.length ? `<h2 style="margin:1.4rem 0 .2rem">Your artwork</h2><p class="mt" style="margin:0 0 .6rem">The latest version we hold for each order, kept here so it is easy to find and reuse.</p><div class="arts">${saved.map(a => `<a href="/account/order/${a.job_id}">${a.has ? `<img src="/account/order/${a.job_id}/art/${a.id}.jpg" alt="" loading="lazy">` : '<span class="ph">File</span>'}<b>${esc(byJob.get(a.job_id).title)}</b><span class="mt">${a.approved ? 'Approved' : 'Proof'}</span></a>`).join('')}</div>` : ''}
<div class="card" style="margin-top:1.2rem"><h2>Need something printed?</h2><p style="margin:0 0 .8rem">Tell us what you need and we will come back with a quote.</p><a class="btn" href="/contact">Get a quote</a></div>`);
  }

  // "Order this again": a new job at the enquiry stage, copied from the old one, for staff to confirm and price.
  async function again(req, res, j, c) {
    let f; try { f = new URLSearchParams((await readBody(req, 4096)).toString()); } catch { return go(res, '/account'); }
    if (lim('again:' + c.email, 5, 3600e3)) return go(res, '/account?done=slow');
    const note = clean(f.get('text'), 1000), t = now();
    const id = Number(db.prepare('INSERT INTO jobs(created,updated,customer_id,title,details,stage,handover,assigned) VALUES(?,?,?,?,?,?,?,?)').run(t, t, j.customer_id, clean('Again: ' + j.title, 160), `Customer asked online to order job #${j.id} again.${note ? '\n\nWhat they said: ' + note : ''}\n\nDetails of the earlier job:\n${j.details || ''}`.slice(0, 5000), 'enquiry', j.handover || 'pickup', j.assigned || '').lastInsertRowid);
    db.prepare('INSERT INTO job_events(job_id,at,who,text) VALUES(?,?,?,?)').run(id, t, 'customer, online', `Customer asked to order job #${j.id} again${note ? ': ' + note : ''}`);
    sendMail(`Order again: ${j.title}`, `${j.cname} asked on the website to order this again: ${j.title} (job #${j.id}).${note ? '\n\nThey wrote: ' + note : ''}\n\nA new job is waiting at the enquiry stage: ${baseUrl(req)}/admin/job/${id}`).catch(() => {});
    stats().record(req, 'Customer asked to order again', '');
    go(res, '/account?done=again');
  }

  async function route(req, res, url) {
    const p = url.pathname.replace(/\/$/, '') || '/', get = req.method === 'GET' || req.method === 'HEAD';
    if (p === '/signin') {
      if (req.method === 'POST') return askLink(req, res);
      if (sessionOf(req)) return go(res, '/admin');
      if (custOf(req)) return go(res, '/account');
      return signinPage(req, res);
    }
    if (p === '/signin/code' && req.method === 'POST') return useCode(req, res);
    let m = p.match(/^\/signin\/link\/([a-f0-9]{64})$/);
    if (m) return useLink(req, res, m[1]);
    if (p === '/account/signout' && req.method === 'POST') { setCookie(res, req, 'wp_c', '', 0); return go(res, '/'); }
    const c = custOf(req);
    if (!c) return go(res, '/signin');
    if (p === '/account' && get) return listPage(req, res, c);
    m = p.match(/^\/account\/order\/(\d+)(?:\/(.+))?$/);
    const j = m && order().jobFor(+m[1], c.email);
    if (j && m[2] === 'again' && req.method === 'POST') return again(req, res, j, c);
    const fin = j && order().STAGES.indexOf(j.stage) >= 6;
    if (j) return order().serve(req, res, url, j, m[2] || '', '/account/order/' + j.id, `<p style="margin:0 0 .8rem"><a href="/account">&larr; All my orders</a></p>${CSS}<details class="card" id="again"${fin ? '' : ' hidden'}><summary style="cursor:pointer;font-weight:700">Order this again</summary><form method="post" action="/account/order/${j.id}/again" style="margin-top:.8rem"><label for="ag">Anything different this time? Quantity, date needed, wording (optional)</label><textarea id="ag" name="text" maxlength="1000"></textarea><p style="margin:.7rem 0 0"><button>Send the request</button></p><p class="mt" style="margin:.5rem 0 0">Nothing is printed or charged yet. We will confirm the details and the price with you first.</p></form></details><script>if(location.hash==='#again'){var a=document.getElementById('again');if(a)a.open=true}</script>`);
    page(res, 404, 'Not found', `${CSS}<div class="card"><h1>We could not find that</h1><p><a href="/account">Back to my orders</a></p></div>`);
  }
  return { route, on, custOf, startCustomer };
};
