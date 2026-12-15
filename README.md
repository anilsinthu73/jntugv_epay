
# JNTU-GV Payments System

## Overview
This is the official payment system for JNTU-GV, handling admission, Ph.D., certificate course, affiliation, hostel and other University fees. Degree-certificate fees are started from exams.jntugv.edu.in, CPDFCI registration and course fees from the CPDFCI admissions portal, and special supplementary examination fees from the Special Supplementary Examinations portal, and paid here ([docs/partner-integration.md](docs/partner-integration.md)); examination fees are not collected on this portal.
The application consists of a React frontend and a Node.js/Express backend.

## Tech Stack
- **Frontend**: React, Vite, Tailwind CSS, Axios.
- **Backend**: Node.js, Express, Sequelize (MySQL), Zod, Helmet.
- **Validation**: Zod on the backend (authoritative).

## Getting Started

### Prerequisites
- Node.js (v18+)
- MySQL Database

### Installation

1. **Clone Repository (if not already done)**
2. **Install Dependencies**
   ```bash
   # Frontend
   cd frontend
   npm install

   # Backend
   cd ../backend
   npm install
   ```

### Configuration
Create `.env` files in both `frontend` and `backend` directories.
Copy `backend/.env.example` to `backend/.env` and fill in every value; each variable is described there.

The application uses live SBI endpoints only. Configure the required backend environment, install TLS certificates, and set `PAYMENTS_ENABLED=true` to accept payments. `false` provides an operational maintenance switch. Startup validates required credentials and public HTTPS URLs.

The service directory and fee forms are available in production. Mock-bank and integration-test screens are removed.
The portal exposes the hostel, admission, certificate course, affiliation, direct challan and Ph.D. fee modules, plus the `/pay/:token` payment page for degree certificates started on the examination portal. Payment policies must also be approved for production and enabled through `VITE_EPAY_POLICIES_APPROVED=true`.

### Running Development Servers

1. **Frontend**:
   ```bash
   cd frontend
   npm run dev
   ```
   Runs on `http://localhost:5173`.

2. **Backend**:
   ```bash
   cd backend
   npm run dev
   ```
   Runs on `http://localhost:4000` (default).

## Payment policy review

The policy pages are available at `/privacy-policy` and `/refund-policy`, with the existing terms at `/terms-and-conditions`. The frontend production configuration leaves draft policies disabled. After approval, enable the pages and required payment-form checkbox through `VITE_EPAY_POLICIES_APPROVED=true`. Confirm the effective dates and support details before deploying. This switch is independent of payment activation.

## API Documentation
Detailed API documentation for payment initiation endpoints can be found in [API_DOCS.md](./API_DOCS.md).

## Project Structure
```
backend/
  server.js                 HTTPS entry point (TLS files in backend/certs/, not in git)
  sync_db.js                One-off schema sync (npm run migrate)
  src/config/production.js  Startup validation of .env
  src/routes/               payments.js (/api/payment), system.js (/api/system)
  src/controllers/          HTTP handlers
  src/services/paymentService.js  Order creation, SBI form building, return/callback parsing, bank inquiry
  src/validators/           Zod schema for /initiate
  src/models/               Sequelize models (payments + per-category fee detail tables)
  src/utils/encryptor.js    AES-128-CBC exactly as the bank SBIChecksum sample
  src/utils/feeSettlement.js  Category -> SBI settlement code (MultiAccountInstructionDtls)
  src/utils/receiptAccess.js  Signed receipt-access cookies
  src/utils/logger.js       Structured JSON logs (winston, stdout -> PM2 logs)
  tests/                    Jest tests (npm test)
frontend/
  src/api/paymentApi.js     Calls /initiate and checks the SBI redirect before auto-posting
  src/pages/forms/          One form per fee category
  src/pages/                Portal, receipt and policy pages
docs/                       Bank reference material and notices (internal audits live in docs/private/ on the server, never in git)
```

## Payment Flow
1. **Initiation**: User fills form -> POST `/api/payment/initiate` -> backend validates and stores the order.
2. **Bank Redirection**: Backend returns the SBI URL and exactly three fields (`EncryptTrans`, `MultiAccountInstructionDtls`, `merchIdVal`); the browser auto-posts them to SBI.
3. **Processing**: User completes payment on SBI portal.
4. **Browser return**: SBI returns to `/api/payment/success` or `/api/payment/failure`; both routes verify the order with the bank before redirecting to the matching frontend result page.
5. **Server callback**: SBI separately calls `/api/payment/callback` (`SBI_PUSH_URL`) to trigger verification.

Partner portals (degree certificates, special supplementary examinations, CPDFCI): the partner's server sends a signed,
encrypted request (public-key JOSE, no shared secrets) to `/api/payment/initiate`, redirects the student to the returned
`/pay/<token>` link, and after step 4 the student is sent back with a signed, encrypted result. See
[docs/partner-integration.md](docs/partner-integration.md); keys are managed with `backend/scripts/partner-keys.js` under
[docs/partner-key-policy.md](docs/partner-key-policy.md).

Cancelled and abandoned payments (`CANCELLED`, `EXPIRED`), the background sweep that closes them and how long records
are kept: [docs/payment-lifecycle-policy.md](docs/payment-lifecycle-policy.md).

Admin panel at `/admin` (payments, reports, API traffic, partners, maintenance mode and scheduled maintenance
mails): [docs/admin-panel.md](docs/admin-panel.md). Accounts: `node backend/scripts/admin-users.js`.

## Debugging
- Logs: `pm2 logs jntugv-epay-backend` (JSON lines). Key events: `payment.gateway_redirect.prepared`, `payment.initiation.failed`, `payment.hosted_form.failed`, `payment.return.decrypt.failed`, `payment.return.verified`, `payment.callback.verified`.
- `payment.initiation.failed` without an `errorCode` usually means the request body was stripped or an unknown `payment_category` reached `src/utils/feeSettlement.js`.
- `pm2 restart jntugv-epay-backend` is required after any backend code or `.env` change.
- Tests: `cd backend && npm test`. `tests/sbiEncryption.test.js` proves byte-for-byte parity with the bank's encryption sample.

## Deployment
This project uses GitHub Actions for continuous deployment. Any code pushed to the `main` branch will automatically be deployed to the production server (its address is the `DEPLOY_HOST` secret).

### GitHub Secrets Required
To enable the auto-deployment, ensure the following secret is configured in your GitHub repository settings (`Settings > Secrets and variables > Actions`):
- `DEPLOY_HOST`: the production server address.
- `SSH_PRIVATE_KEY`: the SSH private key of the deploy user.

## Contact
For issues, please contact the JNTU-GV DMC department.

### Production configuration

Serve the frontend and `/api` on the same HTTPS origin. Provision `backend/certs/key.pem` and `cert.pem`; the backend does not generate certificates. Set all required values from `backend/.env.example`, including a persistent random receipt key of at least 32 bytes and the bank-assigned settlement code for every offered fee category. PM2 reads payment availability from the backend environment. Set `PAYMENTS_ENABLED=true` to enable live initiation, then restart with updated environment. No bank testing mode is supported.

Examination amounts are checked against the server-side subtype fee schedule before payment initiation. Other categories that accept manually entered amounts still require finance-approved server-side tariffs, and bank confirmation of the integration, before accepting funds.
