# Changelog

All notable changes to the JNTU-GV e-Payment Portal. Dates are in IST. The production branch is `main`; test production is `dev_v2`.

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
