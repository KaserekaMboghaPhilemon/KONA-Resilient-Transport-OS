import type { PaymentIntent } from "../../src/client/types";
import {
  canStartNewPaymentAttempt,
  hasVerifiedPaymentReceipt,
  isAwaitingPaymentConfirmation,
  isSubmittedPaymentComplaint,
  isTripStkPaymentIntent,
  readPassengerPaymentAttempt,
} from "../../src/preview/kona-fresh-ui/PassengerPaymentModel";

function intent(
  overrides: Partial<PaymentIntent> = {},
): PaymentIntent {
  return {
    intent_id: "intent-1",
    idempotency_key: "0123456789abcdef0123456789abcdef",
    purpose: "trip_fare",
    payment_method: "mpesa_stk",
    payer_id: "client-1",
    payer_role: "client",
    payer_phone_e164: "+254700000000",
    order_id: "order-1",
    amount_minor: 45000,
    currency: "KES",
    provider: "daraja",
    checkout_request_id: "checkout-1",
    merchant_request_id: "merchant-1",
    provider_receipt_number: null,
    account_reference: "KONA12345678",
    status: "pending_provider",
    result_code: null,
    result_desc: null,
    metadata: {},
    created_at: "2026-01-01T10:00:00.000Z",
    updated_at: "2026-01-01T10:00:00.000Z",
    ...overrides,
  };
}

describe("passenger payment model", () => {
  it("only identifies the current order's trip-fare STK intent", () => {
    expect(isTripStkPaymentIntent(intent(), "order-1")).toBe(true);
    expect(isTripStkPaymentIntent(intent(), "order-2")).toBe(false);
    expect(
      isTripStkPaymentIntent(intent({ payment_method: "mpesa_c2b" }), "order-1"),
    ).toBe(false);
  });

  it("requires a server-succeeded STK intent and provider receipt for official receipt state", () => {
    expect(hasVerifiedPaymentReceipt(intent({ status: "succeeded" }))).toBe(false);
    expect(
      hasVerifiedPaymentReceipt(
        intent({ status: "pending_provider", provider_receipt_number: "QAB123" }),
      ),
    ).toBe(false);
    expect(
      hasVerifiedPaymentReceipt(
        intent({ status: "succeeded", provider_receipt_number: "   " }),
      ),
    ).toBe(false);
    expect(
      hasVerifiedPaymentReceipt(
        intent({ status: "succeeded", provider_receipt_number: "QAB123" }),
      ),
    ).toBe(true);
  });

  it("separates provider-pending states from terminal retryable states", () => {
    expect(isAwaitingPaymentConfirmation(intent())).toBe(true);
    expect(isAwaitingPaymentConfirmation(intent({ status: "failed" }))).toBe(false);
    expect(canStartNewPaymentAttempt(intent({ status: "failed" }))).toBe(true);
    expect(canStartNewPaymentAttempt(intent({ status: "refunded" }))).toBe(false);
  });

  it("restores only a valid idempotency key scoped to the current order", () => {
    const saved = {
      orderId: "order-1",
      idempotencyKey: "0123456789abcdef0123456789abcdef",
    };
    expect(readPassengerPaymentAttempt(saved, "order-1")).toEqual(saved);
    expect(readPassengerPaymentAttempt(saved, "order-2")).toBeNull();
    expect(
      readPassengerPaymentAttempt({ ...saved, idempotencyKey: "short" }, "order-1"),
    ).toBeNull();
  });

  it("accepts only a server-submitted fare complaint for this passenger and order", () => {
    const complaint = {
      complaint_id: "complaint-1",
      complainant_id: "client-1",
      order_id: "order-1",
      category: "fare_dispute",
      status: "submitted",
    };
    expect(isSubmittedPaymentComplaint(complaint, "order-1", "client-1")).toBe(true);
    expect(isSubmittedPaymentComplaint(complaint, "order-2", "client-1")).toBe(false);
    expect(
      isSubmittedPaymentComplaint(
        { ...complaint, status: "under_review" },
        "order-1",
        "client-1",
      ),
    ).toBe(false);
  });
});
