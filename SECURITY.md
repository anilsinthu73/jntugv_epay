# Security Policy

The JNTU-GV e-Payment Portal (https://pay.jntugv.edu.in) handles University fee payments through SBI ePay. We take its security seriously and welcome responsible reports.

## Reporting a vulnerability

**Do not open a public GitHub issue, and do not test against real payments.**

Email **support.epay@jntugv.edu.in** with the subject `SECURITY: <short title>` and include:

- what you found and where (URL, endpoint or file);
- steps to reproduce, and the impact you expect;
- your name and how to reach you.

The report goes to the Technical Head and the Lead Developer. We aim to acknowledge it within 3 working days and keep you informed until it is resolved. Please give us reasonable time to fix the issue before telling anyone else.

## Scope

In scope: the portal at pay.jntugv.edu.in, its `/api` endpoints, the admin panel and this repository's code.

Out of scope: SBI ePay's own systems (report those to SBI), partner portals (report to their owners), denial-of-service testing, social engineering and physical attacks.

## How the portal is protected

- **Payments:** a bank or partner status is never trusted on its own; every order is confirmed with SBI's status query before a receipt is issued.
- **Bank encryption:** the SBI merchant key exists only in the server environment.
- **Partners:** server-to-server messages are signed (JWS ES256) and encrypted (JWE ECDH-ES+A256KW / A256GCM). There are no shared secrets, and private keys never leave their own server.
- **Receipts:** access is protected by signed, HttpOnly cookies.
- **Admin panel:** one-time password for first sign-in, then password plus authenticator (TOTP). Accounts lock after repeated failures, sessions expire, and every action is audited.
- **Transport and headers:** HTTPS only, with Helmet security headers and rate limits on payment, partner and admin endpoints.
- **Secrets:** kept only on the server (`backend/.env`, `backend/keys/`, `backend/certs/`), never in Git. Commits are scanned before they are made.
- **Deployment:** tests run before every deployment; the server fetches with a read-only deploy key and rolls back automatically if the health check fails.

## Supported versions

Only the version on the `main` branch (production) receives security fixes.
