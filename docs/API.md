# Flight Booking Service API

Direct base URL: `http://localhost:4000`; service prefix `/api/v1`. Through the
Gateway, prefix API paths with `/bookingService`. Protected Gateway routes
require `x-access-token`; the Gateway overwrites `x-user-id` from the verified
JWT. Keep the direct service port private.

Booking response envelopes contain `success`, `message`, and `data`; error
responses use `success: false` and a message. Recovery responses may omit
`message` and `error`. Error codes below are emitted by the controller/service
unless Gateway auth rejects the request first.

## Root, bookings, and payments

| Method and route | Auth | Request | Success response | Error codes |
|---|---|---|---|---|
| `GET /` | Public | None | `200` plain-text service greeting | — |
| `GET /api/v1/bookings` | Customer JWT | None | `200`, `data` is the customer's bookings with flight details | `401`, `500` |
| `GET /api/v1/bookings/:id` | Customer JWT; owner checked | None | `200`, booking with flight and latest refund details | `400` invalid ID; `401`; `404` missing/not owned; `500` |
| `GET /api/v1/bookings/admin` | Admin JWT | None | `200`, all booking rows | `401`, `403`, `500` |
| `POST /api/v1/bookings` | Customer JWT | Header `x-idempotency-key` (8–120 safe characters); JSON `{ "flightId": 1, "noOfSeats": 1, "passengerDetails": [{ "fullName": "…", "email": "…", "phone": "…" }] }` | `200`, created/resumed booking | `400` invalid key/passengers/seat count; `401`; `409` key reused with different data, expired request, or schedule conflict; `500` |
| `POST /api/v1/bookings/:id/cancel` | Customer JWT; owner checked | None | `200`, updated booking with refund summary | `400` invalid ID; `401`; `404` missing/not owned; `409` ineligible booking/refund state; `500` or `502` provider failure |
| `POST /api/v1/bookings/payments/order` | Customer JWT | Header `x-idempotency-key`; JSON `{ "bookingId": 123 }` | `201`, `{ paymentAttemptId, razorpayOrderId, amount, currency, keyId }` (`amount` is paise) | `400` invalid ID/key; `401`; `404` not owned/not found; `409` invalid state/conflicting attempt; `422` invalid amount; `502` Razorpay failure; `503` missing credentials |
| `POST /api/v1/bookings/:id/payments/verify` | Customer JWT; owner checked | `{ "razorpay_order_id": "order_…", "razorpay_payment_id": "pay_…", "razorpay_signature": "…" }` | `200` captured; `202` not captured yet; both return payment/booking data | `400` malformed values or invalid signature; `401`; `404`; `409` failed/late/mismatched payment; `502` provider verification failure |
| `POST /webhooks/razorpay` | Public provider callback; signature required | Raw JSON body; headers `X-Razorpay-Signature`, `x-razorpay-event-id` | `200` `{ success, message, data }`; duplicate event is reported as processed | `400` invalid signature/body/event; `404` unmatched payment; `409` mismatched state/amount; `500` processing failure; `503` missing webhook secret |

Booking creation needs one passenger entry per seat. Passenger names are
1–120 characters; email and phone are validated by the controller.

## Customer recovery

| Method and route | Auth | Request | Success response | Error codes |
|---|---|---|---|---|
| `GET /api/v1/recovery-cases` | Customer JWT | None | `200` customer cases with booking, alternatives, audit, and recovery details | `401`, `500` |
| `GET /api/v1/recovery-cases/:id` | Customer JWT; owner checked | None | `200` one enriched case | `400` invalid ID; `401`; `404` missing/not owned; `500` |
| `POST /api/v1/recovery-cases/:id/approve` | Customer JWT; owner checked | Header `x-idempotency-key`; `{ "alternativeId": 1 }` | `202`, case/rebooking result | `400` invalid ID/alternative/key; `401`; `404`; `409` expired/unavailable/state conflict; `503` saga failure |
| `POST /api/v1/recovery-cases/:id/decline` | Customer JWT; owner checked | Header `x-idempotency-key`; no body | `200`, updated case | `400` invalid ID/key; `401`; `404`; `409` state conflict; `500` |
| `POST /api/v1/recovery-cases/:id/retry` | Customer JWT; owner checked | None | `202`, case/rebooking result | `400` invalid ID; `401`; `404`; `409` not retryable; `503` saga failure |

## Admin recovery operations

All routes below require an admin JWT through the Gateway.

| Method and route | Request | Success response | Error codes |
|---|---|---|---|
| `GET /api/v1/recovery-operations` | Optional query: `status`, `disruptionId`, `from`, `to` | `200`, filtered cases with alternatives, booking, audit, and attempt | `401`, `403`, `500` |
| `GET /api/v1/recovery-operations/summary` | Same optional filters | `200`, `{ affectedPassengers, recoveryCases, awaitingApproval, successfulRebookings, failedRebookings, activeRebookings }` | `401`, `403`, `500` |
| `POST /api/v1/recovery-operations/:id/retry` | No body | `202`, case/rebooking result | `401`, `403`, `404`, `409`, `503` |
| `POST /api/v1/recovery-operations/:id/assign-alternative` | `{ "flightId": 123, "reason": "…" }`; reason at least five characters | `200`, updated case with alternatives and audit | `400`, `401`, `403`, `404`, `409`, `500` |
| `POST /api/v1/recovery-operations/:id/override` | `{ "action": "close", "reason": "…" }` or `{ "action": "approve_rebooking", "alternativeId": 1, "reason": "…" }`; reason at least five characters | `200`, updated case or rebooking result | `400`, `401`, `403`, `404`, `500` |

The override action `close` marks the case declined. `approve_rebooking`
selects an available alternative and invokes the rebooking saga.
