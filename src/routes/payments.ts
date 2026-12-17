import { timingSafeEqual } from 'node:crypto';
import { Router, type Request } from 'express';
import { authorizeRole, type KonaRole } from '../middleware/authorizeRole';
import {
  HttpValidationError,
  requireE164Phone,
  requireEnum,
  requireNonEmptyString,
  requireUuid,
} from '../middleware/errorHandler';
import {
  PaymentGatewayService,
  type C2bTransactionInput,
  type DriverPayoutCommand,
  type PaymentIntentPurpose,
  type PaymentPayerRole,
} from '../services/PaymentGatewayService';

const ROLES = ['client', 'driver', 'guest', 'admin', 'operator'] as const;
const PURPOSES = [
  'trip_fare',
  'mileage_topup',
  'wallet_topup',
  'enterprise_topup',
] as const;
const PAYOUT_COMMANDS = [
  'BusinessPayment',
  'SalaryPayment',
  'PromotionPayment',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requestBody(request: Request): Record<string, unknown> {
  if (!isRecord(request.body)) {
    throw new HttpValidationError(400, 'VALIDATION_ERROR', 'A JSON request body is required.', {
      field: 'body',
    });
  }
  return request.body;
}

function identity(request: Request): { id: string; role: KonaRole } {
  if (!request.authIdentity) {
    throw new HttpValidationError(401, 'AUTHENTICATION_REQUIRED', 'Authentication required.');
  }
  return {
    id: requireUuid(request.authIdentity.userId, 'userId'),
    role: requireEnum(request.authIdentity.role, 'role', ROLES),
  };
}

function positiveInteger(value: unknown, field: string): number {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+$/.test(value)
        ? Number(value)
        : NaN;
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new HttpValidationError(400, 'VALIDATION_ERROR', `${field} must be a positive integer.`, {
      field,
    });
  }
  return parsed;
}

function nonNegativeInteger(value: unknown, field: string): number {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+$/.test(value)
        ? Number(value)
        : NaN;
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new HttpValidationError(400, 'VALIDATION_ERROR', `${field} must be a non-negative integer.`, {
      field,
    });
  }
  return parsed;
}

function callbackSecret(request: Request): string | null {
  const header = request.header('x-mpesa-webhook-secret');
  if (header?.trim()) {
    return header.trim();
  }
  const queryToken = request.query.token;
  return typeof queryToken === 'string' && queryToken.trim()
    ? queryToken.trim()
    : null;
}

function secureEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}

function isTrustedCallback(request: Request): boolean {
  const configuredSecret = process.env.MPESA_WEBHOOK_SECRET?.trim();
  const providedSecret = callbackSecret(request);
  const secretMatches =
    Boolean(configuredSecret && providedSecret) &&
    secureEqual(configuredSecret as string, providedSecret as string);
  const allowlistedIps = (process.env.MPESA_WEBHOOK_ALLOWED_IPS ?? '')
    .split(',')
    .map((ip: string) => ip.trim())
    .filter(Boolean);
  const sourceIp = request.ip ?? request.socket.remoteAddress ?? '';
  const ipMatches = allowlistedIps.length > 0 && allowlistedIps.includes(sourceIp);
  return secretMatches || ipMatches;
}

function requireTrustedCallback(request: Request): void {
  if (!isTrustedCallback(request)) {
    throw new HttpValidationError(401, 'WEBHOOK_UNAUTHORIZED', 'Webhook authentication failed.');
  }
}

function callbackRecord(payload: unknown): Record<string, unknown> {
  if (!isRecord(payload)) {
    throw new HttpValidationError(400, 'VALIDATION_ERROR', 'A JSON callback body is required.');
  }
  return payload;
}

function extractStkCallback(payload: Record<string, unknown>): {
  checkout_request_id: string;
  result_code: number | string;
  result_desc: string | null;
  provider_receipt_number: string | null;
} {
  const body = isRecord(payload.Body) ? payload.Body : payload;
  const callback = isRecord(body.stkCallback) ? body.stkCallback : body;
  const checkoutRequestId = callback.CheckoutRequestID;
  const resultCode = callback.ResultCode;
  if (
    typeof checkoutRequestId !== 'string' ||
    !checkoutRequestId.trim() ||
    (typeof resultCode !== 'number' && typeof resultCode !== 'string')
  ) {
    throw new HttpValidationError(400, 'VALIDATION_ERROR', 'STK callback fields are invalid.');
  }
  const metadata = isRecord(callback.CallbackMetadata)
    ? callback.CallbackMetadata
    : {};
  const items = Array.isArray(metadata.Item) ? metadata.Item : [];
  const receiptEntry = items.find(
    (item) => isRecord(item) && item.Name === 'MpesaReceiptNumber',
  );
  const receipt =
    isRecord(receiptEntry) && typeof receiptEntry.Value === 'string'
      ? receiptEntry.Value.trim()
      : null;
  return {
    checkout_request_id: checkoutRequestId.trim(),
    result_code: resultCode,
    result_desc: typeof callback.ResultDesc === 'string' ? callback.ResultDesc : null,
    provider_receipt_number: receipt || null,
  };
}

function extractC2bTransaction(payload: Record<string, unknown>): C2bTransactionInput {
  const amount = payload.TransAmount;
  if (typeof amount !== 'number' && typeof amount !== 'string') {
    return {
      trans_amount: '',
      raw_payload: payload,
    };
  }
  return {
    trans_id: typeof payload.TransID === 'string' ? payload.TransID : undefined,
    trans_amount: amount,
    bill_ref_number:
      typeof payload.BillRefNumber === 'string' ? payload.BillRefNumber : undefined,
    msisdn: typeof payload.MSISDN === 'string' ? payload.MSISDN : undefined,
    raw_payload: payload,
  };
}

function extractB2cCallback(payload: Record<string, unknown>): {
  originator_conversation_id?: string;
  conversation_id?: string;
  transaction_id?: string;
  result_code?: number | string;
  result_desc?: string;
} {
  const result = isRecord(payload.Result) ? payload.Result : payload;
  const transactionParameters = isRecord(result.ResultParameters)
    ? result.ResultParameters
    : {};
  const parameters = Array.isArray(transactionParameters.ResultParameter)
    ? transactionParameters.ResultParameter
    : [];
  const transactionEntry = parameters.find(
    (item) =>
      isRecord(item) &&
      ['TransactionID', 'TransactionReceipt'].includes(String(item.Key)),
  );
  const transactionId =
    typeof result.TransactionID === 'string'
      ? result.TransactionID
      : isRecord(transactionEntry) && typeof transactionEntry.Value === 'string'
        ? transactionEntry.Value
        : undefined;
  return {
    ...(typeof result.OriginatorConversationID === 'string'
      ? { originator_conversation_id: result.OriginatorConversationID }
      : {}),
    ...(typeof result.ConversationID === 'string'
      ? { conversation_id: result.ConversationID }
      : {}),
    ...(transactionId ? { transaction_id: transactionId } : {}),
    ...(typeof result.ResultCode === 'number' || typeof result.ResultCode === 'string'
      ? { result_code: result.ResultCode }
      : {}),
    ...(typeof result.ResultDesc === 'string'
      ? { result_desc: result.ResultDesc }
      : {}),
  };
}

export interface PaymentsRouterOptions {
  service?: Pick<
    PaymentGatewayService,
    | 'createStkPaymentIntent'
    | 'getPaymentIntent'
    | 'reconcilePendingStkIntent'
    | 'processStkCallback'
    | 'validateC2bTransaction'
    | 'confirmC2bTransaction'
    | 'requestDriverPayout'
    | 'getDriverPayout'
    | 'processB2cResultCallback'
    | 'processB2cTimeoutCallback'
    | 'refundPaymentIntent'
    | 'recordCashTripCommissionDebt'
    | 'getCashCommissionDebt'
    | 'settleCashCommissionDebt'
  >;
}

export function createPaymentsRouter(
  options: PaymentsRouterOptions = {},
): ReturnType<typeof Router> {
  const router = Router();
  const service = options.service ?? new PaymentGatewayService();

  router.post(
    '/checkout/stk',
    authorizeRole({ allowedRoles: ROLES }),
    async (request, response) => {
      const body = requestBody(request);
      const actor = identity(request);
      const idempotencyKey = requireNonEmptyString(
        request.header('Idempotency-Key'),
        'Idempotency-Key',
      );
      const intent = await service.createStkPaymentIntent({
        idempotency_key: idempotencyKey,
        purpose: requireEnum(body.purpose, 'purpose', PURPOSES) as PaymentIntentPurpose,
        payer_id: actor.id,
        payer_role: actor.role as PaymentPayerRole,
        payer_phone_e164: requireE164Phone(body.payer_phone_e164, 'payer_phone_e164'),
        amount_minor: positiveInteger(body.amount_minor, 'amount_minor'),
        ...(body.order_id === undefined || body.order_id === null
          ? {}
          : { order_id: requireUuid(body.order_id, 'order_id') }),
        currency: body.currency === undefined
          ? 'KES'
          : requireNonEmptyString(body.currency, 'currency'),
      });
      response.status(201).json({ status: 'ok', intent });
    },
  );

  router.get(
    '/intents/:intentId',
    authorizeRole({ allowedRoles: ROLES }),
    async (request, response) => {
      const actor = identity(request);
      const intent = await service.getPaymentIntent(
        requireUuid(request.params.intentId, 'intentId'),
        actor.id,
        actor.role as PaymentPayerRole,
      );
      response.status(200).json({ status: 'ok', intent });
    },
  );

  router.post(
    '/intents/:intentId/reconcile',
    authorizeRole({ allowedRoles: ROLES }),
    async (request, response) => {
      const actor = identity(request);
      const intentId = requireUuid(request.params.intentId, 'intentId');
      await service.getPaymentIntent(intentId, actor.id, actor.role as PaymentPayerRole);
      const intent = await service.reconcilePendingStkIntent(intentId);
      response.status(200).json({ status: 'ok', intent });
    },
  );

  router.post(
    '/intents/:intentId/refund',
    authorizeRole({ allowedRoles: ['admin', 'operator'] }),
    async (request, response) => {
      const intent = await service.refundPaymentIntent(
        requireUuid(request.params.intentId, 'intentId'),
      );
      response.status(200).json({ status: 'ok', intent });
    },
  );

  router.post(
    '/payouts/b2c',
    authorizeRole({ allowedRoles: ['driver', 'admin', 'operator'] }),
    async (request, response) => {
      const body = requestBody(request);
      const actor = identity(request);
      const idempotencyKey = requireNonEmptyString(
        request.header('Idempotency-Key'),
        'Idempotency-Key',
      );
      const driverId =
        actor.role === 'driver'
          ? actor.id
          : requireUuid(body.driver_id, 'driver_id');
      const payout = await service.requestDriverPayout({
        idempotency_key: idempotencyKey,
        driver_id: driverId,
        phone_e164: requireE164Phone(body.phone_e164, 'phone_e164'),
        amount_minor: positiveInteger(body.amount_minor, 'amount_minor'),
        ...(body.command_id === undefined
          ? {}
          : {
              command_id: requireEnum(
                body.command_id,
                'command_id',
                PAYOUT_COMMANDS,
              ) as DriverPayoutCommand,
            }),
        currency:
          body.currency === undefined
            ? 'KES'
            : requireNonEmptyString(body.currency, 'currency'),
        ...(body.remarks === undefined
          ? {}
          : { remarks: requireNonEmptyString(body.remarks, 'remarks') }),
        ...(body.occasion === undefined
          ? {}
          : { occasion: requireNonEmptyString(body.occasion, 'occasion') }),
      });
      response.status(201).json({ status: 'ok', payout });
    },
  );

  router.get(
    '/payouts/:payoutId',
    authorizeRole({ allowedRoles: ['driver', 'admin', 'operator'] }),
    async (request, response) => {
      const actor = identity(request);
      const payout = await service.getDriverPayout(
        requireUuid(request.params.payoutId, 'payoutId'),
        actor.id,
        actor.role as PaymentPayerRole,
      );
      response.status(200).json({ status: 'ok', payout });
    },
  );

  router.post('/callbacks/stk', async (request, response) => {
    requireTrustedCallback(request);
    const body = callbackRecord(request.body);
    const callback = extractStkCallback(body);
    await service.processStkCallback({ ...callback, raw_payload: body });
    response.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' });
  });

  router.post('/callbacks/c2b/validate', async (request, response) => {
    requireTrustedCallback(request);
    const body = callbackRecord(request.body);
    response.status(200).json(
      await service.validateC2bTransaction(extractC2bTransaction(body)),
    );
  });

  router.post('/callbacks/c2b/confirm', async (request, response) => {
    requireTrustedCallback(request);
    const body = callbackRecord(request.body);
    response.status(200).json(
      await service.confirmC2bTransaction(extractC2bTransaction(body)),
    );
  });

  router.post('/callbacks/b2c/result', async (request, response) => {
    requireTrustedCallback(request);
    await service.processB2cResultCallback(
      extractB2cCallback(callbackRecord(request.body)),
    );
    response.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' });
  });

  router.post('/callbacks/b2c/timeout', async (request, response) => {
    requireTrustedCallback(request);
    await service.processB2cTimeoutCallback(
      extractB2cCallback(callbackRecord(request.body)),
    );
    response.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' });
  });

  router.post(
    '/cash-debts',
    authorizeRole({ allowedRoles: ['driver', 'admin', 'operator'] }),
    async (request, response) => {
      const body = requestBody(request);
      const actor = identity(request);
      const driverId =
        actor.role === 'driver'
          ? actor.id
          : requireUuid(body.driver_id, 'driver_id');
      const debt = await service.recordCashTripCommissionDebt({
        driver_id: driverId,
        order_id: requireUuid(body.order_id, 'order_id'),
        gross_fare_minor: positiveInteger(body.gross_fare_minor, 'gross_fare_minor'),
        commission_minor: nonNegativeInteger(body.commission_minor, 'commission_minor'),
      });
      response.status(201).json({ status: 'ok', debt });
    },
  );

  router.post(
    '/cash-debts/:debtId/settle',
    authorizeRole({ allowedRoles: ['driver', 'admin', 'operator'] }),
    async (request, response) => {
      const actor = identity(request);
      const body = requestBody(request);
      const debt = await service.settleCashCommissionDebt({
        debt_id: requireUuid(request.params.debtId, 'debtId'),
        amount_minor: positiveInteger(body.amount_minor, 'amount_minor'),
        actor_id: actor.id,
        actor_role: actor.role as PaymentPayerRole,
      });
      response.status(200).json({ status: 'ok', debt });
    },
  );

  return router;
}

const paymentsRouter = createPaymentsRouter();
export default paymentsRouter;
