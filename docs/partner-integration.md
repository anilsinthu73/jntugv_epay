# Partner portal payments: degree certificates, special supplementary examinations and CPDFCI

For: developers of the JNTU-GV examination portal (exams.jntugv.edu.in), the Special Supplementary Examinations
portal and the CPDFCI admissions portal.

Fees are collected by the e-Payment Portal (pay.jntugv.edu.in) through SBI ePay. SBI accepts payments only from
pay.jntugv.edu.in, so the student's browser always passes through it. Your server creates the payment; the student pays
here; the result comes back to your portal. Key handling rules are in [partner-key-policy.md](partner-key-policy.md).

## Flow

```
Student            your portal (server)                   pay.jntugv.edu.in                 SBI ePay
   |  submit application  |                                     |                               |
   |--------------------->|  1. POST /api/payment/initiate      |                               |
   |                      |     (signed + encrypted) ---------->|  creates order                |
   |                      |<---- 201 (signed + encrypted) { merchantTxnId, checkout_url }       |
   |<-- 2. redirect to checkout_url                             |                               |
   |----------------------------------------------------------->|  3. student confirms, pays -->|
   |<-----------------------------------------------------------|<------ encrypted response ----|
   |                                                            |  4. verifies with SBI         |
   |<-- 5. redirect to your return_url?result=<signed + encrypted result>                       |
   |--------------------->|  6. decrypt, verify; optionally     |                               |
   |                      |     GET /api/payment/partner/status (signed) for the final word     |
```

## Keys

Public-key cryptography, standard JOSE formats (RFC 7515 JWS, RFC 7516 JWE, RFC 7518). There is no shared secret:
each side keeps its private keys on its own server and gives the other side only public keys.

| Key pair (EC P-256) | Held by | Used for |
|---|---|---|
| Your **signing** key | You (private) / us (public) | You sign every request; we verify. |
| Your **encryption** key | You (private) / us (public) | We encrypt every reply and result to you; only you can read them. |
| Our **signing** key | Us (private) / you (public) | We sign every reply and result; you verify. |
| Our **encryption** key | Us (private) / you (public) | You encrypt every request to us; only we can read it. |

Create your two key pairs on your server (never on a laptop, never by us):

```bash
for use in sign enc; do
  openssl ecparam -name prime256v1 -genkey -noout | openssl pkcs8 -topk8 -nocrypt -out $use.pem
  openssl ec -in $use.pem -pubout -out $use.pub.pem
done
chmod 600 sign.pem enc.pem
```

Send us **only** `sign.pub.pem` and `enc.pub.pem`. A private key that has left your server must be regenerated.
Our public keys are published at `https://pay.jntugv.edu.in/api/payment/partner/jwks.json` (cache them; fetch again
when you see an unknown `kid`). The key ID (`kid`) of every key is its RFC 7638 JWK thumbprint (SHA-256).

## Message format

**Your request** (`POST`): the claims below, signed (JWS), then the signed token encrypted (JWE):

| Layer | Header |
|---|---|
| JWS (inner) | `{"alg": "ES256", "kid": "<your signing key thumbprint>"}` |
| JWE (outer) | `{"alg": "ECDH-ES+A256KW", "enc": "A256GCM", "kid": "<our enc key kid from the JWKS>", "cty": "JWT"}` |

```json
{
  "iss": "<your partner ID>",
  "aud": "pay.jntugv.edu.in",
  "iat": 1797235200,
  "exp": 1797235320,
  "jti": "5b0e2a1c-9f3d-4c8e-a7b6-2d1f0e9c8b7a",
  "htm": "POST",
  "htu": "/api/payment/initiate",
  "data": { "...the request fields..." }
}
```

- `iat` within 5 minutes of our clock (keep NTP running); `exp` after `iat` and at most 5 minutes later.
- `jti` unique for every request (a UUID); a request seen before is refused (`PARTNER_REPLAY`).
- `htm` / `htu` are the HTTP method and path, so a token made for one call cannot be used for another.

Send it with `Content-Type: application/jose`, header `X-Partner-Id: <your partner ID>`, body = the compact JWE.

**Requests without a body** (status check): header `Authorization: Bearer <compact JWS>` with the same claims and no
`data` (nothing to encrypt).

**Our replies** to every request that passed the checks have `Content-Type: application/jose`: a JWE encrypted to your
encryption key, containing a JWS signed with our signing key (`kid` in its header), with claims
`{ iss: "pay.jntugv.edu.in", aud: "<your partner ID>", iat, exp, jti, purpose: "response", status: <HTTP status>, data }`.
Decrypt, verify the signature against our JWKS, then check `iss`, `aud`, `purpose` and `exp`.

**Authentication failures** are plain JSON (nothing can be encrypted to a sender we could not verify):

| HTTP | `code` | Meaning |
|---|---|---|
| 400 | `PARTNER_ENCRYPTION_REQUIRED` | Body was not `application/jose`. |
| 400 | `PARTNER_DECRYPT` | Not encrypted to our current or next encryption key, or changed in transit. |
| 401 | `PARTNER_SIGNATURE` | Signature does not match your installed public signing key(s). |
| 401 | `PARTNER_TIMESTAMP` | `iat`/`exp` missing, expired, or outside the window. |
| 401 | `PARTNER_CLAIMS` | Wrong `iss`, `aud`, `htm`/`htu`, or `jti`. |
| 401 | `PARTNER_REPLAY` | This `jti` has been used already. |
| 401 | `PARTNER_UNKNOWN` | Unknown partner ID, or your public keys are not installed. |

## Who owns the amount

**Your portal owns the fee.** You work out and validate the amount (which certificate, how many subjects, late
fees, concessions) and send it in the signed request. The payment portal does not check it against a fee table:
it takes the signed `amount` as sent (any positive INR amount, at most 2 decimals), **freezes it on the order**,
and sends exactly that amount to SBI ePay. After that nothing can change it:

- The amount, order number, `partner_ref` and test flag of an order can never be changed; to charge a different
  amount, send a new request. A new request for the same `partner_ref` cancels its earlier unpaid links.
- The student sees and pays exactly that amount on SBI's page, and SBI's double verification must report the same
  amount before the order is marked paid.
- The reply, the signed result and the status check all carry the frozen `amount`. Check it against what you
  stored before you mark the application paid.

Because only your private key can sign a request, keep it safe: a request signed with your key is charged as sent.

## 1. Create a degree certificate payment (partner `EXAMS`)

`POST https://pay.jntugv.edu.in/api/payment/initiate`. Fields in `data`:

| Field | Required | Notes |
|---|---|---|
| `payment_category` | yes | `CERTIFICATE` |
| `payment_type` | yes | `CERTIFICATE` |
| `payment_subtype` | yes | The certificate type, one of the 23 below. `CMM` is not issued for `PHD`; the others are for every course. The amount is the one your portal signs (fixed or worked out, e.g. by delayed years or number of copies) |
| `amount` | yes | The fee your portal worked out, as a JSON number (e.g. `250`); charged exactly as sent |
| `course` | yes | Programme code: `BTECH`, `MTECH`, `MCA`, `MBA`, `BPHARM`, `MPHARM`, `PHARMD`, `PHARMD_PB`, `PHD` |
| `student_roll` | yes | Hall ticket number |
| `student_name` | yes | No `\|` characters |
| `email`, `mobile` | recommended | Shown on the receipt; mobile is 10 digits. On `SUCCESS` the portal mails a payment confirmation to `email` from support.epay@jntugv.edu.in, so send the student's own address |
| `father_name`, `college_code`, `college_name`, `study_status`, `remarks` | optional | |
| `partner_ref` | yes | Your application number, 1–64 of `A–Z a–z 0–9 . _ / -`. Returned in the result. |
| `return_url` | yes | Where to send the student afterwards: `https://exams.jntugv.edu.in/...` |

Certificate types (`payment_subtype`). The name is shown on the payment page and the receipt:

| `payment_subtype` | Certificate |
| --- | --- |
| `OD_Post_Conv` | Original Degree (after convocation) |
| `OD_Pre_Conv` | Original Degree (before convocation) |
| `PC` | Provisional Certificate |
| `CMM` | Consolidated Marks Memo |
| `MIGRATION` | Migration Certificate |
| `TRANSCRIPTS` | Transcripts |
| `MOI` | Medium of Instruction Certificate |
| `INTL_VERIFICATION` | International Verification (WES/CES/ICES/IQAS/NCEES/SPANTRAN) |
| `WES_POSTAL` | Postal Charges for WES |
| `PC_CORRECTION` | Provisional Certificate Correction |
| `CMM_CORRECTION` | CMM Correction |
| `MIGRATION_CORRECTION` | Migration Certificate Name Correction |
| `OD_CORRECTION` | Original Degree Correction |
| `DUPLICATE_PC` | Duplicate Provisional Certificate |
| `SECOND_DUPLICATE_PC` | 2nd Duplicate PC onwards |
| `DUPLICATE_CMM` | Duplicate CMM |
| `SECOND_DUPLICATE_CMM` | 2nd Duplicate CMM onwards |
| `DUPLICATE_OD` | Duplicate Original Degree |
| `DUPLICATE_MIGRATION` | Duplicate Migration Certificate |
| `CERT_VERIFICATION` | Certificate Verification |
| `CGPA_PERCENTAGE` | Percentage of CGPA Certificate |
| `MARKS_MEMO_CORRECTION` | Marks Memo Corrections |
| `DUPLICATE_MARKS_MEMO` | Duplicate Marks Memo |

Your portal sets the amount for every type, including postal charges and amounts that depend on delayed years,
copies or memos; it is charged exactly as signed. A type not in this table, or `CMM` for `PHD`, is refused with
`400 VALIDATION_ERROR` on `payment_subtype`.

Reply `data` (inside the encrypted reply; `status` is the HTTP status):

| status | `data` | Meaning |
|---|---|---|
| 201 | `{ merchantTxnId, partner_ref, amount, checkout_url, expires_at }` | Store `merchantTxnId`, then redirect the student to `checkout_url` (valid 15 minutes). |
| 400 | `{ code: "VALIDATION_ERROR", details: [...] }` | A field is wrong (e.g. amount not a positive number). |
| 403 | `{ code: "PARTNER_CATEGORY" }` | This fee type is not allowed for your partner ID. |
| 409 | `{ code: "ALREADY_PAID", merchantTxnId }` | This `partner_ref` is already paid. Do not ask the student to pay again. |
| 503 | `{ code: "PAYMENTS_UNAVAILABLE" \| "FEE_SETTLEMENT_UNAVAILABLE" }` | Payments are paused or not yet enabled. Try later. |

If the link expires, call initiate again with the same `partner_ref`; a new order is created. A `partner_ref` paid once
is never charged again (409).

## CPDFCI admissions portal (programme fees)

The CPDFCI admissions portal uses the same flow, keys, message format, result and status check as above, with its own
credentials and fields.

| Item | Value |
|---|---|
| Partner ID (`X-Partner-Id`) | `CPDFCI` |
| Keys | Its own two key pairs (see Keys). Another partner's keys do not work for CPDFCI. |
| Allowed return origin | `https://cpdfci.jntugv.edu.in` (any path, e.g. `/api/payments/return`) |

| Field | Value |
|---|---|
| `payment_category` | `PROGRAMME` |
| `course` | `CPDFCI` |
| `payment_subtype` | `REGISTRATION` or `COURSE_FEE` (currently ₹500 and ₹12,000); `amount` is the fee you charge |
| `student_roll` | Application number, e.g. `CPDFCI-2027-0001` |
| `partner_ref` | Application number + `-REG` for registration or `-CF` for the course fee, e.g. `CPDFCI-2027-0001-REG` |
| `student_name`, `email`, `mobile` | As above |
| `college_code`, `remarks` | Optional |
| `return_url` | `https://cpdfci.jntugv.edu.in/...` |

`data` claim:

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

## Special Supplementary Examinations portal (examination fees)

The Special Supplementary Examinations application portal (`https://exams.jntugv.edu.in/specialsupple/apply`) uses
the same flow, keys, message format, result and status check as above, with its own credentials and fields. Your
portal sets the fee (currently ₹7,500 per subject or project).

| Item | Value |
|---|---|
| Partner ID (`X-Partner-Id`) | `SPLSUPPLE` |
| Keys | Its own two key pairs (see Keys). Another partner's keys do not work. |
| Allowed return origin | `https://exams.jntugv.edu.in` (any path, e.g. `/specialsupple/payment/result`) |

| Field | Value |
|---|---|
| `payment_category` | `SPECIAL_SUPPLEMENTARY` |
| `payment_subtype` | `SUBJECT` or `PROJECT` |
| `subject_count` | Number of subjects (or projects) applied for, 1–20, as a JSON number |
| `amount` | The fee your portal worked out for this application, charged exactly as sent |
| `regulation` | `R09`, `R13`, `R16`, `R19`, `R20`, `R23` or `PCI` |
| `course` | `MTECH`, `MBA`, `MCA`, `MPHARM`, `PHARMD`, `PHARMD_PB`, and `BTECH` / `BPHARM` when UG is open |
| `student_roll` | Hall ticket number |
| `partner_ref` | Your application number (one payment per application; a paid one is never charged again) |
| `student_name`, `email`, `mobile` | As above |
| `college_code`, `college_name`, `remarks` | Optional |
| `return_url` | `https://exams.jntugv.edu.in/...` |

`data` claim:

```json
{
  "payment_category": "SPECIAL_SUPPLEMENTARY",
  "payment_subtype": "SUBJECT",
  "subject_count": 3,
  "amount": 22500,
  "regulation": "R20",
  "course": "MTECH",
  "student_roll": "22VV1D5801",
  "student_name": "Test Candidate",
  "email": "candidate@example.com",
  "mobile": "9876543210",
  "college_code": "VV",
  "partner_ref": "SPL-2026-000045",
  "return_url": "https://exams.jntugv.edu.in/specialsupple/payment/result"
}
```

Payments settle to the Examination account. Each partner may start only its own fee category (403
`PARTNER_CATEGORY` otherwise).

## Test payments (Rs.1 to Rs.10)

While a partner's test period is switched on (ask the Software Development Cell; it has an end date), a request
may pay a small real amount instead of the fee, to test the whole flow end to end with SBI:

```json
{ "...": "all the usual fields, valid as in production",
  "test_payment": true,
  "amount": 1 }
```

- `amount` must be 1 to 10 INR (a number, at most 2 decimals). Every other field is checked exactly as in
  production, including `subject_count`, `regulation` and `course`.
- The reply carries `"test": true` and `"test_until"`. The signed result and status checks carry `"test": true`.
- **Never mark a real application paid from a result with `"test": true`.** A successful test payment does not
  count as paying the application: the real payment for the same application number is still accepted.
- Outside the test period, `test_payment: true` is refused with `403 PARTNER_TEST_DISABLED`.
- During a pilot the portal may limit test payments to named roll numbers. A test payment for any other
  `student_roll` is then refused with `403 PARTNER_TEST_ROLL`; real payments are not affected.
- **Without `"test_payment": true`, a small amount is a real payment of that amount**, recorded and reported as a
  fee payment. Always send the flag when you test.
- A test payment is real SBI money, so the University keeps it for reconciliation, marked as a test: its
  receipt page reads "TEST PAYMENT – not a fee receipt", and it is left out of the University's fee totals.

## 5. Result on your return URL

After SBI's response has been verified with SBI, the student's browser is redirected (HTTP 303 GET) to your
`return_url` with one parameter: `?result=<compact JWE>`. The browser can neither read nor change it.
Decrypt and verify it as a reply, with `purpose: "result"` (valid 15 minutes). Its `data`:

| Field | Example |
|---|---|
| `merchantTxnId` | `JNTUGV0123456789abcdef01234567` |
| `partner_ref` | your application number |
| `status` | `SUCCESS` (paid), `PENDING` (SBI still confirming: check again), or not paid: `FAILED`, `CANCELLED` (student pressed cancel, here or at SBI), `EXPIRED` (never completed). See [payment lifecycle policy](payment-lifecycle-policy.md). |
| `amount` | `250.00`: the fee, which is what the University receives |
| `atrn` | SBI ePay transaction reference (ATRN): the number that verifies the payment with SBI ePay; empty if none |
| `payment_mode` | SBI pay mode: `UPI`, `NB` (net banking), `DC` / `CC` (debit / credit card), ...; `null` if not paid |
| `paid_at` | SBI's transaction date and time, India time, e.g. `2026-12-16 10:28:15`; `null` if unknown |
| `transaction_charge` | SBI ePay's transaction charge, e.g. `0.01`; `0.00` when there is none |
| `gst_on_charge` | GST on that charge, e.g. `0.00` |
| `total_charges` | `transaction_charge` + `gst_on_charge` |
| `charges_paid_by` | `STUDENT` (added to what the student paid), `UNIVERSITY` (borne by the University: UPI ₹5 above ₹2,000), or `null` (no charge) |
| `total_paid` | What the student paid in all: `amount` + `total_charges` when `charges_paid_by` is `STUDENT`, otherwise `amount` |
| `settlement` | Whether SBI has settled the money to the University's account; `null` unless `status` is `SUCCESS`. See "Settlement" in section 6. |

**Printing your receipt.** Show the fee (`amount`), the transaction charge and GST, and the total paid (`total_paid`),
with `atrn` and `paid_at`. SBI charges depend on how the student paid: plain UPI up to ₹2,000 and RuPay debit cards are
free; net banking, cards, and a RuPay credit card or credit line on UPI (for example through the CRED app, 1.25%) are
charged to the student. So a ₹1.00 fee paid by credit line on UPI shows `transaction_charge` `0.01`, `total_paid`
`1.01`, which matches the amount in the student's UPI app and in SBI's mail. The amounts come from SBI's verified
response; never compute them yourself. Mark the application paid on `amount`, not `total_paid`.

Then check that `merchantTxnId`, `partner_ref` and `amount` match what you stored, and that the result's `jti` has not
been used before (store it). Mark the application paid only for `SUCCESS`.

## 6. Status check (recommended)

`GET https://pay.jntugv.edu.in/api/payment/partner/status/<merchantTxnId>` with `X-Partner-Id` and
`Authorization: Bearer <JWS>` (claims with `htm: "GET"`, `htu: "/api/payment/partner/status/<merchantTxnId>"`).
The encrypted reply's `data`:

```json
{ "merchantTxnId": "JNTUGV0123456789abcdef01234567", "partner_ref": "EXM-2026-000123", "status": "SUCCESS",
  "amount": "250.00", "atrn": "1234567890123", "bank_reference": "987654321098", "payment_mode": "UPI",
  "paid_at": "2026-12-14 15:35:00", "transaction_charge": "0.00", "gst_on_charge": "0.00", "total_charges": "0.00",
  "charges_paid_by": null, "total_paid": "250.00",
  "settlement": { "settled": false, "paid_out": false, "category": "IN_PROCESS", "stage": "CLEARING", "label": "In clearing",
                  "bank_description": "Payment In Clearing", "last_checked_at": "2026-12-15T21:30:00.000Z" },
  "updated_at": "2026-12-15T21:30:00.000Z" }
```

The charge fields mean the same as in the result (section 5). `atrn` is SBI ePay's transaction reference: store it and use it to verify or reconcile the payment with SBI ePay.
`bank_reference` is only the payer's bank's own number (UPI / NEFT / card reference), not a verification number. Open
orders are re-checked with SBI, at most once per order every 30 seconds: a call in between is answered with what the
portal already holds (kept current by SBI's notifications and the portal's own checks), so polling more often than every
30 seconds gains nothing. Use it when the student never comes back, and in a daily reconciliation job.

### Settlement

`settlement` tells you whether SBI has settled the payment to the University's bank account. It is `null` unless
`status` is `SUCCESS`. The same order once SBI has paid it out:

```json
"settlement": { "settled": true, "paid_out": true, "category": "PAID_OUT", "stage": "PAID_OUT", "label": "Paid out",
                "bank_description": "Transaction Paid Out", "last_checked_at": "2026-12-17T21:30:00.000Z" }
```

| `stage` | `settled` | `paid_out` | `category` | Meaning |
|---|---|---|---|---|
| `SUCCESSFUL` | `false` | `false` | `IN_PROCESS` | Paid; SBI has not started clearing it yet |
| `CLEARING` | `false` | `false` | `IN_PROCESS` | In SBI's clearing (normally 1 to 3 working days) |
| `HOLD` | `false` | `false` | `IN_PROCESS` | Held by SBI for a risk check; the University takes it up with SBI |
| `SIGHTED` | `false` | `false` | `IN_PROCESS` | Matched by SBI in reconciliation |
| `SETTLED` | `true` | `false` | `AWAITING_PAYOUT` | Settled by SBI; the payout to the University's account is still to come |
| `PAID_OUT` | `true` | `true` | `PAID_OUT` | Paid out to the University's account |
| `OTHER` | `false` | `false` | `IN_PROCESS` | A stage SBI has not described to us; `label` carries SBI's words |
| `null` | `false` | `false` | `IN_PROCESS` | SBI has given no stage yet |

`paid_out` and `category` were added on 2 Jan 2027; `settled` keeps its meaning (settled or paid out).

`bank_description` is SBI's own wording; `last_checked_at` is when this portal last asked SBI. The portal asks SBI
about every paid order not yet paid out every 2 hours for 10 days, and again on your status call when the last check
is more than an hour old. Calling more often than hourly returns the same answer.

**How to use it:**

1. **Confirm the application when `status` is `SUCCESS`.** The payment has already been verified with SBI by ATRN,
   order and amount. Do not wait for `settled`: settlement takes working days and is the University's reconciliation
   with SBI, not proof that the student paid.
2. **Record the settlement for your books.** A daily job may call this endpoint for paid orders whose `paid_out` is
   `false` and store the stage when it turns `true`.
3. **Withdraw the confirmation only when `status` becomes `REFUNDED`** (SBI reversed the payment); ask the student
   to pay again. A `HOLD` stage or a slow settlement does not change the application: the University handles it with
   SBI and tells you if anything is needed.

## 7. Server-to-server notification (recommended)

The browser result (section 5) is lost if your server is down when the student comes back, or the student closes
the tab. So this portal can also send every final result to your server directly, and keeps trying until you
confirm it. Tell the SDC the HTTPS address to use; it is set as `PARTNER_<ID>_NOTIFY_URL` (HTTPS only).

For each of your orders that reaches `SUCCESS`, `FAILED` or `EXPIRED`:

```
POST <your notify URL>
Content-Type: application/jose
X-Partner-Notification-Id: 1234          (the same on every retry of one notification)
User-Agent: pay.jntugv.edu.in notifier

<compact JWE>
```

Decrypt and verify the body exactly like the browser result, with `purpose: "notification"` (valid 15 minutes from
each attempt). Its `data` has the same fields as the result in section 5.

- Answer **2xx** (an empty `204` is fine) once you have stored it. Anything else, a redirect, or no answer within
  **10 seconds** is retried after 1, 5, 15 and 30 minutes, then 1, 2, 4, 8 and 12 hours (about 28 hours in all).
- Process it **idempotently**, keyed on `merchantTxnId` + `status`: a retry can arrive after you already handled it,
  and the same order can reach you both in the browser and here. Check `merchantTxnId`, `partner_ref` and `amount`
  against what you stored, and mark the application paid only for `SUCCESS` without `test: true`.
- An order can, rarely, move on after a final status (for example a late bank confirmation turns `EXPIRED` into
  `SUCCESS`); you then get a second notification with the new status. The latest one wins.
- Calls come from the pay.jntugv.edu.in server. If your firewall restricts callers, ask the SDC for its address.
- Keep the daily status-check reconciliation (section 6) anyway: it covers anything that was given up.

## Example (Python, `pip install jwcrypto requests`)

Tested against the live API.

```python
"""Partner client for pay.jntugv.edu.in (Python 3, pip install jwcrypto requests)."""
import json, time, uuid
import requests
from jwcrypto import jwk, jws, jwe
from jwcrypto.common import json_encode

PAY = "https://pay.jntugv.edu.in"
AUDIENCE = "pay.jntugv.edu.in"
PARTNER_ID = "SPLSUPPLE"                      # your partner ID
SIGN_KEY = jwk.JWK.from_pem(open("keys/sign.pem", "rb").read())   # your private keys: never leave this server
ENC_KEY = jwk.JWK.from_pem(open("keys/enc.pem", "rb").read())

_pay_keys = {}
def pay_keys(refresh=False):
    """This portal's public keys (cache them; refresh when a kid is unknown)."""
    if refresh or not _pay_keys:
        jwks = requests.get(PAY + "/api/payment/partner/jwks.json", timeout=10)
        jwks.raise_for_status()
        _pay_keys.clear()
        for k in jwks.json()["keys"]:
            _pay_keys.setdefault(k["use"], []).append(jwk.JWK(**k))
    return _pay_keys

def _signed(method, path, data=None):
    now = int(time.time())
    claims = {"iss": PARTNER_ID, "aud": AUDIENCE, "iat": now, "exp": now + 120, "jti": str(uuid.uuid4()),
              "htm": method, "htu": path}
    if data is not None:
        claims["data"] = data
    token = jws.JWS(json.dumps(claims).encode())
    token.add_signature(SIGN_KEY, alg="ES256", protected=json_encode({"alg": "ES256", "kid": SIGN_KEY.thumbprint()}))
    return token.serialize(compact=True)

def open_message(text, purpose):
    """Decrypt with your key, verify this portal's signature, check the claims. Returns the claims."""
    outer = jwe.JWE()
    outer.deserialize(text, key=ENC_KEY)
    inner = jws.JWS()
    inner.deserialize(outer.payload.decode())
    kid = inner.jose_header.get("kid")
    keys = [k for k in pay_keys()["sig"] if k.get("kid") == kid] or [k for k in pay_keys(refresh=True)["sig"] if k.get("kid") == kid]
    if not keys:
        raise ValueError("unknown signing key")
    inner.verify(keys[0], alg="ES256")
    claims = json.loads(inner.payload)
    now = int(time.time())
    if claims["iss"] != AUDIENCE or claims["aud"] != PARTNER_ID or claims["purpose"] != purpose or claims["exp"] < now:
        raise ValueError("claims do not match")
    return claims

def initiate(fields):
    path = "/api/payment/initiate"
    enc = pay_keys()["enc"][0]
    body = jwe.JWE(_signed("POST", path, fields).encode(),
                   protected=json_encode({"alg": "ECDH-ES+A256KW", "enc": "A256GCM", "kid": enc.get("kid"), "cty": "JWT"}))
    body.add_recipient(enc)
    r = requests.post(PAY + path, data=body.serialize(compact=True), timeout=15,
                      headers={"X-Partner-Id": PARTNER_ID, "Content-Type": "application/jose"})
    if not r.headers.get("Content-Type", "").startswith("application/jose"):
        raise RuntimeError(f"{r.status_code} {r.text}")       # authentication errors are plain JSON
    claims = open_message(r.text, "response")
    return claims["status"], claims["data"]

def status(merchant_txn_id):
    path = f"/api/payment/partner/status/{merchant_txn_id}"
    r = requests.get(PAY + path, timeout=15,
                     headers={"X-Partner-Id": PARTNER_ID, "Authorization": "Bearer " + _signed("GET", path)})
    if not r.headers.get("Content-Type", "").startswith("application/jose"):
        raise RuntimeError(f"{r.status_code} {r.text}")
    claims = open_message(r.text, "response")
    return claims["status"], claims["data"]

def read_result(result_param):
    """The ?result= value on your return URL. Store claims['jti'] and refuse it if seen again."""
    return open_message(result_param, "result")["data"]

def read_notification(body: bytes):
    """Body of a POST to your notify URL (section 7). Store it keyed on merchantTxnId + status, then answer 204."""
    return open_message(body.decode("ascii").strip(), "notification")["data"]
```

## Example (Node.js, `npm install jose`)

```js
const fs = require("node:fs");
const { createPrivateKey, randomUUID } = require("node:crypto");
const jose = require("jose");

const PAY = "https://pay.jntugv.edu.in";
const PARTNER_ID = "EXAMS";
const signKey = createPrivateKey(fs.readFileSync("keys/sign.pem"));   // never leaves this server
const encKey = createPrivateKey(fs.readFileSync("keys/enc.pem"));
const te = new TextEncoder(), td = new TextDecoder();

async function payKeys() {                                            // cache; refetch on unknown kid
  const { keys } = await (await fetch(`${PAY}/api/payment/partner/jwks.json`)).json();
  const sig = keys.find(k => k.use === "sig"), enc = keys.find(k => k.use === "enc");
  return { sig: await jose.importJWK(sig, "ES256"), enc: await jose.importJWK(enc, "ECDH-ES+A256KW"), encKid: enc.kid };
}

async function signed(method, path, data) {
  const iat = Math.floor(Date.now() / 1000);
  const claims = { iss: PARTNER_ID, aud: "pay.jntugv.edu.in", iat, exp: iat + 120, jti: randomUUID(), htm: method, htu: path };
  if (data) claims.data = data;
  return new jose.CompactSign(te.encode(JSON.stringify(claims))).setProtectedHeader({ alg: "ES256" }).sign(signKey);
}

async function openMessage(jwe, purpose, keys) {
  const { plaintext } = await jose.compactDecrypt(jwe, encKey);
  const { payload } = await jose.compactVerify(td.decode(plaintext), keys.sig, { algorithms: ["ES256"] });
  const claims = JSON.parse(td.decode(payload));
  if (claims.iss !== "pay.jntugv.edu.in" || claims.aud !== PARTNER_ID || claims.purpose !== purpose
      || claims.exp < Date.now() / 1000) throw new Error("claims do not match");
  return claims;
}

async function initiate(fields) {
  const keys = await payKeys();
  const body = await new jose.CompactEncrypt(te.encode(await signed("POST", "/api/payment/initiate", fields)))
    .setProtectedHeader({ alg: "ECDH-ES+A256KW", enc: "A256GCM", kid: keys.encKid, cty: "JWT" }).encrypt(keys.enc);
  const res = await fetch(`${PAY}/api/payment/initiate`, {
    method: "POST", headers: { "X-Partner-Id": PARTNER_ID, "Content-Type": "application/jose" }, body,
  });
  if (!res.headers.get("content-type")?.startsWith("application/jose")) throw new Error(await res.text());
  const claims = await openMessage(await res.text(), "response", keys);
  return { status: claims.status, data: claims.data };   // 201: redirect the student to data.checkout_url
}

// On your return URL: const data = (await openMessage(req.query.result, "result", await payKeys())).data;
```

PHP: use `web-token/jwt-framework` (JWS ES256, JWE ECDH-ES+A256KW / A256GCM) with the same headers and claims. Check
your implementation against the live API with your test keys before go-live.

## Network allowlist (your server's address)

Besides the signature, the payment portal can accept your API calls only from your own servers. It checks the
public IP address of **the machine that makes the API call** (your backend server, as our web server sees it).
That is not necessarily the address your website's name points to: a server behind a NAT, a load balancer or a
cloud outbound gateway calls from that gateway's address.

- Send the Software Development Cell the public outgoing IPv4/IPv6 addresses (or CIDR ranges) of every server
  that calls `/api/payment/initiate` or the status check, in production **and** while testing. Find one with
  `curl -4 https://ifconfig.me` run on that server.
- Calls from other addresses are first only logged; once your addresses are confirmed they are refused with
  `403 PARTNER_SOURCE_IP`. Tell us before you move servers or change providers.
- Students' browsers are never checked: they open `checkout_url` from anywhere. Your `return_url` must still be
  on your registered HTTPS origin.

## Security notes

- Call the API only from your server. Private keys never reach the browser, Git, email or logs.
- Your portal owns and validates the fees; the payment portal charges the signed amount and freezes it on the
  order. Anyone holding your private signing key could start payments of any amount: protect and rotate it.
- The student pays on pay.jntugv.edu.in and SBI ePay only. Your portal never sees card or bank details.
- Rotation and revocation: see [partner-key-policy.md](partner-key-policy.md).
