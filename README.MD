# Flight Booking Service

Booking Service owns customer bookings, payment/refund orchestration, and disruption recovery.
It coordinates flight inventory through Flights Service and publishes confirmation email work.

## Responsibilities

- Create idempotent pending bookings and hold/release seats.
- Create Razorpay orders, verify payments, and process signed payment/refund webhooks.
- Handle cancellation, unpaid-booking expiry, and retryable refund work.
- Consume disruption events, create recovery cases, and run approval-based rebooking sagas.

## Tech stack

Node.js, Express, Sequelize/MySQL, Axios, amqplib/RabbitMQ, node-cron, and Razorpay REST APIs.

## Run and test

```powershell
npm ci
# Configure src/config/config.json for the local MySQL database.
Copy-Item .env.example .env
npx sequelize db:migrate --config src/config/config.json --migrations-path src/migrations --models-path src/models
npm run dev
```

There is no automated test script. Run `node --check src/index.js` for a syntax
check; integration checks require MySQL, RabbitMQ, Flights Service, and Razorpay
Test Mode credentials. Development fixtures: `npm run seed:demo` and
`npm run reset:demo`; never run them in production.

## Environment variables

| Name | Purpose |
|---|---|
| `PORT` | Listener port; defaults to `4000`. |
| `NODE_ENV` | Selects the Sequelize configuration; defaults to `development`. |
| `FLIGHT_SERVICE` | Flights Service base URL; defaults to `http://localhost:3001`. |
| `RABBITMQ_URL` | Broker URL; defaults to `amqp://localhost`. |
| `RABBITMQ_EVENTS_EXCHANGE` | Disruption exchange; defaults to `skylink.events`. |
| `RABBITMQ_RECOVERY_QUEUE` | Recovery queue; defaults to `booking-recovery-queue`. |
| `RECOVERY_SEARCH_WINDOW_HOURS` | Alternative-flight search window; defaults to `48`. |
| `RAZORPAY_KEY_ID` | Razorpay public API key ID. |
| `RAZORPAY_KEY_SECRET` | Server-side Razorpay API/signature secret. |
| `RAZORPAY_WEBHOOK_SECRET` | Secret used to verify Razorpay webhook signatures. |
| `RAZORPAY_CURRENCY` | Order/refund currency; defaults to `INR`. |
| `DEMO_CUSTOMER_PASSWORD` | Development seeder password; set it before `seed:demo`. |

Database credentials are in the ignored local `src/config/config.json`.

## Dependencies on other services

Uses MySQL and RabbitMQ; calls Flights Service over REST for flight details and
seat changes, Razorpay over HTTPS for payments/refunds, and publishes email
messages consumed by Notification Service. The Gateway supplies trusted
`x-user-id` values and exposes the public signed-webhook path.

See [architecture](docs/ARCHITECTURE.md) and [API](docs/API.md).
