# Admin panel

`https://pay.jntugv.edu.in/admin`: payment status, reports, API traffic, partner connections, maintenance
mode, scheduled maintenance with mails and a live notice on the portal.

## 1. Accounts and sign-in

There is no sign-up page. Accounts are made on the server by the Software Development Cell:

```bash
cd backend
node scripts/admin-users.js create registrar --role admin --name "Registrar Office" --email registrar@jntugv.edu.in
node scripts/admin-users.js create accounts1 --role viewer --name "Accounts Section"
node scripts/admin-users.js list
```

`create` prints a one-time password and an authenticator key **once**. Give them to the person in person or
by phone, never by email or chat. They add the key to Google Authenticator or Microsoft Authenticator
(Add account > Enter a setup key > Time based) and sign in with username, password and the 6-digit code.

| Role | Can |
|---|---|
| `admin` | Everything: maintenance on/off, schedule and cancel maintenance, contacts, test mail, re-check a payment with SBI, CSV export, audit log, full email/mobile on a payment's page |
| `viewer` | Look only: overview, payments (masked email/mobile), reports, API traffic, partners, maintenance status |

Other commands: `reset-password`, `reset-2fa` (lost phone), `disable`, `enable`, `unlock`, `sign-out`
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

| Page | Shows |
|---|---|
| Overview | Paid today / 7 / 30 days, open payments, API hits and misses (24 h), pending older than 7 days, latest payments, portal state |
| Payments | Search and filter by date, status, source (portal or partner), order no., ATRN, roll, name, application no.; a payment's page with SBI's verification and "Re-check with SBI" |
| Reports | Collected per day, by fee category, by source, by pay mode, by status; CSV download (paid only, or all orders) for Finance. The CSV has no email or mobile numbers |
| API traffic | Requests per hour/day, hits (status < 400) and misses (4xx, 5xx) per endpoint, misses by reason code, response times |
| Partners | Each partner portal: keys installed (key IDs, current/next), return address, requests and key/signature failures in 7 days, orders, last order and payment; this portal's own keys |
| Maintenance | Switch maintenance on/off, schedule a window, scheduled windows with the mails sent |
| Contacts & mail | Who gets maintenance mails, SMTP status, test mail, recent mails |
| Audit log | Admin actions (admin role only) |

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
| Cancelled | If an announced window is cancelled | Everyone already told |

Audiences: **partner portal teams** and **University staff** (Contacts & mail page) and **students with open
payments** (payment pending, or started in the last 6 hours; at most 500 per notice). Each person gets each
notice once; every mail is in the mail log.

## 4. Email setup (Google Workspace)

1. Create a sender account, e.g. `noreply@jntugv.edu.in`, and turn on 2-step verification for it.
2. Create an **app password** for it (Google Account > Security > App passwords).
3. Add to `backend/.env` and restart the backend (`pm2 restart jntugv-epay-backend`):

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=noreply@jntugv.edu.in
SMTP_PASS=<16-character app password>
MAIL_FROM="JNTU-GV ePay <noreply@jntugv.edu.in>"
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
