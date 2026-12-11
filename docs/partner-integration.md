# Partner portal payments: degree certificates (exams.jntugv.edu.in) and CPDFCI

For: developers of the JNTU-GV examination portal (exams.jntugv.edu.in) and of the CPDFCI admissions portal.

Students apply for degree certificates (OD, PC, CMM, migration, transcripts) on the examination portal. Payment is
collected by the e-Payment Portal (pay.jntugv.edu.in) through SBI ePay. SBI accepts payments only from
pay.jntugv.edu.in, so the student's browser always passes through it.

## Flow

```
Student            exams.jntugv.edu.in (server)          pay.jntugv.edu.in                 SBI ePay
   |  submit application  |                                     |                               |
   |--------------------->|  1. POST /api/payment/initiate      |                               |
   |                      |     (signed, server to server) ---->|  creates order                |
   |                      |<---- 201 { merchantTxnId, checkout_url }                            |
   |<-- 2. redirect to checkout_url                             |                               |
   |----------------------------------------------------------->|  3. student confirms, pays -->|
   |<-----------------------------------------------------------|<------ encrypted response ----|
   |                                                            |  4. verifies with SBI         |
   |<-- 5. redirect to your return_url with a signed result ----|                               |
   |--------------------->|  6. verify signature; optionally    |                               |
   |                      |     GET /api/payment/partner/status (signed) for the final word     |
```

## Credentials

| Item | Value |
|---|---|
| Partner ID | `EXAMS` |
| Shared secret | 64 hex characters, handed over by the Software Development Cell in person or over a secure channel. Keep it on the server only: never in browser code, Git or logs. |
| Allowed return origin | `https://exams.jntugv.edu.in` (any path on it) |

## Signing a request

Every call to the API carries three headers:

| Header | Value |
|---|---|
| `X-Partner-Id` | `EXAMS` |
| `X-Timestamp` | Current Unix time in seconds. Must be within 5 minutes of the server clock (keep NTP running). |
| `X-Signature` | Lower-case hex `HMAC-SHA256(secret, "<timestamp>.<METHOD>.<path>.<body>")` |

- `<path>` is the URL path without host or query, e.g. `/api/payment/initiate`.
- `<body>` is the exact JSON text you send (empty for GET). Sign the same bytes you put on the wire.
- Each signature is accepted once. Retry with a new timestamp and signature.

## 1. Create the payment

`POST https://pay.jntugv.edu.in/api/payment/initiate`, `Content-Type: application/json`

| Field | Required | Notes |
|---|---|---|
| `payment_category` | yes | `CERTIFICATE` |
| `payment_type` | yes | `CERTIFICATE` |
| `payment_subtype` | yes | `OD_Post_Conv`, `OD_Pre_Conv`, `PC`, `CMM`, `MIGRATION` or `TRANSCRIPTS` |
| `amount` | yes | Must equal the fee for that certificate (table below), or the request is refused |
| `course` | yes | Programme code: `BTECH`, `MTECH`, `MCA`, `MBA`, `BPHARM`, `MPHARM`, `PHARMD`, `PHARMD_PB`, `PHD` |
| `student_roll` | yes | Hall ticket number |
| `student_name` | yes | No `|` characters |
| `email`, `mobile` | recommended | Shown on the receipt; mobile is 10 digits |
| `father_name`, `college_code`, `college_name`, `study_status`, `remarks` | optional | |
| `partner_ref` | yes | Your application number, 1–64 of `A–Z a–z 0–9 . _ / -`. Echoed back in the result. |
| `return_url` | yes | Where to send the student afterwards: `https://exams.jntugv.edu.in/...` |

Certificate fees (₹) enforced by the payment portal: OD after convocation 1500, OD before convocation 3500,
PC 250, CMM 250, Migration 600, Transcripts 1000. Some certificates are not issued for every programme (for
example, CMM is not issued for Ph.D.); those requests are refused.

Responses:

| Status | Body | Meaning |
|---|---|---|
| 201 | `{ merchantTxnId, partner_ref, amount, checkout_url, expires_at }` | Store `merchantTxnId` with your application, then redirect the student's browser to `checkout_url`. The link is valid for 15 minutes. |
| 400 | `{ code: "VALIDATION_ERROR", details: [...] }` | A field is wrong (e.g. amount does not match the certificate). |
| 401 | `{ code: "PARTNER_SIGNATURE" \| "PARTNER_TIMESTAMP" \| "PARTNER_REPLAY" \| "PARTNER_UNKNOWN" }` | Signing problem. |
| 409 | `{ code: "ALREADY_PAID", merchantTxnId }` | This `partner_ref` has already been paid. Do not ask the student to pay again. |
| 503 | `PAYMENTS_UNAVAILABLE` / `FEE_SETTLEMENT_UNAVAILABLE` | Payments are paused. Try later. |

If the link expires, call initiate again with the same `partner_ref`; a new order is created. A `partner_ref` that has
been paid once is never charged again (409).

## CPDFCI admissions portal (programme fees)

The CPDFCI admissions portal uses the same flow, signing, result and status check as above, with its own
credentials and fields.

| Item | Value |
|---|---|
| Partner ID (`X-Partner-Id`) | `CPDFCI` |
| Shared secret | Its own 64 hex characters, handed over separately. The exams secret does not work for CPDFCI. |
| Allowed return origin | `https://cpdfci.jntugv.edu.in` (any path, e.g. `/api/payments/return`) |

| Field | Value |
|---|---|
| `payment_category` | `PROGRAMME` |
| `course` | `CPDFCI` |
| `payment_subtype` | `REGISTRATION` (₹500) or `COURSE_FEE` (₹12,000); `amount` must match |
| `student_roll` | Application number, e.g. `CPDFCI-2027-0001` |
| `partner_ref` | Application number + `-REG` for registration or `-CF` for the course fee, e.g. `CPDFCI-2027-0001-REG` |
| `student_name`, `email`, `mobile` | As above |
| `college_code`, `remarks` | Optional |
| `return_url` | `https://cpdfci.jntugv.edu.in/...` |

```json
{
  "payment_category": "PROGRAMME",
  "course": "CPDFCI",
  "payment_subtype": "REGISTRATION",
  "amount": 500,
  "student_roll": "CPDFCI-2027-0001",
  "student_name": "Test Applicant",
  "email": "applicant@example.com",
  "mobile": "9876543210",
  "college_code": "VV",
  "partner_ref": "CPDFCI-2027-0001-REG",
  "return_url": "https://cpdfci.jntugv.edu.in/api/payments/return"
}
```

Each fee is a separate payment with its own `partner_ref`, so a paid registration never blocks the course fee and
neither can be charged twice (409 `ALREADY_PAID`). CPDFCI may not start certificate payments, and the exams portal may
not start CPDFCI payments (403 `PARTNER_CATEGORY`).

## 5. Result on your return URL

After SBI's response has been verified with SBI, the student's browser is redirected (HTTP 303 GET) to your
`return_url` with these query parameters added:

| Parameter | Example |
|---|---|
| `merchantTxnId` | `JNTUGV0123456789abcdef01234567` |
| `partner_ref` | your application number |
| `status` | `SUCCESS`, `FAILED`, `PENDING` or `INITIATED` (student cancelled / not completed) |
| `amount` | `250.00` |
| `atrn` | SBI ePay transaction reference (ATRN): the number that verifies the payment with SBI ePay; empty if none |
| `ts` | Unix time in seconds |
| `signature` | hex `HMAC-SHA256(secret, "<ts>.RESULT.<merchantTxnId>\|<partner_ref>\|<status>\|<amount>\|<atrn>")` |

Before trusting it: recompute the signature with a constant-time comparison, check that `ts` is recent, and that
`merchantTxnId`, `partner_ref` and `amount` match what you stored. Mark the application paid only for `SUCCESS`.

## 6. Status check (recommended)

`GET https://pay.jntugv.edu.in/api/payment/partner/status/<merchantTxnId>` with the same three signed headers (empty body).

```json
{ "merchantTxnId": "JNTUGV…", "partner_ref": "EXM-2026-000123", "status": "SUCCESS",
  "amount": "250.00", "atrn": "1234567890123", "bank_reference": "987654321098", "payment_mode": "UPI", "updated_at": "…" }
```

`atrn` is SBI ePay's transaction reference: store it and use it to verify or reconcile the payment with SBI ePay.
`bank_reference` is only the payer's bank's own number (UPI / NEFT / card reference); it is not a payment verification
number. Open orders are re-checked with SBI on each call. Use it when the student never comes back (closed the tab), and
in a daily reconciliation job for applications still unpaid.

## Example (Node.js)

```js
const crypto = require("node:crypto");
const SECRET = process.env.PAY_PORTAL_SECRET;

async function callPayPortal(method, path, payload) {
  const body = payload ? JSON.stringify(payload) : "";
  const ts = String(Math.floor(Date.now() / 1000));
  const signature = crypto.createHmac("sha256", SECRET).update(`${ts}.${method}.${path}.${body}`).digest("hex");
  const res = await fetch("https://pay.jntugv.edu.in" + path, {
    method,
    headers: { "Content-Type": "application/json", "X-Partner-Id": "EXAMS", "X-Timestamp": ts, "X-Signature": signature },
    body: body || undefined,
  });
  return { status: res.status, data: await res.json() };
}

function verifyResult(q) {
  const msg = `${q.ts}.RESULT.${q.merchantTxnId}|${q.partner_ref}|${q.status}|${q.amount}|${q.atrn}`;
  const expected = crypto.createHmac("sha256", SECRET).update(msg).digest("hex");
  return /^[a-f0-9]{64}$/.test(q.signature || "") &&
    crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(q.signature)) &&
    Math.abs(Date.now() / 1000 - Number(q.ts)) < 600;
}
```

## Example (PHP)

```php
function pay_portal($method, $path, $payload = null) {
    $body = $payload === null ? '' : json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $ts = (string) time();
    $sig = hash_hmac('sha256', "$ts.$method.$path.$body", getenv('PAY_PORTAL_SECRET'));
    $ch = curl_init('https://pay.jntugv.edu.in' . $path);
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-Partner-Id: EXAMS', "X-Timestamp: $ts", "X-Signature: $sig"],
        CURLOPT_POSTFIELDS => $body === '' ? null : $body,
    ]);
    $data = json_decode(curl_exec($ch), true);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return [$status, $data];
}

function verify_result(array $q) {
    $msg = "{$q['ts']}.RESULT.{$q['merchantTxnId']}|{$q['partner_ref']}|{$q['status']}|{$q['amount']}|{$q['atrn']}";
    $expected = hash_hmac('sha256', $msg, getenv('PAY_PORTAL_SECRET'));
    return hash_equals($expected, $q['signature'] ?? '') && abs(time() - (int) $q['ts']) < 600;
}
```

## Security notes

- Call the API only from your server. The secret must never reach the browser.
- The payment portal enforces the certificate fee itself; a changed amount is refused.
- The student pays on pay.jntugv.edu.in and SBI ePay only. The exams portal never sees card or bank details.
- Rotate the secret if it may have leaked: generate a new one (`openssl rand -hex 32`), update both servers' configuration, restart both.
