# Weis Printing back end: how it works

Plain-language guide to the staff side of weisprinting.com.au. Written 7 December 2026.

## Where it is

- Staff sign in at **weisprinting.com.au/admin** with Google. Only the addresses on the admin list get in.
- Customers never see any of this. The public site only talks to it in three places: the enquiry form, the pay page, and (when switched on) the reviews section.

## The idea

Everything hangs off one record: **the job**. A job belongs to a customer and moves through nine stages:

`enquiry → quote sent → approved → artwork → proof sent → printing → ready → collected → paid`

If the board is kept up to date, everything else (who to chase, what is owed, what to tell a caller) comes for free.

## What is built

| Page | What it does |
|---|---|
| Dashboard | Counts: new enquiries, open jobs, due this week, ready for pick-up, **printed with no invoice**, total invoiced and unpaid. |
| Enquiries | Every website enquiry. One click turns an enquiry into a job. |
| Jobs → Board | One column per stage. Overdue jobs are red. Filter by staff member, or search. |
| Jobs → Invoice not sent | Jobs that are printed (ready or collected) with no invoice number recorded. This is the list that should always be empty. |
| Jobs → Invoiced, not paid | Oldest first, with days waiting and the total owed. |
| One job | Details, who looks after it, due date, quote, invoice number and amount, notes and full history. "Repeat this job" copies it for weekly and regular orders. |
| Artwork versions (on each job) | One entry per version: what changed, a link to the email or file, an optional small picture. The latest is highlighted; one can be marked as the version the customer approved. |
| Projects | Groups several jobs for one customer under one name (everything for one simcha, for example), with totals for quoted, invoiced, paid and still owed. Give a job a project name to start one. |
| Customers | Search by name, business, email or phone. Each customer shows their jobs, what they owe, and what they have paid online. |
| Payments in | Every payment made through the website pay page. |
| Bills to pay | What the business owes suppliers: total owed, overdue, due this week. A bill can be linked to a job number so the job shows what it cost. |
| Reports | Money and job numbers for this month, last month, 90 days, this year or all time: invoiced, received, supplier bills, who owes what right now, average turnaround, a six-month chart, biggest customers, jobs per staff member, and what each costed job left over. Each figure says how it is counted. |
| Settings | Staff names, the morning summary switch, and a list of what is connected. |

## How the pieces connect

- **Website enquiry → job.** The enquiry is saved, emailed to staff, and can be turned into a job. The customer is matched by email or phone so one person does not become two records.
- **Job marked ready → customer told → paid.** When a ready job has an invoice number and amount, the job page writes the "ready to collect" email and a payment link that opens the pay page already filled in. Staff send it from their own email. A payment reminder is written the same way.
- **Customer pays online → job closes.** When Stripe confirms a payment, any job with that invoice number moves to "paid" by itself, but only if the amount covers the invoice in full. A smaller payment is written into the job's history and the job stays open.
- **Morning summary.** Optional email to staff at 7 am, Sunday to Friday: overdue, due today, printed with no invoice, ready, unpaid. Off until switched on in Settings.
- **Claude connector.** Optional. Lets a Claude account ask questions like "what is overdue?" or "what does Example School owe?". By default it can only read. With a second switch it can also add jobs, notes and artwork versions and move a job between stages; it can never email anyone or mark anything paid. It also holds the lookup the phone assistant will need: given a caller's number it returns who they are, their latest job and the likely reason for the call, and it gives the balance **only** when the number matches the customer record.

## The built-in AI assistant

One engine with two faces. Both are off until an Anthropic API key is set in Railway as `ANTHROPIC_API_KEY`.

- **Staff assistant** (Assistant in the menu). Signed-in staff ask in plain words: what needs attention today, who owes money, add a note to a job, create a job, move a job to another stage. It cannot email anyone, mark a job paid or change money.
- **Customer chat bubble** (bottom corner of the website). Has its own switch in Settings and ships off. It asks what the customer needs in a friendly way, answers from what is written on the website, never gives prices or promises dates, and then shows a small form so the customer can send the summary to Weis Printing for a quote or a call back. That arrives as a normal website enquiry marked "Assistant". It cannot see jobs, customers or invoices. Customers can attach up to five files (25 MB each) or paste a Canva, Drive or Dropbox link with a note; the files are kept on the server, only signed-in staff can open them, and they follow the enquiry into the job as artwork versions.
- Cost is limited by a daily cap on customer messages (`ASSIST_DAILY_MAX`, 400 unless changed). The model is set by `ASSIST_MODEL`. Settings shows this month's message counts.

## What never happens automatically

- No email, text or call goes to a customer without a staff member pressing send in their own email.
- No invoice is created. Invoices are still made wherever they are made today; the number and amount are typed into the job.
- No prices are calculated or shown to customers.

## Switches (Railway variables)

| Variable | Effect |
|---|---|
| `DRAFT_FEATURES=1` | Shows unfinished public pages (currently the Our Story page). Leave off until the family has read them. |
| `GOOGLE_PLACES_KEY` | Shows real Google reviews on the home page. |
| `ANTHROPIC_API_KEY` | Switches on the staff assistant, and lets the customer chat bubble be switched on in Settings. |
| `MCP_TOKEN` (24+ characters) | Switches on the Claude connector at `/mcp/<token>`. Treat the address like a password. |
| `MCP_WRITE=1` | Lets the Claude connector add jobs, notes and artwork versions and move stages. Leave off for read-only. |

## Not built yet, and what each needs

1. **Xero**: create the invoice the moment a job is marked ready; show bills owed. Needs someone with Xero access to approve the connection, and confirmation that the business does use Xero.
2. **Email intake**: turn incoming customer emails into jobs and file artwork versions automatically. Needs agreed access to the mailbox, and a decision on which mailbox.
3. **Phone assistant**: the lookup is ready; the phone side is separate.
4. **Writing in Berri's or Devorah's voice**: needs samples of each person's sent emails.
5. **Pricing**: needs the real price list, past invoices and supplier costs.
6. **Pick-up texts or WhatsApp**: needs a decision on the sending number.

## Files

- `server.js`: the site server, enquiries, payments, sign-in.
- `admin-jobs.js`: jobs, projects, customers, artwork, settings, the morning summary and the Claude connector.
- `admin-money.js`: bills to pay and reports.
- `assistant.js`: the staff assistant and the customer chat bubble.
- `index.html`, `pages.js`: the public site.
- The database is one file on the server's storage volume (`/data/weis.db`).

## The "Need a hand?" help box (no AI)

Settings has a switch "Show the Need a hand? help box". It needs no key. Customers get fixed answers (hours and address, sending artwork, paying an invoice, kesubos) and a short set of questions that ends in a quote or call-back request, sent to you as an enquiry with any files they attach. If the AI chat switch is also on (and the key is set), customers get the AI chat instead. The fixed answers live in `index.html` (search for `var QA=`).

## Check artwork (AI first pass)

"Check artwork" in the menu: drop a PDF, JPG or PNG and the checker lists spelling mistakes, dates and names that do not agree, things that look missing and printing problems, plus questions to ask the customer. The same "Check for mistakes" button sits beside files a customer sent with an enquiry and beside artwork versions on a job (where the job details are compared too). It only makes a list; it never changes a file, emails anyone or approves anything. Needs `ANTHROPIC_API_KEY`. Code: `artcheck.js`.

### Checking attachments straight from Gmail

On the Check artwork page, "Connect Gmail" links one inbox, read-only (the only permission asked for is `gmail.readonly`; the dashboard cannot send, delete or change email). Recent emails with attachments are then listed with a Check button beside each PDF or picture. The approval is stored encrypted in the database and can be removed with "Disconnect Gmail". Before it works on the live site, in the Google Cloud project `weis-printing`: switch on the Gmail API, add `https://weisprinting.com.au/admin/gmail/callback` as an authorised redirect address on the web client, and add the Gmail read-only scope to the consent screen. While the Google app is in testing mode the approval lapses every 7 days. Code: `gmail.js`.

## Customer order page (private link per job)

File: `orderlink.js`. On a job page, the "Customer page" card creates a private link (`/order/<32 random characters>`). Nothing is sent to the customer; staff copy the link or open a ready-to-send email draft and send it themselves.

The customer sees: where the order is up to (Request received, Artwork and proof, Printing, Ready, Collected), the latest proof, an approve form (tick box plus typed name) and a box to ask for changes. When the job is invoiced and ready, a link to pay.

Their answer goes into the job's history and is emailed to staff. Approving an older version, or approving twice, is refused. "Switch the link off" on the job page closes the page at once. The page is marked noindex and wrong links are rate limited.

Staff upload a proof (PDF, JPG or PNG) from the same card; it becomes the next artwork version.

## Customer artwork check (File Prep page)

In `artcheck.js` (`POST /api/artcheck`) and the "Have your file looked over" box on the File Prep page. Off until "Let customers have their artwork looked over by AI" is ticked in Settings, and it needs `ANTHROPIC_API_KEY`.

The customer uploads a PDF, JPG or PNG (up to 20 MB) and gets a short list of things worth a second look, plus up to three questions with buttons (for example borderless or white border). They can then send the file and their answers to Weis Printing as an enquiry. Staff see the file on the enquiry with the check result beside it.

It never says a file is approved, never gives a price and never changes the file. Limits: 4 checks an hour per visitor, 40 a day in total (`CHECK_DAILY_MAX`). A file that is not sent on is removed after a day.

## Four ways in (home page, preview only)

A "Where would you like to start?" section with four cards: I know what I need, I have an occasion, I have a file ready, I need a hand. It sits between `<!--DRAFT:start4-->` markers in `index.html`, so it shows on the test copy only. To publish it, remove the two marker lines.

## Phone receptionist

File: `phone.js`. Staff page: `/admin/phone`.

An AI that answers the phone: quick facts (hours, address, what is printed, how to send artwork), a message (name, number, what it is about) saved as an enquiry and emailed to staff, and a put-through to a person during opening hours. It never gives a price, never promises a date and never takes a payment. A caller whose number matches a customer record can be told which stage their job is at; amounts owed only if that is ticked in the phone settings.

How a call works: the phone company (Twilio) answers, turns the caller's speech into text and posts it to `/phone/turn`; the reply text is read out by Twilio's voice. No audio is kept here, only the written call, which is listed on the Phone page.

The "Try it" box on the Phone page is a practice call in text. It works as soon as `ANTHROPIC_API_KEY` is set and needs no phone number.

To answer real calls it also needs:
1. A Twilio account and an Australian number (or the existing number forwarded to it).
2. Twilio's Auth Token in Railway as `TWILIO_AUTH_TOKEN`. Every request is checked against it, so nobody else can post fake calls.
3. On the Twilio number: "A call comes in" set to Webhook, POST, `https://weisprinting.com.au/phone/voice`, and "Call status changes" to `https://weisprinting.com.au/phone/status`.
4. "Answer calls" ticked on the Phone page.

Optional variables: `PHONE_MODEL` (default `claude-haiku-5-5`, chosen for speed), `PHONE_VOICE` (default `Polly.Olivia-Neural`), `PHONE_DAILY_MAX` (default 400 caller turns a day).

Not built yet: a text message to staff when a call comes in, and following up missed calls.

## Website stats

File: `analytics.js`. Staff page: `/admin/analytics` ("Website stats" in the menu).

Counts page views and a few actions on this server. No cookies and no outside service. An IP address is never stored: to count one person once a day it keeps a short code made from the address, the browser and a secret that is replaced every day. Signed-in staff and known robots are not counted. Rows older than 400 days are deleted.

The page shows visits per day, which pages are opened and for roughly how long, where visitors came from, phone or computer, the help box step by step (where people give up), which buttons they tapped in the help box, and other actions (phone number tapped, contact form sent, card payment started, artwork checked). "Requests received" comes from the real enquiries, not from the counting.

Typed answers are never kept in the stats, only button choices. Counting starts the day this goes live; there is no history before that.

## One sign-in, and the customer's "My orders" (account.js)

- `/signin` is the single sign-in page. Staff press "Continue with Google" and land on the dashboard, as before. A customer types their email and is sent a sign-in link (no password). The link opens a page with one button; pressing it signs them in for 30 days. Links work once, for 30 minutes.
- `/account` lists the customer's own jobs (any job whose customer record has that email address). `/account/order/<id>` is the same page as the private order link: progress, proof to approve or change, invoice to pay.
- A customer who chooses Google and is not on the staff list is signed in as a customer with that Google email.
- Off until "Let customers sign in on the website" is ticked in Settings. While off there is no "Sign in" link on the site, no sign-in emails are sent, and `/signin` shows only the staff button.
- The sign-in link is the only email sent to a customer, only when they ask, and only to an address already on a customer record. The page gives the same answer whether or not the address is known. Limits: 3 links per address per hour, 6 requests per visitor per 10 minutes.
- Private order links (`/order/<token>`) keep working with no sign-in.

## Open items: what a job is waiting on, and whose turn it is (items.js)

- An item is one specific thing inside a job: a question, a missing detail, a change request, a proof to approve. It is always either "waiting on customer" or "needs our reply" until it is closed.
- Staff add and answer items on the job page ("Open items" card) and straight from the dashboard. Three kinds when adding: ask the customer (they see it), something we need to do, staff-only note.
- The customer sees their items on the order page ("Questions and messages"), answers there, and can ask something new. Their answer passes the item back to us, is written to the job history and emailed to staff.
- Proofs drive items automatically: a new proof opens "Proof version N to approve" (waiting on customer); asking for changes opens "Changes to proof version N" (with us); approving closes them.
- The jobs board shows a badge on each job card. The dashboard (`/admin`) is built around this: tiles, "Needs our reply", "Waiting on customers" (red at three days), new enquiries, due soon, ready to collect, and a count per stage. Filter buttons show one staff member's jobs.
- "Email this to the customer" on an item, and "Email the customer now: it is ready" on a ready job, each send one email when a staff member presses the button. Replies go to the shop inbox. Nothing is sent without that press.
- The sign-in email also carries a 6-digit code that can be typed on the sign-in page (5 tries, 30 minutes, newest code only).

### Emails: several inboxes in one place

`/admin/inbox` (menu: Emails, shown once an inbox is connected). Any number of Gmail inboxes can be connected, each read-only (`gmail.readonly`). Each is connected as either "everything" (a shop inbox) or "customers only" (an inbox with personal mail too: emails from anyone who is not a customer in the dashboard are not kept at all). The dashboard keeps the sender, subject, first line and attachment count of the last 21 days; the whole text is fetched from Gmail only when someone presses "Show the whole email". Conversations are matched to a customer by email address, and to a job when that customer has exactly one open job or the subject quotes "job #N"; otherwise staff attach them, or start a new job from the email. Each conversation is "Needs our reply" (last word theirs) or "Waiting on them" (last word ours); "No reply needed" clears it until they write again. Replies are written in Gmail ("Reply in Gmail"); nothing is sent from the dashboard. The job page has an Emails card and the dashboard has an "emails to answer" tile. Checked every 5 minutes. Before it works on the live site the same Google Cloud steps as for the artwork inbox are needed (Gmail API on, redirect address, read-only scope, and each inbox added as a test user while the Google app is in testing mode, where the approval lapses every 7 days). Code: `gmail.js` (the connections, table `mailboxes`), `inbox.js` (tables `mails`, `mail_threads`).

### The look of the staff side

`shell.js` holds the page frame: the grouped menu with icons and counts, the search box on every page (`/admin/find` searches jobs, customers, enquiries and email conversations; press `/` to jump to it), the New job button, and the shared styles. Colour carries meaning: amber is waiting on us, blue is waiting on the customer, red is late, green is ready. Each job stage has its own colour (`st-*` classes) used on the board, the dashboard and in search results. Menu entries for things that are not connected stay hidden on the live site: Check artwork and Phone until `ANTHROPIC_API_KEY` is set, Emails until an inbox is connected.

### Who can sign in, and what they see

One sign-in page (`/signin`, linked at the bottom of every page of the website) for everybody. Whoever signs in is sent to the right place: staff to the dashboard, everyone else to their own orders.

Staff are the owners (the addresses in `ADMIN_EMAILS`, always full access) plus the people added at `/admin/users` (menu: People), each with a level: Admin (everything, including People and Settings), Manager (all jobs plus the money pages; not People or Settings), Staff, all jobs (every job, customer, enquiry and email; no payments, bills, reports, website stats, assistant or totals, though a single job still shows its quote and invoice), and Staff, own jobs only (just the jobs "Looked after by" their name, including ones they create). Staff sign in with Google or an emailed sign-in link (staff get the link only, never the 6-digit code). Changing a level, switching someone off or removing them applies from their next click. Code: `users.js`; the rules are in `blocked()`.

Customers sign in with an emailed link or code, or Google. They see their current and past orders, the artwork held for each, and can press "Order this again" on a finished order, which makes a new job at the enquiry stage and emails staff; nothing is priced or printed automatically. The customer side is on unless "Let customers sign in" is unticked in Settings.

A browser that has ever signed in as staff carries a marker (`wp_ns`) and is left out of the website stats from then on, signed in or not.
