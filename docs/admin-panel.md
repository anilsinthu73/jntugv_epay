# Admin panel

`https://pay.jntugv.edu.in/admin`: payment status, reports, API traffic, partner connections, maintenance
mode, scheduled maintenance with mails and a live notice on the portal.

## 1. Accounts and sign-in

There is no sign-up page. Accounts are made on the server by the Software Development Cell:

```bash
cd backend
node scripts/admin-users.js create registrar --role admin --name "Registrar Office" --email registrar@jntugv.edu.in --send
node scripts/admin-users.js create accounts1 --role viewer --name "Accounts Section"
node scripts/admin-users.js create epay@jntugv.edu.in --role admin --send     # email as username
node scripts/admin-users.js list
```

`create` makes a **one-time password** (temporary password), valid for 72 hours, for the first set-up only.
With `--send` it is mailed from the support mailbox (support.epay@jntugv.edu.in) to the account's University
email and not printed. The mail is addressed to the admin by name (`--name`) and contains the account details
(name, username, role, "requested by" from `--by`, sign-in page, validity), the temporary password, and the
step-by-step first sign-in procedure including the authenticator (OTP) set-up. The authenticator key is never
mailed; it is shown only on screen at the first sign-in. Without
`--send`, or when mail is not set up, it is printed once; give it to the person in person or by phone.

First sign-in, at `/admin`:
1. Username and the one-time password; leave the code empty.
2. The panel shows a **QR code**. Scan it with Google Authenticator or Microsoft Authenticator (or type the
   key shown under "Can't scan?").
3. Choose a new password (at least 12 characters), enter it twice, and enter the 6-digit code from the app.

After that, every sign-in is username + password + the 6-digit code. Until setup is finished the account can
open only the setup screen; the setup screen expires after 15 minutes. When setup is done the account's email
gets a notice from the support mailbox. Anyone who reads the one-time password first can set up the account,
so mail it only to the person's own University mailbox.

Forgot the password or lost the phone: `node scripts/admin-users.js reset <username> --send`. The old password
and authenticator stop working at once, all sessions end, and the person goes through the first sign-in again.

| Role | Can |
|---|---|
| `admin` | Everything: maintenance on/off, schedule and cancel maintenance, contacts, test mail, re-check a payment with SBI, CSV export, audit log, full email/mobile on a payment's page |
| `viewer` | Look only: overview, payments (masked email/mobile), reports, API traffic, partners, maintenance status |
| team account (`viewer` with `--scope`) | Look only, and only its own category's payments: the Payments page (list, search, one payment, CSV of completed or listed payments) with a guide to what each status means. Every other page and every change answers `403 ADMIN_SCOPE` |

Team accounts let a section check its own students' payments, for example the Special Supplementary team:

```bash
node scripts/admin-users.js create splsupple.team@jntugv.edu.in --scope SPECIAL_SUPPLEMENTARY --name "Special Supplementary Team" --send --by "Examinations Head"
```

For them `SUCCESS` means paid (confirmed by SBI) and `PENDING` means SBI has not given a final result yet (the
portal keeps re-checking). SBI's clearance stage is shown under each paid payment, on its page (with SBI's status and when it was last
checked), in the CSV ("SBI stage"), and can be filtered ("Clearance": paid not settled yet, or one stage). Admins
also see "Paid, not settled yet" on the Overview, a warning for payments on hold, and "Paid, by clearance" in
Reports. Paid orders are re-checked with SBI once a day until settled. SBI confirmed that
these stages all have status SUCCESS and are successful payments: Payment In Clearing, Transaction Hold (high-risk
hold), Payment Sighted (reconciliation file received the next day), Transaction Settled, Transaction Paid Out. Scopes: `SPECIAL_SUPPLEMENTARY`,
`CERTIFICATE`, `PROGRAMME`, `ADMISSION`, `PHD_FEE`, `PGCP_COURSE`, `HOSTEL_FEE`, `AFFILIATION`, `OTHER_FEE`.

Other commands: `reset` (also `reset-password`, `reset-2fa`), `disable`, `enable`, `unlock`, `sign-out`
(ends all of a user's sessions). Disable accounts of staff who leave on the day they leave.

Security:
- Password (scrypt) + authenticator code (TOTP, each code usable once). Authenticator keys are stored
  encrypted (AES-256-GCM, key `ADMIN_SECRET_KEY`, or derived from `RECEIPT_SIGNING_KEY`).
- 5 wrong attempts lock the account for 15 minutes; at most 10 sign-in attempts per 15 minutes per address.
- Session cookie: httpOnly, Secure, SameSite=Strict, only sent to `/api/admin`; ends after 30 minutes idle,
  8 hours at most, or on sign-out. Only a hash of the session token is stored.
- Every sign-in (and failed one), maintenance change, mail, export, payment view and re-check is in the
  audit log (Audit log page; table `admin_audit`).
- Optional extra layer: allow `/admin` and `/api/admin` only from the University network in nginx.

## 2. Pages

The side menu is grouped: **Payments** (Overview, Payments, Reports), **Monitoring** (API traffic, Partners,
System log, Audit log) and **Portal** (Maintenance & notices, Contacts & mail). Team accounts see only Payments.

| Page | Shows | Who |
|---|---|---|
| Overview | Paid today / 7 / 30 days, open payments, paid but not settled, API hits and misses (24 h), pending older than 7 days, latest payments, portal state; partner test payments on a line of their own | Admins, viewers |
| Payments | Filters (below), totals for the filter, the list with copy buttons for order no. and ATRN, and CSV of exactly what is filtered. A payment's page: order, settlement with SBI's stage, SBI charges and total paid, SBI's verification, admin activity on it (admins), "Re-check with SBI" (admins) | Admins, viewers, team accounts (own category) |
| Reports | Collected per day, by fee category, by source, by pay mode, by status, by clearance; partner test payments per partner, apart; CSV for Finance | Admins, viewers (CSV: admins) |
| API traffic | Requests per hour/day, hits and misses per endpoint, misses by reason code, response times | Admins, viewers |
| Partners | Each partner portal's keys, return address, allowed servers (network allowlist, logging or enforced) and the addresses its calls came from since the last restart, requests and failures in 7 days, orders; this portal's own keys | Admins, viewers |
| System log | Recent warnings and errors from the payment server (section 6) | Admins |
| Audit log | Every admin action, with filters, paging and CSV | Admins |
| Maintenance & notices | Pause now, schedule a window, portal announcement, upcoming and past windows with their mails (section 3) | Admins change; viewers see |
| Contacts & mail | Who gets maintenance mails, SMTP status, test mail, mail log with filters | Admins change; viewers see |

**Payment filters.** Date presets (today, 7, 30, 90 days, this month, last month) or any range up to 400 days;
status; SBI clearance stage (or "paid, not settled yet"); fee category; source (this portal or a partner); pay
mode; amount from / up to; search by order no., ATRN, roll or application no., partner reference or name; sort
(newest, oldest, highest or lowest amount); 25, 50 or 100 per page. Active filters show as chips that remove
themselves when clicked; the filters are in the address, so a filtered list can be bookmarked or shared with
another admin. The totals strip (all, paid, open, not completed, refunded) counts everything the filter matches,
not just the page, and filters by status when clicked. The CSV has the same rows, plus the SBI charge, GST, who
paid it, total paid and whether SBI has settled it; it never has email or mobile numbers.

**Live and test payments.** A partner's Rs 1-10 test payment (see partner-integration.md, "Test payments") is a
real SBI payment, so it is kept in the `payments` table, marked `is_test = 1`. The panel keeps it apart:

- Payments starts on **Live payments**; the switch above the filters shows **Test payments** only or **All**. In
  the live view a note says how many test payments the filter hides. Test rows carry a red **TEST** badge.
- Overview tiles, "paid, not settled yet", Reports totals and the partners' paid amounts count live payments
  only; test payments are shown on their own line (Overview), in their own table (Reports) and per partner.
- A test payment's page has a banner and shows the real fee it stood in for.
- The CSV has a "Test payment" Yes/No column and follows the switch: live only by default (file name
  `...-with-tests-...` or `...-test-...` otherwise). Finance matches the test rows to SBI's settlement report.
- The student's receipt page (and its printed PDF) reads **"TEST PAYMENT – not a fee receipt"**.

## 3. Maintenance

See also [payment-lifecycle-policy.md](payment-lifecycle-policy.md).

While maintenance is on (switched on, or a scheduled window is running):

- **Closed:** starting new payments (public forms and partner portals) and opening the payment page.
  Students see the message; partner portals get `503` with `{"code": "MAINTENANCE", "until": …}`.
- **Open:** SBI returns and callbacks, receipts, status checks, cancel, public keys. A payment already at the
  bank always completes and is recorded.
- **Portal notice:** a banner on every page while it is on, and from 7 days before a scheduled window
  (`GET /api/system/maintenance`).

Scheduled windows (at most 3 days each, no overlaps):

| Notice | When | To |
|---|---|---|
| Announcement | As soon as it is scheduled | Chosen audiences |
| Reminders | Chosen: 1 week / 1 day / 3 hours / 1 hour / 15 minutes before | Same |
| Started | At the start (payments pause automatically) | Same |
| Completed | At the end (payments reopen automatically) | Same |
| Update | When an admin changes the window and ticks "Mail an update" | Everyone already told |
| Cancelled | If an announced window is cancelled | Everyone already told |

**Changing a window.** Before it starts, everything can be changed; a new start time works the reminders out again.
While it runs, the title, message and end can be changed (not the start); "End now" stops it. Tick "Mail an update"
to send an *Update* notice to everyone already told. Changes are in the audit log.

**Changing the message while maintenance is on.** Edit the message and press "Update message": the portal and
partner replies show the new text at once; when and by whom it was switched on stay the same.

**Templates and preview.** Ready-made messages (server upgrade, SBI downtime, urgent fix, fee deadline) fill the
message, which can then be changed. A preview shows the banner as students will see it.

**Portal announcement.** A banner on the public portal that does **not** pause payments, for news such as a fee
deadline or a bank delay. Optional heading, information (blue) or important (amber) style, and optional start and
end times. It is not mailed. `GET /api/system/maintenance` returns it as `announcement`.

Audiences: **partner portal teams** and **University staff** (Contacts & mail page) and **students with open
payments** (payment pending, or started in the last 6 hours; at most 500 per notice). Each person gets each
notice once; every mail is in the mail log.

## 4. Email setup (Google Workspace)

All portal mail (admin sign-in codes and notices, maintenance notices, test mails) is sent **from the support
mailbox `support.epay@jntugv.edu.in`** with the sender name JntugvEpay, and replies go back to it. Every mail
ends with "Support: support.epay@jntugv.edu.in". `epay@jntugv.edu.in` is the portal's own account and is not
used for sending.

1. Sign in to `support.epay@jntugv.edu.in` and turn on 2-step verification.
2. Create an **app password** for it (Google Account > Security > App passwords).
3. Add to `backend/.env` and restart the backend (`pm2 restart jntugv-epay-backend`):

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=support.epay@jntugv.edu.in
SMTP_PASS=<16-character app password>
MAIL_FROM="JntugvEpay <support.epay@jntugv.edu.in>"
```

4. Contacts & mail > "Send a test mail".

Without these settings everything works except sending: mails are recorded as `SKIPPED`. Google allows about
2,000 mails a day per account; the portal sends at most 2 a second.

## 5. Data kept

| Table | What | Kept |
|---|---|---|
| `api_metrics` | Request counts per hour, route, partner ID, status, error code (no addresses or personal data) | 400 days (`API_METRICS_RETENTION_DAYS`) |
| `admin_audit` | Admin actions with username and address | Permanently (security record) |
| `admin_sessions` | Active sessions (token hash) | Until expiry |
| `mail_log` | Each maintenance mail: recipient, notice, result | Permanently; student addresses are masked in the panel |
| `maintenance_windows`, `notification_contacts`, `portal_settings` | Panel settings | Until changed |

## 6. System log

Admins see the newest application events (warnings and errors by default; "Everything" adds information events),
with the most frequent warnings and errors of the last 24 hours, filters by level, event name and text, and
details per event. It refreshes every 30 seconds.

- Kept in the backend's memory only: the newest 2,000 events (`LOG_BUFFER_SIZE`, 100 to 10,000). The list
  starts empty after a restart; the full log stays in PM2's log files on the server.
- Fields that could hold personal data or secrets (names, email, mobile, roll numbers, addresses, keys, tokens,
  passwords, payloads) are shown as `[hidden]`; long values are cut.
- Common events carry a one-line explanation for whoever is on duty (for example, an SBI status word the portal
  does not know).
