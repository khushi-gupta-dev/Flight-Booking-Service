jest.mock("../src/services", () => ({
  bookingService: {
    getCustomerBookings: jest.fn(),
    getAllBookings: jest.fn(),
    getCustomerBooking: jest.fn(),
    cancelCustomerBooking: jest.fn(),
    createBooking: jest.fn(),
  },
}));

const { bookingService } = require("../src/services");
const controller = require("../src/controllers/booking-controller");

function mockResponse() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

describe("booking controller", () => {
  beforeEach(() => jest.clearAllMocks());

  test("createBooking validates passenger count", async () => {
    const res = mockResponse();
    await controller.createBooking({
      headers: { "x-idempotency-key": "booking-key-123" },
      body: { noOfSeats: 2, passengerDetails: [{ fullName: "A", email: "a@test.com", phone: "+123456789" }] },
    }, res);
    expect(res.statusCode).toBe(400);
  });

  test("createBooking accepts valid passenger details", async () => {
    bookingService.createBooking.mockResolvedValue({ id: 5 });
    const res = mockResponse();
    await controller.createBooking({
      headers: { "x-idempotency-key": "booking-key-123", "x-user-id": "2" },
      body: { flightId: 3, noOfSeats: 1, passengerDetails: [{ fullName: "A User", email: "A@TEST.COM", phone: "+123456789" }] },
    }, res);
    expect(res.statusCode).toBe(200);
  });

  test("getCustomerBookings rejects missing user header", async () => {
    const res = mockResponse();
    await controller.getCustomerBookings({ headers: {} }, res);
    expect(res.statusCode).toBe(401);
  });

  test("getCustomerBooking validates booking id", async () => {
    const res = mockResponse();
    await controller.getCustomerBooking({ headers: { "x-user-id": "2" }, params: { id: "abc" } }, res);
    expect(res.statusCode).toBe(400);
  });
});
