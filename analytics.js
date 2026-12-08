// Weis Printing website stats: which pages people visit and what they do, counted on this server.
// No cookies, no outside service, and nothing that identifies a person: an IP address is never stored.
// To count "visitors" it keeps a short code made from the address, the browser and a secret that changes every day,
// so the same person on the same day counts once and cannot be recognised the next day.
//  - POST /api/t            the website reports a page view or an action
//  - /admin/analytics       staff: pages, where visitors came from, the help box step by step, other actions
// Signed-in staff and known robots are not counted.
'use strict';
const crypto = require('node:crypto');

module.exports = function (d) {
  const { db, esc, clean, json, send, readBody, limited, ipOf, adminShell, sessionOf, pageMeta, DETAIL } = d;
  db.exec(`CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS hits(id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, detail TEXT DEFAULT '', ref TEXT DEFAULT '', device TEXT DEFAULT '', vid TEXT DEFAULT '', secs INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS hits_day ON hits(day, kind);`);
  const melbDay = (t = Date.now()) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' });
  let salt = { day: '', v: '' };
  function saltNow() {                                      // one secret per day, replaced the next day so old codes cannot be worked back
    const day = melbDay();
    if (salt.day !== day) {
      const r = db.prepare("SELECT v FROM settings WHERE k='stats_salt'").get(), [sd, sv] = String(r ? r.v : '').split(':');
      salt = sd === day && sv ? { day, v: sv } : { day, v: crypto.randomBytes(16).toString('hex') };
      db.prepare("INSERT INTO settings(k,v) VALUES('stats_salt',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(day + ':' + salt.v);
    }
    return salt.v;
  }
  const BOT = /bot|crawl|spider|slurp|headless|lighthouse|preview|monitor|curl|wget|python|node-fetch|facebookexternalhit|whatsapp/i;
  const who = req => { const ua = String(req.headers['user-agent'] || ''); return { ua, vid: crypto.createHash('sha256').update(saltNow() + '|' + ipOf(req) + '|' + ua).digest('hex').slice(0, 12), device: /Mobi|Android|iPhone|iPod/i.test(ua) ? 'phone' : /iPad|Tablet/i.test(ua) ? 'tablet' : 'computer' }; };
  const skip = req => !!sessionOf(req) || /(?:^|;\s*)wp_ns=1/.test(String(req.headers.cookie || '')) || BOT.test(String(req.headers['user-agent'] || '')) || !req.headers['user-agent'];
  const put = (kind, name, detail, ref, w, secs) => db.prepare('INSERT INTO hits(day,kind,name,detail,ref,device,vid,secs) VALUES(?,?,?,?,?,?,?,?)').run(melbDay(), kind, name, detail || '', ref || '', w.device, w.vid, secs || 0);
  // Used by the server itself for things it knows for certain, such as a request that was really sent.
  function record(req, name, detail) { try { if (!skip(req)) put('action', clean(name, 60), clean(detail, 80), '', who(req)); } catch (e) { console.error('[stats]', e.message); } }

  const EVENTS = ['help', 'help step', 'help choice', 'help answer', 'tap', 'start here'];
  const knownPage = s => s === 'home' || (/^[a-z0-9-]{1,40}$/.test(s) && !!pageMeta(s));
  async function api(req, res) {
    if (skip(req) || limited('t:' + ipOf(req), 150, 10 * 60e3)) return send(res, 204, '');
    let b; try { b = JSON.parse((await readBody(req, 2048)).toString() || '{}'); } catch { return send(res, 204, ''); }
    const k = b.k, name = clean(b.n, 60), detail = clean(b.d, 80), w = who(req);
    try {
      if (k === 'page' && knownPage(name)) { let ref = ''; try { ref = b.r ? new URL(String(b.r)).hostname.replace(/^www\./, '').slice(0, 60) : ''; } catch {} put('page', name, b.f ? 'first' : '', b.f ? ref : '', w); }
      else if (k === 'time' && knownPage(name)) { const s = Math.round(+b.s); if (s >= 2 && s <= 1800) put('time', name, '', '', w, s); }
      else if (k === 'event' && EVENTS.includes(name) && detail) put('event', name, detail, '', w);
    } catch (e) { console.error('[stats]', e.message); }
    send(res, 204, '');
  }
  setInterval(() => { try { db.prepare('DELETE FROM hits WHERE day<?').run(melbDay(Date.now() - 400 * 864e5)); } catch (e) { console.error('[stats]', e.message); } }, 24 * 3600e3).unref();

  // ---------- the staff page ----------
  const RANGES = { 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days' };
  const STEPS = [['opened', 'Opened the help box'], ['started a quote', 'Started a quote'], ['step:purpose', 'Said what it is for'], ['step:items', 'Said what they want printed'], ['step:qty', 'Said how many'], ['step:needed', 'Said when they need it'], ['step:art', 'Answered about artwork'], ['step:hand', 'Chose pick up or delivery'], ['reached the summary', 'Reached the summary'], ['sent', 'Sent the request']];
  const QLABEL = { purpose: 'What it is for', items: 'What they want printed', qty: 'How many', needed: 'When they need it', lang: 'Language', art: 'Artwork', hand: 'Pick up or delivery', about: 'Call back about', when: 'Best time to call' };
  const pageName = s => s === 'home' ? 'Home page' : (() => { const m = pageMeta(s); return m ? String(m[0]).replace(/ \| Weis Printing.*$/, '') : s; })();
  const mins = s => s >= 60 ? Math.floor(s / 60) + ' min ' + (s % 60) + ' s' : s + ' s';
  function page(res, s, url) {
    const n = RANGES[url.searchParams.get('r')] ? +url.searchParams.get('r') : 30, from = melbDay(Date.now() - (n - 1) * 864e5);
    const one = (q, ...a) => db.prepare(q).get(from, ...a).n;
    const views = one("SELECT COUNT(*) n FROM hits WHERE day>=? AND kind='page'"), visitors = one("SELECT COUNT(DISTINCT day||vid) n FROM hits WHERE day>=? AND kind='page'");
    const perDay = Object.fromEntries(db.prepare("SELECT day, COUNT(DISTINCT vid) v, COUNT(*) p FROM hits WHERE day>=? AND kind='page' GROUP BY day").all(from).map(r => [r.day, r]));
    const days = []; for (let i = n - 1; i >= 0; i--) { const dd = melbDay(Date.now() - i * 864e5); days.push({ day: dd, v: perDay[dd] ? perDay[dd].v : 0, p: perDay[dd] ? perDay[dd].p : 0 }); }
    const maxV = Math.max(1, ...days.map(x => x.v));
    const pages = db.prepare("SELECT name, COUNT(*) p, COUNT(DISTINCT day||vid) v FROM hits WHERE day>=? AND kind='page' GROUP BY name ORDER BY p DESC LIMIT 25").all(from);
    const times = Object.fromEntries(db.prepare("SELECT name, CAST(AVG(secs) AS INTEGER) a FROM hits WHERE day>=? AND kind='time' GROUP BY name").all(from).map(r => [r.name, r.a]));
    const refs = db.prepare("SELECT CASE WHEN ref='' THEN 'Typed the address, a saved link, or not known' ELSE ref END r, COUNT(*) c FROM hits WHERE day>=? AND kind='page' AND detail='first' GROUP BY r ORDER BY c DESC LIMIT 12").all(from);
    const devs = db.prepare("SELECT device, COUNT(DISTINCT day||vid) c FROM hits WHERE day>=? AND kind='page' GROUP BY device ORDER BY c DESC").all(from);
    const ppl = (kind, name, detail) => db.prepare(`SELECT COUNT(DISTINCT day||vid) n FROM hits WHERE day>=? AND kind=? AND name=?${detail ? ' AND detail=?' : ''}`).get(from, kind, name, ...(detail ? [detail] : [])).n;
    const funnel = STEPS.map(([k, label]) => [label, k === 'sent' ? db.prepare("SELECT COUNT(DISTINCT day||vid) n FROM hits WHERE day>=? AND kind='action' AND name='Help box request sent'").get(from).n : k.startsWith('step:') ? ppl('event', 'help step', k.slice(5)) : ppl('event', 'help', k)]);
    const top = funnel[0][1];
    const choices = db.prepare("SELECT detail, COUNT(*) c FROM hits WHERE day>=? AND kind='event' AND name='help choice' GROUP BY detail ORDER BY c DESC LIMIT 200").all(from);
    const byQ = {}; for (const r of choices) { const i = r.detail.indexOf(': '); const q = r.detail.slice(0, i), a = r.detail.slice(i + 2); (byQ[q] = byQ[q] || []).push([a, r.c]); }
    const answers = db.prepare("SELECT detail, COUNT(*) c FROM hits WHERE day>=? AND kind='event' AND name='help answer' GROUP BY detail ORDER BY c DESC LIMIT 12").all(from);
    const actions = db.prepare("SELECT name||CASE WHEN kind='event' THEN ': '||detail ELSE '' END a, COUNT(*) c, COUNT(DISTINCT day||vid) v FROM hits WHERE day>=? AND (kind='action' OR (kind='event' AND name IN ('tap','start here'))) GROUP BY a ORDER BY c DESC LIMIT 30").all(from);
    const enq = db.prepare("SELECT source, COUNT(*) c FROM enquiries WHERE created>=? AND status!='spam' GROUP BY source ORDER BY c DESC").all(new Date(Date.now() - n * 864e5).toISOString());
    const SRC = { contact: 'Contact page form', assistant: 'Help box or chat', 'artwork check': 'Artwork check', phone: 'Phone receptionist' };
    const bar = (c, max) => `<div class="st-bar"><i style="width:${Math.max(2, Math.round(100 * c / Math.max(1, max)))}%"></i></div>`;
    const tbl = (head, rows, empty) => rows.length ? `<table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.join('')}</table>` : `<p style="margin:0;color:#64748b">${empty}</p>`;
    const stat = (v, l) => `<div class="card"><b>${v}</b>${l}</div>`;
    const sent = enq.reduce((x, r) => x + r.c, 0);
    send(res, 200, adminShell('Website stats', `<h1>Website stats</h1>
<div class="tabs">${Object.entries(RANGES).map(([k, v]) => `<a class="${+k === n ? 'on' : ''}" href="/admin/analytics?r=${k}">${v}</a>`).join('')}</div>
<div class="stats">${stat(visitors, 'visits')}${stat(views, 'pages looked at')}${stat(top, 'opened the help box')}${stat(sent, 'requests received')}</div>
<p class="st-how">A visit is one person on one day. Staff signed in to this dashboard and search-engine robots are not counted. Counting started when this page went live, so earlier days show nothing.</p>
<div class="card"><h2 style="margin-top:0">Visits each day</h2><div class="st-chart">${days.map(x => `<div class="st-col" title="${esc(x.day)}: ${x.v} visits, ${x.p} pages"><span>${x.v || ''}</span><i style="height:${Math.round(100 * x.v / maxV)}%"></i></div>`).join('')}</div><div class="st-axis"><span>${esc(days[0].day)}</span><span>${esc(days[days.length - 1].day)}</span></div></div>
<div class="card"><h2 style="margin-top:0">Which pages people look at</h2>${tbl(['Page', 'Times opened', '', 'Visits', 'Average time on it'], pages.map(p => `<tr><td><a href="/${p.name === 'home' ? '' : esc(p.name)}" target="_blank">${esc(pageName(p.name))}</a></td><td>${p.p}</td><td style="width:30%">${bar(p.p, pages[0].p)}</td><td>${p.v}</td><td>${times[p.name] ? mins(times[p.name]) : '-'}</td></tr>`), 'No visits counted yet.')}
<p class="st-how">Time on a page is a rough guide: it is only measured while the page is on screen, and not every browser reports it.</p></div>
<div class="st-two"><div class="card"><h2 style="margin-top:0">Where visitors came from</h2>${tbl(['From', 'Visits', ''], refs.map(r => `<tr><td>${esc(r.r)}</td><td>${r.c}</td><td style="width:40%">${bar(r.c, refs[0].c)}</td></tr>`), 'Nothing yet.')}</div>
<div class="card"><h2 style="margin-top:0">Phone or computer</h2>${tbl(['Device', 'Visits', ''], devs.map(r => `<tr><td>${esc(r.device)}</td><td>${r.c}</td><td style="width:40%">${bar(r.c, devs[0].c)}</td></tr>`), 'Nothing yet.')}</div></div>
<div class="card"><h2 style="margin-top:0">The help box, step by step</h2><p class="st-how" style="margin-top:0">How many people got to each step. A big drop between two lines shows the question where people give up.</p>
${top ? `<table><tr><th>Step</th><th>People</th><th></th><th>Of those who opened it</th></tr>${funnel.map(([l, c]) => `<tr><td>${l}</td><td>${c}</td><td style="width:35%">${bar(c, top)}</td><td>${Math.round(100 * c / top)}%</td></tr>`).join('')}</table>` : '<p style="margin:0;color:#64748b">Nobody has opened the help box in this period. It only shows on the website when it is ticked in Settings.</p>'}</div>
${Object.keys(byQ).length ? `<div class="card"><h2 style="margin-top:0">What people asked for in the help box</h2><p class="st-how" style="margin-top:0">Counts of the buttons people tapped. Answers they typed in their own words are not kept here; they arrive with the request.</p><div class="st-grid">${Object.keys(QLABEL).filter(q => byQ[q]).map(q => `<div><b>${QLABEL[q]}</b>${byQ[q].map(([a, c]) => `<div class="st-row"><span>${esc(a)}</span><span>${c}</span></div>${bar(c, byQ[q][0][1])}`).join('')}</div>`).join('')}</div></div>` : ''}
${answers.length ? `<div class="card"><h2 style="margin-top:0">Quick answers people read in the help box</h2>${tbl(['Question', 'Times'], answers.map(r => `<tr><td>${esc(r.detail)}</td><td>${r.c}</td></tr>`), '')}</div>` : ''}
<div class="st-two"><div class="card"><h2 style="margin-top:0">Other things people did</h2>${tbl(['Action', 'Times', 'People'], actions.map(r => `<tr><td>${esc(r.a.replace(/^tap: /, 'Tapped the ').replace(/^start here: /, 'Start here: '))}</td><td>${r.c}</td><td>${r.v}</td></tr>`), 'Nothing yet.')}</div>
<div class="card"><h2 style="margin-top:0">Requests received</h2>${tbl(['Came through', 'Requests'], enq.map(r => `<tr><td>${esc(SRC[r.source] || r.source)}</td><td>${r.c}</td></tr>`), 'None in this period.')}<p class="st-how">These are the real enquiries in the dashboard, not an estimate.</p></div></div>
<style>.st-how{font-size:.82rem;color:#64748b}.st-chart{display:flex;align-items:flex-end;gap:2px;height:150px;border-bottom:1px solid var(--line)}.st-col{flex:1;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;min-width:0}.st-col span{font-size:.62rem;color:#64748b;line-height:1.2}.st-col i{display:block;width:100%;background:linear-gradient(180deg,#2DD4BF,#0F766E);border-radius:3px 3px 0 0;min-height:1px}.st-axis{display:flex;justify-content:space-between;font-size:.74rem;color:#64748b;margin-top:.3rem}.st-bar{background:#EEF2F6;border-radius:6px;height:10px;overflow:hidden}.st-bar i{display:block;height:100%;background:#0F766E;border-radius:6px}.st-two{display:grid;grid-template-columns:1fr 1fr;gap:1rem}.st-two .card{margin-bottom:1rem}.st-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:1.4rem}.st-grid b{display:block;margin-bottom:.4rem}.st-row{display:flex;justify-content:space-between;gap:.6rem;font-size:.88rem;margin-top:.45rem}@media(max-width:900px){.st-two{grid-template-columns:1fr}}</style>`, s));
  }
  async function adminRoute(req, res, url, s) { if (url.pathname === '/admin/analytics') { page(res, s, url); return true; } return false; }
  return { api, record, adminRoute };
};
