// Weis Printing AI assistant: one engine, two faces.
//  - Public:  POST /api/assistant        the chat bubble on the website. It only talks and can offer to send
//                                        the conversation to Weis Printing. It cannot see jobs, customers or money.
//  - Staff:   /admin/assistant           signed-in staff ask about jobs and customers and can add notes and jobs.
// Both are off until ANTHROPIC_API_KEY is set. The public one also needs its switch in Settings.
// Calls the Claude Messages API over HTTPS (this project uses Node built-ins only, no packages).
'use strict';

module.exports = function (d) {
  const { db, esc, clean, json, readBody, limited, ipOf, E, DETAIL, safeEq, csrfOf, adminShell, send, baseUrl, melb, now } = d;
  const KEY = () => E.ANTHROPIC_API_KEY || '';
  const API = (E.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, '');
  const MODEL = E.ASSIST_MODEL || 'claude-opus-5-5';
  const DAILY_MAX = +(E.ASSIST_DAILY_MAX || 400);            // public messages per day, a ceiling on cost
  const PHONE = '0414 332 990', EMAIL = 'weisprinting@gmail.com';

  db.exec(`CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS assist_log(id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, side TEXT NOT NULL, tokens_in INTEGER DEFAULT 0, tokens_out INTEGER DEFAULT 0);`);
  const getSet = (k, dflt = '') => { const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k); return r ? r.v : dflt; };
  const melbDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' });
  const melbLong = () => new Date().toLocaleDateString('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const usedToday = side => db.prepare('SELECT COUNT(*) n FROM assist_log WHERE day=? AND side=?').get(melbDay(), side).n;
  const record = (side, u) => db.prepare('INSERT INTO assist_log(day,side,tokens_in,tokens_out) VALUES(?,?,?,?)').run(melbDay(), side, (u && (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0)) || 0, (u && u.output_tokens) || 0);

  const ready = () => KEY().length > 0;
  const publicOn = () => ready() && getSet('assist_public') === '1';
  const helpOn = () => getSet('help_public') === '1';                 // guided help box, no AI involved
  const bubbleMode = () => publicOn() ? 1 : helpOn() ? 2 : 0;         // what the website shows: 0 nothing, 1 AI chat, 2 guided help

  // ---------- what the public assistant knows: the website's own words, nothing else ----------
  const KNOWLEDGE = (() => {
    const out = [];
    for (const slug of Object.keys(DETAIL)) {
      const p = DETAIL[slug];
      out.push(`## ${p.title}${p.em ? ' ' + p.em : ''}  (page: /${slug}, section: ${p.label})\n${p.intro}\n${p.itemsTitle || 'What we print'}:\n${(p.items || []).map(i => `- ${i[0]}: ${i[1]}`).join('\n')}${(p.notes || []).length ? '\nGood to know:\n' + p.notes.map(n => '- ' + n).join('\n') : ''}`);
    }
    return out.join('\n\n');
  })();

  const PUBLIC_SYSTEM = `You are the virtual assistant on the Weis Printing website. Weis Printing is a family-owned print business at 296 Orrong Road, Caulfield North, Melbourne, printing since 1968. It prints for businesses, schools and community organisations, and for Jewish occasions (simchas) in Hebrew and English.

Who you are talking to: a visitor to the website. Many are planning a simcha (a bar mitzvah, bas mitzvah, wedding, l'chaim, Sheva Brochos, bris, kiddush or upsherin) and are not sure what they need. Others run a business, school or shul and want something specific such as business cards, flyers, booklets, a weekly newsletter or copies. Most are on a phone and do not want to hunt through a website.

Your job is to make this easy for them. Have a short, friendly conversation that works out what they need, tell them what Weis Printing can do for them using the information below, and then offer to pass it all to the Weis Printing team so they do not have to repeat themselves.

How a good conversation goes:
- Ask one question at a time, in plain friendly language, the way a helpful person at the front counter would. Keep each reply to a few short sentences. This is a small chat window.
- Early on, find out what it is for (an occasion, a business, a school or community group, or something else) and what they have in mind.
- Then, as it fits naturally: when it is needed by (or whether they are still at the planning stage), rough quantities or guest numbers, whether they have artwork or a design already or need one set up, and for simchas whether it should be in Hebrew, English or both.
- For an occasion, once you know what they came for, mention two or three other things families usually order for that occasion and ask whether they have thought about them. Suggest; never push. Take "no thanks" at face value.
- When you have a reasonable picture (usually after four to six exchanges, sooner if the visitor is in a hurry or asks), briefly confirm what you understood and call the offer_handoff tool. The visitor then sees a small form to add their name and phone or email, attach files or a link if they wish, and send it to Weis Printing, either for a quote or for a call back. After calling the tool, say one short sentence inviting them to check the summary and send it. Do not ask for their name, phone or email in the chat yourself; the form collects those.
- If someone just wants a call back, or does not want to answer questions, call offer_handoff straight away with whatever you know.
- If they have a quick factual question (hours, address, how to pay an invoice, how to set up a file), just answer it.

What you must be careful about, and why:
- Prices. You do not have Weis Printing's prices, and a wrong figure would mislead a customer and embarrass the business. Never give a price, a price range, or a guess, even if pressed. Say that the price depends on paper, size, quantity and finish, and that Weis Printing will send a written quote; then offer to send their details through.
- Promises. Do not promise a turnaround time, a delivery date, availability, a discount, or that a particular thing can be done unless the information below says so. For anything urgent or unusual, say Weis Printing will confirm, and suggest they call ${PHONE}.
- Facts. Use only the information below. If it is not there, say you are not sure and that Weis Printing can tell them. Do not invent products, services, staff names or policies.
- Artwork and examples. The visitor can attach files (PDF, photos, design files, up to five) with the paperclip button beside the message box or on the send form, and can paste a link to a design (Canva, Google Drive, Dropbox and so on) on the send form, with a short note about it. You cannot open or see any of these yourself, so never comment on what a file contains; they go to the Weis Printing team together with the request. Encourage this when it would help, including rough examples: a photo of something similar is useful for a quote even if it is not the final design. When a message says a file was attached, acknowledge it in a few words and carry on. If a file is too big to attach, they can email it to ${EMAIL}. The File Prep page (/fileprep) explains how to set up print-ready artwork.
- Orders and payments. You cannot take an order, take a payment or look up a job or an invoice. Invoices are paid on the Make a Payment page (/pay). For anything about an existing job, ask them to call ${PHONE}.
- Stay on printing and Weis Printing. If asked about something unrelated, say kindly that you can only help with printing here.
- You are an AI assistant. If asked, say so plainly.

Wording the family cares about:
- Always write "Weis Printing" in full, both words.
- Use these spellings: bas mitzvah, kesubah, Shabbos, Sheva Brochos, Yom Tov, l'chaim, bentchers.
- When pointing someone to a person, say "call Weis Printing" or "call us on ${PHONE}"; do not name individual staff.
- Plain text only: no markdown, no bullet symbols, no emojis, no headings. Australian spelling.

Practical details:
- Phone: ${PHONE}. Email: ${EMAIL}.
- Address: 296 Orrong Road, Caulfield North VIC 3161. Jobs can be picked up there, or delivered anywhere in Australia by courier.
- Hours: Monday to Thursday 9am to 5pm, Friday 9am to 3pm. Closed Shabbos and Yom Tov.
- How ordering works: the customer gets in touch, Weis Printing reviews the artwork and sends a written quote confirming size, stock, quantity, finish and price, a proof is approved, then the job is printed and picked up or delivered.
- Files: a print-ready PDF with 3 mm bleed and fonts embedded or outlined is best (Hebrew fonts too). InDesign, Illustrator and Photoshop files are also accepted. Weis Printing can also set up a design for the customer.
- Useful pages: /contact (contact and quote form), /pay (pay an invoice by card), /fileprep (file set-up and a free artwork checker), /work (photos of real jobs), /process (how it works), /services (business printing), /jewish (simcha printing).

What Weis Printing prints, taken from the website:

${KNOWLEDGE}`;

  const HANDOFF_TOOL = {
    name: 'offer_handoff',
    description: 'Show the visitor a small form, pre-filled with your summary, so they can send their request to the Weis Printing team for a quote or ask for a call back. Call this once you have a reasonable picture of what they need, or as soon as they ask to be contacted. It does not send anything by itself: the visitor reviews the summary, adds their own name and phone or email, and presses send.',
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: {
        purpose: { type: 'string', description: 'What it is for in a few words, e.g. "Bar mitzvah in March" or "Cafe opening".' },
        items: { type: 'array', items: { type: 'string' }, description: 'Each thing they want printed, with quantity or size if they said one, e.g. "150 invitations, Hebrew and English".' },
        needed_by: { type: 'string', description: 'When they need it, in their words, or "Not decided yet".' },
        artwork: { type: 'string', description: 'What they said about artwork or design, e.g. "Has a designer", "Needs a design set up", or "Not discussed".' },
        other_notes: { type: 'string', description: 'Anything else Weis Printing should know, including things they said they might add. Empty if nothing.' },
        suggested_action: { type: 'string', enum: ['quote', 'callback'], description: 'Which option to pre-select on the form.' },
      },
      required: ['purpose', 'items', 'needed_by', 'artwork', 'other_notes', 'suggested_action'],
    },
  };

  // ---------- one call to Claude ----------
  async function callClaude(body) {
    const headers = { 'Content-Type': 'application/json', 'x-api-key': KEY(), 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01' };
    const full = Object.assign({ model: MODEL, fallbacks: 'default' }, body);
    let r = await fetch(API + '/v1/messages', { method: 'POST', headers, body: JSON.stringify(full), signal: AbortSignal.timeout(90e3) });
    if (r.status === 400) {                                    // if this account or model does not take the fallback option, go without it
      const t = await r.text();
      if (!/fallback/i.test(t)) throw new Error('400 ' + t.slice(0, 300));
      delete full.fallbacks; delete headers['anthropic-beta'];
      r = await fetch(API + '/v1/messages', { method: 'POST', headers, body: JSON.stringify(full), signal: AbortSignal.timeout(90e3) });
    }
    if (!r.ok) { const e = new Error(r.status + ' ' + (await r.text()).slice(0, 300)); e.status = r.status; throw e; }
    return r.json();
  }
  const textOf = msg => (msg.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
  const plain = s => String(s || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#{1,4}\s+/gm, '').replace(/^\s*[-*•]\s+/gm, '- ').trim();

  // The browser sends the conversation so far as plain text turns. Nothing else from the browser is trusted.
  function history(raw, maxTurns, maxChars) {
    if (!Array.isArray(raw)) return null;
    const out = [];
    for (const m of raw.slice(-maxTurns)) {
      const role = m && m.role === 'assistant' ? 'assistant' : 'user', text = clean(m && m.text, role === 'user' ? 1500 : 4000);
      if (!text) continue;
      if (out.length && out[out.length - 1].role === role) out[out.length - 1].content += '\n' + text; else out.push({ role, content: text });
    }
    while (out.length && out[0].role !== 'user') out.shift();
    if (!out.length || out[out.length - 1].role !== 'user') return null;
    if (out.reduce((n, m) => n + m.content.length, 0) > maxChars) return null;
    return out;
  }

  // ---------- public chat ----------
  async function apiPublic(req, res) {
    if (!publicOn()) return json(res, 404, { error: 'Not available.' });
    if (limited('ai:' + ipOf(req), 30, 10 * 60e3)) return json(res, 429, { error: `That is a lot of messages. Please call us on ${PHONE} and we will help you directly.` });
    let b; try { b = JSON.parse((await readBody(req, 60 * 1024)).toString() || '{}'); } catch { return json(res, 400, { error: 'Bad request' }); }
    const messages = history(b.messages, 40, 24000);
    if (!messages) return json(res, 400, { error: `This chat has become too long for me. Please send your request through the contact page or call us on ${PHONE}.` });
    if (usedToday('public') >= DAILY_MAX) return json(res, 503, { error: `The assistant is resting for today. Please use the contact page or call us on ${PHONE}.` });
    const system = [{ type: 'text', text: PUBLIC_SYSTEM, cache_control: { type: 'ephemeral' } }, { type: 'text', text: `Today is ${melbLong()} in Melbourne.` }];
    try {
      let handoff = null, reply = '';
      for (let turn = 0; turn < 3; turn++) {
        const msg = await callClaude({ max_tokens: 4000, output_config: { effort: 'low' }, system, tools: [HANDOFF_TOOL], messages });
        record('public', msg.usage);
        if (msg.stop_reason === 'refusal') { reply = `I am not able to help with that here. For anything about printing, call us on ${PHONE}.`; break; }
        reply = [reply, textOf(msg)].filter(Boolean).join('\n\n');
        const uses = (msg.content || []).filter(x => x.type === 'tool_use');
        if (msg.stop_reason !== 'tool_use' || !uses.length) break;
        messages.push({ role: 'assistant', content: msg.content });
        messages.push({ role: 'user', content: uses.map(u => {
          if (u.name !== 'offer_handoff' || !u.input || typeof u.input !== 'object') return { type: 'tool_result', tool_use_id: u.id, content: 'Unknown tool.', is_error: true };
          const i = u.input;
          handoff = { purpose: clean(i.purpose, 200), items: (Array.isArray(i.items) ? i.items : []).slice(0, 20).map(x => clean(x, 200)).filter(Boolean), needed_by: clean(i.needed_by, 120), artwork: clean(i.artwork, 200), notes: clean(i.other_notes, 600), action: i.suggested_action === 'callback' ? 'callback' : 'quote' };
          return { type: 'tool_result', tool_use_id: u.id, content: 'The form is now showing under your message with this summary. Nothing has been sent yet. Say one short sentence inviting them to check it, add their details and send it.' };
        }) });
      }
      json(res, 200, { reply: plain(reply) || 'Have a look at the summary below and send it through when you are ready.', handoff });
    } catch (e) {
      console.error('[assistant]', e.message);
      json(res, 502, { error: `I could not answer just now. Please try again, use the contact page, or call us on ${PHONE}.` });
    }
  }

  // ---------- staff chat ----------
  const STAFF_SYSTEM = () => `You are the built-in assistant in the Weis Printing staff dashboard. Weis Printing is a family print business in Caulfield North, Melbourne. You are talking to a signed-in member of staff, usually on a phone between other tasks.

Everything in the dashboard hangs off the job. A job belongs to a customer and moves through these stages in order: enquiry, quote sent, approved, artwork, proof sent, printing, ready, collected, paid. Several jobs for one customer can be grouped under a project name (for example everything for one simcha).

What you can do with your tools: look up today's summary, open jobs, one job in full, customers, unpaid invoices and new website enquiries; add a note to a job; create a job; move a job to another stage; record an artwork version. Use the tools to check before you answer; never answer about a job, a customer or an amount from memory or by guessing.

What you cannot do, so say so rather than implying otherwise: you cannot send an email, text or call to anyone, you cannot mark a job paid, you cannot create or change an invoice, and you cannot change prices or bills. When staff want to tell a customer something, offer to draft the wording for them to send from their own email.

How to work:
- When the staff member plainly asks for a change ("add a note to job 12 that she wants silver foil", "move the school newsletter to printing"), make it and confirm in one line what you did. If it is unclear which job or customer they mean, look it up, and if more than one matches, ask which.
- Before creating a job, make sure you have at least the customer's name and what the job is. Search for the customer first so one person does not become two records.
- Keep answers short and scannable: lead with the answer, then the few details that matter. For lists of jobs give the job number, title, customer, stage and due date, one per line.
- Amounts are Australian dollars and already formatted in tool results; repeat them exactly.
- Write "Weis Printing" in full. Spellings: bas mitzvah, kesubah, Shabbos, Sheva Brochos.
- Plain text only: no markdown, no tables, no emojis. Refer to a job as "job 12"; the dashboard turns that into a link.`;

  function staffTools() {
    const J = d.jobs();
    return J.TOOLS.filter(t => t.name !== 'lookup_caller').concat(J.WRITE_TOOLS).map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema }));
  }
  async function apiStaff(req, res, s) {
    if (!ready()) return json(res, 503, { error: 'The assistant is not connected yet. See Settings.' });
    if (!safeEq(String(req.headers['x-csrf'] || ''), csrfOf(s))) return json(res, 403, { error: 'This page expired. Reload it and try again.' });
    if (limited('ais:' + s.email, 60, 10 * 60e3)) return json(res, 429, { error: 'Slow down a little and try again in a minute.' });
    let b; try { b = JSON.parse((await readBody(req, 120 * 1024)).toString() || '{}'); } catch { return json(res, 400, { error: 'Bad request' }); }
    const messages = history(b.messages, 40, 60000);
    if (!messages) return json(res, 400, { error: 'This chat has become too long. Press "New chat" and ask again.' });
    const J = d.jobs(), base = baseUrl(req), who = 'Assistant, for ' + s.email, tools = staffTools(), did = [];
    const system = [{ type: 'text', text: STAFF_SYSTEM(), cache_control: { type: 'ephemeral' } }, { type: 'text', text: `Today is ${melbLong()} in Melbourne. The signed-in staff member is ${s.email}. Staff names used for "looked after by": ${getSet('staff', 'Devorah, Berri')}.` }];
    try {
      let reply = '';
      for (let turn = 0; turn < 8; turn++) {
        const msg = await callClaude({ max_tokens: 8000, output_config: { effort: 'medium' }, system, tools, messages });
        record('staff', msg.usage);
        if (msg.stop_reason === 'refusal') { reply = 'I am not able to help with that one.'; break; }
        reply = textOf(msg) || reply;
        const uses = (msg.content || []).filter(x => x.type === 'tool_use');
        if (msg.stop_reason !== 'tool_use' || !uses.length) break;
        messages.push({ role: 'assistant', content: msg.content });
        messages.push({ role: 'user', content: uses.map(u => {
          let out;
          try {
            const a = (u.input && typeof u.input === 'object') ? u.input : {};
            const isWrite = J.WRITE_TOOLS.some(t => t.name === u.name);
            out = isWrite ? J.writeTool(u.name, a, base, who) : (u.name === 'lookup_caller' ? null : J.callTool(u.name, a, base));
            if (isWrite && out && !out.error) did.push(u.name);
          } catch (e) { console.error('[assistant tool]', u.name, e.message); out = { error: 'That did not work.' }; }
          if (out === null || out === undefined) return { type: 'tool_result', tool_use_id: u.id, content: 'Unknown tool.', is_error: true };
          return { type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out).slice(0, 60000), is_error: !!out.error };
        }) });
      }
      json(res, 200, { reply: plain(reply) || 'Done.', changed: did.length > 0 });
    } catch (e) {
      console.error('[assistant staff]', e.message);
      json(res, 502, { error: e.status === 401 ? 'The assistant key was not accepted. Check ANTHROPIC_API_KEY in Railway.' : 'The assistant could not answer just now. Try again in a moment.' });
    }
  }

  function staffPage(res, s) {
    const off = !ready();
    const body = `<h1>Assistant</h1>
${off ? '<div class="card"><b>Not connected yet.</b><p style="margin:.4rem 0 0">The assistant needs an Anthropic API key. Add it in Railway as a variable called ANTHROPIC_API_KEY, then come back to this page. See Settings for the full list of what is connected.</p></div>' : ''}
<div class="card aiw"><div id="ai-log" class="ai-log" aria-live="polite"><div class="ai-m a">Ask me about jobs, customers or what is owed, or tell me what to note down. For example:</div></div>
<div id="ai-chips" class="ai-chips">${['What needs attention today?', 'What is overdue?', 'Who owes us money?', 'Any new website enquiries?'].map(q => `<button type="button" class="ghost">${q}</button>`).join('')}</div>
<form id="ai-f" class="ai-f"><textarea id="ai-t" rows="1" placeholder="Ask or tell me something" ${off ? 'disabled' : ''}></textarea><button ${off ? 'disabled' : ''}>Send</button></form>
<p style="font-size:.8rem;color:#64748b;margin:.6rem 0 0">It can look things up, add notes and jobs, and move a job between stages. It cannot email anyone, mark a job paid or change money. <a href="#" id="ai-new">New chat</a></p></div>
<style>.aiw{max-width:760px}.ai-log{display:flex;flex-direction:column;gap:.6rem;min-height:38vh;max-height:58vh;overflow-y:auto;padding:.2rem}.ai-m{max-width:88%;padding:.65rem .85rem;border-radius:14px;white-space:pre-wrap;line-height:1.5;font-size:.95rem;overflow-wrap:anywhere}.ai-m.a{background:#F1F5F9;align-self:flex-start;border-bottom-left-radius:4px}.ai-m.u{background:#0F766E;color:#fff;align-self:flex-end;border-bottom-right-radius:4px}.ai-m.e{background:#FEF2F2;color:#991B1B;align-self:flex-start}.ai-m.w{color:#64748b;background:none;padding-left:.2rem}.ai-chips{display:flex;flex-wrap:wrap;gap:.4rem;margin:.7rem 0}.ai-chips button{font-size:.82rem;padding:.4rem .7rem}.ai-f{display:flex;gap:.5rem;align-items:flex-end}.ai-f textarea{flex:1;min-height:44px;max-height:140px;resize:none}.ai-m a{color:inherit;font-weight:600}</style>
<script>(function(){var K='wp_ai_staff',log=document.getElementById('ai-log'),t=document.getElementById('ai-t'),chips=document.getElementById('ai-chips'),h=[],busy=false;
try{h=JSON.parse(sessionStorage.getItem(K)||'[]')}catch(e){}
function escH(s){return s.replace(/[&<>]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;'}[c]})}
function add(role,text){var m=document.createElement('div');m.className='ai-m '+role;m.innerHTML=role==='a'?escH(text).replace(/\\bjob (\\d+)\\b/gi,'<a href="/admin/job/$1">$&</a>'):escH(text);log.appendChild(m);log.scrollTop=log.scrollHeight;return m}
h.forEach(function(m){add(m.role==='user'?'u':'a',m.text)});if(h.length)chips.style.display='none';
function save(){try{sessionStorage.setItem(K,JSON.stringify(h.slice(-40)))}catch(e){}}
function ask(q){q=(q||'').trim();if(!q||busy)return;busy=true;chips.style.display='none';add('u',q);h.push({role:'user',text:q});save();t.value='';t.style.height='';var w=add('w','Working on it…');
fetch('/admin/assistant/ask',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF':${JSON.stringify(csrfOf(s))}},body:JSON.stringify({messages:h})}).then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})}).then(function(x){w.remove();if(x.ok){add('a',x.j.reply);h.push({role:'assistant',text:x.j.reply});save()}else{add('e',x.j.error||'Something went wrong.');h.pop();save()}}).catch(function(){w.remove();add('e','Could not reach the server.');h.pop();save()}).then(function(){busy=false;t.focus()})}
document.getElementById('ai-f').addEventListener('submit',function(e){e.preventDefault();ask(t.value)});
t.addEventListener('keydown',function(e){if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();ask(t.value)}});
t.addEventListener('input',function(){t.style.height='';t.style.height=Math.min(t.scrollHeight,140)+'px'});
[].forEach.call(chips.querySelectorAll('button'),function(b){b.addEventListener('click',function(){ask(b.textContent)})});
document.getElementById('ai-new').addEventListener('click',function(e){e.preventDefault();try{sessionStorage.removeItem(K)}catch(x){}location.reload()});
})()</script>`;
    send(res, 200, adminShell('Assistant', body, s));
  }

  async function adminRoute(req, res, url, s) {
    if (url.pathname === '/admin/assistant') { staffPage(res, s); return true; }
    if (url.pathname === '/admin/assistant/ask' && req.method === 'POST') { await apiStaff(req, res, s); return true; }
    return false;
  }
  const usage = () => ({ ready: ready(), publicOn: publicOn(), helpOn: helpOn(), model: MODEL, publicToday: usedToday('public'), staffToday: usedToday('staff'), dailyMax: DAILY_MAX,
    month: db.prepare("SELECT side, COUNT(*) n, COALESCE(SUM(tokens_in),0) i, COALESCE(SUM(tokens_out),0) o FROM assist_log WHERE day>=? GROUP BY side").all(melbDay().slice(0, 8) + '01') });

  return { apiPublic, adminRoute, publicOn, helpOn, bubbleMode, ready, usage, callClaude, record, textOf };
};
