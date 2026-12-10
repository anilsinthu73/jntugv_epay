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

## `/api/system`

| Route | Purpose |
| --- | --- |
| `GET /health`, `GET /health-full` | Liveness and dependency health. |
| `GET /config`, `GET /maintenance`, `GET /announcement`, `GET /notifications` | Portal configuration, maintenance window and notices for the frontend. |

## SBI hosted form

`EncryptTrans` is AES-128-CBC (bank `SBIChecksum` sample; `src/utils/encryptor.js`) over:

```
MerchantId|OperatingMode|Country|Currency|Amount|OtherDetails|SuccessURL|FailURL|AggregatorId|MerchantOrderNo|MerchantCustomerId|PayMode|AccessMedium|TransactionSource
```

`MultiAccountInstructionDtls` is the same encryption over `amount|INR|settlementCode` (`src/utils/feeSettlement.js`).

The double-verification response format is documented in [docs/bank/double-verification-response-string.txt](docs/bank/double-verification-response-string.txt).

A failed inquiry does not settle the order. Reconcile unresolved orders with Finance before asking the payer to retry.

## Programmes, examinations and certificate courses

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
- `UNIVERSITY_EXAMINATION`: `course` is a code above, `year` within its exam years, `semester` `I`/`II` for
  semester-scheme programmes and absent for annual-scheme ones; one fee table applies to all programmes.
- `ADMISSION`: any code except `PHD`; `payment_subtype` `REGULAR` (year I) or `LATERAL` (year II, B.Tech/B.Pharm only).
  The server stores the year itself. The amount is the one in the admission notice.
- `CERTIFICATE`: `course` is the programme studied; the document must be issued for it (no CMM for Ph.D.).
- `PGCP_COURSE` (certificate courses): `course` is a `certificateCourses` code and `year` the batch, e.g. `2026-27`.
  Each course has its own page at `/certificate-courses/<slug>`.
- Placeholder values such as `UNKNOWN` or `N/A` are rejected in college, branch, course, year and semester fields.
