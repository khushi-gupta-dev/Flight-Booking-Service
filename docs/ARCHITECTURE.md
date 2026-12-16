# Flight Booking Service architecture

## Structure and layers

| Path | Responsibility |
|---|---|
| `src/index.js` | Express setup, raw Razorpay webhook, expiry job, RabbitMQ startup |
| `src/routes/` | Booking, customer-recovery, and admin-recovery routes |
| `src/controllers/` | Request validation and HTTP responses |
| `src/services/` | Booking/payment workflows, recovery saga, and event consumer |
| `src/repositories/` | Booking persistence |
| `src/models/` | Booking, payment/refund, recovery, and audit records |
| `src/migrations/` | MySQL schema migrations |
| `src/config/` | Database-backed service config, Razorpay, queue, logger |
| `src/utils/` | Status enums and scheduled jobs |
| `scripts/` | Development demo data seed/reset |

Flow: route -> controller -> service -> repository/model. Booking Service calls
Flights Service and Razorpay outside its local DB transaction; cross-service
work is a persisted saga, not a distributed transaction.

## Data model and constraints

| Model | Relationships and important constraints |
|---|---|
| `Booking` | Has many `RecoveryCase` records. Unique `idempotencyKey`; owns flight/user IDs, passenger JSON, seat count, status, and total cost. |
| `PaymentAttempt` | References `Booking`; unique provider order/payment IDs, idempotency key, and receipt. |
| `PaymentWebhookEvent` | Unique provider `eventId` for webhook deduplication. |
| `RefundAttempt` | References `Booking` and `PaymentAttempt`; unique provider refund ID, idempotency key, receipt, and `(paymentAttemptId, attemptNumber)`. |
| `RecoveryCase` | Belongs to `Booking`, has many alternatives and one rebooking attempt. Unique `(disruptionId, bookingId)`. |
| `RecoveryAlternative` | Belongs to a case; unique `(recoveryCaseId, replacementFlightId)`. |
| `RebookingAttempt` | One per case; unique `recoveryCaseId` and `idempotencyKey`; stores step and inventory-operation IDs. |
| `ProcessedRecoveryEvent` | Unique `eventId` deduplicates disruption events. |
| `RecoveryAuditEvent` | Stores typed aggregate/action/actor/correlation/payload data; aggregate IDs are polymorphic strings. |

User, flight, and disruption IDs are owned by other services; they are not
cross-database foreign-key relationships. The checked-in development config
points Booking and Flights at the same database name, `Flights`, while service
ownership remains separate.

## Service communication

```mermaid
flowchart LR
  Browser -->|JWT REST| Gateway[API Gateway]
  Gateway -->|x-user-id REST| Booking[Flight Booking Service]
  Booking -->|flight lookup and seat updates| Flights[Flights Service]
  Booking -->|orders, verify, refunds| Razorpay
  Flights -->|disruption.created| Exchange[(skylink.events)]
  Exchange -->|booking-recovery-queue| Booking
  Booking -->|noti-queue confirmation| Queue[(RabbitMQ)]
  Queue --> Notification[Notification Service]
  Notification -->|SMTP| Gmail
```

| Peer | Protocol | Purpose |
|---|---|---|
| API Gateway | REST | Authenticated booking/recovery requests; trusted user ID |
| Flights Service | REST | Flight lookup and idempotent seat hold/release |
| Razorpay | HTTPS REST + signed webhook | Orders, payment verification, refunds |
| RabbitMQ | AMQP | Confirmation messages and disruption recovery events |
| Notification Service | RabbitMQ consumer | Asynchronous confirmation email |

## Consistency and failure handling

- Booking creation stores an idempotency key and pending row before holding
  seats. Repeating the same key/payload resumes that request; a different
  payload conflicts.
- Seat operation IDs are stable and deduplicated by Flights Service.
- Payment orders, webhook events, and refund attempts have unique idempotency
  identifiers. Webhook event IDs are persisted before duplicate application.
- Unpaid bookings expire after five minutes. The scheduled job retries seat
  release and queued refund work.
- Recovery cases and rebooking steps are persisted. The consumer deduplicates
  event IDs; the rebooking saga holds replacement seats, updates the booking,
  then releases original seats. Failed steps remain retryable.
- RabbitMQ consumer reconnection is attempted after disconnect. Notification
  email delivery has no application-level retry/dead-letter policy.
