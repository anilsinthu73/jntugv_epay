# Payment lifecycle policy: cancelled, abandoned and pending payments

Applies to every payment on pay.jntugv.edu.in: this portal's own forms and orders started by partner portals
(Examination portal, Special Supplementary portal, CPDFCI portal).

## 1. Payment statuses

| Status | Meaning | Final? |
|---|---|---|
| `INITIATED` | Order created; the student has not finished at SBI yet | No |
| `PENDING` | SBI has the payment but has not confirmed it | No |
| `SUCCESS` | SBI confirmed the payment | Yes (only a refund changes it) |
| `FAILED` | SBI reported the payment failed | Closed* |
| `CANCELLED` | The student cancelled: "Cancel" on our payment page, or cancel / back on the SBI page (SBI `ABORT`) | Closed* |
| `EXPIRED` | Started but never paid: the student went back, closed the tab or left, and SBI has no record of the order | Closed* |
| `REFUNDED` | Refunded by SBI | Yes |

SBI stages of a successful payment (confirmed by SBI ePay, Dec 2026). SBI returns status `SUCCESS` with one of these
descriptions; all are successful payments and the portal stores them as `SUCCESS`. The description is kept with the
order and shown in the admin panel and the CSV as "SBI stage".

| SBI status description | Meaning |
|---|---|
| Payment In Clearing | Successful; comes right after payment success, settlement under way |
| Transaction Hold | Successful; held because of high risk specified by RFC |
| Payment Sighted | Successful; reconciliation files received from the gateway the day after the transaction |
| Transaction Settled | Successful; settled |
| Transaction Paid Out | Successful; paid out |

\* A closed order is never charged again from its link. If SBI later reports it as paid (`SUCCESS`) or refunded,
that status is applied, so money can never go unrecorded. No other change reopens it.

Every status change comes from SBI's own records (double verification, status query), except two that
happen on this portal: `CANCELLED` when the student presses Cancel and SBI has no record of the order,
and `EXPIRED` from the sweep below.

## 2. What happens when the student…

| The student… | What the portal does | Status |
|---|---|---|
| Presses **Cancel and go back** on our payment page | Asks SBI first. If SBI has no record, the order is closed and the student goes back to the partner portal with a signed result | `CANCELLED` |
| Presses cancel / back **on the SBI page** | SBI returns the student to us; we verify with SBI | `CANCELLED` (SBI `ABORT`) or `FAILED` |
| Uses the **browser back button**, closes the tab, loses connection | Nothing is sent to us. The sweep closes the order after the link window | `EXPIRED` |
| Starts again from the partner portal for the **same application** | The new link replaces the earlier unpaid ones, so only one can be paid | earlier ones `CANCELLED` |
| Pays in one tab and cancels in another | SBI's record wins | `SUCCESS` |

Payment links are valid for **15 minutes**. An expired link shows "This payment link has expired" and the student
starts again from the partner portal.

## 3. The sweep (server and database load)

A background job in the payment server, one run at a time:

| Setting (`backend/.env`) | Default | Meaning |
|---|---|---|
| `PAYMENT_SWEEP` | on | `off` stops the job |
| `PAYMENT_SWEEP_INTERVAL_MINUTES` | 5 | How often it runs |
| `PAYMENT_SWEEP_BATCH` | 25 | Orders checked with SBI per run, oldest first, 1 second apart |
| `PAYMENT_OPEN_MINUTES` | 30 | An `INITIATED` order is checked only after this (never under 20; the link lasts 15) |
| `PAYMENT_PENDING_RECHECK_DAYS` | 7 | `PENDING` orders are re-checked with SBI until this age |
| `ABANDONED_ORDER_RETENTION_DAYS` | not set | Deletion of abandoned orders (section 4); not set = keep |

Each run:

1. `INITIATED` orders past the window are checked with SBI: SBI's status is applied; **"No Records Found" → `EXPIRED`**.
2. `PENDING` orders are re-checked with SBI. Older than the re-check period, they are counted in the log as
   needing manual reconciliation with SBI; they are never closed automatically.
3. If SBI cannot be reached, the order is left as it is and tried again an hour later.

At the defaults this is at most 300 SBI status queries an hour, one database query per run, and one summary log
line (`payment.sweep.completed`) only when something was checked. The `(status, createdAt)` index keeps the
query cheap as the table grows.

## 4. Keeping and deleting records

| Orders | Kept |
|---|---|
| `SUCCESS`, `REFUNDED`, `FAILED`, `PENDING` | Always (financial records; never deleted by the portal) |
| `CANCELLED`, `EXPIRED` **with** an SBI reference (ATRN) | Always (SBI has a record) |
| `CANCELLED`, `EXPIRED` **without** an SBI reference | Until `ABANDONED_ORDER_RETENTION_DAYS` after closing, if set (minimum 30); otherwise always |

Deletion removes the order and its fee-detail row, at most 500 per run. Recommended setting: **180** days, once the
Finance section agrees. Database backups follow the server's own backup policy.

## 5. Partner portals

The signed result on the partner's `return_url` and the signed status check can now carry `CANCELLED` and
`EXPIRED` besides `SUCCESS`, `FAILED`, `PENDING`, `INITIATED` and `REFUNDED`.

- Treat `CANCELLED`, `EXPIRED` and `FAILED` as **not paid**: let the student start again (a new request for the
  same application number gets a new link and closes the old ones).
- Mark an application paid only on `SUCCESS`.
- Keep checking `PENDING` with the status API; do not ask the student to pay again.

## 6. Responsibilities

| Who | Does |
|---|---|
| Software Development Cell | Runs the sweep, watches `payment.sweep.completed` and `payment.sweep.check_failed` in the logs, reconciles stale `PENDING` orders with SBI |
| Finance / Accounts | Decides the retention period for abandoned orders; reconciles settlements |
| Partner portal teams | Handle `CANCELLED` / `EXPIRED` as unpaid and let the student retry |
