# Flight Booking Service Guide

Booking Service manages customer bookings, Razorpay payments/refunds,
cancellations, unpaid-hold expiry, and approval-based disruption recovery.

## At a glance

- **Default port:** `4000`; API prefix: `/api/v1`.
- **HTTP endpoints:** 19 including `GET /` and the Razorpay webhook
  (8 GET, 11 POST).
- **Database:** MySQL/Sequelize; models are Booking, PaymentAttempt,
  PaymentWebhookEvent, RefundAttempt, RecoveryCase, RecoveryAlternative,
  RecoveryAuditEvent, RebookingAttempt, and ProcessedRecoveryEvent.
- **Integrations:** Flights Service REST, Razorpay REST/webhooks, RabbitMQ
  disruption events and email messages.
- **Tests:** 10 tests; see [test metrics](../../docs/TEST_METRICS.md).

## Run locally

```powershell
npm ci
# Configure src/config/config.json and copy .env.example to .env.
npx sequelize db:migrate --config src/config/config.json --migrations-path src/migrations --models-path src/models
npm run dev
npm test
```

Configure `PORT` (default `4000`), `FLIGHT_SERVICE` (default
`http://localhost:3001`), `RABBITMQ_URL`, `RABBITMQ_EVENTS_EXCHANGE`
(default `skylink.events`), `RABBITMQ_RECOVERY_QUEUE`
(default `booking-recovery-queue`), `RECOVERY_SEARCH_WINDOW_HOURS`
(default `48`), and the Razorpay key, secret, webhook secret, and currency
(default `INR`). Set `DEMO_CUSTOMER_PASSWORD` before seeding. Never commit
credentials.

Apply migrations before starting. The recovery-related migrations are:

1. `20261029120000-add-booking-idempotency-key`
2. `20261030120000-create-payment-attempts`
3. `20261030130000-add-payment-verification-fields`
4. `20261030140000-create-payment-webhook-events`
5. `20261030150000-create-refund-attempts`
6. `20261030160000-add-cancellation-requested-status`
7. `20261030170100-create-recovery-cases`
8. `20261030170200-create-recovery-alternatives`
9. `20261030170300-add-recovery-selection`
10. `20261030170400-create-rebooking-attempts`

## Important behavior

Booking creation requires `x-idempotency-key` and one passenger record per
seat. The server calculates cost from the flight price. Unpaid holds expire
after five minutes; the scheduled job runs every minute. Eligible paid
cancellations request an 85% refund and retain a 15% fee; late captures are
queued for full refund. Refunds and payment callbacks are persisted and
deduplicated.

The recovery consumer handles `disruption.created`, creates one case per
booking, and searches same-route flights within the configured window. It
stores up to five alternatives. Approval runs a retryable saga: hold
replacement seats, update the booking, then release original seats. This is
not a distributed database transaction.

Development data: `npm run seed:demo`; reset only its `SKY-DEMO` records using
`npm run reset:demo`. The seeder does not call Razorpay. Never run it in
production.

See [API](API.md) for endpoint payloads/status codes and
[architecture](ARCHITECTURE.md) for model constraints and failure handling.
