
# JNTU-GV Payments System

## Overview
This is the official payment system for JNTU-GV, handling various fee types including examination, PhD, certificates, and more.
The application consists of a React frontend and a Node.js/Express backend.

## Tech Stack
- **Frontend**: React, TanStack Query, Tailwind CSS, Zod, Axios.
- **Backend**: Node.js, Express, Sequelize (MySQL), Zod, Helmet.
- **Validation**: Zod (Shared schema logic across both stacks).

## Getting Started

### Prerequisites
- Node.js (v18+)
- MySQL Database

### Installation

1. **Clone Repository (if not already done)**
2. **Provision the SBI SDK**
   Obtain the bank-issued `epay_nodejs_sdk-1.0.0.tgz` from your approved SBI integration distribution and place it in `backend/lib/`. This private archive is required by the backend and is not downloaded from npm. The lockfile records its SHA-512 integrity; use the matching archive.

3. **Install Dependencies**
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
See `.env.example` (if available) for required variables like `DB_HOST`, `DB_USER`, `DB_PASS`, `SBI_MERCHANT_ID`, etc.

The application uses live SBI endpoints only. Configure the required backend environment, install TLS certificates, and set `PAYMENTS_ENABLED=true` to accept payments. `false` provides an operational maintenance switch. Startup validates required credentials and public HTTPS URLs.

The service directory and fee forms are available in production. Mock-bank and integration-test screens are removed.
The portal exposes the examination, certificate, hostel, admission, affiliation, direct challan, and Ph.D. fee modules. Payment policies must also be approved for production and enabled through `VITE_EPAY_POLICIES_APPROVED=true`.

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
- `frontend/src/hooks`: TanStack Query hooks.
- `frontend/src/schemas`: Zod validation schemas.
- `backend/src/controllers`: Request handlers.
- `backend/src/validators`: Request validation logic.
- `backend/src/services`: Business logic and database interactions.

## Payment Flow
1. **Initiation**: User fills form -> Frontend validates with Zod -> Calls POST `/api/payment/initiate`.
2. **Bank Redirection**: Backend returns payment gateway URL + encrypted parameters. Frontend redirects user.
3. **Processing**: User completes payment on SBI portal.
4. **Callback**: SBI server calls Backend webhook (`/api/payment/callback`) to update status.
5. **Return**: User is redirected back to Frontend (`/payment/return`) to see status.

## Deployment
This project uses GitHub Actions for continuous deployment. Any code pushed to the `main` branch will automatically be deployed to the production server at `<server-ip>`.

### GitHub Secrets Required
To enable the auto-deployment, ensure the following secret is configured in your GitHub repository settings (`Settings > Secrets and variables > Actions`):
- `SSH_PRIVATE_KEY`: The SSH private key for `root` access to the production server.

## Contact
For issues, please contact the JNTU-GV DMC department.

### Production configuration

Serve the frontend and `/api` on the same HTTPS origin. Provision `backend/certs/key.pem` and `cert.pem`; the backend does not generate certificates. Set all required values from `backend/.env.example`, including a persistent random receipt key of at least 32 bytes and the bank-assigned settlement code for every offered fee category. PM2 reads payment availability from the backend environment. Set `PAYMENTS_ENABLED=true` to enable live initiation, then restart with updated environment. No bank testing mode is supported.

Amounts currently come from validated payment forms. Finance-approved server-side tariffs and bank confirmation of the integration are still required before accepting funds.
