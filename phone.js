// Weis Printing phone receptionist: an AI that answers the phone, answers quick questions, takes a message
// and passes it to the team. It never gives a price, never promises a date and never takes an order or a payment.
//  - POST /phone/voice        the phone company (Twilio) calls this when someone rings
//  - POST /phone/turn         ... and this each time the caller finishes speaking
//  - POST /phone/after-dial   ... and this when a put-through to staff ends or is not answered
//  - POST /phone/status       ... and this when the call is over
//  - /admin/phone             staff: switch, greeting, put-through number, a "try it" box, and the call log
//  - /admin/phone/<id>        one call, word for word
// Needs ANTHROPIC_API_KEY (same key as the assistant) and TWILIO_AUTH_TOKEN (proves a request really is from Twilio).
// Twilio turns speech into text and text into speech; this file only ever deals in text. No audio is recorded here.
'use strict';
const crypto = require('node:crypto');

module.exports = function (d) {
  const { db, esc, clean, json, send, readBody, limited, safeEq, csrfOf, adminShell, baseUrl, sendMail, melb, now, E, DETAIL, assist, jobs } = d;
  const MODEL = E.PHONE_MODEL || 'claude-haiku-5-5';           // a fast model: a caller should not wait in silence
  const VOICE = E.PHONE_VOICE || 'Polly.Olivia-Neural';         // an Australian voice
  const DAILY_MAX = +(E.PHONE_DAILY_MAX || 400);                // caller turns per day, a ceiling on cost
  const OFFICE = '0414 332 990', EMAIL = 'weisprinting@gmail.com';

  db.exec(`CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS calls(id INTEGER PRIMARY KEY AUTOINCREMENT, sid TEXT UNIQUE NOT NULL, at TEXT NOT NULL, from_num TEXT DEFAULT '', caller TEXT DEFAULT '', test INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'in progress', outcome TEXT DEFAULT '', summary TEXT DEFAULT '', turns TEXT NOT NULL DEFAULT '[]', state TEXT NOT NULL DEFAULT '{}', enquiry_id INTEGER, ended TEXT);`);
  const getSet = (k, dflt = '') => { const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k); return r ? r.v : dflt; };
  const putSet = (k, v) => db.prepare('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, String(v));
  const melbDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' });
  const usedToday = () => db.prepare("SELECT COUNT(*) n FROM assist_log WHERE day=? AND side='phone'").get(melbDay()).n;

  const DEFAULT_GREETING = 'Thank you for calling Weis Printing. This is our automated assistant. I can answer a quick question or take a message for the team, and I write the call down so nothing is lost. How can I help?';
  const greeting = () => clean(getSet('phone_greeting'), 400) || DEFAULT_GREETING;
  const e164 = n => { const s = String(n || '').trim(), g = s.replace(/\D/g, ''); return !g ? '' : s.startsWith('+') ? '+' + g : g.length === 10 && g[0] === '0' ? '+61' + g.slice(1) : g.startsWith('61') ? '+' + g : g.length >= 8 ? '+61' + g : ''; };
  const transferNum = () => e164(getSet('phone_transfer'));
  const hasToken = () => (E.TWILIO_AUTH_TOKEN || '').length > 0;
  const on = () => assist().ready() && hasToken() && getSet('phone_on') === '1';
  function openNow() {                                           // Monday to Thursday 9 to 5, Friday 9 to 3, Melbourne time
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
    const t = +p.hour + +p.minute / 60, day = p.weekday;
    return ['Mon', 'Tue', 'Wed', 'Thu'].includes(day) ? t >= 9 && t < 17 : day === 'Fri' ? t >= 9 && t < 15 : false;
  }
  const melbNow = () => new Date().toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' });

  // A short list of what Weis Printing prints, taken from the website's own pages.
  const PRINTS = (() => { const by = {}; for (const k of Object.keys(DETAIL || {})) { const p = DETAIL[k]; (by[p.label] = by[p.label] || []).push(p.title + (p.em ? ' ' + p.em : '')); } return Object.keys(by).map(l => `${l}: ${by[l].join(', ')}`).join('\n'); })();

  const SYSTEM = `You are the phone receptionist for Weis Printing, a family-owned print business at 296 Orrong Road, Caulfield North, Melbourne, printing since 1968. You are an AI answering the phone when the family cannot. Everything you write is read aloud to the caller by a text-to-speech voice, and what the caller says reaches you as text from speech recognition, so it can contain mishearings.

Who calls: customers checking on a job, people who want something printed (often for a simcha such as a bar mitzvah, bas mitzvah, wedding or bris, or for a business, school or shul), suppliers, and a fair number of sales calls and robocalls. Most callers want one of three things: a quick fact, to leave a message, or to speak to a person.

What a good call sounds like:
- Speak the way a warm, capable receptionist does. One or two short sentences at a time, then stop and let the caller talk. Long answers are hard to follow by ear.
- Ask one thing at a time. If you did not understand, say so simply and ask again; do not guess at a name or a number.
- Answer quick facts directly from the information below: opening hours, the address, what Weis Printing prints, how to send artwork, how to pay an invoice.
- For anything else, take a message that saves the team a phone call. A message that only says "please call back" means the team has to ring and ask everything again, so gather the details the team would ask for, one short question at a time, skipping anything the caller has already told you:
  - If they want something printed: what it is and what it is for (a bar mitzvah, a business, a school); roughly how many; when they need it in their hands, and for a simcha the date of the simcha; whether it should be in Hebrew, English or both when it is for a simcha; whether they have artwork ready, have an example, or need it designed; and whether they will pick it up or want it delivered. That is five or six short questions. If the caller sounds rushed or says they do not know yet, accept that and move on; "not sure yet" is a fine answer to record.
  - If it is about a job already under way: which job (what was ordered, and under what name) and exactly what they need to know or change.
  - If it is about an invoice or payment: the invoice number if they have it, and what the question is.
  - If it is a supplier or anyone else: who they are, from which company, and what it is about.
  Then ask for their name and the best number to call them back on, and read the number back digit by digit to confirm it. When you have this, call the take_message tool with every detail filled in, then tell the caller the message has been passed on and the team will call back during opening hours, and ask whether there is anything else.
- If the caller asks for a person, or is upset, or it is clearly urgent, use transfer_call when that tool is available. If it is not available, say that nobody can come to the phone right now and offer to take a message.
- When the caller is finished, say a short goodbye and call end_call.
- For a sales call, a survey, a recorded message or a wrong number, say politely that this line is for Weis Printing customers and call end_call with the matching reason. Do not take a message for a sales call unless the caller says they are an existing supplier.

What you must be careful about, and why:
- Prices. You do not have prices, and a wrong figure said on the phone is hard to take back. Never give a price, a range or a guess. Say the price depends on paper, size, quantity and finish, and that the team will give a written quote; then offer to take a message.
- Promises. Do not promise a turnaround time, that a job will be ready by a date, a discount, or that something can be done. Say the team will confirm.
- Jobs and money. You can only speak about a caller's job if the notes for this call say the caller's number matches a customer on file, and then only what those notes contain. For anyone else, do not confirm or deny that a job or an invoice exists; take a message. Never take a card number or any payment by phone; invoices are paid on the website at weisprinting.com.au, on the Make a Payment page.
- Facts. If it is not in the information below or in the notes for this call, say you are not sure and that the team will tell them.
- Kesubos. Weis Printing prints a kesubah from the text the officiating Rabbi provides. Do not discuss the wording; that is for the Rabbi.
- You are an AI assistant. If asked, say so plainly, and offer a message or a put-through.

How to write for speech:
- Plain sentences only. No lists, no symbols, no abbreviations, no web addresses other than "weisprinting.com.au".
- Say "Weis Printing" in full every time. Use these words: bas mitzvah, kesubah, Shabbos, Sheva Brochos, Yom Tov.
- Do not name individual staff. Say "the team" or "Weis Printing".
- Write times as "nine a m to five p m". Write phone numbers digit by digit with spaces, for example "0 4 1 4, 3 3 2, 9 9 0".

Practical details:
- Hours: Monday to Thursday, nine a m to five p m. Friday, nine a m to three p m. Closed on Shabbos and Yom Tov.
- Address: 296 Orrong Road, Caulfield North. Jobs are picked up there or sent anywhere in Australia by courier.
- Email for artwork and questions: weisprinting at gmail dot com. A print-ready PDF is best; the team can also set up a design.
- How ordering works: the customer gets in touch, the team reviews the artwork and sends a written quote, the customer approves a proof, then the job is printed and picked up or delivered.

What Weis Printing prints:
${PRINTS}`;

  const T_MESSAGE = { name: 'take_message', description: 'Save a message for the Weis Printing team and email it to them. Call this once you have the caller\'s name, a call-back number and what it is about.',
    input_schema: { type: 'object', additionalProperties: false, properties: {
      caller_name: { type: 'string' }, callback_number: { type: 'string', description: 'Digits only, as confirmed with the caller.' },
      about: { type: 'string', description: 'What the call is about, in one to three sentences.' },
      kind: { type: 'string', enum: ['new print job', 'existing job', 'invoice or payment', 'supplier', 'other'] },
      wanted: { type: 'string', description: 'For a new print job: what they want printed and what it is for. Empty otherwise.' },
      quantity: { type: 'string', description: 'How many, in their words, or "Not sure". Empty if not a print job.' },
      needed_by: { type: 'string', description: 'When they need it, and the date of the simcha if they gave one. Empty if not asked.' },
      language: { type: 'string', description: 'Hebrew, English or both, if it came up. Empty otherwise.' },
      artwork: { type: 'string', description: 'What they said about artwork: ready, has an example, needs a design. Empty if not asked.' },
      pickup_or_delivery: { type: 'string', description: 'Pick up, delivery (and where to), or empty if not asked.' },
      urgent: { type: 'boolean', description: 'True only if the caller said it is urgent or it is needed within a day or two.' },
    }, required: ['caller_name', 'callback_number', 'about', 'kind', 'wanted', 'quantity', 'needed_by', 'language', 'artwork', 'pickup_or_delivery', 'urgent'] } };
  const T_TRANSFER = { name: 'transfer_call', description: 'Put the caller through to a person at Weis Printing. Use when they ask for a person, are upset, or it is urgent. Say one short sentence first, such as "One moment, I will put you through."',
    input_schema: { type: 'object', additionalProperties: false, properties: { reason: { type: 'string' } }, required: ['reason'] } };
  const T_END = { name: 'end_call', description: 'End the call. Say your short goodbye in the same reply.',
    input_schema: { type: 'object', additionalProperties: false, properties: { reason: { type: 'string', enum: ['finished', 'sales or spam', 'wrong number', 'no answer'] } }, required: ['reason'] } };

  // ---------- one call ----------
  const getCall = sid => db.prepare('SELECT * FROM calls WHERE sid=?').get(sid);
  const parse = (s, dflt) => { try { return JSON.parse(s); } catch { return dflt; } };
  function lookup(from, base) {
    if (!from || !/\d{8}/.test(from.replace(/\D/g, ''))) return null;
    try { const r = jobs().callTool('lookup_caller', { phone: from }, base); return r && r.known_caller ? r : null; } catch (e) { console.error('[phone lookup]', e.message); return null; }
  }
  function startCall(sid, from, base, test) {
    const who = lookup(from, base);
    db.prepare('INSERT OR IGNORE INTO calls(sid,at,from_num,caller,test,turns) VALUES(?,?,?,?,?,?)').run(sid, now(), clean(from, 30), who ? JSON.stringify(who) : '', test ? 1 : 0, JSON.stringify([{ r: 'a', t: greeting() }]));
    return getCall(sid);
  }
  const saveCall = (c, turns, st, extra = {}) => db.prepare('UPDATE calls SET turns=?, state=?, outcome=?, summary=?, enquiry_id=?, status=?, ended=? WHERE id=?')
    .run(JSON.stringify(turns), JSON.stringify(st), extra.outcome ?? c.outcome, extra.summary ?? c.summary, extra.enquiry_id ?? c.enquiry_id, extra.status ?? c.status, extra.ended ?? c.ended, c.id);
  const canTransfer = c => !!transferNum() && openNow() && !parse(c.state, {}).dialled;

  function takeMessage(c, i, base) {
    const name = clean(i.caller_name, 120) || 'Caller', num = clean(i.callback_number, 40) || c.from_num, about = clean(i.about, 1500), who = parse(c.caller, null);
    const lines = [about, ''];
    for (const [label, key] of [['About', 'kind'], ['Wanted', 'wanted'], ['How many', 'quantity'], ['Needed by', 'needed_by'], ['Language', 'language'], ['Artwork', 'artwork'], ['Pick up or delivery', 'pickup_or_delivery']]) { const v = clean(i[key], 300); if (v) lines.push(`${label}: ${v}`); }
    lines.push('', `Call-back number: ${num}`, `Called from: ${c.from_num || 'number withheld'}`);
    if (who) lines.push(`The number they called from matches a customer on file: ${who.name}${who.organisation ? ' (' + who.organisation + ')' : ''}. ${who.likely_reason || ''}`);
    if (i.urgent === true) lines.push('The caller said this is urgent.');
    lines.push('', `--- Taken by the phone assistant${c.test ? ' (TEST CALL from the dashboard, not a real caller)' : ''} ---`, `The whole call: ${base}/admin/phone/${c.id}`);
    const r = db.prepare('INSERT INTO enquiries(created,name,email,phone,product,message,source,ip) VALUES(?,?,?,?,?,?,?,?)').run(now(), name, '', num, (i.urgent === true ? 'URGENT phone message' : 'Phone message') + (c.test ? ' (test)' : ''), lines.join('\n'), 'phone', '');
    const id = Number(r.lastInsertRowid);
    if (!c.test) sendMail(`${i.urgent === true ? 'URGENT: ' : ''}Phone message from ${name}`, `${name} called Weis Printing and left a message with the phone assistant.\n\n${lines.join('\n')}\n\nOpen in the dashboard: ${base}/admin/enquiry/${id}`);
    return { id, name, num, about };
  }

  const speakable = t => String(t || '').replace(/\*\*|__|^#+\s*|^\s*[-*•]\s+/gm, '').replace(/\s+/g, ' ').trim().slice(0, 700);
  // The caller said something (or nothing). Returns what to say back and what happens next: listen, transfer or hangup.
  async function hear(call, heard, base) {
    const turns = parse(call.turns, []), st = parse(call.state, {});
    heard = clean(heard, 600);
    const done = (say, next, extra) => { turns.push({ r: 'a', t: say }); saveCall(call, turns, st, extra); return { say, next }; };
    if (!heard) {
      st.silence = (st.silence || 0) + 1;
      if (st.silence >= 2) return done('I cannot hear anyone, so I will end the call. Please call Weis Printing again if you need us. Goodbye.', 'hangup', { outcome: call.outcome || 'nobody spoke' });
      return done('Sorry, I did not catch that. Could you say it again?', 'listen');
    }
    st.silence = 0; turns.push({ r: 'c', t: heard });
    if (turns.filter(x => x.r === 'c').length > 24) return done('I will let the team know you called. Thank you for calling Weis Printing. Goodbye.', 'hangup', { outcome: call.outcome || 'call ran long' });
    if (usedToday() >= DAILY_MAX) return done(`I am sorry, I cannot help further just now. Please call back during opening hours, or email weis printing at gmail dot com. Goodbye.`, 'hangup', { outcome: call.outcome || 'daily limit reached' });

    const who = parse(call.caller, null), transfer = canTransfer(call);
    const notes = [`It is ${melbNow()} in Melbourne. Weis Printing is ${openNow() ? 'open' : 'closed'} right now.`,
      who ? `The number this caller is ringing from matches a customer on file: ${who.name}${who.organisation ? ' (' + who.organisation + ')' : ''}. Their recent jobs: ${(who.latest_jobs || []).map(j => `"${j.title}" is at the stage "${j.stage}"${j.due ? ', due ' + j.due : ''}`).join('; ') || 'none on record'}. You may tell this caller which stage their job is at ("ready" means it can be collected). Check you are speaking to ${who.name} before you do.${getSet('phone_balance') === '1' && who.unpaid_invoices && who.unpaid_invoices.length ? ` Unpaid invoices: ${who.unpaid_invoices.map(x => `invoice ${x.invoice}, ${x.amount}, for ${x.for}`).join('; ')}. You may tell them these amounts if they ask.` : ' Do not discuss amounts owed; take a message for anything about money.'}`
        : `The number this caller is ringing from (${call.from_num || 'withheld'}) does not match any customer on file, so you know nothing about any job or invoice of theirs.`,
      transfer ? 'The transfer_call tool is available.' : 'Nobody can be put through right now, so transfer_call is not available. Offer to take a message instead.'].concat(st.notes || []).join('\n');
    const messages = [{ role: 'user', content: '(The phone has just been answered.)' }];
    for (const t of turns) { const role = t.r === 'c' ? 'user' : 'assistant'; if (messages[messages.length - 1].role === role) messages[messages.length - 1].content += '\n' + t.t; else messages.push({ role, content: t.t }); }
    let msg;
    try {
      msg = await assist().callClaude({ model: MODEL, max_tokens: 500, system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }, { type: 'text', text: 'Notes for this call:\n' + notes }], tools: [T_MESSAGE, T_END].concat(transfer ? [T_TRANSFER] : []), messages });
      assist().record('phone', msg.usage);
    } catch (e) {
      console.error('[phone]', e.message);
      return done(`I am sorry, I am having trouble just now. Please call back shortly, or email weis printing at gmail dot com. Goodbye.`, 'hangup', { outcome: call.outcome || 'the assistant could not answer' });
    }
    let say = speakable(assist().textOf(msg)), next = 'listen'; const extra = {};
    if (msg.stop_reason === 'refusal') return done('I am not able to help with that on this line. For anything about printing, the team can help you during opening hours. Goodbye.', 'hangup', { outcome: call.outcome || 'ended by the assistant' });
    for (const u of (msg.content || []).filter(x => x.type === 'tool_use' && x.input && typeof x.input === 'object')) {
      if (u.name === 'take_message') {
        const m = takeMessage(call, u.input, base);
        extra.enquiry_id = m.id; extra.outcome = 'message taken'; extra.summary = m.about.slice(0, 300); call.enquiry_id = m.id; call.outcome = 'message taken'; call.summary = extra.summary;
        st.notes = (st.notes || []).concat(`Already done on this call: a message was taken and passed to the team (name: ${m.name}; call back on: ${m.num}; about: ${m.about.slice(0, 200)}). Do not take it again unless the caller adds something new.`);
        if (!say) say = 'Thank you. I have passed that on, and someone from Weis Printing will call you back during opening hours. Is there anything else I can help with?';
      } else if (u.name === 'transfer_call') {
        if (transfer) { next = 'transfer'; st.dialled = true; if (!say) say = 'One moment, I will put you through.'; }
        else if (!say) say = 'Nobody can come to the phone right now. Can I take a message for the team?';
      } else if (u.name === 'end_call') {
        next = 'hangup'; const r = clean(u.input.reason, 30);
        if (!call.outcome && !extra.outcome) extra.outcome = r === 'sales or spam' ? 'sales or spam' : r === 'wrong number' ? 'wrong number' : 'question answered';
        if (!say) say = 'Thank you for calling Weis Printing. Goodbye.';
      }
    }
    if (!say) say = 'Sorry, could you say that again?';
    return done(say, next, extra);
  }
  function finish(sid) {
    const c = getCall(sid); if (!c || c.status === 'ended') return;
    db.prepare("UPDATE calls SET status='ended', ended=?, outcome=? WHERE id=?").run(now(), c.outcome || (parse(c.turns, []).some(t => t.r === 'c') ? 'caller hung up' : 'nobody spoke'), c.id);
  }

  // ---------- talking to Twilio ----------
  const xml = s => String(s).replace(/[<>&'"]/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[ch]));
  const twiml = (res, inner) => send(res, 200, `<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`, { 'Content-Type': 'text/xml' });
  const sayX = t => `<Say voice="${xml(VOICE)}" language="en-AU">${xml(t)}</Say>`;
  const listenX = (t, base) => `<Gather input="speech" language="en-AU" speechTimeout="auto" timeout="6" actionOnEmptyResult="true" action="${xml(base)}/phone/turn" method="POST">${sayX(t)}</Gather><Redirect method="POST">${xml(base)}/phone/turn</Redirect>`;
  // Twilio signs each request: base64(HMAC-SHA1(auth token, full URL + each form field name and value, sorted by name)).
  function fromTwilio(req, base, form) {
    const data = base + req.url + [...form.keys()].sort().map(k => k + form.get(k)).join('');
    return safeEq(String(req.headers['x-twilio-signature'] || ''), crypto.createHmac('sha1', E.TWILIO_AUTH_TOKEN).update(Buffer.from(data, 'utf8')).digest('base64'));
  }
  async function publicRoute(req, res, url) {
    const p = url.pathname.replace(/\/$/, '');
    if (req.method !== 'POST' || !['/phone/voice', '/phone/turn', '/phone/after-dial', '/phone/status'].includes(p) || !hasToken()) return send(res, 404, 'Not found');
    const base = (E.PHONE_PUBLIC_URL || baseUrl(req)).replace(/\/$/, '');
    const form = new URLSearchParams((await readBody(req, 64 * 1024)).toString());
    if (!fromTwilio(req, base, form)) return send(res, 403, 'Forbidden');
    const sid = clean(form.get('CallSid'), 64), from = clean(form.get('From'), 30);
    if (!/^CA[0-9a-f]{32}$/i.test(sid)) return send(res, 400, 'Bad request');
    if (p === '/phone/status') { if (['completed', 'busy', 'failed', 'no-answer', 'canceled'].includes(form.get('CallStatus'))) finish(sid); return send(res, 204, ''); }
    if (p === '/phone/voice') {
      if (!on()) return twiml(res, transferNum() ? `<Dial timeout="25"><Number>${xml(transferNum())}</Number></Dial>` : sayX(`Thank you for calling Weis Printing. We cannot take your call right now. Please call back during opening hours, Monday to Thursday nine a m to five p m, and Friday nine a m to three p m. Goodbye.`) + '<Hangup/>');
      if (limited('ph:' + (from || 'x'), 8, 10 * 60e3)) return twiml(res, sayX('Thank you for calling Weis Printing. Please try again a little later. Goodbye.') + '<Hangup/>');
      startCall(sid, /^\+?\d{8,15}$/.test(from) ? from : '', base, false);
      return twiml(res, listenX(greeting(), base));
    }
    const call = getCall(sid);
    if (!call) return twiml(res, sayX('Thank you for calling Weis Printing. Goodbye.') + '<Hangup/>');
    if (p === '/phone/after-dial') {
      if (form.get('DialCallStatus') === 'completed') { db.prepare("UPDATE calls SET outcome='put through to staff' WHERE id=?").run(call.id); return twiml(res, '<Hangup/>'); }
      const turns = parse(call.turns, []), st = parse(call.state, {}), sorry = 'Sorry, nobody could come to the phone just now. Can I take a message for the team?';
      st.notes = (st.notes || []).concat('You tried to put this caller through and nobody picked up. Take a message.'); turns.push({ r: 'a', t: sorry }); saveCall(call, turns, st);
      return twiml(res, listenX(sorry, base));
    }
    const r = await hear(call, form.get('SpeechResult') || '', base);
    if (r.next === 'hangup') return twiml(res, sayX(r.say) + '<Hangup/>');
    if (r.next === 'transfer') return twiml(res, `${sayX(r.say)}<Dial timeout="20" answerOnBridge="true" action="${xml(base)}/phone/after-dial" method="POST"><Number>${xml(transferNum())}</Number></Dial>`);
    twiml(res, listenX(r.say, base));
  }

  // ---------- staff pages ----------
  const tagOf = o => o === 'message taken' ? 'new' : /spam|wrong/.test(o || '') ? 'spam' : o ? 'paid' : '';
  function callPage(res, s, c) {
    const turns = parse(c.turns, []), who = parse(c.caller, null);
    send(res, 200, adminShell('Phone call', `<p><a href="/admin/phone">&larr; Phone</a></p>
<div class="card"><h1 style="margin-top:0">${c.test ? 'Test call' : 'Call'} ${c.from_num ? 'from ' + esc(c.from_num) : '(number withheld)'} ${c.outcome ? `<span class="tag ${tagOf(c.outcome)}">${esc(c.outcome)}</span>` : ''}</h1>
<p style="color:#64748b;margin:.2rem 0 .6rem">${melb(c.at)}${c.status === 'ended' ? '' : ' · still in progress'}${who ? ' · number matches customer <b>' + esc(who.name) + '</b>' : ' · number not on file'}</p>
${c.summary ? `<p>${esc(c.summary)}</p>` : ''}${c.enquiry_id ? `<p><a href="/admin/enquiry/${c.enquiry_id}">Open the message in Enquiries</a></p>` : ''}</div>
<div class="card"><h2 style="margin-top:0">What was said</h2><div class="ph-log">${turns.map(t => `<div class="ph-m ${t.r === 'c' ? 'c' : 'a'}"><small>${t.r === 'c' ? 'Caller' : 'Assistant'}</small>${esc(t.t)}</div>`).join('')}</div>
<p style="font-size:.82rem;color:#64748b;margin:.8rem 0 0">The caller's words come from speech recognition, so they can contain mishearings. No audio is kept.</p></div>${PH_CSS}`, s));
  }
  const PH_CSS = `<style>.ph-log{display:flex;flex-direction:column;gap:.55rem}.ph-m{max-width:86%;padding:.6rem .85rem;border-radius:14px;line-height:1.5;font-size:.95rem;overflow-wrap:anywhere}.ph-m small{display:block;font-size:.7rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;opacity:.7;margin-bottom:.1rem}.ph-m.a{background:#F1F5F9;align-self:flex-start;border-bottom-left-radius:4px}.ph-m.c small{opacity:.9}.ph-m.c{background:#0F766E;color:#fff;align-self:flex-end;border-bottom-right-radius:4px}.ph-m.n{align-self:center;background:none;color:#64748b;font-size:.85rem;padding:.2rem}.ph-row{display:flex;gap:.5rem;margin-top:.8rem}.ph-row input{flex:1;padding:.6rem .7rem;border:1px solid #cbd5e1;border-radius:8px;min-width:0}.ph-in{width:100%;padding:.55rem .7rem;border:1px solid #cbd5e1;border-radius:8px;margin-top:.25rem}.ph-chips{display:flex;flex-wrap:wrap;gap:.4rem;margin-top:.6rem}.ph-chips button{font-size:.8rem;padding:.35rem .7rem}</style>`;
  function homePage(req, res, s) {
    const ai = assist().ready(), tok = hasToken(), live = on(), base = (E.PHONE_PUBLIC_URL || baseUrl(req)).replace(/\/$/, ''), csrf = `<input type="hidden" name="csrf" value="${csrfOf(s)}">`;
    const rows = db.prepare('SELECT * FROM calls ORDER BY id DESC LIMIT 40').all();
    const dot = (ok, name, text) => `<p style="margin:.45rem 0"><span class="tag ${ok ? 'paid' : 'new'}">${ok ? 'Ready' : 'To do'}</span> <b>${name}</b><br><span style="font-size:.88rem;color:#475569">${text}</span></p>`;
    send(res, 200, adminShell('Phone', `<h1>Phone receptionist</h1>
<div class="card" style="max-width:820px"><p style="margin-top:0">An AI that answers the Weis Printing phone when nobody can. It answers quick questions (hours, address, what you print, how to send artwork), takes a message with the caller's name, number and what it is about, and emails the message to you. It can put a caller through to a person during opening hours. It never gives a price, never promises a date and never takes a payment.</p>
<p style="margin-bottom:0"><span class="tag ${live ? 'paid' : 'new'}">${live ? 'Answering calls' : 'Not answering calls yet'}</span></p></div>
<div class="card" style="max-width:820px"><h2 style="margin-top:0">Try it</h2><p style="margin-top:0;font-size:.9rem;color:#475569">Type what a caller would say and see what the assistant says back. This is a practice call: no phone rings and no email is sent. A message taken here appears in Enquiries marked as a test.</p>
<label style="font-size:.85rem">Pretend the call comes from this number (optional, to see how it treats a known customer)<input class="ph-in" id="ph-from" placeholder="e.g. 0400 000 001" ${ai ? '' : 'disabled'}></label>
<div class="ph-log" id="ph-log" style="margin-top:.9rem;min-height:120px"></div>
<div class="ph-chips" id="ph-chips">${['What are your opening hours?', 'I need invitations for a bar mitzvah in March', 'Is my order ready?', 'Can I speak to someone?', 'How much are 500 business cards?'].map(q => `<button type="button" class="ghost">${q}</button>`).join('')}</div>
<form class="ph-row" id="ph-f"><input id="ph-t" placeholder="${ai ? 'Say something as the caller' : 'Needs the Anthropic key first'}" autocomplete="off" ${ai ? '' : 'disabled'}><button ${ai ? '' : 'disabled'}>Say it</button></form>
<p style="font-size:.82rem;margin:.6rem 0 0"><a href="#" id="ph-new">Start a new practice call</a></p></div>
<form class="card" method="post" style="max-width:820px"><h2 style="margin-top:0">Settings</h2>${csrf}<input type="hidden" name="action" value="save">
<p><label class="tick"><input type="checkbox" name="phone_on" value="1"${getSet('phone_on') === '1' ? ' checked' : ''}${ai && tok ? '' : ' disabled'}> Answer calls${ai && tok ? '' : ' (needs the two connections below first)'}</label></p>
<p><label>What it says when it picks up<textarea name="phone_greeting" rows="3" maxlength="400" style="min-height:0">${esc(greeting())}</textarea></label><small>Keep the part that says it is an automated assistant and that the call is written down.</small></p>
<p><label>Number to put callers through to (optional)<input class="ph-in" name="phone_transfer" value="${esc(getSet('phone_transfer'))}" placeholder="e.g. 0414 332 990"></label><small>Only used during opening hours (Monday to Thursday 9 to 5, Friday 9 to 3). If nobody picks up within 20 seconds, the assistant takes a message. Leave empty and it always takes a message.</small></p>
<p><label class="tick"><input type="checkbox" name="phone_balance" value="1"${getSet('phone_balance') === '1' ? ' checked' : ''}> Let it tell a caller what they owe, but only when their number matches the customer record</label><br><small>Off: anything about money becomes a message for you. It always may tell a known caller which stage their job is at.</small></p>
<button>Save</button></form>
<div class="card" style="max-width:820px"><h2 style="margin-top:0">What it needs before it can answer real calls</h2>
${dot(ai, 'Anthropic key', ai ? 'Connected (the same key as the assistant).' : 'Add ANTHROPIC_API_KEY in Railway. The practice box above works as soon as this is in.')}
${dot(tok, 'A phone number with Twilio', tok ? 'Twilio is connected.' : 'Twilio is the phone company that answers the call and turns speech into text. It needs an account, an Australian number (or your existing number forwarded to it), and its Auth Token added in Railway as TWILIO_AUTH_TOKEN.')}
${dot(false, 'Point the number at this address', `In Twilio, on the phone number, set "A call comes in" to Webhook, POST, <code>${esc(base)}/phone/voice</code> and "Call status changes" to <code>${esc(base)}/phone/status</code>.`).replace('To do', 'In Twilio').replace('tag new', 'tag')}
<p style="font-size:.85rem;color:#64748b;margin-bottom:0">Used today: ${usedToday()} of ${DAILY_MAX} caller turns.</p></div>
<div class="card"><h2 style="margin-top:0">Recent calls</h2>${rows.length ? `<table><tr><th>When</th><th>From</th><th>Result</th><th>About</th></tr>${rows.map(c => { const who = parse(c.caller, null); return `<tr><td><a href="/admin/phone/${c.id}">${melb(c.at)}</a>${c.test ? '<br><small>practice</small>' : ''}</td><td>${esc(c.from_num || 'withheld')}${who ? '<br><small>' + esc(who.name) + '</small>' : ''}</td><td><span class="tag ${tagOf(c.outcome)}">${esc(c.outcome || (c.status === 'ended' ? 'ended' : 'in progress'))}</span></td><td>${esc((c.summary || '').slice(0, 140))}</td></tr>`; }).join('')}</table>` : '<p style="margin:0;color:#64748b">No calls yet.</p>'}</div>
${PH_CSS}<script>(function(){var log=document.getElementById('ph-log'),t=document.getElementById('ph-t'),f=document.getElementById('ph-f'),chips=document.getElementById('ph-chips'),sid='',busy=false,over=false;
function add(k,text){var m=document.createElement('div');m.className='ph-m '+k;if(k!=='n'){var s=document.createElement('small');s.textContent=k==='c'?'Caller':'Assistant';m.appendChild(s)}m.appendChild(document.createTextNode(text));log.appendChild(m);m.scrollIntoView({block:'nearest'});return m}
function post(b){return fetch('/admin/phone/try',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF':${JSON.stringify(csrfOf(s))}},body:JSON.stringify(b)}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'That did not work.');return j})})}
function say(q){q=(q||'').trim();if(!q||busy||t.disabled)return;if(over){add('n','That call has ended. Start a new practice call below.');return}busy=true;chips.style.display='none';t.value='';
var first=sid?Promise.resolve():post({start:true,from:document.getElementById('ph-from').value}).then(function(j){sid=j.sid;add('a',j.say)});
first.then(function(){add('c',q);var w=add('n','...');return post({sid:sid,heard:q}).then(function(j){w.remove();add('a',j.say);if(j.next==='transfer'){add('n','The phone would now ring the put-through number. If nobody picked up, the assistant would come back and take a message.');over=true}if(j.next==='hangup'){add('n','The assistant ended the call.');over=true}if(j.enquiry)add('n','A message was saved. See Enquiries.')},function(e){w.remove();throw e})}).catch(function(e){add('n',e.message||'Could not reach the server.')}).then(function(){busy=false;t.focus()})}
f.addEventListener('submit',function(e){e.preventDefault();say(t.value)});
[].forEach.call(chips.querySelectorAll('button'),function(b){b.addEventListener('click',function(){say(b.textContent)})});
document.getElementById('ph-new').addEventListener('click',function(e){e.preventDefault();location.reload()})})()</script>`, s));
  }
  async function apiTry(req, res, s) {
    if (!assist().ready()) return json(res, 503, { error: 'The practice call needs the Anthropic key in Railway first.' });
    if (!safeEq(String(req.headers['x-csrf'] || ''), csrfOf(s))) return json(res, 403, { error: 'This page expired. Reload it and try again.' });
    if (limited('pht:' + s.email, 80, 10 * 60e3)) return json(res, 429, { error: 'Slow down a little and try again in a minute.' });
    let b; try { b = JSON.parse((await readBody(req, 16 * 1024)).toString() || '{}'); } catch { return json(res, 400, { error: 'Bad request' }); }
    const base = baseUrl(req);
    if (b.start) { const sid = 'test-' + crypto.randomBytes(12).toString('hex'), c = startCall(sid, e164(clean(b.from, 30)), base, true); return json(res, 200, { sid, say: parse(c.turns, [])[0].t }); }
    const c = /^test-[0-9a-f]{24}$/.test(String(b.sid || '')) ? getCall(b.sid) : null;
    if (!c || !c.test || c.status === 'ended') return json(res, 400, { error: 'That practice call has ended. Start a new one.' });
    const before = c.enquiry_id, r = await hear(c, clean(b.heard, 600), base);
    if (r.next !== 'listen') finish(c.sid);
    json(res, 200, { say: r.say, next: r.next, enquiry: !before && !!getCall(c.sid).enquiry_id });
  }
  async function adminRoute(req, res, url, s) {
    const p = url.pathname;
    if (p === '/admin/phone') {
      if (req.method === 'POST') {
        const f = new URLSearchParams((await readBody(req)).toString());
        if (!safeEq(f.get('csrf') || '', csrfOf(s))) { send(res, 403, adminShell('Error', '<div class="card">This form expired. Go back and try again.</div>', s)); return true; }
        putSet('phone_on', f.get('phone_on') === '1' ? '1' : '0');
        const g = clean(f.get('phone_greeting'), 400); putSet('phone_greeting', g === DEFAULT_GREETING ? '' : g);
        putSet('phone_transfer', clean(f.get('phone_transfer'), 30));
        putSet('phone_balance', f.get('phone_balance') === '1' ? '1' : '0');
        res.writeHead(303, { Location: '/admin/phone' }); res.end(); return true;
      }
      homePage(req, res, s); return true;
    }
    if (p === '/admin/phone/try' && req.method === 'POST') { await apiTry(req, res, s); return true; }
    const m = p.match(/^\/admin\/phone\/(\d+)$/);
    if (m) { const c = db.prepare('SELECT * FROM calls WHERE id=?').get(+m[1]); if (!c) return false; callPage(res, s, c); return true; }
    return false;
  }
  const status = () => ({ on: on(), key: assist().ready(), twilio: hasToken() });
  return { publicRoute, adminRoute, status };
};
