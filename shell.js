// Weis Printing: the look of the staff side. The page frame (menu with icons and counts, the search bar on every page),
// the shared styles, and the "find anything" page.
//  - render(title, body, s)   wraps a page; without a session it is the plain sign-in frame
//  - /admin/find?q=           one search across jobs, customers, enquiries and email conversations
// Colour means something here: amber = waiting on us, blue = waiting on the customer, red = late, green = ready or done.
// Every job stage has its own colour (the st-* classes), used on the board, the dashboard and in search results.
'use strict';

module.exports = function (d) {
  const { db, esc, E, DRAFT, gmail, melb, blocked } = d;
  const I = p => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const ICON = {
    home: I('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>'), mail: I('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>'),
    chat: I('<path d="M21 12a8 8 0 0 1-8 8H5l-2 2V12a8 8 0 0 1 16 0z"/>'), check: I('<path d="M9 12l2 2 4-4"/><rect x="4" y="3" width="16" height="18" rx="2"/>'),
    phone: I('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>'), board: I('<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="11" rx="1.5"/><rect x="17" y="4" width="4" height="7" rx="1.5"/>'),
    folder: I('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'), users: I('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>'),
    inbox: I('<path d="M3 13l3-8h12l3 8v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 13h5l1 3h6l1-3h5"/>'), card: I('<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19"/>'),
    bill: I('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'), chart: I('<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>'), pulse: I('<path d="M3 12h4l2-6 4 12 2-6h6"/>'),
    gear: I('<circle cx="12" cy="12" r="3"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>'), search: I('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
    plus: I('<path d="M12 5v14M5 12h14"/>'), clock: I('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'), bag: I('<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>'), out: I('<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>'), globe: I('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'),
  };
  const NAV = [
    ['Today', [['/admin', 'Dashboard', 'home'], ['/admin/inbox', 'Emails', 'mail'], ['/admin/enquiries', 'Enquiries', 'inbox']]],
    ['Work', [['/admin/jobs', 'Jobs', 'board'], ['/admin/projects', 'Projects', 'folder'], ['/admin/customers', 'Customers', 'users']]],
    ['Money', [['/admin/payments', 'Payments in', 'card'], ['/admin/bills', 'Bills to pay', 'bill'], ['/admin/reports', 'Reports', 'chart']]],
    ['Tools', [['/admin/assistant', 'Assistant', 'chat'], ['/admin/check', 'Check artwork', 'check'], ['/admin/phone', 'Phone', 'phone'], ['/admin/analytics', 'Website stats', 'pulse'], ['/admin/users', 'People', 'users'], ['/admin/settings', 'Settings', 'gear']]],
  ];
  // Menu entries for things that are not connected yet stay out of the live menu: the AI pages until the key is set, Emails until an inbox is connected.
  const navOn = h => DRAFT || (h === '/admin/check' || h === '/admin/phone' ? !!E.ANTHROPIC_API_KEY : h === '/admin/inbox' ? gmail().boxes().length > 0 : true);
  const n1 = sql => { try { return db.prepare(sql).get().n; } catch { return 0; } };
  const counts = () => ({
    '/admin': n1("SELECT COUNT(*) n FROM items i JOIN jobs j ON j.id=i.job_id WHERE i.status='open' AND i.turn='us' AND j.stage!='paid'"),
    '/admin/enquiries': n1("SELECT COUNT(*) n FROM enquiries WHERE status='new'"),
    '/admin/inbox': n1(`SELECT COUNT(*) n FROM mail_threads WHERE hidden=0 AND last_out=0 AND done_at<last_at AND last_at>${Date.now() - 45 * 864e5}`),
  });
  const slug = st => 'st-' + String(st || '').toLowerCase().replace(/[^a-z]+/g, '-');
  const avatar = name => { const s = String(name || '?').trim(), p = s.split(/\s+/), ini = ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase(); let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 6; return `<span class="ava a${h}" aria-hidden="true">${esc(ini)}</span>`; };

  const CSS = `:root{--nv:#0B1220;--tl:#0F766E;--tl2:#2DD4BF;--bg:#F2F5F9;--line:#E6EBF1;--mt:#5B6777;--ink:#101828;--r:18px;--sh:0 1px 2px rgba(16,24,40,.04),0 10px 28px -14px rgba(16,24,40,.16)}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 'DM Sans',system-ui,Segoe UI,sans-serif;background:var(--bg);color:var(--ink)}a{color:var(--tl)}
h1,h2,h3,.brand,.stats b{font-family:'Manrope',system-ui,sans-serif}h1{font-size:1.6rem;margin:.2rem 0 1rem;letter-spacing:-.02em}h2{font-size:1.08rem;margin:1.6rem 0 .7rem;letter-spacing:-.01em}
.side{position:fixed;inset:0 auto 0 0;width:236px;background:linear-gradient(180deg,#0B1220,#0E1A2B);color:#fff;display:flex;flex-direction:column;padding:1.1rem .8rem;z-index:50;overflow-y:auto}
.brand{display:flex;align-items:center;gap:.55rem;color:#fff;text-decoration:none;font-weight:800;font-size:1.15rem;padding:.2rem .5rem 1rem}.brand img{width:30px;height:30px}.brand b{color:#29B6E8}
.side nav{display:flex;flex-direction:column;gap:.1rem}.side nav h4{margin:.9rem .8rem .25rem;font:700 .66rem/1 'DM Sans',sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#64748B}.side nav h4:first-child{margin-top:.1rem}
.side nav a{display:flex;align-items:center;gap:.65rem;color:#B6C2D2;text-decoration:none;font-weight:500;padding:.5rem .75rem;border-radius:12px;font-size:.93rem}.side nav a svg{flex:none;opacity:.85}
.side nav a:hover{background:rgba(255,255,255,.07);color:#fff}.side nav a.on{background:linear-gradient(90deg,#0F766E,#0E8FA3);color:#fff;font-weight:600;box-shadow:0 6px 16px -8px #0E8FA3}
.side nav a em{margin-left:auto;font-style:normal;font-size:.72rem;font-weight:700;background:#F59E0B;color:#1F1300;border-radius:20px;min-width:1.4rem;text-align:center;padding:.05rem .4rem}
.side .who{margin-top:auto;padding:1rem .6rem 0;font-size:.78rem;color:#8391A5;word-break:break-all}.side .who a{color:#99F6E4;display:block;margin-top:.3rem}
.topbar,.tabbar{display:none}
main{margin-left:236px;padding:1.2rem 2rem 3rem;max-width:1500px}
.find{display:flex;gap:.7rem;align-items:center;margin-bottom:1.3rem}.find form{flex:1;max-width:620px;position:relative;margin:0}.find form svg{position:absolute;left:.95rem;top:50%;transform:translateY(-50%);color:#94A3B8}
.find input{width:100%;padding:.72rem 1rem .72rem 2.7rem;border:1px solid transparent;border-radius:999px;background:#fff;box-shadow:var(--sh);font-size:.95rem}.find input:focus{outline:0;border-color:var(--tl2);box-shadow:0 0 0 4px rgba(45,212,191,.2)}
.find kbd{position:absolute;right:.9rem;top:50%;transform:translateY(-50%);font:600 .7rem 'DM Sans',sans-serif;color:#94A3B8;border:1px solid #E2E8F0;border-radius:6px;padding:.05rem .4rem}
.find .new{display:inline-flex;align-items:center;gap:.4rem;background:var(--tl);color:#fff;text-decoration:none;border-radius:999px;padding:.65rem 1.15rem;font-weight:700;font-size:.92rem;white-space:nowrap;box-shadow:0 8px 18px -10px var(--tl)}.find .new:hover{filter:brightness(1.08)}
table{width:100%;border-collapse:separate;border-spacing:0;background:#fff;border-radius:var(--r);overflow:hidden;box-shadow:var(--sh)}
th,td{text-align:left;padding:.75rem 1rem;border-bottom:1px solid var(--line);vertical-align:top;font-size:.9rem}th{background:#fff;font-size:.7rem;text-transform:uppercase;letter-spacing:.08em;color:#94A3B8;font-weight:700}tr:last-child td{border-bottom:0}tr:hover td{background:#F8FBFC}
td a{font-weight:600;text-decoration:none}td a:hover{text-decoration:underline}
.tag{display:inline-block;padding:.14rem .7rem;border-radius:20px;font-size:.74rem;font-weight:700;background:#E9EEF2;color:#334155}.tag.new{background:#FEF3C7;color:#92400E}.tag.paid,.tag.done{background:#D1FAE5;color:#065F46}.tag.spam,.tag.abandoned{background:#FEE2E2;color:#991B1B}.tag.replied,.tag.quoted{background:#E0F2FE;color:#075985}
.card{background:#fff;border-radius:var(--r);padding:1.25rem 1.45rem;box-shadow:var(--sh);margin-bottom:1.1rem}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:.9rem;margin-bottom:1.4rem}.stats .card{margin:0;font-size:.86rem;color:var(--mt)}.stats b{display:block;font-size:1.8rem;color:var(--ink);line-height:1.2;margin-bottom:.15rem}
pre{white-space:pre-wrap;font:inherit;margin:0}small{color:var(--mt)}
button,select,textarea,input{font:inherit}button{background:var(--tl);color:#fff;border:0;border-radius:999px;padding:.55rem 1.15rem;font-weight:600;cursor:pointer}button:hover{filter:brightness(1.08)}
main button.ghost,main .btn.ghost{border-radius:999px}main .btn,main h1 .btn{border-radius:999px}
textarea{width:100%;min-height:110px;padding:.65rem .8rem;border:1px solid #D5DDE6;border-radius:12px}select{padding:.5rem .7rem;border:1px solid #D5DDE6;border-radius:12px;background:#fff}
main label input,main label select,main label textarea,main input[name=q]{border-radius:12px!important}
input:focus,select:focus,textarea:focus{outline:2px solid var(--tl2);outline-offset:1px}
.tabs{display:flex;flex-wrap:wrap;gap:.4rem;margin-bottom:1rem}.tabs a{padding:.4rem 1rem;border-radius:20px;background:#fff;text-decoration:none;font-size:.86rem;font-weight:600;color:#334155;box-shadow:var(--sh)}.tabs a.on{background:var(--tl);color:#fff}
.plain{max-width:460px;margin:12vh auto;padding:0 1rem}
.ava{display:inline-flex;align-items:center;justify-content:center;flex:none;width:2rem;height:2rem;border-radius:50%;font:700 .72rem 'Manrope',sans-serif;letter-spacing:.02em}
.ava.a0{background:#CCFBF1;color:#115E59}.ava.a1{background:#E0F2FE;color:#075985}.ava.a2{background:#EDE9FE;color:#5B21B6}.ava.a3{background:#FEF3C7;color:#92400E}.ava.a4{background:#DCFCE7;color:#166534}.ava.a5{background:#E2E8F0;color:#334155}
.st{display:inline-block;border-radius:20px;padding:.1rem .65rem;font-size:.72rem;font-weight:700;text-transform:capitalize;background:var(--sb);color:var(--sc);white-space:nowrap}
.st-enquiry{--sc:#475569;--sb:#E2E8F0;--sd:#94A3B8}.st-quote-sent{--sc:#075985;--sb:#E0F2FE;--sd:#38BDF8}.st-approved{--sc:#115E59;--sb:#CCFBF1;--sd:#14B8A6}.st-artwork{--sc:#5B21B6;--sb:#EDE9FE;--sd:#8B5CF6}
.st-proof-sent{--sc:#92400E;--sb:#FEF3C7;--sd:#F59E0B}.st-printing{--sc:#1E40AF;--sb:#DBEAFE;--sd:#3B82F6}.st-ready{--sc:#166534;--sb:#DCFCE7;--sd:#22C55E}.st-collected{--sc:#3F6212;--sb:#ECFCCB;--sd:#84CC16}.st-paid{--sc:#334155;--sb:#F1F5F9;--sd:#CBD5E1}
.fr{display:flex;align-items:center;gap:.75rem;padding:.7rem .9rem;border-radius:14px;text-decoration:none;color:var(--ink)}.fr:hover{background:#F1F7F8}.fr b{display:block;font-size:.95rem}.fr span.s{display:block;font-size:.82rem;color:var(--mt)}.fr .g{flex:1;min-width:0}.fr .ic{display:inline-flex;align-items:center;justify-content:center;width:2rem;height:2rem;border-radius:50%;background:#EEF2F6;color:#475569;flex:none}
@media(max-width:900px){
 .side{transform:translateX(-100%);transition:transform .2s;width:min(290px,84vw);padding-top:calc(1.1rem + env(safe-area-inset-top,0px))}.side.open{transform:none;box-shadow:0 0 0 100vmax rgba(11,18,32,.5)}
 .topbar{display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;z-index:40;background:var(--nv);padding:calc(.6rem + env(safe-area-inset-top,0px)) 1rem .6rem}.topbar .brand{padding:0;font-size:1.05rem}.topbar span{color:#B6C2D2;font-size:.85rem;font-weight:600}
 main{margin-left:0;padding:1rem max(1rem,env(safe-area-inset-left,0px)) 6rem}.find kbd{display:none}.find .new span{display:none}.find .new{padding:.7rem}
 .tabbar{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;position:fixed;inset:auto 0 0 0;z-index:45;background:#fff;border-top:1px solid var(--line);padding-bottom:env(safe-area-inset-bottom,0px);box-shadow:0 -8px 24px -18px rgba(16,24,40,.4)}
 .tabbar a,.tabbar button{display:flex;flex-direction:column;align-items:center;gap:.15rem;padding:.55rem .2rem .5rem;font-size:.68rem;font-weight:600;color:var(--mt);text-decoration:none;background:none;border:0;border-radius:0}.tabbar a.on{color:var(--tl)}
 table{display:block;overflow-x:auto;white-space:nowrap}table td{white-space:normal;min-width:110px}
 h1{font-size:1.35rem}
}`;

  function render(title, body, s) {
    const head = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><link rel="icon" href="/img/favicon-32.png" type="image/png"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@600;700;800&family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600;9..40,700&display=swap"><title>${esc(title)} | Weis Printing admin</title><style>${CSS}</style></head><body>`;
    const brand = '<a class="brand" href="/admin"><img src="/img/favicon-192.png" alt=""><span><b>Weis</b> Printing</span></a>';
    if (!s) return `${head}<div class="plain">${brand.replace('class="brand"', 'class="brand" style="color:#0B1220"')}${body}</div></body></html>`;
    const n = s.can && s.can.all ? counts() : {}, ok = h => navOn(h) && !blocked(h, s);
    const nav = NAV.map(([g, list]) => { const on = list.filter(x => ok(x[0])); return on.length ? `<h4>${g}</h4>` + on.map(([h, l, ic]) => `<a href="${h}">${ICON[ic]}<span>${l}</span>${n[h] ? `<em>${n[h]}</em>` : ''}</a>`).join('') : ''; }).join('');
    return `${head}<div class="topbar">${brand}<span>${esc(title)}</span></div>
<aside class="side" id="side">${brand}<nav>${nav}<h4>Website</h4><a href="/" target="_blank">${ICON.globe}<span>View the website</span></a></nav><div class="who">${esc(s.email)}<a href="/admin/logout">Sign out</a></div></aside>
<main><div class="find"><form action="/admin/find" role="search">${ICON.search}<input name="q" id="findq" autocomplete="off" placeholder="Find a job, customer, enquiry or invoice number" aria-label="Search"><kbd>/</kbd></form><a class="new" href="/admin/job/new">${ICON.plus}<span>New job</span></a></div>${body}</main>
<nav class="tabbar"><a href="/admin">${ICON.home}Home</a><a href="/admin/jobs">${ICON.board}Jobs</a>${ok('/admin/customers') ? `<a href="/admin/customers">${ICON.users}Customers</a>` : ''}${ok('/admin/assistant') ? `<a href="/admin/assistant">${ICON.chat}Ask</a>` : ''}<button type="button" onclick="document.getElementById('side').classList.toggle('open')">${I('<path d="M4 7h16M4 12h16M4 17h16"/>')}More</button></nav>
<script>(function(){var p=location.pathname,m={'/admin/job':'/admin/jobs','/admin/project':'/admin/projects','/admin/customer':'/admin/customers','/admin/enquiry':'/admin/enquiries','/admin/find':''};for(var k in m)if(p.indexOf(k+'/')===0||p===k)p=m[k];[].forEach.call(document.querySelectorAll('.side nav a,.tabbar a'),function(a){if(a.getAttribute('href')===p)a.classList.add('on')});document.addEventListener('click',function(e){var s=document.getElementById('side');if(s.classList.contains('open')&&!s.contains(e.target)&&!e.target.closest('.tabbar'))s.classList.remove('open')});
var q=document.getElementById('findq'),u=new URLSearchParams(location.search).get('q');if(q&&u&&location.pathname==='/admin/find')q.value=u;document.addEventListener('keydown',function(e){if(e.key==='/'&&q&&!/INPUT|TEXTAREA|SELECT/.test((e.target.tagName||''))){e.preventDefault();q.focus()}})})()</script></body></html>`;
  }

  // ---------- find anything ----------
  function findPage(url, s) {
    const all = !s || (s.can && s.can.all), mine = s && s.name || '~nobody~';
    const q = String(url.searchParams.get('q') || '').trim().slice(0, 100), like = '%' + q.toLowerCase().replace(/[%_]/g, ' ') + '%';
    if (!q) return '<h1>Find</h1><div class="card">Type a name, a job, a phone number, an email address or an invoice number in the box above.</div>';
    const rows = (sql, ...v) => { try { return db.prepare(sql).all(...v); } catch { return []; } };
    const num = /^#?\d{1,7}$/.test(q) ? +q.replace('#', '') : 0, ph = q.replace(/\D/g, ''), phLike = ph.length >= 4 ? '%' + ph + '%' : '~none~';
    const jobs = rows("SELECT j.id, j.title, j.stage, j.due, j.invoice_no, j.assigned, c.name cname FROM jobs j JOIN customers c ON c.id=j.customer_id WHERE j.id=? OR lower(j.title) LIKE ? OR lower(j.details) LIKE ? OR lower(j.invoice_no) LIKE ? OR lower(c.name) LIKE ? OR lower(c.org) LIKE ? OR lower(c.email) LIKE ? OR replace(replace(c.phone,' ',''),'-','') LIKE ? ORDER BY j.stage='paid', j.id DESC LIMIT 40", num, like, like, like, like, like, like, phLike).filter(j => all || j.assigned === mine);
    const custs = !all ? [] : rows("SELECT c.*, (SELECT COUNT(*) FROM jobs j WHERE j.customer_id=c.id) n FROM customers c WHERE lower(c.name) LIKE ? OR lower(c.org) LIKE ? OR lower(c.email) LIKE ? OR replace(replace(c.phone,' ',''),'-','') LIKE ? ORDER BY c.id DESC LIMIT 20", like, like, like, phLike);
    const enqs = !all ? [] : rows("SELECT * FROM enquiries WHERE status!='spam' AND (lower(name) LIKE ? OR lower(email) LIKE ? OR lower(product) LIKE ? OR lower(message) LIKE ? OR replace(replace(phone,' ',''),'-','') LIKE ?) ORDER BY id DESC LIMIT 20", like, like, like, like, phLike);
    const mails = !all ? [] : rows('SELECT * FROM mail_threads WHERE hidden=0 AND (lower(subject) LIKE ? OR lower(other) LIKE ? OR lower(other_name) LIKE ?) ORDER BY last_at DESC LIMIT 15', like, like, like);
    const sec = (label, n, html) => n ? `<div class="card"><h2 style="margin-top:0">${label} <small style="font-weight:500">${n}</small></h2>${html}</div>` : '';
    const total = jobs.length + custs.length + enqs.length + mails.length;
    return `<h1>Results for "${esc(q)}"</h1>${total ? '' : '<div class="card">Nothing matches. Try part of a name, a phone number, or an invoice number.</div>'}
${sec('Jobs', jobs.length, jobs.map(j => `<a class="fr" href="/admin/job/${j.id}">${avatar(j.cname)}<span class="g"><b>${esc(j.title)}</b><span class="s">Job #${j.id} · ${esc(j.cname)}${j.invoice_no ? ' · invoice ' + esc(j.invoice_no) : ''}</span></span><span class="st ${slug(j.stage)}">${esc(j.stage)}</span></a>`).join(''))}
${sec('Customers', custs.length, custs.map(c => `<a class="fr" href="/admin/customer/${c.id}">${avatar(c.name)}<span class="g"><b>${esc(c.name)}</b><span class="s">${esc([c.org, c.email, c.phone].filter(Boolean).join(' · '))}</span></span><span class="s">${c.n} job${c.n === 1 ? '' : 's'}</span></a>`).join(''))}
${sec('Enquiries', enqs.length, enqs.map(e => `<a class="fr" href="/admin/enquiry/${e.id}"><span class="ic">${ICON.inbox}</span><span class="g"><b>${esc(e.name)}</b><span class="s">${esc(e.product || 'General enquiry')} · ${melb(e.created)}</span></span><span class="tag ${esc(e.status)}">${esc(e.status)}</span></a>`).join(''))}
${sec('Email conversations', mails.length, mails.map(t => `<a class="fr" href="/admin/inbox?tab=all#mail-${t.box_id}-${esc(t.thread)}"><span class="ic">${ICON.mail}</span><span class="g"><b>${esc(t.subject)}</b><span class="s">${esc(t.other_name || t.other)}</span></span></a>`).join(''))}`;
  }

  return { render, findPage, avatar, slug, ICON, CSS };
};
