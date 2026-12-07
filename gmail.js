// Weis Printing: read-only link to one Gmail inbox, so staff can check an emailed attachment with one click.
// What it can do: list recent emails that have attachments, and fetch one attachment when staff press Check.
// What it cannot do: send, delete, label or change anything (the only permission asked for is gmail.readonly).
//  - /admin/gmail/connect      staff start the Google approval screen
//  - /admin/gmail/callback     Google returns here; the refresh token is stored encrypted in the database
//  - POST /admin/gmail/disconnect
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

  db.exec('CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT)');
  const getSet = k => { const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k); return r ? r.v : ''; };
  const putSet = (k, v) => db.prepare('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, v);
  const delSet = k => db.prepare('DELETE FROM settings WHERE k=?').run(k);

  // The refresh token is the key to the inbox, so it is never stored in plain text.
  const KEY = crypto.createHash('sha256').update('gmail-token:' + SECRET).digest();
  const seal = s => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', KEY, iv); const b = Buffer.concat([c.update(s, 'utf8'), c.final()]); return [iv, c.getAuthTag(), b].map(x => x.toString('base64url')).join('.'); };
  const open = s => { try { const [iv, tag, b] = String(s).split('.').map(x => Buffer.from(x, 'base64url')); const c = crypto.createDecipheriv('aes-256-gcm', KEY, iv); c.setAuthTag(tag); return Buffer.concat([c.update(b), c.final()]).toString('utf8'); } catch { return ''; } };

  const configured = () => !!(E.GOOGLE_CLIENT_ID && E.GOOGLE_CLIENT_SECRET);
  const connected = () => !!open(getSet('gmail_token'));
  const address = () => getSet('gmail_email');
  let access = { t: '', exp: 0 }, cache = { at: 0, rows: null };
  function forget(why) { delSet('gmail_token'); access = { t: '', exp: 0 }; cache = { at: 0, rows: null }; putSet('gmail_note', why || ''); }

  async function token() {
    if (access.t && Date.now() < access.exp) return access.t;
    const refresh = open(getSet('gmail_token'));
    if (!refresh) { const e = new Error('not connected'); e.gone = true; throw e; }
    const r = await fetch(TOKEN, { method: 'POST', body: new URLSearchParams({ client_id: E.GOOGLE_CLIENT_ID, client_secret: E.GOOGLE_CLIENT_SECRET, refresh_token: refresh, grant_type: 'refresh_token' }), signal: AbortSignal.timeout(20e3) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) {
      if (j.error === 'invalid_grant') { forget('Google ended the connection (this happens if access was removed, or weekly while the Google app is in testing mode). Connect again.'); const e = new Error('invalid_grant'); e.gone = true; throw e; }
      throw new Error('token ' + r.status + ' ' + (j.error || ''));
    }
    access = { t: j.access_token, exp: Date.now() + Math.max(60, (j.expires_in || 3600) - 120) * 1000 };
    return access.t;
  }
  async function api(pathAndQuery) {
    const r = await fetch(API + pathAndQuery, { headers: { Authorization: 'Bearer ' + await token() }, signal: AbortSignal.timeout(30e3) });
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
  function bodyText(m) {
    const p = walk(m.payload, []).find(x => x.mimeType === 'text/plain' && x.body && x.body.data && !x.filename);
    const t = p ? Buffer.from(p.body.data, 'base64url').toString('utf8') : String(m.snippet || '');
    return clean(t.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n'), 1500);
  }
  // Recent emails that carry attachments, newest first. Cached for a minute so the page stays quick.
  async function list(fresh) {
    if (!fresh && cache.rows && Date.now() - cache.at < 60e3) return cache.rows;
    const l = await api('/messages?maxResults=15&q=' + encodeURIComponent('has:attachment newer_than:30d -in:chats -in:spam -in:trash'));
    const msgs = await Promise.all((l.messages || []).map(x => api('/messages/' + encodeURIComponent(x.id) + '?format=full').catch(() => null)));
    const rows = msgs.filter(Boolean).map(m => ({ id: String(m.id), thread: String(m.threadId || m.id), at: +m.internalDate || 0, from: clean(hdr(m, 'from').replace(/<[^>]*>/g, '').replace(/"/g, '').trim() || hdr(m, 'from'), 120), subject: clean(hdr(m, 'subject'), 200) || '(no subject)', files: attachments(m) })).filter(r => r.files.length);
    cache = { at: Date.now(), rows };
    return rows;
  }
  // One attachment, fetched only when staff press Check.
  async function fetchAttachment(msgId, partId, maxBytes) {
    const m = await api('/messages/' + encodeURIComponent(msgId) + '?format=full');
    const p = walk(m.payload, []).find(x => String(x.partId) === String(partId) && x.filename && x.body && x.body.attachmentId);
    if (!p) return { error: 'That attachment is no longer on the email.' };
    if ((p.body.size || 0) > maxBytes) return { error: 'That attachment is larger than 20 MB, which is too big to check here.' };
    const a = await api('/messages/' + encodeURIComponent(msgId) + '/attachments/' + encodeURIComponent(p.body.attachmentId));
    const buf = Buffer.from(String(a.data || ''), 'base64url');
    if (!buf.length) return { error: 'That attachment came through empty.' };
    return { buf, name: clean(p.filename, 200), ext: extOf(p.filename), context: `This file was emailed to Weis Printing.\nFrom: ${clean(hdr(m, 'from'), 200)}\nSubject: ${clean(hdr(m, 'subject'), 200)}\nThe email says:\n${bodyText(m)}` };
  }

  // ---------- connecting ----------
  async function route(req, res, url, s) {
    const p = url.pathname;
    if (p === '/admin/gmail/connect') {
      if (!configured()) { send(res, 200, adminShell('Connect Gmail', '<div class="card">Google sign-in is not set up on this site yet, so Gmail cannot be connected.</div>', s)); return true; }
      const state = crypto.randomBytes(16).toString('hex'); setCookie(res, req, 'wp_g', state, 600);
      const q = new URLSearchParams({ client_id: E.GOOGLE_CLIENT_ID, redirect_uri: baseUrl(req) + '/admin/gmail/callback', response_type: 'code', scope: SCOPE, state, access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'false' });
      res.writeHead(302, { Location: AUTH + '?' + q }); res.end(); return true;
    }
    if (p === '/admin/gmail/callback') {
      const code = url.searchParams.get('code'), state = url.searchParams.get('state');
      const fail = why => send(res, 400, adminShell('Connect Gmail', `<div class="card"><p>${esc(why)}</p><p><a href="/admin/check">Back to Check artwork</a></p></div>`, s));
      if (url.searchParams.get('error')) { fail('Gmail was not connected because the approval was cancelled.'); return true; }
      if (!code || !state || !safeEq(state, cookies(req).wp_g || '')) { fail('That approval could not be completed. Please try again from the Check artwork page.'); return true; }
      try {
        const r = await fetch(TOKEN, { method: 'POST', body: new URLSearchParams({ code, client_id: E.GOOGLE_CLIENT_ID, client_secret: E.GOOGLE_CLIENT_SECRET, redirect_uri: baseUrl(req) + '/admin/gmail/callback', grant_type: 'authorization_code' }), signal: AbortSignal.timeout(20e3) });
        const t = await r.json();
        if (!r.ok || !t.access_token) throw new Error('exchange ' + r.status + ' ' + (t.error || ''));
        if (!String(t.scope || '').split(' ').includes(SCOPE)) { fail('Google did not grant permission to read the inbox. On the approval screen, leave the "View your email messages" box ticked.'); return true; }
        if (!t.refresh_token) { fail('Google did not return a lasting approval. Remove "Weis Printing" under Third-party access in that Google account, then connect again.'); return true; }
        access = { t: t.access_token, exp: Date.now() + 50 * 60e3 };
        putSet('gmail_token', seal(t.refresh_token));
        const prof = await api('/profile');
        putSet('gmail_email', clean(prof.emailAddress, 200)); putSet('gmail_by', s.email + ' on ' + new Date().toISOString().slice(0, 10)); putSet('gmail_note', ''); cache = { at: 0, rows: null };
        res.writeHead(302, { Location: '/admin/check#inbox' }); res.end();
      } catch (e) { console.error('[gmail connect]', e.message); forget(''); fail('Gmail could not be connected just now. Please try again.'); }
      return true;
    }
    if (p === '/admin/gmail/disconnect' && req.method === 'POST') {
      const f = new URLSearchParams((await d.readBody(req, 4096)).toString());
      if (!safeEq(f.get('csrf') || '', csrfOf(s))) { send(res, 403, adminShell('Expired', '<div class="card">This page expired. Go back and try again.</div>', s)); return true; }
      const refresh = open(getSet('gmail_token'));
      if (refresh) fetch(REVOKE, { method: 'POST', body: new URLSearchParams({ token: refresh }), signal: AbortSignal.timeout(10e3) }).catch(() => {});
      forget(''); delSet('gmail_email'); delSet('gmail_by');
      res.writeHead(302, { Location: '/admin/check#inbox' }); res.end(); return true;
    }
    return false;
  }
  const status = () => ({ configured: configured(), connected: connected(), email: address(), by: getSet('gmail_by'), note: getSet('gmail_note') });
  return { route, list, fetchAttachment, status };
};
