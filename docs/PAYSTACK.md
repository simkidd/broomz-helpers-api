# Paystack integration

Amounts are in **kobo** and currency is always `NGN`. Test vs live mode is decided by the key: `sk_test_…` or `sk_live_…` (`GET /admin/payments/provider-status` and `/health` show which).

## Environment
| Variable | Notes |
|---|---|
| `PAYSTACK_SECRET_KEY` | Required for payments. Server-side only; never returned by any endpoint. |
| `PAYSTACK_CALLBACK_URL` | Optional. Defaults to `${FRONTEND_URL}/booking/confirmation`. `?booking=<reference>` is appended; Paystack adds `trxref`/`reference`. |
| `PAYSTACK_BASE_URL` | Optional (used by the tests to point at a fake server). |

## Flow
1. Admin approves a booking with a quotation (`POST /admin/bookings/:id/approve`) → `AWAITING_PAYMENT`, customer receives a payment request.
2. Frontend calls `POST /payments/initialize` `{ bookingReference, contact, type }` — `type` ∈ `DEPOSIT | FULL | BALANCE`, offered in the booking's `paymentOptions`. **The amount is never accepted from the client** (extra fields are rejected); it is derived from the approved quotation. Returns `authorizationUrl` → redirect the customer.
3. Customer pays; Paystack redirects to the callback URL.
4. Frontend calls `GET /payments/verify/:reference`. The server calls Paystack's verify API and records the result. The browser's redirect is **not** treated as proof of payment.
5. Independently, Paystack posts `charge.success` to `POST /api/v1/paystack/webhook`. The server checks the signature, then **re-verifies with Paystack** before recording.
6. On success: payment row `SUCCESS`, `amountPaidKobo` increases, and an `AWAITING_PAYMENT` booking becomes `CONFIRMED` once the deposit (or full amount) is covered. Payment-confirmation (and booking-confirmed) notifications go out.

## Guarantees
* **Signature:** HMAC-SHA512 of the raw body with the secret key, compared in constant time. Invalid → `401`.
* **Idempotency:** each webhook event is stored under a unique `(provider, eventKey)`; duplicates and concurrent deliveries are processed once. The payment row is locked (`SELECT … FOR UPDATE`) while applied, so webhook + redirect verification racing each other cannot double-count. `paystackTransactionId` is unique.
* **Amount check:** if Paystack reports a different amount/currency/reference than the payment we created, the payment is marked `FAILED`, the booking is untouched, and `payment.amount_mismatch` is audit-logged.
* **Unpaid ≠ failed:** Paystack reports not-yet-paid transactions as `abandoned`; these stay `PENDING` so a customer still on checkout isn't penalised.
* **Re-click safety:** repeating `initialize` within 15 minutes returns the same open checkout.
* **Odd cases are flagged, not hidden:** payment on a cancelled booking (`payment.received_on_closed_booking`) or above the quote (`payment.overpaid`) is recorded and audit-logged for manual refund.

## Refunds
`POST /admin/payments/:id/refunds` `{ amountKobo?, reason }` (Admin+) calls Paystack's refund API and creates a `PENDING` refund. The `refund.processed` / `refund.failed` webhooks finalise it, update the payment (`PARTIALLY_REFUNDED` / `REFUNDED`) and booking totals. Over-refunds are rejected.

## Setup checklist
1. Paystack Dashboard → Settings → API Keys & Webhooks: copy the **test** secret key into `PAYSTACK_SECRET_KEY`.
2. Set **Webhook URL** to `https://<your-api-host>/api/v1/paystack/webhook` (test and live have separate settings).
3. Make a test booking, approve it with a quote, pay with a [Paystack test card](https://paystack.com/docs/payments/test-payments/).
4. Go live: swap in the `sk_live_` key and the live webhook URL. No code changes.
