# Payment API

All routes are under `/api/payment`. Use HTTPS and the same origin for the portal and API.

| Method and route | Contract |
| --- | --- |
| POST /initiate | Live SBI only; requires PAYMENTS_ENABLED=true. Validates the fee payload and returns the hosted form action, fields and merchant order reference. Sets an HttpOnly receipt permission cookie. GET returns 405. |
| POST /callback or /sbipush-response | Bank notification. A reference triggers an independent SDK inquiry. Incoming status is never proof of payment. |
| GET or POST /return | Resolves the order, requests verification and redirects to the frontend using only the merchant reference. |
| GET /status/:merchantTxnId or /payment-response/:merchantTxnId | Requires the matching receipt cookie. Returns a minimal order summary. |
| GET /history/:studentRoll | Retired public roll-number lookup. Returns 403. The history page lists references created in this browser tab and opens individually authorised receipts. |

A failed inquiry does not settle the order. Reconcile unresolved orders with Finance before asking the payer to retry. Historical receipts without a receipt cookie require assisted lookup. The generic decryption endpoint and public bank-inquiry endpoint have been retired.
