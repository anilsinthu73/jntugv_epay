# Changelog

All notable changes to the JNTU-GV e-Payment Portal. Dates are in IST. The production branch is `main`; test production is `dev_v2`.

## Unreleased

### Audit fixes: SBI polling, partner keys, health check (2 Jan 2027)
- Partner status calls ask SBI about an open or unsettled order at most once per order every 30 seconds
  (`PARTNER_STATUS_BANK_CHECK_SECONDS`). Calls at the same moment share one check; calls in between are answered from
  the database. Before, every poll went to SBI, so a partner polling often sent SBI as many status queries.
- Partner and portal keys are kept in memory instead of being read and parsed from disk on every partner request.
  Each key file is looked at again every 5 seconds (`PARTNER_KEY_RECHECK_MS`), so installing or rotating a key
  still needs no restart. In a load test this was the main cost per partner call.
- `GET /api/system/health-full` (opens a database connection) is limited to 30 calls a minute per address.
  `/api/system/health` is unchanged.

### Payout status: paid out, settled awaiting payout, in process (2 Jan 2027)
- Paid orders are followed with SBI until "Transaction Paid Out". They used to stop at "Transaction Settled", so
  21 orders SBI had already paid out (Rs 35,150) still showed as settled.
- The admin panel shows paid payments in three categories: paid out to the University account, settled and
  awaiting payout, and in process. Overview (last 30 days), Payments (for the filters) and Reports; the payment
  page names the category. New clearance filter "Paid, not paid out yet". The CSV gains a "Payout" column.
- "Ask SBI for payout status" (admins, Payments page): re-checks up to 40 paid orders of the last 30 days that
  are not paid out yet, and says how many are now paid out. One run at a time, at most every 2 minutes; logged.
- Partner `settlement` gains `paid_out` and `category` (additive); status calls re-ask SBI until paid out.

### Admin panel and CSV: no expired orders; reference numbers as text (2 Jan 2027)
- EXPIRED orders (the student never reached or submitted SBI's page, so no transaction took place) are left out
  of the payments list and its totals, the CSV, the Overview and the Reports. Status=EXPIRED is refused as a
  filter. The order's own page still opens from its link. Nothing is deleted.
- CSV: the ATRN, and any other cell of only digits that is 11 or more long or starts with 0 (roll or
  application numbers, partner references), is written as text (`="..."`), so Excel shows every digit
  instead of 1.78748E+12 and keeps leading zeros. Amounts stay numbers.

### Clearance stage kept current; re-check and deploy fixes (2 Jan 2027)
- Paid orders that SBI has not settled are re-checked every 2 hours (was 24), so the admin panel, the reports
  and the CSV show SBI's real stage (In Clearing, Sighted, Settled, Paid Out) within hours. Set with
  `PAYMENT_CLEARANCE_RECHECK_HOURS`; the payment page says the interval in force.
- A dropped connection to SBI's status service is tried once more after 1.5 s; if SBI still cannot be reached,
  the admin re-check says so ("did not answer (network)") instead of "SBI could not confirm the order".
- Deploy workflow: a push of a commit that is already live (released by hand) does nothing, and packages are
  reinstalled only when a lockfile changed, into a side folder swapped in afterwards. `npm ci` in place had
  removed the running backend's packages for a few seconds, failing one partner checkout (MODULE_NOT_FOUND).

### Admin payments: search by roll number or name, filter by certificate type
- A "Search by" choice beside the search box: Anything (as before: order no., ATRN, roll / application no.,
  partner reference, name), Roll / application no. only, or Student name only. Both match part of the text.
- A "Certificate type" filter listing the 23 types by name; choosing one shows only certificate orders of that
  type (from `certificate_fee_details`). The CSV download takes the same filters. An unknown type, or a type
  with another category, is refused with 400.

### Certificate type in the admin panel
- The payments list, the payment page and the payments CSV show each certificate order's type (for example
  "Provisional Certificate (PC)") instead of "Certificate". Partners send `payment_type` as `CERTIFICATE`; the
  type they send in `payment_subtype` was always stored (in `certificate_fee_details`) and printed on the receipt,
  but the panel did not read it. In the CSV it fills the "Type" column; the columns are unchanged.

### All Examination portal certificate services
- Partner EXAMS may send 23 certificate types (`payment_subtype`), up from 6: added `MOI`, `INTL_VERIFICATION`,
  `WES_POSTAL`, `PC_CORRECTION`, `CMM_CORRECTION`, `MIGRATION_CORRECTION`, `OD_CORRECTION`, `DUPLICATE_PC`,
  `SECOND_DUPLICATE_PC`, `DUPLICATE_CMM`, `SECOND_DUPLICATE_CMM`, `DUPLICATE_OD`, `DUPLICATE_MIGRATION`,
  `CERT_VERIFICATION`, `CGPA_PERCENTAGE`, `MARKS_MEMO_CORRECTION`, `DUPLICATE_MARKS_MEMO` (names in
  `backend/src/config/programmes.json`, shown on the payment page and receipt). Each is for every course.
- Amounts stay the partner's: fixed or worked out (delayed years, copies, memos), accepted as signed.
- This portal's own forms still offer only the original six, at their fee-table amounts (new types are `partnerOnly`).
- Courses unchanged: BBA and BCA are not accepted.

### Admin charts and the API traffic audit
- Bar charts (API traffic, amount collected) fit their width (readable on phones), show every hour or day of the
  period (empty ones as 0, so gaps are visible), and have a tooltip with the total. Bars can be selected by click
  or by Tab + Enter; the table view gets a Details link per row.
- Click a traffic bar: that hour or day opens below the chart with requests, hits, misses and server errors, the
  main reason in one line, then every miss grouped by reason (status, plain-language explanation, error code) with
  the addresses asked for and their counts, then what was answered (endpoint, count, average and maximum time).
- Misses by reason on the traffic page now explain each code in plain words.
- Click a day on the amount-collected chart to open that day's paid payments.
- New table `api_misses` (created at startup): per hour, the method and address of each refused or failed API
  request with its status and code. A known route is stored by its pattern, an unknown one by its path without the
  query string; never the client's IP address or a request body. Kept 90 days (`API_MISSES_RETENTION_DAYS`).
- New admin endpoint `GET /api/admin/metrics/bucket?span=hour|day&at=...` (admin and viewer accounts; team
  accounts refused).

### Link previews
- `index.html` has Open Graph and Twitter card tags ("JNTU-GV | Centralized e-Payment Portal"), so a shared link
  to the portal shows a title, description and image on WhatsApp, Facebook, LinkedIn and X.
- New image `public/social/epay-og.jpg` (1200x630), made from the University logo and the campus photo already on
  the site.

### Contributors page: nine build phases
- The timeline now lists 6–15 Dec (live with SBI), 16–17 Dec (settlement tracking, production database),
  22–23 Dec (Special Supplementary payments live, notification of 22 Dec 2026) and 23–24 Dec (examination
  certificate services); "all six phases" now reads "all nine phases".

### Payment confirmation mail to the payer
- New: every order that reaches `SUCCESS` (by SBI's callback, the student's return, the sweep or an admin re-check)
  gets one mail to the email address on the order, sent from support.epay@jntugv.edu.in; replies go to that
  mailbox. It lists the amount (with transaction charges when the student paid them), what it was for, roll number,
  order and SBI references, payment mode, SBI's payment time in IST and, for partner orders, the partner portal
  and application reference, then the three escalation levels. It contains no link that opens anything.
- Partner test payments are mailed too, marked `[TEST]`.
- Failed sends are retried after 5, 30 and 120 minutes; an address the mail server refuses fails at once. Orders
  without a valid email are skipped. Logs carry the order reference only, never the address.
- New table `payer_mails` (created at startup), one row per paid order.
- Off until `PAYER_MAIL_SINCE` is set; only orders created from that time are mailed.
- Partners: send the student's `email` in the payment request to have the mail sent.

### Dependency security updates (npm audit: no critical or high findings left)
- Backend: `nodemailer` 6 -> 11 (mail sending checked against the live SMTP settings), `nodemon` 3.1.14 (dev),
  plus `npm audit fix` updates in the lockfile.
- Frontend: `vite` 5 -> 7, `react-router-dom` 6 -> 7 (the v7 behaviour was already switched on, so the flags are
  removed from `main.jsx`), `@vitejs/plugin-basic-ssl` 2 (dev), plus `npm audit fix` updates.
- Root: `npm audit fix` updates in the lockfile.
- Still open, moderate only: `sequelize`/`uuid` in the backend, and jest's dev-only tooling.
- Release needs `npm ci` in `backend/` and `frontend/` before the rebuild and restart.

### Server-to-server payment notification to partners, with retries
- New: each partner order that reaches `SUCCESS`, `FAILED` or `EXPIRED` is also POSTed to the partner's server
  (`PARTNER_<ID>_NOTIFY_URL`, HTTPS only) as the same signed, encrypted result (`purpose: "notification"`), so a
  result is not lost when the partner is down or the student closes the tab. 2xx confirms it; otherwise it is retried
  after 1, 5, 15, 30 minutes and 1, 2, 4, 8, 12 hours, then given up and logged (`partner.notify.gave_up`).
- New table `partner_notifications` (created at startup), one row per order and final status.
- Off for a partner until its notify URL is set; nothing changes for partners that do not use it.

### Test payments limited to pilot roll numbers
- `PARTNER_<ID>_TEST_ROLLS` (optional) limits a partner's Rs.1-10 test payments to the roll numbers listed; a test
  payment for any other roll number is refused with `403 PARTNER_TEST_ROLL`. Real payments are not affected, and a
  partner without the setting may test with any roll number, as before.

### Escalation levels on Contact Us and FAQ
- Contact Us: a "Where to raise an issue" section with the three levels (partner portal or section, E-Pay Support,
  Registrar); the enquiry form is labelled as E-Pay Support (Level 2); portal icons replace emoji in the contact card.
- FAQ: refund, receipt and technical answers follow the levels, and a new question shows them as cards.
- One source for the levels: `frontend/src/config/escalation.js` and `components/EscalationLevels.jsx`.

### Refund policy: escalation levels
- Refund & Cancellation Policy sections 11 and 12: the E-Pay Portal confirms payment status but does not decide on
  applications, refunds or disputes. Issues go to Level 1, the partner portal or University section the payer applied
  through; Level 2, E-Pay Support (support.epay@jntugv.edu.in); Level 3, the Registrar. The plain-language summary says the same.
- Policy pages: a web address in brackets no longer takes the closing bracket into its link.

### Payment policy pages redesigned
- Privacy Policy, Terms & Conditions and Refund & Cancellation Policy now share one layout in the portal's design:
  navy heading with the effective date, a switcher between the three policies, a contents list that follows the
  section being read (a sticky drop-down on phones), plain-language summary, readable line length, a link to the
  other policies and a back-to-top button.
- Terms & Conditions moved into `frontend/src/policies/terms.md` with its wording unchanged.
- Policies can now be printed or saved as PDF (the receipt print rules used to print them blank).
- Policy pages use the normal page layout again, so the maintenance banner also shows on them.

### About Us and Contributors redesign
- About Us and Contributors rebuilt in the portal's own design: campus picture and the DMC logo from
  jntugv.edu.in, the Lead Developer's photo from anilsinthu.vercel.app (all served from this site, resized to WebP),
  feature cards, role cards and a build timeline; both pages work on phones.
- Header: menu items no longer wrap onto several lines on laptop screens.

### Credits and Contributors page
- Footer: "Designed and developed by Anil Sinthu" (linked to https://anilsinthu.vercel.app) and "Maintained by
  the Digital Monitoring Cell (DMC), JNTU-GV", with a link to the new Contributors page.
- About Us: new Credits section. New `/contributors` page: design and development, maintaining authority,
  guidance and approval, and the six build phases. Credit names live in `frontend/src/config/site.js`.

### Partners own their fee amounts
- Partner portals (EXAMS, SPLSUPPLE, CPDFCI) work out and validate their own fees. The payment portal takes the
  signed `amount` as sent (any positive INR amount, at most 2 decimals), freezes it on the order and sends
  exactly that to SBI ePay. Every other field rule still applies. The portal's own forms keep the fee tables.
- Frozen fields: an order's amount, currency, order number, category, partner, `partner_ref` and test flag can
  never be changed after creation (refused with `PAYMENT_FROZEN`).
- Test payments keep their window and the Rs 1-10 rule; the reply no longer carries `fee`. Without
  `test_payment`, a small amount is a real payment of that amount.
- Special Supplementary remarks now read "3 subjects; R19" (no per-subject fee).

### Partner network allowlist
- `PARTNER_<ID>_ALLOWED_IPS` lists the server addresses (IPv4/IPv6, CIDR) that may call the partner API for a
  partner; `PARTNER_IP_ALLOWLIST_MODE` is `log` (default: accepted, logged as `partner.source_ip.not_allowed`)
  or `enforce` (refused with 403 `PARTNER_SOURCE_IP` before any key work). Unset = not restricted.
- Admin panel, Partners: allowed servers, the mode, and the addresses calls came from since the last restart.

### SBI statuses
- `INPROGRESS` (payment still being processed at SBI) is recognised as pending, without a warning.

### Test payments kept apart
- New `payments.is_test` column (migration `backend/migrations/2026-12-23-payments-is-test.sql`, run before the
  restart), set for partner Rs 1-10 test payments; older test orders are marked from their "[TEST ...]" remarks.
- Admin panel: Live / Test / All switch on Payments (live by default), red TEST badge, a note of hidden test
  payments; Overview, Reports and Partners count live payments only and show test payments apart; CSV has a
  "Test payment" column and is live-only by default.
- Receipt page and its PDF: "TEST PAYMENT – not a fee receipt" banner and mark, with the real fee.
- Partners: unchanged (`"test": true` in replies, results and status checks); the column now decides it.

### Admin panel
- Side menu grouped into Payments, Monitoring and Portal.
- Payments: date presets, pay mode, amount range, category list from the data, sort, page size, removable filter
  chips, totals for the whole filter, copy buttons for order no. and ATRN, and CSV of exactly what is filtered
  (now with SBI charge, GST, total paid and settled).
- Payment page: settlement and SBI stage, SBI charges and total paid, admin activity on the payment.
- Maintenance & notices: change a scheduled or running window (with an optional update mail), change the
  message while maintenance is on, message templates, a preview of the student banner.
- Portal announcement: a banner on the public portal that does not pause payments.
- Audit log: filters by person, action, dates and text, paging, CSV.
- Mail log: filters by result, audience, notice, window, dates and address, paging.
- System log (admins): recent warnings and errors with personal fields hidden.

### Payments
- SBI's NEFT/RTGS status `BOOKED` ("Transaction Booked") is recognised as pending, without a warning.
- Payment forms and checkout list the enabled payment methods in order: UPI, RuPay debit cards, all credit cards,
  then net banking and NEFT/RTGS, with SBI's charges; home page, footer and FAQ match.

### Partners
- `settlement` in the status check and the signed result: whether SBI has settled a paid order; unsettled orders
  are re-checked with SBI at most once an hour per order on a status call.
- SBI transaction charge, GST, who paid it, total paid, pay mode and payment time in the result and status check.

## 1.5.3 (16 Dec 2026)

### Deployment
- GitHub Actions runs the backend tests and the frontend build on every push and pull request to `main` and `dev_v2`.
- Deployment from `main` only after the tests pass: fast-forward to the tested commit, `npm ci`, build beside the live site and swap it in, reload only the portal apps, then check health with automatic rollback.
- The deployment stops instead of stashing when the live folder has uncommitted changes.
- The server fetches from GitHub with a read-only deploy key.
- `main` is production and `dev_v2` is test production.

### Admin
- First sign-in with a one-time password (72 hours), then a new password and an authenticator app linked by QR code.
- One-time passwords, the setup procedure and the admin's name are mailed from the support mailbox on account creation or reset; a security notice follows setup.
- Email addresses accepted as admin usernames.

### Mail
- All portal mail is sent as JntugvEpay from support.epay@jntugv.edu.in, with replies to the support mailbox.

## December 2026: live initiation

- Admin panel at `/admin`: payments, reports and CSV export, API traffic, partner status, audit log.
- Maintenance mode, manual or scheduled, with notice mails and a live portal banner.
- Partner test payments for a fixed period per partner.
- Cancelled and abandoned payments closed automatically (`CANCELLED`, `EXPIRED`), with a payment lifecycle policy.
- Special supplementary examination fees from the Special Supplementary portal.
- Partner integration moved to public-key encryption (JWS inside JWE); no shared secrets.
- CPDFCI registration and course fees from the CPDFCI admissions portal.
- Degree-certificate payments from the examinations portal; examination fees removed from this portal.
- Double verification with SBI's status query and full e-receipts.
- Mobile-first redesign with one design system and a dedicated page for every API error.
- Live SBI ePay hosted-form integration with corrected encryption and a hardened payment flow.

## September to November 2026: live kit

- Live credentials, settlement codes per fee category and production server setup.

## August to September 2026: multi-account testing completed

- End-to-end tests of multi-account payments passed.

## May to August 2026: encryption and decryption testing

- Encryption parity with SBI's reference sample; return, push and status-query handling.

## January to May 2026: multi-account transactions

- Category-wise settlement design (`MultiAccountInstructionDtls`) with SBI.

## October 2025 to January 2026: single-account portal

- First version of the portal: fee forms, SBI payment and receipts, with all fees settling to one account.
