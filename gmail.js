// Weis Printing: read-only link to one or more Gmail inboxes.
// What it can do: read recent emails (who, subject, first line, attachments) and fetch one message or attachment when staff ask.
// What it cannot do: send, delete, label or change anything (the only permission asked for is gmail.readonly).
//  - /admin/gmail/connect      staff start the Google approval screen (?mode=all|customers, ?from=inbox|check)
//  - /admin/gmail/callback     Google returns here; the refresh token is stored encrypted in the database
//  - POST /admin/gmail/disconnect   (box=<id>)
// Each connected inbox is one row in "mailboxes". inbox.js builds the Emails page on top of this; artcheck.js uses list/fetchAttachment.
// Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (the same ones as dashboard sign-in), the Gmail API switched on
// in the Google Cloud project, and <site>/admin/gmail/callback added as an authorised redirect address.
'use strict';
const crypto = require('node:crypto');

module.exports = function (d) {
  const { db, E, SECRET, cookies, setCookie, baseUrl, safeEq, csrfOf, adminShell, send, esc, clean } = d;
  const AUTH = E.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
  const TOKEN = E.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
  const REVOKE = E.GOOGLE_REVOKE_URL || 'https://oauth2.googleapis.com/revoke';
  const API = (E.GMAIL_API_BASE || 'https://gmail.googleapis.com').replace(/\/$/, '') + '/gmail/v1/users/me';
  const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
  const now = () => new Date().toISOString();

  db.exec(`CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS mailboxes(id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, token TEXT DEFAULT '', added TEXT NOT NULL, by TEXT DEFAULT '',
  note TEXT DEFAULT '', mode TEXT NOT NULL DEFAULT 'all', last_sync TEXT, last_error TEXT DEFAULT '');`);
  const getSet = k => { const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k); return r ? r.v : ''; };
  const delSet = k => db.prepare('DELETE FROM settings WHERE k=?').run(k);
  // Earlier versions kept a single inbox in settings. Carry it over once.
  if (getSet('gmail_token') && getSet('gmail_email')) db.prepare('INSERT OR IGNORE INTO mailboxes(email,token,added,by) VALUES(?,?,?,?)').run(getSet('gmail_email').toLowerCase(), getSet('gmail_token'), now(), getSet('gmail_by'));
  ['gmail_token', 'gmail_email', 'gmail_by'].forEach(delSet);

  // The refresh token is the key to the inbox, so it is never stored in plain text.
  const KEY = crypto.createHash('sha256').update('gmail-token:' + SECRET).digest();
  const seal = s => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', KEY, iv); const b = Buffer.concat([c.update(s, 'utf8'), c.final()]); return [iv, c.getAuthTag(), b].map(x => x.toString('base64url')).join('.'); };
  const open = s => { try { const [iv, tag, b] = String(s).split('.').map(x => Buffer.from(x, 'base64url')); const c = crypto.createDecipheriv('aes-256-gcm', KEY, iv); c.setAuthTag(tag); return Buffer.concat([c.update(b), c.final()]).toString('utf8'); } catch { return ''; } };

  const configured = () => !!(E.GOOGLE_CLIENT_ID && E.GOOGLE_CLIENT_SECRET);
  const boxes = () => db.prepare('SELECT * FROM mailboxes ORDER BY id').all().map(b => ({ ...b, live: !!open(b.token) }));
  const live = () => boxes().filter(b => b.live);
  const box = id => boxes().find(b => b.id === +id) || null;
  const access = new Map();                    // box id -> { t, exp }
  let cache = { at: 0, rows: null };
  const ENDED = 'Google ended the connection (this happens if access was removed, or weekly while the Google app is in testing mode). Connect it again.';
  function lapse(id, why) { db.prepare("UPDATE mailboxes SET token='', note=? WHERE id=?").run(why || '', id); access.delete(id); cache = { at: 0, rows: null }; }

  async function token(mb) {
    const a = access.get(mb.id);
    if (a && Date.now() < a.exp) return a.t;
    const row = db.prepare('SELECT token FROM mailboxes WHERE id=?').get(mb.id), refresh = row ? open(row.token) : '';
    if (!refresh) { const e = new Error('not connected'); e.gone = true; throw e; }
    const r = await fetch(TOKEN, { method: 'POST', body: new URLSearchParams({ client_id: E.GOOGLE_CLIENT_ID, client_secret: E.GOOGLE_CLIENT_SECRET, refresh_token: refresh, grant_type: 'refresh_token' }), signal: AbortSignal.timeout(20e3) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) {
      if (j.error === 'invalid_grant') { lapse(mb.id, ENDED); const e = new Error('invalid_grant'); e.gone = true; throw e; }
      throw new Error('token ' + r.status + ' ' + (j.error || ''));
    }
    access.set(mb.id, { t: j.access_token, exp: Date.now() + Math.max(60, (j.expires_in || 3600) - 120) * 1000 });
    return j.access_token;
  }
  async function api(mb, pathAndQuery) {
    const r = await fetch(API + pathAndQuery, { headers: { Authorization: 'Bearer ' + await token(mb) }, signal: AbortSignal.timeout(30e3) });
    if (!r.ok) { const e = new Error('gmail ' + r.status + ' ' + (await r.text()).slice(0, 200)); e.status = r.status; throw e; }
    return r.json();
  }

  // ---------- reading ----------
  const hdr = (m, name) => { const h = ((m.payload && m.payload.headers) || []).find(x => String(x.name).toLowerCase() === name); return h ? String(h.value) : ''; };
  function walk(part, out) { if (!part) return out; out.push(part); (part.parts || []).forEach(p => walk(p, out)); return out; }
  const extOf = name => (/\.([a-z0-9]{1,5})$/i.exec(name || '') || [, ''])[1].toLowerCase();
  function attachments(m) {
    return walk(m.payload, []).filter(p => p.filename && p.body && p.body.attachmentId && p.partId)
      .filter(p => !(/^image\//.test(p.mimeType || '') && (p.body.size || 0) < 15000))        // skip signature logos and icons
      .map(p => ({ part: String(p.partId), name: clean(p.filename, 200), size: p.body.size || 0, ext: extOf(p.filename) }));
  }
  function bodyText(m, max) {
    const p = walk(m.payload, []).find(x => x.mimeType === 'text/plain' && x.body && x.body.data && !x.filename);
    const t = p ? Buffer.from(p.body.data, 'base64url').toString('utf8') : String(m.snippet || '');
    return clean(t.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n'), max || 1500);
  }
  // Recent emails that carry attachments, newest first, from every connected inbox. Cached for a minute so the page stays quick.
  async function list(fresh) {
    if (!fresh && cache.rows && Date.now() - cache.at < 60e3) return cache.rows;
    const bs = live(); let rows = [], err = null;
    if (!bs.length) { const e = new Error('not connected'); e.gone = true; throw e; }
    for (const mb of bs) {
      try {
        const l = await api(mb, '/messages?maxResults=15&q=' + encodeURIComponent('has:attachment newer_than:30d -in:chats -in:spam -in:trash'));
        const msgs = await Promise.all((l.messages || []).map(x => api(mb, '/messages/' + encodeURIComponent(x.id) + '?format=full').catch(() => null)));
        rows = rows.concat(msgs.filter(Boolean).map(m => ({ id: 'b' + mb.id + '_' + String(m.id), box: mb.email, thread: String(m.threadId || m.id), at: +m.internalDate || 0, from: clean(hdr(m, 'from').replace(/<[^>]*>/g, '').replace(/"/g, '').trim() || hdr(m, 'from'), 120), subject: clean(hdr(m, 'subject'), 200) || '(no subject)', files: attachments(m) })).filter(r => r.files.length));
      } catch (e) { err = e; }
    }
    if (err && !rows.length) throw err;
    rows.sort((a, b) => b.at - a.at);
    cache = { at: Date.now(), rows };
    return rows;
  }
  // A key is "b<inbox id>_<message id>". An older key without the prefix means the first connected inbox.
  function splitKey(key) { const m = /^b(\d+)_(.+)$/.exec(String(key)); const mb = m ? live().find(b => b.id === +m[1]) : live()[0]; return { mb, id: m ? m[2] : String(key) }; }
  // One attachment, fetched only when staff press Check.
  async function fetchAttachment(key, partId, maxBytes) {
    const { mb, id } = splitKey(key);
    if (!mb) { const e = new Error('not connected'); e.gone = true; throw e; }
    const m = await api(mb, '/messages/' + encodeURIComponent(id) + '?format=full');
    const p = walk(m.payload, []).find(x => String(x.partId) === String(partId) && x.filename && x.body && x.body.attachmentId);
    if (!p) return { error: 'That attachment is no longer on the email.' };
    if ((p.body.size || 0) > maxBytes) return { error: 'That attachment is larger than 20 MB, which is too big to check here.' };
    const a = await api(mb, '/messages/' + encodeURIComponent(id) + '/attachments/' + encodeURIComponent(p.body.attachmentId));
    const buf = Buffer.from(String(a.data || ''), 'base64url');
    if (!buf.length) return { error: 'That attachment came through empty.' };
    return { buf, name: clean(p.filename, 200), ext: extOf(p.filename), context: `This file was emailed to Weis Printing.\nFrom: ${clean(hdr(m, 'from'), 200)}\nSubject: ${clean(hdr(m, 'subject'), 200)}\nThe email says:\n${bodyText(m)}` };
  }

  // ---------- connecting ----------
  async function route(req, res, url, s) {
    const p = url.pathname;
    if (p === '/admin/gmail/connect') {
      if (!configured()) { send(res, 200, adminShell('Connect Gmail', '<div class="card">Google sign-in is not set up on this site yet, so Gmail cannot be connected.</div>', s)); return true; }
      const state = crypto.randomBytes(16).toString('hex');
      setCookie(res, req, 'wp_g', state + '.' + (url.searchParams.get('mode') === 'customers' ? 'c' : 'a') + '.' + (url.searchParams.get('from') === 'inbox' ? 'i' : 'c'), 600);
      const q = new URLSearchParams({ client_id: E.GOOGLE_CLIENT_ID, redirect_uri: baseUrl(req) + '/admin/gmail/callback', response_type: 'code', scope: SCOPE, state, access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'false' });
      res.writeHead(302, { Location: AUTH + '?' + q }); res.end(); return true;
    }
    if (p === '/admin/gmail/callback') {
      const code = url.searchParams.get('code'), state = url.searchParams.get('state');
      const [want, modeFlag, fromFlag] = String(cookies(req).wp_g || '').split('.');
      const home = fromFlag === 'i' ? ['/admin/inbox', 'Back to Emails'] : ['/admin/check', 'Back to Check artwork'];
      const fail = why => send(res, 400, adminShell('Connect Gmail', `<div class="card"><p>${esc(why)}</p><p><a href="${home[0]}">${home[1]}</a></p></div>`, s));
      if (url.searchParams.get('error')) { fail('Gmail was not connected because the approval was cancelled.'); return true; }
      if (!code || !state || !want || !safeEq(state, want)) { fail('That approval could not be completed. Please try again.'); return true; }
      try {
        const r = await fetch(TOKEN, { method: 'POST', body: new URLSearchParams({ code, client_id: E.GOOGLE_CLIENT_ID, client_secret: E.GOOGLE_CLIENT_SECRET, redirect_uri: baseUrl(req) + '/admin/gmail/callback', grant_type: 'authorization_code' }), signal: AbortSignal.timeout(20e3) });
        const t = await r.json();
        if (!r.ok || !t.access_token) throw new Error('exchange ' + r.status + ' ' + (t.error || ''));
        if (!String(t.scope || '').split(' ').includes(SCOPE)) { fail('Google did not grant permission to read the inbox. On the approval screen, leave the "View your email messages" box ticked.'); return true; }
        if (!t.refresh_token) { fail('Google did not return a lasting approval. Remove "Weis Printing" under Third-party access in that Google account, then connect again.'); return true; }
        const pr = await fetch(API + '/profile', { headers: { Authorization: 'Bearer ' + t.access_token }, signal: AbortSignal.timeout(20e3) });
        const prof = await pr.json().catch(() => ({})), email = clean(prof.emailAddress, 200).toLowerCase();
        if (!pr.ok || !email) throw new Error('profile ' + pr.status);
        const mode = modeFlag === 'c' ? 'customers' : 'all', by = s.email + ' on ' + new Date().toISOString().slice(0, 10);
        db.prepare("INSERT INTO mailboxes(email,token,added,by,mode) VALUES(?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET token=excluded.token, by=excluded.by, mode=excluded.mode, note='', last_error=''").run(email, seal(t.refresh_token), now(), by, mode);
        const id = db.prepare('SELECT id FROM mailboxes WHERE email=?').get(email).id;
        access.set(id, { t: t.access_token, exp: Date.now() + 50 * 60e3 }); cache = { at: 0, rows: null };
        res.writeHead(302, { Location: fromFlag === 'i' ? '/admin/inbox?fresh=1' : '/admin/check#inbox' }); res.end();
      } catch (e) { console.error('[gmail connect]', e.message); fail('Gmail could not be connected just now. Please try again.'); }
      return true;
    }
    if (p === '/admin/gmail/disconnect' && req.method === 'POST') {
      const f = new URLSearchParams((await d.readBody(req, 4096)).toString());
      if (!safeEq(f.get('csrf') || '', csrfOf(s))) { send(res, 403, adminShell('Expired', '<div class="card">This page expired. Go back and try again.</div>', s)); return true; }
      const all = boxes(), mb = +f.get('box') ? all.find(b => b.id === +f.get('box')) : (all.length === 1 ? all[0] : null);
      if (mb) {
        const refresh = open(mb.token);
        if (refresh) fetch(REVOKE, { method: 'POST', body: new URLSearchParams({ token: refresh }), signal: AbortSignal.timeout(10e3) }).catch(() => {});
        db.prepare('DELETE FROM mailboxes WHERE id=?').run(mb.id); access.delete(mb.id); cache = { at: 0, rows: null };
        if (d.inbox && d.inbox()) d.inbox().dropBox(mb.id);
      }
      res.writeHead(302, { Location: f.get('back') === 'inbox' ? '/admin/inbox' : '/admin/check#inbox' }); res.end(); return true;
    }
    return false;
  }
  function status() {
    const all = boxes(), on = all.filter(b => b.live), noted = all.find(b => b.note);
    return { configured: configured(), connected: on.length > 0, email: on.map(b => b.email).join(', '), first: on[0] ? on[0].email : '', by: on[0] ? on[0].by : '', note: noted ? noted.note : '', boxes: all };
  }
  return { route, list, fetchAttachment, status, boxes, live, box, api, hdr, walk, attachments, bodyText };
};
