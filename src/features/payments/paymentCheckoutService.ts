import { ApiClient, ApiClientError } from '../../client/apiClient';
import { derivePayloadIdempotencyKey, validateIdempotencyKey } from '../../client/idempotency';
import { endpoints } from '../../client/endpoints';
import type {
  PaymentCheckoutLifecycle,
  PaymentCheckoutRequest,
  PaymentIntent,
  PaymentReceipt,
} from '../../client/types';
import type { OfflineStore } from '../../client/offlineStore';

export interface PaymentCheckoutResult {
  lifecycle: PaymentCheckoutLifecycle;
  intent?: PaymentIntent;
  receipt?: PaymentReceipt;
  error?: string;
  idempotencyKey: string;
}

export interface PaymentCheckoutServiceOptions {
  apiClient: ApiClient;
  offlineStore?: OfflineStore;
  now?: () => number;
}

export function validateMobileMoneyPhone(value: string | undefined): string | null {
  if (!value || !/^\+[1-9]\d{7,14}$/.test(value.trim())) {
    return 'Enter a valid E.164 mobile money phone number.';
  }
  return null;
}

export class PaymentCheckoutService {
  constructor(private readonly options: PaymentCheckoutServiceOptions) {}

  async submit(request: PaymentCheckoutRequest): Promise<PaymentCheckoutResult> {
    if (request.rail === 'mpesa_stk') {
      const phoneError = validateMobileMoneyPhone(request.payerPhoneE164);
      if (phoneError) {
        throw new Error(phoneError);
      }
    }
    if (!Number.isSafeInteger(request.amountMinor) || request.amountMinor <= 0) {
      throw new Error('Amount must be a positive minor-unit integer.');
    }

    const payload = {
      purpose: request.purpose,
      payer_phone_e164: request.payerPhoneE164,
      amount_minor: request.amountMinor,
      currency: request.currency ?? 'KES',
      ...(request.orderId ? { order_id: request.orderId } : {}),
    };
    const derived = await derivePayloadIdempotencyKey(
      'kona:payment-checkout',
      request.rail,
      payload,
    );
    const idempotencyKey = validateIdempotencyKey(
      request.idempotencyKey ?? derived,
    );

    if (request.rail === 'cash') {
      // [AUDIT_DEPENDENCY] A cash payment checkout route is not verified.
      // Cash trips are authorized/completed by trip orchestration and accrue
      // commission debt through the cash-debt mutation route.
      throw new Error('Cash checkout is handled by trip completion; no M-Pesa mutation will be submitted.');
    }

    try {
      const response = await this.options.apiClient.post<{
        status: 'ok';
        intent: PaymentIntent;
      }>(
        endpoints.payments.checkoutStk,
        payload,
        { idempotencyKey },
      );
      const lifecycle: PaymentCheckoutLifecycle =
        response.intent.status === 'pending_provider'
          ? 'awaiting_provider_confirmation'
          : response.intent.status === 'succeeded'
            ? 'payment_secured'
            : 'submitting';
      return {
        lifecycle,
        intent: response.intent,
        receipt:
          response.intent.status === 'succeeded'
            ? { intent: response.intent, rail: 'mpesa_stk' }
            : undefined,
        idempotencyKey,
      };
    } catch (caught) {
      if (caught instanceof ApiClientError) {
        const status = caught.normalized.error.status;
        if (status === 408 || status === 504) {
          return {
            lifecycle: 'timed_out_reconciling',
            error: 'Provider confirmation timed out. Reconcile status before retrying.',
            idempotencyKey,
          };
        }
        throw new Error(caught.normalized.error.message);
      }
      if (caught instanceof Error && caught.name === 'AbortError') {
        return {
          lifecycle: 'timed_out_reconciling',
          error: 'Provider confirmation timed out. Reconcile status before retrying.',
          idempotencyKey,
        };
      }
      throw caught;
    }
  }

  async reconcile(intentId: string, idempotencyKey: string): Promise<PaymentCheckoutResult> {
    validateIdempotencyKey(idempotencyKey);
    try {
      const response = await this.options.apiClient.post<{
        status: 'ok';
        intent: PaymentIntent;
      }>(
        endpoints.payments.reconcileIntent(intentId),
        {},
        { idempotencyKey },
      );
      const lifecycle: PaymentCheckoutLifecycle =
        response.intent.status === 'succeeded'
          ? 'payment_secured'
          : response.intent.status === 'pending_provider'
            ? 'awaiting_provider_confirmation'
            : 'failed';
      return {
        lifecycle,
        intent: response.intent,
        receipt:
          response.intent.status === 'succeeded'
            ? { intent: response.intent, rail: 'mpesa_stk' }
            : undefined,
        idempotencyKey,
      };
    } catch (caught) {
      if (caught instanceof ApiClientError) {
        const status = caught.normalized.error.status;
        if (status === 408 || status === 504) {
          return {
            lifecycle: 'timed_out_reconciling',
            error: 'Status reconciliation timed out. Try again when provider connectivity returns.',
            idempotencyKey,
          };
        }
        throw new Error(caught.normalized.error.message);
      }
      throw caught;
    }
  }
}
