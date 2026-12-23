# JNTU-GV e-Payment Portal (JntugvEpay)

The official online fee payment portal of **Jawaharlal Nehru Technological University Gurajada Vizianagaram (JNTU-GV)**, live at **https://pay.jntugv.edu.in**.

Students, applicants and institutions pay University fees online through the **SBI ePay** payment gateway. Each fee category settles directly into its own University bank account (multi-account settlement), and every payment is confirmed with the bank before a receipt is issued.

| | |
|---|---|
| **Maintaining authority** | Digital Monitoring Cell (DMC), JNTU-GV |
| **Designed and developed by** | [Anil Sinthu](https://anilsinthu.vercel.app), Lead Developer ([GitHub](https://github.com/AnilSinthu73)) |
| **Production** | https://pay.jntugv.edu.in (branch `main`) |
| **Test production** | branch `dev_v2` |
| **Current version** | 1.5.3 (backend), see [CHANGELOG.md](CHANGELOG.md) |
| **Payment gateway** | SBI ePay, hosted form with multi-account settlement |
| **Support** | support.epay@jntugv.edu.in |

---

## Contents

1. [What the portal does](#1-what-the-portal-does)
2. [Architecture](#2-architecture)
3. [Technology](#3-technology)
4. [Repository layout](#4-repository-layout)
5. [Getting started](#5-getting-started)
6. [Configuration](#6-configuration)
7. [Testing](#7-testing)
8. [Branches, releases and deployment](#8-branches-releases-and-deployment)
9. [Operations](#9-operations)
10. [Security](#10-security)
11. [Documentation](#11-documentation)
12. [Project team and governance](#12-project-team-and-governance)
13. [Project timeline](#13-project-timeline)
14. [Support and contact](#14-support-and-contact)

---

## 1. What the portal does

### Fee services

| Service | Started from | Settles to |
|---|---|---|
| Admissions | This portal's forms | Admissions account (B.Pharm: B.Pharm admissions account) |
| Ph.D. (research) fees | This portal's forms | Research account |
| Certificate courses (PGCP) | This portal's forms | PGCP account |
| Hostel fees | This portal's forms | Hostels account |
| Affiliation fees | This portal's forms | Affiliation account |
| Direct challan (other payments) | This portal's forms | Other account |
| Degree certificates | Examinations portal (partner `EXAMS`) | Examinations account |
| Special supplementary examinations | Special Supplementary portal (partner `SPLSUPPLE`) | Examinations account |
| CPDFCI registration and course fees | CPDFCI admissions portal (partner `CPDFCI`) | CPDFCI account |

Examination fees are not collected on this portal. Each service can be opened or closed independently (`PUBLIC_SERVICES`), and partner portals are switched on only when their public keys are installed.

### Key features

- **SBI ePay hosted form** with AES encryption that matches the bank's reference implementation byte for byte.
- **Multi-account settlement**: every category settles to its own bank account (`MultiAccountInstructionDtls`).
- **Double verification**: the bank's browser return and its server push are never trusted on their own; every order is confirmed with SBI's status query.
- **E-receipts** protected by signed, HttpOnly receipt cookies, with a verifiable receipt page.
- **Partner portals** connect server to server with public-key cryptography (signed JWS inside encrypted JWE). No shared secrets.
- **Payment lifecycle**: abandoned and cancelled orders are closed automatically (`CANCELLED`, `EXPIRED`) by a background sweep.
- **Admin panel** at `/admin`: payment search and re-verification, reports and CSV export, API traffic, partner status, audit log.
- **Admin security**: one-time password for first sign-in, then password plus authenticator app (TOTP). Every action is audited.
- **Maintenance mode**: switch on manually or schedule windows, with automatic notice mails and a live banner on the portal.
- **Mobile-first interface** for students paying from a phone.

---

## 2. Architecture

```mermaid
flowchart LR
  Student([Student / payer]) -->|HTTPS| Nginx[nginx<br/>pay.jntugv.edu.in]
  Nginx -->|/| Frontend[React SPA<br/>PM2: jntugv-epay-frontend]
  Nginx -->|/api| Backend[Node.js / Express API<br/>PM2: jntugv-epay-backend]
  Backend --> DB[(MySQL)]
  Backend -->|encrypted form, status query| SBI[SBI ePay]
  SBI -->|browser return + server push| Backend
  Partners[Partner portals<br/>EXAMS, SPLSUPPLE, CPDFCI] -->|JWS + JWE| Backend
  Backend -->|signed, encrypted result| Partners
  Backend -->|notices, admin mail| Mail[Support mailbox<br/>SMTP]
```

### Payment flow (portal forms)

1. The payer fills a fee form. `POST /api/payment/initiate` validates it, stores the order (`INITIATED`) and returns the SBI URL with exactly three fields: `EncryptTrans`, `MultiAccountInstructionDtls`, `merchIdVal`.
2. The browser posts those fields to SBI, and the payer completes payment there.
3. SBI returns the browser to `/api/payment/success` or `/api/payment/failure`. The backend decrypts the response and **confirms the order with SBI's status query** before showing the result.
4. SBI also calls `/api/payment/callback` server to server, which triggers the same verification.
5. The payer receives an e-receipt.

### Payment flow (partner portals)

1. The partner's server sends a signed, encrypted request to `/api/payment/initiate` with `X-Partner-Id`.
2. The portal replies with a 15-minute `/pay/<token>` checkout link, and the partner redirects the student to it.
3. After payment and verification, the student returns to the partner with a signed, encrypted result. The partner can also query `/api/payment/partner/status/:merchantTxnId`.

Full contract: [docs/partner-integration.md](docs/partner-integration.md). API reference: [API_DOCS.md](API_DOCS.md).

### Payment statuses

`INITIATED` → `PENDING` → `SUCCESS` or `FAILED`, plus `CANCELLED`, `EXPIRED` and `REFUNDED`. See [docs/payment-lifecycle-policy.md](docs/payment-lifecycle-policy.md).

---

## 3. Technology

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite 5, React Router 6, TanStack Query, Tailwind CSS, Axios, Zod |
| Backend | Node.js 20, Express 4, Sequelize 6 (MySQL), Zod, Helmet, jose, nodemailer, winston |
| Database | MySQL |
| Gateway | SBI ePay (hosted form, AES-128, multi-account settlement, status query) |
| Hosting | Linux VPS, nginx (TLS), PM2 |
| CI/CD | GitHub Actions: tests and build on every push, automatic deployment from `main` |
| Tests | Jest and Supertest |

---

## 4. Repository layout

```
backend/
  server.js                     HTTPS entry point (TLS files in backend/certs/, never in Git)
  sync_db.js                    Schema sync (npm run migrate)
  scripts/admin-users.js        Admin accounts: create, reset, disable, enable, unlock, sign-out
  scripts/partner-keys.js       Partner and portal key management
  src/config/production.js      Startup validation of the environment
  src/routes/                   payments.js (/api/payment), system.js (/api/system), admin.js (/api/admin)
  src/controllers/              HTTP handlers
  src/services/                 paymentService (SBI), paymentSweep, maintenance, mailer, adminMail, apiMetrics
  src/middleware/               Admin authentication, rate limits, service gate
  src/models/                   Sequelize models (payments, fee details, admin, maintenance, mail log, metrics)
  src/utils/encryptor.js        AES exactly as the SBI checksum sample
  src/utils/feeSettlement.js    Category to SBI settlement account
  src/utils/receiptAccess.js    Signed receipt-access cookies
  src/validators/               Zod schemas for payment requests
  tests/                        Jest test suites (npm test)
frontend/
  src/pages/                    Portal, checkout, receipt, policy and information pages
  src/pages/forms/              One form per fee category
  src/admin/                    Admin panel
  src/api/                      API clients
  src/policies/                 Privacy and refund policies
docs/                           Integration, key, lifecycle and admin documentation
.github/workflows/deploy.yml    Test, build and deploy pipeline
ecosystem.config.js             PM2 apps (backend and frontend)
```

`backend/.env`, `backend/keys/`, `backend/certs/`, `backend/logs/` and `docs/private/` exist only on the server and are never committed.

---

## 5. Getting started

### Prerequisites

- Node.js 20 and npm
- MySQL 8
- Git, plus access to this repository

### Install

```bash
git clone https://github.com/Jntu-Gurajada-Vizianagaram/jntugv_epay.git
cd jntugv_epay
git checkout dev_v2                 # all development starts from test production
npm --prefix backend install
npm --prefix frontend install
cp backend/.env.example backend/.env    # then fill in every value
```

### Run locally

```bash
npm --prefix backend run dev        # API on https://localhost:4000
npm --prefix frontend run dev       # site on http://localhost:5173
```

The portal uses live SBI endpoints only; there is no bank test mode. Keep `PAYMENTS_ENABLED=false` on a development machine unless you are deliberately testing a real payment.

### Admin account

```bash
cd backend
node scripts/admin-users.js create <username> --role admin --name "<Full name>" --send
```

The one-time password is mailed from the support mailbox. On first sign-in the admin sets a password and links an authenticator app. See [docs/admin-panel.md](docs/admin-panel.md).

---

## 6. Configuration

All backend settings live in `backend/.env`. Every variable is described in [backend/.env.example](backend/.env.example). Startup refuses to run in production when a required value is missing.

| Group | Variables |
|---|---|
| Server | `PORT`, `HOST`, `NODE_ENV`, `LOG_LEVEL`, `APP_BASE_URL`, `API_URL`, `RETURN_URL`, `SBI_PUSH_URL` |
| Payments switch | `PAYMENTS_ENABLED`, `SBI_ENVIRONMENT=LIVE`, `PUBLIC_SERVICES`, `SERVICE_PREVIEW_KEY` |
| Database | `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS`, `DB_NAME` |
| SBI ePay | `SBI_MERCHANT_ID`, `SBI_ENCRYPTION_KEY`, `SBI_AGGREGATOR_ID`, other `SBI_*` merchant settings |
| Settlement | `SBI_SETTLEMENT_<CATEGORY>` for every offered category |
| Receipts | `RECEIPT_SIGNING_KEY` (random, at least 32 bytes, never changed once live) |
| Partners | `PARTNER_<ID>_RETURN_ORIGIN`, `PARTNER_TEST_PAYMENTS`; keys in `backend/keys/` |
| Mail | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `SUPPORT_EMAIL` |

Frontend: payment policies are shown and required on forms only after approval, through `VITE_EPAY_POLICIES_APPROVED=true`.

Restart the backend after any `.env` change: `pm2 restart jntugv-epay-backend --update-env`.

---

## 7. Testing

```bash
npm --prefix backend test           # all Jest suites
npm --prefix frontend run build     # production build check
```

The suites cover SBI encryption parity with the bank's sample, payment validation and integrity, return and callback routes, the payment lifecycle, the partner flow end to end, service gating, rate limits, production configuration, the admin panel and admin mail. GitHub Actions runs both commands on every push and pull request to `main` and `dev_v2`.

---

## 8. Branches, releases and deployment

| Branch | Role |
|---|---|
| `main` | **Production.** The live server runs this branch. Changed only by fast-forward from `dev_v2`. |
| `dev_v2` | **Test production.** All work is committed and tested here first. |
| feature branches | Optional, for larger changes; merged into `dev_v2`. |

### Release

```bash
git checkout dev_v2 && git pull               # tested and reviewed
git checkout main && git merge --ff-only dev_v2
git tag -a v<version> -m "Release <version>"
git push origin main --tags
git checkout dev_v2
```

### Automatic deployment

[.github/workflows/deploy.yml](.github/workflows/deploy.yml) runs the tests and the build on every push. When a push to `main` passes, it deploys to the server over SSH:

1. It stops if the live folder is not on `main` or has uncommitted changes.
2. It fast-forwards to exactly the tested commit and runs `npm ci`.
3. It builds the site beside the live one and swaps it in.
4. It reloads only the two portal apps (`pm2 startOrReload`).
5. It checks `/api/system/health`, and rolls back to the previous commit if the check fails.

Repository secrets: `DEPLOY_HOST` and `SSH_PRIVATE_KEY`. The server fetches from GitHub with a read-only deploy key. Never edit files directly on the server: the next deployment will stop until the change is committed or reverted.

Hotfix: branch from `main`, fix, test, fast-forward `main`, then merge the fix back into `dev_v2`.

---

## 9. Operations

| Task | Command or place |
|---|---|
| Health | `GET /api/system/health` |
| Logs | `pm2 logs jntugv-epay-backend` (structured JSON lines) |
| Restart after `.env` change | `pm2 restart jntugv-epay-backend --update-env` |
| Admin accounts | `node backend/scripts/admin-users.js list` (and `create`, `reset`, `disable`, `unlock`, `sign-out`) |
| Partner keys | `node backend/scripts/partner-keys.js` under [docs/partner-key-policy.md](docs/partner-key-policy.md) |
| Maintenance | Admin panel, Maintenance page (manual switch or scheduled windows) |
| Payment re-check | Admin panel, payment detail, "Verify with SBI" |

Useful log events: `payment.gateway_redirect.prepared`, `payment.initiation.failed`, `payment.hosted_form.failed`, `payment.return.decrypt.failed`, `payment.return.verified`, `payment.callback.verified`. A `payment.initiation.failed` without an `errorCode` usually means a stripped request body or an unknown `payment_category`.

Production requirements: serve the frontend and `/api` on the same HTTPS origin; provision `backend/certs/key.pem` and `cert.pem`; set a settlement code for every offered category; confirm finance-approved server-side tariffs before accepting manually entered amounts.

---

## 10. Security

- Secrets (`backend/.env`, `backend/keys/`, `backend/certs/`) exist only on the server and are never committed, mailed or shared.
- Every commit is scanned for secrets before it is made. See [CONTRIBUTING.md](CONTRIBUTING.md).
- Partner integration uses public keys only; private keys never leave their own server.
- Admin sign-in requires a password and an authenticator code; accounts lock after repeated failures.
- Payment results are always confirmed with SBI before they are accepted.
- Logs never contain card data, keys or full payer details.

Report a vulnerability privately as described in [SECURITY.md](SECURITY.md). Never open a public issue for it.

---

## 11. Documentation

| Document | Contents |
|---|---|
| [API_DOCS.md](API_DOCS.md) | Payment, system and partner API reference |
| [docs/partner-integration.md](docs/partner-integration.md) | Partner portal integration contract |
| [docs/partner-key-policy.md](docs/partner-key-policy.md) | Key generation, exchange, rotation and revocation |
| [docs/payment-lifecycle-policy.md](docs/payment-lifecycle-policy.md) | Statuses, abandoned payments, record retention |
| [docs/admin-panel.md](docs/admin-panel.md) | Admin accounts, sign-in, panel pages, maintenance and mail |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to work on the project |
| [SECURITY.md](SECURITY.md) | Security policy and reporting |
| [CHANGELOG.md](CHANGELOG.md) | Version history |
| Developer Handbook | Complete handover document (shared with the team separately) |

---

## 12. Project team and governance

| Role | Name | Responsibility |
|---|---|---|
| Vice-Chancellor | | Final approval of the portal and its policies |
| Registrar | | Administrative approval; financial and policy matters |
| Departmental Head | Dr. B. Nalini | Department ownership, priorities and approvals |
| Examinations Head | Dr. Ch. Bindu Madhuri | Examination-related payments (degree certificates, special supplementary) |
| Technical Head | Mr. Anil Wurity | Technical direction, security, infrastructure, production sign-off |
| Maintaining authority | Digital Monitoring Cell (DMC), JNTU-GV | Maintains and operates the portal: monitoring, support, releases, partner onboarding and allowlists |
| Lead Developer and lead contributor | [Anil Sinthu](https://anilsinthu.vercel.app) ([GitHub](https://github.com/AnilSinthu73)) | Architecture, design, development, SBI and partner integration, releases and maintenance |

Changes to production need review by the Lead Developer and sign-off by the Technical Head. Policy and fee changes need departmental and administrative approval.

### Contributors

| Contributor | Role |
|---|---|
| [Anil Sinthu](https://anilsinthu.vercel.app) ([GitHub](https://github.com/AnilSinthu73)) | Lead Developer and lead contributor: designed and built the portal through all six phases |

---

## 13. Project timeline

| Phase | Period | Outcome |
|---|---|---|
| 1. Single-account transaction payment portal | Oct 2025 to Jan 2026 | First portal; all fees to one account |
| 2. Multi-account transaction, initial process | Jan 2026 to May 2026 | Category-wise settlement design with SBI |
| 3. Multi-account encryption and decryption testing | May 2026 to Aug 2026 | Encryption parity, return and push handling |
| 4. Multi-account testing completed | Aug 2026 to Sep 2026 | End-to-end tests passed |
| 5. Live kit process initiated | Sep 2026 to Nov 2026 | Live credentials, settlement codes, production setup |
| 6. Live initiation | Dec 2026 | Portal live with admin panel, partners and automatic deployment |

---

## 14. Support and contact

- **Payers and partners:** support.epay@jntugv.edu.in
- **Portal:** https://pay.jntugv.edu.in (Contact Us and FAQ pages)
- **Maintenance:** Digital Monitoring Cell (DMC), JNTU-GV
- **Development:** Software Development Cell, DMC, JNTU-GV. Lead Developer: [Anil Sinthu](https://anilsinthu.vercel.app)

---

© Jawaharlal Nehru Technological University Gurajada Vizianagaram. Designed and developed by [Anil Sinthu](https://anilsinthu.vercel.app), Lead Developer, for the University's Software Development Cell. Maintained by the Digital Monitoring Cell (DMC), JNTU-GV.
