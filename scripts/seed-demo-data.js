'use strict';

const path = require('path');

const bookingDb = require('../src/models');
const flightsDb = require(path.resolve(__dirname, '../../Flights-Service/src/models'));
const gatewayDb = require(path.resolve(__dirname, '../../API_Gateway_Flights/src/models'));
const { publishDisruptionCreated } = require(path.resolve(
  __dirname,
  '../../Flights-Service/src/services/disruption-event-service'
));

const DEMO_PREFIX = 'SKY-DEMO';
const CUSTOMER_PASSWORD = process.env.DEMO_CUSTOMER_PASSWORD || "demo12345";
const DEMO_USERS = [
  { email: 'jhnavi@gmail.com', name: 'Jhanvi Gupta', age: 24 },
  { email: 'arjun.sharma@skylink.in', name: 'Arjun Sharma', age: 31 },
  { email: 'meera.iyer@skylink.in', name: 'Meera Iyer', age: 28 },
  { email: 'rohan.patel@skylink.in', name: 'Rohan Patel', age: 36 },
  { email: 'aisha.khan@skylink.in', name: 'Aisha Khan', age: 26 },
];
const ROUTES = [
  ['DEL', 'BOM', 'Delhi', 'Mumbai'],
  ['BOM', 'BLR', 'Mumbai', 'Bengaluru'],
  ['BLR', 'HYD', 'Bengaluru', 'Hyderabad'],
  ['MAA', 'CCU', 'Chennai', 'Kolkata'],
  ['DEL', 'GOI', 'Delhi', 'Goa'],
  ['BOM', 'COK', 'Mumbai', 'Kochi'],
];

function assertDevelopmentMode() {
  if ((process.env.NODE_ENV || 'development') === 'production') {
    throw new Error('Demo seeding is disabled when NODE_ENV=production.');
  }
}

function assertSeedCredentials() {
  if (!CUSTOMER_PASSWORD || CUSTOMER_PASSWORD.length < 5) {
    throw new Error('Set DEMO_CUSTOMER_PASSWORD to a development-only password of at least 5 characters.');
  }
}

function routeKey(departureCode, arrivalCode) {
  return `${departureCode}-${arrivalCode}`;
}

function futureTime(hoursFromNow) {
  return new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
}

async function findOrCreateCatalogue() {
  const airplane = await flightsDb.Airplane.findOrCreate({
    where: { modelNumber: 'SKYDEMO A320' },
    defaults: { capacity: 180 },
  });

  const airports = {};
  for (const [departureCode, arrivalCode, departureCity, arrivalCity] of ROUTES) {
    for (const [code, cityName] of [[departureCode, departureCity], [arrivalCode, arrivalCity]]) {
      if (airports[code]) continue;
      const [city] = await flightsDb.City.findOrCreate({ where: { name: cityName } });
      const [airport] = await flightsDb.Airport.findOrCreate({
        where: { code },
        defaults: {
          name: `${cityName} International Airport`,
          address: `${cityName}, India`,
          cityId: city.id,
        },
      });
      airports[code] = airport;
    }
  }

  const flights = {};
  for (const [departureCode, arrivalCode] of ROUTES) {
    const key = routeKey(departureCode, arrivalCode);
    const baseHours = 24 + Object.keys(flights).length * 2;
    const routeFlights = [];

    for (let index = 0; index < 3; index += 1) {
      const flightNumber = `${DEMO_PREFIX}-${departureCode}-${arrivalCode}-${index + 1}`;
      const departureTime = futureTime(baseHours + index * 4);
      const arrivalTime = new Date(departureTime.getTime() + 2 * 60 * 60 * 1000);
      const [flight] = await flightsDb.flights.findOrCreate({
        where: { flightNumber },
        defaults: {
          price: 4200 + index * 700,
          airplaneId: airplane[0].id,
          departureAirportId: airports[departureCode].code,
          arrivalAirportId: airports[arrivalCode].code,
          departureTime,
          arrivalTime,
          boardingGate: `D${index + 1}`,
          totalSeats: 150 - index * 10,
        },
      });
      routeFlights.push(flight);
    }
    flights[key] = routeFlights;
  }

  return { airports, flights };
}

async function ensureCustomers() {
  const [role] = await gatewayDb.Role.findOrCreate({ where: { name: 'customer' } });
  const users = [];
  for (const customer of DEMO_USERS) {
    const [user] = await gatewayDb.User.findOrCreate({
      where: { email: customer.email },
      defaults: { password: CUSTOMER_PASSWORD },
    });
    await gatewayDb.User_Role.findOrCreate({
      where: { userId: user.id, roleId: role.id },
      defaults: { userId: user.id, roleId: role.id },
    });
    users.push({ ...customer, user });
  }
  return users;
}

function passenger(name, age, seatNumber) {
  return { name, age, seatNumber, nationality: 'Indian' };
}

async function ensureBooking({ user, name, age }, key, flight, status, seats) {
  const passengerDetails = Array.from({ length: seats }, (_, index) => (
    index === 0
      ? passenger(name, age, `${String.fromCharCode(65 + index)}${index + 1}`)
      : passenger('Companion Passenger', age + 2, `${String.fromCharCode(65 + index)}${index + 1}`)
  ));
  const [booking] = await bookingDb.Booking.findOrCreate({
    where: { idempotencyKey: `${DEMO_PREFIX}:BOOKING:${key}:${user.id}` },
    defaults: {
      flightId: flight.id,
      userId: user.id,
      status,
      totalCost: flight.price * seats,
      noOfSeats: seats,
      passengerDetails,
    },
  });
  return booking;
}

async function ensureBookings(users, flights) {
  const bookings = [];
  const scenarios = [
    ['DEL-BOM', 0, 'booked', 2],
    ['BOM-BLR', 0, 'booked', 1],
    ['BLR-HYD', 0, 'booked', 3],
    ['MAA-CCU', 1, 'initiated', 1],
    ['DEL-GOI', 1, 'pending', 2],
    ['BOM-COK', 2, 'cancelled', 1],
  ];

  for (const [userIndex, user] of users.entries()) {
    for (const [routeIndex, [key, flightIndex, status, seats]] of scenarios.entries()) {
      const routeFlights = flights[key];
      const booking = await ensureBooking(
        user,
        `${key}:${routeIndex}`,
        routeFlights[flightIndex],
        status,
        seats
      );
      bookings.push({ key, booking, flight: routeFlights[flightIndex] });
      if (userIndex === 0 && routeIndex >= 3) break;
    }
  }
  return bookings;
}

async function publishDemoDisruptions(bookings) {
  const selected = [...new Map(
    bookings
      .filter(({ key }) => ['DEL-BOM', 'BOM-BLR'].includes(key))
      .map((booking) => [booking.key, booking])
  ).values()];
  const disruptions = [];

  for (const { key, flight } of selected) {
    const type = key === 'DEL-BOM' ? 'delay' : 'cancellation';
    const [disruption] = await flightsDb.FlightDisruption.findOrCreate({
      where: { idempotencyKey: `${DEMO_PREFIX}:DISRUPTION:${key}` },
      defaults: {
        flightId: flight.id,
        type,
        severity: type === 'delay' ? 'medium' : 'high',
        reason: type === 'delay' ? 'Monsoon air-traffic restrictions' : 'Operational aircraft rotation change',
        delayMinutes: type === 'delay' ? 150 : null,
        effectiveAt: new Date(flight.departureTime.getTime() - 60 * 60 * 1000),
        status: 'created',
        createdBy: 'demo-seeder',
      },
    });

    if (disruption.status === 'created' || disruption.status === 'failed') {
      await publishDisruptionCreated(disruption);
      await disruption.update({ status: 'published' });
    }
    disruptions.push(disruption);
  }
  return disruptions;
}

async function waitForRecoveryCases(disruptions) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const count = await bookingDb.RecoveryCase.count({
      where: { disruptionId: disruptions.map((disruption) => disruption.id) },
    });
    if (count >= disruptions.length) return count;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(
    'Disruptions were published, but recovery cases were not created within 30 seconds. ' +
    'Start Flight-Booking-Service with RabbitMQ running, then rerun the command.'
  );
}

async function resetDemoData() {
  const demoFlights = await flightsDb.flights.findAll({
    where: { flightNumber: { [flightsDb.Sequelize.Op.like]: `${DEMO_PREFIX}-%` } },
    attributes: ['id', 'flightNumber'],
  });
  const demoFlightIds = demoFlights.map((flight) => flight.id);
  const demoDisruptions = await flightsDb.FlightDisruption.findAll({
    where: { idempotencyKey: { [flightsDb.Sequelize.Op.like]: `${DEMO_PREFIX}:%` } },
    attributes: ['id'],
  });
  const disruptionIds = demoDisruptions.map((disruption) => disruption.id);
  const demoBookings = await bookingDb.Booking.findAll({
    where: { idempotencyKey: { [bookingDb.Sequelize.Op.like]: `${DEMO_PREFIX}:%` } },
    attributes: ['id'],
  });
  const bookingIds = demoBookings.map((booking) => booking.id);
  const cases = await bookingDb.RecoveryCase.findAll({
    where: {
      [bookingDb.Sequelize.Op.or]: [
        { bookingId: bookingIds },
        { disruptionId: disruptionIds },
      ],
    },
    attributes: ['id'],
  });
  const caseIds = cases.map((recoveryCase) => recoveryCase.id);

  if (caseIds.length) {
    await bookingDb.RecoveryAlternative.destroy({ where: { recoveryCaseId: caseIds } });
    await bookingDb.RebookingAttempt.destroy({ where: { recoveryCaseId: caseIds } });
    await bookingDb.RecoveryCase.destroy({ where: { id: caseIds } });
  }
  if (caseIds.length || disruptionIds.length) {
    await bookingDb.RecoveryAuditEvent.destroy({
      where: {
        [bookingDb.Sequelize.Op.or]: [
          { aggregateType: 'recovery_case', aggregateId: caseIds.map(String) },
          { aggregateType: 'disruption', aggregateId: disruptionIds.map(String) },
        ],
      },
    });
  }
  if (bookingIds.length) await bookingDb.Booking.destroy({ where: { id: bookingIds } });
  if (disruptionIds.length) await flightsDb.FlightDisruption.destroy({ where: { id: disruptionIds } });
  if (demoFlightIds.length) await flightsDb.flights.destroy({ where: { id: demoFlightIds } });
  await flightsDb.Airplane.destroy({ where: { modelNumber: 'SKYDEMO A320' } });
  console.log(`Removed ${demoFlightIds.length} demo flights, ${bookingIds.length} demo bookings, and ${disruptionIds.length} demo disruptions. Customer accounts were preserved.`);
}

async function seedDemoData() {
  assertDevelopmentMode();
  assertSeedCredentials();
  const { flights } = await findOrCreateCatalogue();
  const customers = await ensureCustomers();
  const bookings = await ensureBookings(customers, flights);
  const disruptions = await publishDemoDisruptions(bookings);
  const recoveryCaseCount = await waitForRecoveryCases(disruptions);

  console.log(`Seeded Indian catalogue across ${ROUTES.length} routes.`);
  console.log(`Demo customers: ${DEMO_USERS.length}`);
  console.log(`Demo bookings: ${bookings.length} across booked, initiated, pending, and cancelled states.`);
  console.log(`Published ${disruptions.length} disruptions through RabbitMQ.`);
  console.log(`Verified ${recoveryCaseCount} recovery cases.`);
  console.log('Demo bookings use direct development-only BOOKED records; no Razorpay payment was charged.');
}

async function main() {
  try {
    if (process.argv.includes('--reset')) {
      assertDevelopmentMode();
      await resetDemoData();
    } else {
      await seedDemoData();
    }
  } finally {
    await Promise.all([
      bookingDb.sequelize.close(),
      flightsDb.sequelize.close(),
      gatewayDb.sequelize.close(),
    ]);
  }
}

main().catch((error) => {
  console.error(`Demo data operation failed: ${error.message}`);
  process.exitCode = 1;
});
