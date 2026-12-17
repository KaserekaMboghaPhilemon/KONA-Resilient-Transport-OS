import type { PaymentIntent, PlatformComplaint } from "../../client/types";

const PAYMENT_STATUSES = [
  "initiated",
  "pending_provider",
  "succeeded",
  "failed",
  "cancelled",
  "expired",
  "refunded",
] as const;

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._~-]{16,128}$/;

export interface PassengerPaymentAttempt {
  orderId: string;
  idempotencyKey: string;
}

export type SubmittedPaymentComplaint = Pick<
  PlatformComplaint,
  "complaint_id" | "complainant_id" | "order_id" | "category" | "status"
>;

export type VerifiedPaymentReceiptIntent = PaymentIntent & {
  status: "succeeded";
  provider_receipt_number: string;
};

export function isPaymentIntent(value: unknown): value is PaymentIntent {
  return (
    isRecord(value) &&
    typeof value.intent_id === "string" &&
    typeof value.idempotency_key === "string" &&
    IDEMPOTENCY_KEY_PATTERN.test(value.idempotency_key) &&
    ["trip_fare", "mileage_topup", "wallet_topup", "enterprise_topup"].includes(
      String(value.purpose),
    ) &&
    ["mpesa_stk", "mpesa_c2b"].includes(String(value.payment_method)) &&
    typeof value.payer_id === "string" &&
    ["guest", "client", "driver", "admin", "operator"].includes(
      String(value.payer_role),
    ) &&
    (typeof value.payer_phone_e164 === "string" ||
      value.payer_phone_e164 === null) &&
    (typeof value.order_id === "string" || value.order_id === null) &&
    isFiniteNumber(value.amount_minor) &&
    typeof value.currency === "string" &&
    typeof value.provider === "string" &&
    (typeof value.checkout_request_id === "string" ||
      value.checkout_request_id === null) &&
    (typeof value.merchant_request_id === "string" ||
      value.merchant_request_id === null) &&
    (typeof value.provider_receipt_number === "string" ||
      value.provider_receipt_number === null) &&
    typeof value.account_reference === "string" &&
    typeof value.status === "string" &&
    PAYMENT_STATUSES.some((status) => status === value.status) &&
    (typeof value.result_code === "string" ||
      typeof value.result_code === "number" ||
      value.result_code === null) &&
    (typeof value.result_desc === "string" || value.result_desc === null) &&
    isRecord(value.metadata) &&
    typeof value.created_at === "string" &&
    typeof value.updated_at === "string"
  );
}

export function isTripStkPaymentIntent(
  value: unknown,
  orderId: string,
): value is PaymentIntent {
  return (
    isPaymentIntent(value) &&
    value.purpose === "trip_fare" &&
    value.payment_method === "mpesa_stk" &&
    value.order_id === orderId
  );
}

export function hasVerifiedPaymentReceipt(
  intent: PaymentIntent | null,
): intent is VerifiedPaymentReceiptIntent {
  return (
    intent?.purpose === "trip_fare" &&
    intent.payment_method === "mpesa_stk" &&
    intent.status === "succeeded" &&
    typeof intent.provider_receipt_number === "string" &&
    intent.provider_receipt_number.trim().length > 0
  );
}

export function isAwaitingPaymentConfirmation(intent: PaymentIntent): boolean {
  return intent.status === "initiated" || intent.status === "pending_provider";
}

export function canStartNewPaymentAttempt(intent: PaymentIntent): boolean {
  return (
    intent.purpose === "trip_fare" &&
    intent.payment_method === "mpesa_stk" &&
    ["failed", "cancelled", "expired"].includes(intent.status)
  );
}

export function readPassengerPaymentAttempt(
  value: unknown,
  orderId: string,
): PassengerPaymentAttempt | null {
  if (
    !isRecord(value) ||
    value.orderId !== orderId ||
    typeof value.idempotencyKey !== "string" ||
    !IDEMPOTENCY_KEY_PATTERN.test(value.idempotencyKey)
  ) {
    return null;
  }
  return { orderId, idempotencyKey: value.idempotencyKey };
}

export function isSubmittedPaymentComplaint(
  value: unknown,
  orderId: string,
  complainantId: string,
): value is SubmittedPaymentComplaint {
  return (
    isRecord(value) &&
    typeof value.complaint_id === "string" &&
    value.complainant_id === complainantId &&
    value.order_id === orderId &&
    value.category === "fare_dispute" &&
    value.status === "submitted"
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
