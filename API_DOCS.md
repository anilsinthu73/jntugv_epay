# Payment API

All routes are served by the backend over HTTPS. Serve the portal and `/api` on the same origin.
Every `/api/payment` response carries `Cache-Control: no-store`.

## `/api/payment`

| Method and route | Contract |
| --- | --- |
| `POST /initiate` | Requires `PAYMENTS_ENABLED=true` and `SBI_ENVIRONMENT=LIVE`, otherwise `503 PAYMENTS_UNAVAILABLE`. Body is validated by `src/validators/paymentValidator.js` (`400` with Zod issues on failure). Creates the order (`INITIATED`) and its fee-detail row in one DB transaction, sets an HttpOnly receipt cookie, and returns `{ action, method: "POST", merchantTxnId, fields }`. `fields` contains exactly `EncryptTrans`, `MultiAccountInstructionDtls` and `merchIdVal`. `503 FEE_SETTLEMENT_UNAVAILABLE` if the category has no settlement code. `GET` returns `405`. |
| `POST /success`, `POST /failure` (also `GET`) | SBI browser return URLs. The encrypted response (`encData` and similar field names) is decrypted, the order is confirmed with SBI's double-verification status query (`POST https://epay.sbi.bank.in/payagg/statusQuery/getStatusQuery`, `queryRequest=|MerchantID|OrderNo|Amount`), and the browser is redirected `303` to `/payment/success`, `/payment/failure` or `/payment/return` on `APP_BASE_URL`, carrying only `merchantTxnId`. Errors redirect to `/payment/error`. |
| `GET` or `POST /return` | Legacy return URL; same handler as above. |
| `POST /callback`, `POST /sbipush-response` | Server-to-server push from SBI. Triggers the same bank inquiry; the pushed status is never trusted on its own. |
| `GET /status/:merchantTxnId`, `GET /payment-response/:merchantTxnId` | Requires the matching receipt cookie (`403` otherwise). Returns `merchantTxnId, status, amount, payment_category, createdAt, bankTxnId`. |
| `GET /history/:studentRoll` | Retired. Always `403`. |
| `POST /initiate` with `X-Partner-Id` | From a partner portal (`EXAMS` for `CERTIFICATE`; `CPDFCI` for `PROGRAMME`; `SPLSUPPLE` for `SPECIAL_SUPPLEMENTARY`). Body `application/jose`: JWE (ECDH-ES+A256KW / A256GCM, to this portal's key) of a JWS (ES256, the partner's key). Reply is a JWE/JWS to the partner: `201 { merchantTxnId, partner_ref, amount, checkout_url, expires_at }`; `409 ALREADY_PAID` if the `partner_ref` is already paid. Separate rate limit (600/min). Full contract: [docs/partner-integration.md](docs/partner-integration.md). |
| `GET /checkout/:token` | Used by the `/pay/:token` page. Valid 15-minute link → `{ summary, gateway }` (gateway `null` once the order is closed) and sets the receipt cookie; `410 CHECKOUT_EXPIRED`, `404 CHECKOUT_INVALID`. |
| `POST /checkout/:token/cancel` | The student's "Cancel" on `/pay/:token` (expired links accepted). Closes an open order as `CANCELLED` unless SBI already has it → `{ status, redirect }` (partner `return_url` with a signed result, or this portal's page). |
| `GET /partner/jwks.json` | This portal's public signing and encryption keys (JWKS). |
| `GET /partner/status/:merchantTxnId` | `Authorization: Bearer <JWS>`; encrypted reply. The partner's own order only (`404` otherwise); open orders are re-checked with SBI. |

Partner orders return the student to the partner's `return_url` (HTTPS on its registered origin) with
`?result=<JWE>` (signed by this portal, encrypted to the partner) instead of this portal's receipt page. Partner-only
categories are refused from the public form (`403 PARTNER_ONLY`). Keys: [docs/partner-key-policy.md](docs/partner-key-policy.md).

Statuses: `INITIATED`, `PENDING`, `SUCCESS`, `FAILED`, `CANCELLED`, `EXPIRED`, `REFUNDED`. Abandoned orders are closed by a
background sweep: [docs/payment-lifecycle-policy.md](docs/payment-lifecycle-policy.md).

Maintenance mode (admin panel) answers `POST /initiate` and `GET /checkout/:token` with `503 {"code": "MAINTENANCE", "until"}`;
returns, callbacks, status, cancel and JWKS stay open. `GET /api/system/maintenance` → `{ active, title, message, until, upcoming[] }`.

## `/api/admin`

Session API for the admin panel (password + authenticator sign-in, cookie limited to `/api/admin`,
`X-Admin-Request: 1` on changes). See [docs/admin-panel.md](docs/admin-panel.md).

## `/api/system`

| Route | Purpose |
| --- | --- |
| `GET /health`, `GET /health-full` | Liveness and dependency health. |
| `GET /config`, `GET /maintenance`, `GET /announcement`, `GET /notifications` | Portal configuration, maintenance window and notices for the frontend. |
| `GET /services` | `{ open: [categories], preview }`: public services open to this browser (`PUBLIC_SERVICES`, or all in preview mode). Public `POST /api/payment/initiate` for a closed category returns `503 SERVICE_DISABLED`. |
| `POST /preview` `{ key }`, `DELETE /preview` | Testers enter `SERVICE_PREVIEW_KEY` on `/preview` to open every service in their browser for 8 hours (signed HttpOnly cookie); `403 PREVIEW_FORBIDDEN` for a wrong key; 10 attempts per 10 minutes. |

## SBI hosted form

`EncryptTrans` is AES-128-CBC (bank `SBIChecksum` sample; `src/utils/encryptor.js`) over:

```
MerchantId|OperatingMode|Country|Currency|Amount|OtherDetails|SuccessURL|FailURL|AggregatorId|MerchantOrderNo|MerchantCustomerId|PayMode|AccessMedium|TransactionSource
```

`MultiAccountInstructionDtls` is the same encryption over `amount|INR|settlementCode` (`src/utils/feeSettlement.js`).

The double-verification response format is documented in [docs/bank/double-verification-response-string.txt](docs/bank/double-verification-response-string.txt).

A failed inquiry does not settle the order. Reconcile unresolved orders with Finance before asking the payer to retry.

## Programmes and certificate courses

`backend/src/config/programmes.json` is the single source of truth. The server validates every payment against it,
and the frontend bundles the same file, so the forms only offer accepted values. Edit it there, then run
`cd backend && npm test`, rebuild the frontend and restart the backend.

| Code | Programme | Years | Scheme | Exam years | Lateral entry |
|---|---|---|---|---|---|
| `BTECH` | B.Tech | 4 | semester | I–IV | II year |
| `MTECH` | M.Tech | 2 | semester | I–II | — |
| `MCA` | MCA | 2 | semester | I–II | — |
| `MBA` | MBA | 2 | semester | I–II | — |
| `BPHARM` | B.Pharm | 4 | semester | I–IV | II year |
| `MPHARM` | M.Pharm | 2 | semester | I–II | — |
| `PHARMD` | Pharm.D | 6 | annual | I–V (VI = internship) | — |
| `PHARMD_PB` | Pharm.D (PB) | 3 | annual | I–II (III = internship) | — |
| `PHD` | Ph.D. | — | semester | via the Ph.D. fee page | — |

Rules enforced by `POST /api/payment/initiate`:
- Examination fees (`UNIVERSITY_EXAMINATION`) are not accepted: they are handled by the Examination branch.
  Older orders of that category still show on their receipts.
- `ADMISSION`: any code except `PHD`; `payment_subtype` `REGULAR` (year I) or `LATERAL` (year II, B.Tech/B.Pharm only).
  The server stores the year itself. The amount is the one in the admission notice.
- `CERTIFICATE`: only from the examination portal (signed partner request); `course` is the programme studied,
  the document must be issued for it (no CMM for Ph.D.) and the amount must match the certificate fee.
- `PROGRAMME`: only from the CPDFCI admissions portal; `course` `CPDFCI`, `payment_subtype` `REGISTRATION` (500) or
  `COURSE_FEE` (12000), `student_roll` the application number (`CPDFCI-2027-0001`), `partner_ref` that number + `-REG` / `-CF`.
- `SPECIAL_SUPPLEMENTARY`: only from the Special Supplementary Examinations portal; `course` a programme code (not `PHD`),
  `payment_subtype` `SUBJECT` or `PROJECT`, `regulation` (R09, R13, R16, R19, R20, R23, PCI), `subject_count` 1-20 and
  `amount` = 7500 x `subject_count`. Settles to the Examination account.
- `PGCP_COURSE` (certificate courses): `course` is a `certificateCourses` code and `year` the batch, e.g. `2026-27`.
  Each course has its own page at `/certificate-courses/<slug>`.
- Placeholder values such as `UNKNOWN` or `N/A` are rejected in college, branch, course, year and semester fields.
