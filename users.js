// Weis Printing staff users and what each one may see.
// Owners are the addresses in ADMIN_EMAILS (set on the server); they can do everything and cannot be removed here.
// Owners and admins add other people at /admin/users and give each a level:
//   admin    everything, including adding people and Settings
//   manager  all jobs and customers, and the money pages; not users or Settings
//   staff    all jobs, customers, enquiries and emails; no money pages or totals (a single job's quote and invoice still show)
//   own      only the jobs given to them ("Looked after by" = their name) and nothing else
// Everyone signs in on the same page, with Google or an emailed link. Anyone not listed here is a customer.
'use strict';

module.exports = function (d) {
  const { db, esc, clean, send, readBody, safeEq, csrfOf, adminShell, melb, now, isEmail, OWNERS } = d;
  db.exec("CREATE TABLE IF NOT EXISTS staff_users(email TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'staff', active INTEGER NOT NULL DEFAULT 1, added TEXT NOT NULL, by TEXT DEFAULT '', last_seen TEXT)");
  const ROLES = [
    ['admin', 'Admin', 'Everything, including adding people and changing Settings.'],
    ['manager', 'Manager', 'All jobs and customers, plus payments, bills, reports and website stats. Cannot add people or change Settings.'],
    ['staff', 'Staff, all jobs', 'Every job, customer, enquiry and email. No payments, bills, reports or totals. Still sees the quote and invoice on a single job.'],
    ['own', 'Staff, own jobs only', 'Only the jobs marked "Looked after by" their name. No customer list, enquiries, emails or money pages.'],
  ];
  const CAN = { admin: { users: 1, settings: 1, money: 1, all: 1 }, manager: { money: 1, all: 1 }, staff: { all: 1 }, own: {} };
  const row = email => db.prepare('SELECT * FROM staff_users WHERE email=?').get(String(email || '').toLowerCase());
  // Who this address is on the staff side, or null for everybody else.
  function who(email) {
    email = String(email || '').toLowerCase();
    const r = row(email);
    if (OWNERS.includes(email)) return { email, role: 'admin', owner: true, name: r && r.name || '', can: CAN.admin };
    return r && r.active && CAN[r.role] ? { email, role: r.role, owner: false, name: r.name, can: CAN[r.role] } : null;
  }
  const isStaff = email => !!who(email);
  const seen = email => { try { db.prepare('UPDATE staff_users SET last_seen=? WHERE email=?').run(now(), String(email).toLowerCase()); } catch { /* owners may have no row */ } };

  // What a signed-in person may not open. Returns a sentence, or '' when the page is allowed.
  const MONEY = ['/admin/payments', '/admin/bills', '/admin/bill/', '/admin/reports', '/admin/analytics', '/admin/assistant', '/admin/phone'];
  const ADMIN = ['/admin/users', '/admin/settings', '/admin/gmail/'];
  const ALL = ['/admin/customers', '/admin/customer/', '/admin/enquiries', '/admin/enquiry/', '/admin/inbox', '/admin/projects', '/admin/project/', '/admin/check'];
  const under = (p, list) => list.some(x => p === x || p.startsWith(x.endsWith('/') ? x : x + '/'));
  function blocked(p, url, s) {
    const c = s.can || {};
    if (under(p, ADMIN) && !c.settings) return 'Only an admin can open this page.';
    if (under(p, MONEY) && !c.money) return 'Your sign-in does not include the money pages.';
    if (p === '/admin/jobs' && url.searchParams.get('view') === 'unpaid' && !c.money) return 'Your sign-in does not include the money pages.';
    if (under(p, ALL) && !c.all) return 'Your sign-in covers the jobs given to you.';
    const m = /^\/admin\/job\/(\d+)/.exec(p);
    if (m && !c.all) { const j = db.prepare('SELECT assigned FROM jobs WHERE id=?').get(+m[1]); if (j && (!s.name || j.assigned !== s.name)) return 'That job is not one of yours.'; }
    return '';
  }

  // ---------- /admin/users ----------
  function page(s, msg) {
    const rows = db.prepare('SELECT * FROM staff_users ORDER BY active DESC, name, email').all(), csrf = `<input type="hidden" name="csrf" value="${csrfOf(s)}">`;
    const label = r => (ROLES.find(x => x[0] === r) || ['', r])[1];
    const names = (() => { try { return String(db.prepare("SELECT v FROM settings WHERE k='staff'").get().v || '').split(',').map(x => x.trim()).filter(Boolean); } catch { return []; } })();
    return `<style>.ur{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center;padding:.75rem 0;border-bottom:1px solid #EEF2F6}.ur:last-child{border-bottom:0}.ur .g{flex:1;min-width:200px}.ur b{display:block}.ur small{display:block}.ur form{display:flex;gap:.4rem;align-items:center;margin:0}.ur button{font-size:.82rem;padding:.35rem .8rem}button.ghost{background:#fff;color:#0F766E;border:1px solid #0F766E}.ur.off{opacity:.55}
.lv{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:.8rem}.lv div{background:#F8FAFC;border-radius:14px;padding:.8rem .9rem;font-size:.86rem;color:#475569}.lv b{display:block;color:#101828;margin-bottom:.2rem}
.grid3{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:.8rem}.grid3 label{display:block;font-size:.82rem;font-weight:600;color:#334155}.grid3 input,.grid3 select{display:block;width:100%;margin-top:.25rem;padding:.5rem .6rem;border:1px solid #cbd5e1;border-radius:12px}</style>
<h1>People who can sign in</h1>${msg ? `<div class="card" style="border-left:5px solid #0F766E">${esc(msg)}</div>` : ''}
<div class="card"><h2 style="margin-top:0">Owners</h2><p style="font-size:.86rem;color:#64748b;margin:0 0 .3rem">These addresses can do everything. They are set on the server and cannot be changed here.</p>
${OWNERS.map(e => `<div class="ur">${d.avatar(e)}<span class="g"><b>${esc(e)}</b><small>Owner</small></span></div>`).join('')}</div>
<div class="card"><h2 style="margin-top:0">Team</h2>${rows.filter(r => !OWNERS.includes(r.email)).map(r => `<div class="ur${r.active ? '' : ' off'}">${d.avatar(r.name || r.email)}<span class="g"><b>${esc(r.name || r.email)}</b><small>${esc(r.email)} · ${r.last_seen ? 'last signed in ' + melb(r.last_seen) : 'has not signed in yet'}${r.active ? '' : ' · switched off'}</small></span>
<form method="post">${csrf}<input type="hidden" name="email" value="${esc(r.email)}"><select name="role" aria-label="Level">${ROLES.map(x => `<option value="${x[0]}"${x[0] === r.role ? ' selected' : ''}>${x[1]}</option>`).join('')}</select><button name="action" value="role" class="ghost">Change</button>
<button name="action" value="${r.active ? 'off' : 'on'}" class="ghost">${r.active ? 'Switch off' : 'Switch on'}</button><button name="action" value="remove" class="ghost" onclick="return confirm('Remove ${esc(r.email).replace(/'/g, '')}? They will no longer be able to sign in to the dashboard.')">Remove</button></form></div>`).join('') || '<p style="color:#64748b;margin:.2rem 0">Nobody has been added yet.</p>'}</div>
<form class="card" method="post">${csrf}<input type="hidden" name="action" value="add"><h2 style="margin-top:0">Add a person</h2>
<div class="grid3"><label>Name <input name="name" required maxlength="60" list="snames" placeholder="As it appears in Looked after by"><datalist id="snames">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist></label><label>Email address <input name="email" type="email" required maxlength="200"></label><label>Level <select name="role">${ROLES.map(x => `<option value="${x[0]}"${x[0] === 'staff' ? ' selected' : ''}>${x[1]}</option>`).join('')}</select></label></div>
<p style="margin:.9rem 0 0"><button>Add</button></p>
<p style="font-size:.82rem;color:#64748b;margin:.6rem 0 0">They sign in on the website's sign-in page with this email address: either an emailed sign-in link, or Google. No password to set. Nothing is emailed to them now; tell them yourself.</p></form>
<div class="card"><h2 style="margin-top:0">What each level can see</h2><div class="lv">${ROLES.map(x => `<div><b>${x[1]}</b>${x[2]}</div>`).join('')}</div></div>`;
  }
  async function route(req, res, url, s) {
    if (url.pathname !== '/admin/users') return false;
    let msg = '';
    if (req.method === 'POST') {
      const f = new URLSearchParams((await readBody(req, 8192)).toString());
      if (!safeEq(f.get('csrf') || '', csrfOf(s))) { send(res, 403, adminShell('Expired', '<div class="card">This page expired. Go back and try again.</div>', s)); return true; }
      const a = f.get('action'), email = clean(f.get('email'), 200).toLowerCase(), role = CAN[f.get('role')] ? f.get('role') : 'staff';
      if (OWNERS.includes(email)) msg = 'That address is an owner and already has full access.';
      else if (a === 'add') {
        const name = clean(f.get('name'), 60);
        if (!isEmail(email) || !name) msg = 'A person needs a name and a real email address.';
        else {
          db.prepare('INSERT INTO staff_users(email,name,role,active,added,by) VALUES(?,?,?,1,?,?) ON CONFLICT(email) DO UPDATE SET name=excluded.name, role=excluded.role, active=1').run(email, name, role, now(), s.email);
          try {                                              // so jobs can be given to them
            const cur = (db.prepare("SELECT v FROM settings WHERE k='staff'").get() || { v: 'Devorah, Berri' }).v.split(',').map(x => x.trim()).filter(Boolean);
            if (!cur.some(x => x.toLowerCase() === name.toLowerCase())) db.prepare("INSERT INTO settings(k,v) VALUES('staff',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(cur.concat(name).join(', '));
          } catch { /* settings table not there yet */ }
          msg = `${name} can now sign in with ${email}.`;
        }
      } else if (row(email)) {
        if (a === 'role') { db.prepare('UPDATE staff_users SET role=? WHERE email=?').run(role, email); msg = 'Level changed. It applies from their next click.'; }
        else if (a === 'off' || a === 'on') { db.prepare('UPDATE staff_users SET active=? WHERE email=?').run(a === 'on' ? 1 : 0, email); msg = a === 'on' ? 'Switched on.' : 'Switched off. They are signed out from their next click.'; }
        else if (a === 'remove') { db.prepare('DELETE FROM staff_users WHERE email=?').run(email); msg = 'Removed.'; }
      }
    }
    send(res, 200, adminShell('People', page(s, msg), s)); return true;
  }
  return { who, isStaff, seen, blocked, route, ROLES };
};
