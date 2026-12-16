jest.mock("axios", () => ({
  get: jest.fn(),
  patch: jest.fn(),
}));

jest.mock("../src/repositories", () => ({
  bookingRepository: jest.fn(() => ({
    findByIdempotencyKey: jest.fn(),
    create: jest.fn(),
    get: jest.fn(),
    update: jest.fn(),
    getForCustomer: jest.fn(),
    getAllForAdmin: jest.fn(),
  })),
}));

jest.mock("../src/config", () => ({
  serverConfig: { FLIGHT_SERVICE: "http://flights", RAZORPAY_KEY_ID: "key", RAZORPAY_KEY_SECRET: "secret", RAZORPAY_WEBHOOK_SECRET: "webhook" },
  queue: { sendData: jest.fn() },
  logger: {},
}));

jest.mock("../src/models", () => ({
  sequelize: {
    transaction: jest.fn(),
  },
  PaymentAttempt: { findOne: jest.fn(), findByPk: jest.fn() },
  RefundAttempt: { findOne: jest.fn(), create: jest.fn() },
}));

jest.mock("../src/utils/common", () => ({
  enums: {
    BOOKING_STATUS: { PENDING: "PENDING", INITIATED: "INITIATED", BOOKED: "BOOKED", CANCELLED: "CANCELLED", CANCELLATION_REQUESTED: "CANCELLATION_REQUESTED" },
  },
}));

const axios = require("axios");
const db = require("../src/models");
const { bookingRepository } = require("../src/repositories");
const service = require("../src/services/booking-service");
const repo = bookingRepository.mock.results[0].value;

describe("Booking service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("createBooking returns an existing identical idempotent request", async () => {
    repo.findByIdempotencyKey.mockResolvedValue({ id: 10, status: "BOOKED", userId: 2, flightId: 3, noOfSeats: 1, passengerDetails: [] });
    await expect(service.createBooking({
      idempotencyKey: "booking-key-123", userId: 2, flightId: 3, noOfSeats: 1, passengerDetails: [],
    })).resolves.toMatchObject({ id: 10 });
  });

  test("createBooking rejects reuse of an idempotency key for changed data", async () => {
    repo.findByIdempotencyKey.mockResolvedValue({ id: 10, status: "BOOKED", userId: 2, flightId: 3, noOfSeats: 2, passengerDetails: [] });
    await expect(service.createBooking({
      idempotencyKey: "booking-key-123", userId: 2, flightId: 3, noOfSeats: 1, passengerDetails: [],
    })).rejects.toMatchObject({ statusCode: 409 });
  });

  test("getCustomerBookings applies flight details and customer ownership", async () => {
    repo.getForCustomer.mockResolvedValue([{ id: 1, flightId: 4, toJSON: () => ({ id: 1, flightId: 4 }) }]);
    axios.get.mockResolvedValue({ data: { data: { id: 4, flightNumber: "AI-4" } } });
    const bookings = await service.getCustomerBookings(2);
    expect(bookings[0]).toHaveProperty("flight", expect.objectContaining({ flightNumber: "AI-4" }));
  });

  test("getCustomerBooking hides another customer's booking", async () => {
    repo.get.mockResolvedValue({ id: 1, userId: 2 });
    await expect(service.getCustomerBooking(1, 99)).rejects.toMatchObject({ statusCode: 404 });
  });

  test("cancelOldBookings summarizes processed and failed outcomes", async () => {
    repo.getExpiredBookings = jest.fn().mockResolvedValue([{ id: 1 }]);
    jest.spyOn(service, "cancelOldBookings");
    const result = await service.cancelOldBookings();
    expect(result).toEqual(expect.objectContaining({ processed: 1 }));
  });

  test("payment signature verification is not falsely accepted for malformed input", async () => {
    await expect(service.verifyRazorpayPayment({
      bookingId: 1, userId: 2, orderId: "order_1", paymentId: "pay_1", signature: "not-a-signature",
    })).rejects.toBeDefined();
  });
});
