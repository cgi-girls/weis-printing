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
