import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { knex } from '../database/knex';
import { HttpValidationError } from '../middleware/errorHandler';
import {
  MpesaDarajaClient,
  type StkPushResult,
} from './MpesaDarajaClient';

export type PaymentIntentPurpose =
  | 'trip_fare'
  | 'mileage_topup'
  | 'wallet_topup'
  | 'enterprise_topup';
export type PaymentMethod =
  | 'mpesa_stk'
  | 'mpesa_c2b'
  | 'enterprise_token'
  | 'prepaid_mileage'
  | 'cash';
export type PaymentPayerRole = 'client' | 'driver' | 'guest' | 'admin' | 'operator';
export type PaymentIntentStatus =
  | 'initiated'
  | 'pending_provider'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'expired'
  | 'refunded';
export type PaymentCallbackChannel =
  | 'stk_callback'
  | 'c2b_validation'
  | 'c2b_confirmation'
  | 'stk_query';

export interface PaymentIntent {
  intent_id: string;
  idempotency_key: string;
  purpose: PaymentIntentPurpose;
  payment_method: PaymentMethod;
  payer_id: string;
  payer_role: PaymentPayerRole;
  payer_phone_e164: string | null;
  order_id: string | null;
  amount_minor: number;
  currency: string;
  provider: string;
  checkout_request_id: string | null;
  merchant_request_id: string | null;
  provider_receipt_number: string | null;
  account_reference: string;
  status: PaymentIntentStatus;
  result_code: string | null;
  result_desc: string | null;
  metadata: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
}

export interface PaymentCallbackEvent {
  event_id: string;
  dedupe_key: string;
  channel: PaymentCallbackChannel;
  checkout_request_id: string | null;
  provider_receipt_number: string | null;
  result_code: string;
  raw_payload: Record<string, unknown>;
  processed_at: Date;
}

export interface CreateStkPaymentIntentInput {
  idempotency_key: string;
  purpose: PaymentIntentPurpose;
  payer_id: string;
  payer_role: PaymentPayerRole;
  payer_phone_e164: string;
  amount_minor: number;
  order_id?: string | null;
  currency?: string;
  transaction_desc?: string;
}

export interface CreateC2bPaymentIntentInput {
  idempotency_key: string;
  purpose: PaymentIntentPurpose;
  payer_id: string;
  payer_role: PaymentPayerRole;
  payer_phone_e164?: string | null;
  amount_minor: number;
  order_id?: string | null;
  currency?: string;
}

export interface StkCallbackInput {
  checkout_request_id: string;
  result_code: number | string;
  result_desc?: string | null;
  provider_receipt_number?: string | null;
  raw_payload: Record<string, unknown>;
}

export interface C2bTransactionInput {
  trans_id?: string;
  trans_amount: number | string;
  bill_ref_number?: string;
  msisdn?: string;
  raw_payload?: Record<string, unknown>;
}

export interface C2bResponse {
  ResultCode: string;
  ResultDesc: string;
}

export type PaymentSettlementHook = (
  intent: PaymentIntent,
  trx?: Knex.Transaction,
) => Promise<void>;

interface ProcessCallbackInput {
  event: PaymentCallbackEvent;
  locator: { checkout_request_id: string } | { account_reference: string };
  status: PaymentIntentStatus;
  result_code: string;
  result_desc: string | null;
  provider_receipt_number?: string | null;
  onSuccess?: PaymentSettlementHook;
}

export interface PaymentGatewayStore {
  findIntentByIdempotencyKey(key: string): Promise<PaymentIntent | null>;
  createIntent(intent: PaymentIntent): Promise<{ intent: PaymentIntent; created: boolean }>;
  getIntent(intentId: string): Promise<PaymentIntent | null>;
  findIntentByAccountReference(reference: string): Promise<PaymentIntent | null>;
  updateIntent(
    intentId: string,
    patch: Partial<PaymentIntent>,
  ): Promise<PaymentIntent | null>;
  recordCallbackEvent(event: PaymentCallbackEvent): Promise<boolean>;
  processCallback(input: ProcessCallbackInput): Promise<{
    intent: PaymentIntent | null;
    duplicate: boolean;
  }>;
}

export interface PaymentGatewayServiceOptions {
  store?: PaymentGatewayStore;
  darajaClient?: Pick<
    MpesaDarajaClient,
    'initiateStkPush' | 'queryStkPushStatus'
  >;
  onSuccessfulPayment?: PaymentSettlementHook;
  clock?: () => Date;
}

const PURPOSES = [
  'trip_fare',
  'mileage_topup',
  'wallet_topup',
  'enterprise_topup',
] as const;
const PAYER_ROLES = ['client', 'driver', 'guest', 'admin', 'operator'] as const;
const TERMINAL_STATUSES = new Set<PaymentIntentStatus>([
  'succeeded',
  'failed',
  'cancelled',
  'expired',
  'refunded',
]);
const INVALID_MSISDN = { ResultCode: 'C2B00011', ResultDesc: 'Invalid MSISDN.' };
const INVALID_ACCOUNT = { ResultCode: 'C2B00012', ResultDesc: 'Invalid account number.' };
const INVALID_AMOUNT = { ResultCode: 'C2B00013', ResultDesc: 'Invalid amount.' };
const ACCEPTED_C2B = { ResultCode: '0', ResultDesc: 'Accepted' };

function cloneIntent(intent: PaymentIntent): PaymentIntent {
  return {
    ...intent,
    metadata: { ...intent.metadata },
    created_at: new Date(intent.created_at),
    updated_at: new Date(intent.updated_at),
  };
}

function cloneEvent(event: PaymentCallbackEvent): PaymentCallbackEvent {
  return {
    ...event,
    raw_payload: { ...event.raw_payload },
    processed_at: new Date(event.processed_at),
  };
}

function isValidAmount(value: number | string): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function wholeKshAmount(value: number | string): number | null {
  const text = String(value).trim();
  if (!/^\d+(?:\.0+)?$/.test(text)) {
    return null;
  }
  return isValidAmount(Number(text));
}

function isValidMsisdn(value: string | undefined): boolean {
  if (!value) {
    return false;
  }
  return /^\+?[1-9]\d{8,14}$/.test(value);
}

function callbackStatus(resultCode: string): PaymentIntentStatus {
  if (resultCode === '0') {
    return 'succeeded';
  }
  return resultCode === '1032' ? 'cancelled' : 'failed';
}

function newAccountReference(intentId: string): string {
  return `KONA${intentId.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

function isSameIntentRequest(
  existing: PaymentIntent,
  input: {
    purpose: PaymentIntentPurpose;
    payer_id: string;
    payer_role: PaymentPayerRole;
    amount_minor: number;
    order_id: string | null;
    payer_phone_e164: string | null;
    payment_method: PaymentMethod;
  },
): boolean {
  return (
    existing.purpose === input.purpose &&
    existing.payer_id === input.payer_id &&
    existing.payer_role === input.payer_role &&
    existing.amount_minor === input.amount_minor &&
    existing.order_id === input.order_id &&
    existing.payer_phone_e164 === input.payer_phone_e164 &&
    existing.payment_method === input.payment_method
  );
}

function newIntent(input: {
  idempotency_key: string;
  purpose: PaymentIntentPurpose;
  payment_method: PaymentMethod;
  payer_id: string;
  payer_role: PaymentPayerRole;
  payer_phone_e164: string | null;
  amount_minor: number;
  order_id?: string | null;
  currency?: string;
  status: PaymentIntentStatus;
  now: Date;
}): PaymentIntent {
  const intentId = randomUUID();
  return {
    intent_id: intentId,
    idempotency_key: input.idempotency_key,
    purpose: input.purpose,
    payment_method: input.payment_method,
    payer_id: input.payer_id,
    payer_role: input.payer_role,
    payer_phone_e164: input.payer_phone_e164,
    order_id: input.order_id ?? null,
    amount_minor: input.amount_minor,
    currency: input.currency ?? 'KES',
    provider: 'mpesa_daraja',
    checkout_request_id: null,
    merchant_request_id: null,
    provider_receipt_number: null,
    account_reference: newAccountReference(intentId),
    status: input.status,
    result_code: null,
    result_desc: null,
    metadata: {},
    created_at: new Date(input.now),
    updated_at: new Date(input.now),
  };
}

export class InMemoryPaymentGatewayStore implements PaymentGatewayStore {
  private readonly intents = new Map<string, PaymentIntent>();
  private readonly idempotencyKeys = new Map<string, string>();
  private readonly accountReferences = new Map<string, string>();
  private readonly events = new Map<string, PaymentCallbackEvent>();

  async findIntentByIdempotencyKey(key: string): Promise<PaymentIntent | null> {
    const id = this.idempotencyKeys.get(key);
    const intent = id ? this.intents.get(id) : undefined;
    return intent ? cloneIntent(intent) : null;
  }

  async createIntent(intent: PaymentIntent): Promise<{ intent: PaymentIntent; created: boolean }> {
    const existing = await this.findIntentByIdempotencyKey(intent.idempotency_key);
    if (existing) {
      return { intent: existing, created: false };
    }
    this.intents.set(intent.intent_id, cloneIntent(intent));
    this.idempotencyKeys.set(intent.idempotency_key, intent.intent_id);
    this.accountReferences.set(intent.account_reference, intent.intent_id);
    return { intent: cloneIntent(intent), created: true };
  }

  async getIntent(intentId: string): Promise<PaymentIntent | null> {
    const intent = this.intents.get(intentId);
    return intent ? cloneIntent(intent) : null;
  }

  async findIntentByAccountReference(reference: string): Promise<PaymentIntent | null> {
    const id = this.accountReferences.get(reference);
    const intent = id ? this.intents.get(id) : undefined;
    return intent ? cloneIntent(intent) : null;
  }

  async updateIntent(
    intentId: string,
    patch: Partial<PaymentIntent>,
  ): Promise<PaymentIntent | null> {
    const current = this.intents.get(intentId);
    if (!current) {
      return null;
    }
    const updated = cloneIntent({ ...current, ...patch });
    this.intents.set(intentId, updated);
    return cloneIntent(updated);
  }

  async recordCallbackEvent(event: PaymentCallbackEvent): Promise<boolean> {
    if (this.events.has(event.dedupe_key)) {
      return false;
    }
    this.events.set(event.dedupe_key, cloneEvent(event));
    return true;
  }

  async processCallback(input: ProcessCallbackInput): Promise<{
    intent: PaymentIntent | null;
    duplicate: boolean;
  }> {
    if (this.events.has(input.event.dedupe_key)) {
      return { intent: await this.findLocatedIntent(input.locator), duplicate: true };
    }
    this.events.set(input.event.dedupe_key, cloneEvent(input.event));
    try {
      const current = await this.findLocatedIntent(input.locator);
      if (!current || TERMINAL_STATUSES.has(current.status)) {
        return { intent: current, duplicate: false };
      }
      if (input.status === 'succeeded' && input.onSuccess) {
        await input.onSuccess(cloneIntent(current));
      }
      const updated = await this.updateIntent(current.intent_id, {
        status: input.status,
        result_code: input.result_code,
        result_desc: input.result_desc,
        ...(input.provider_receipt_number
          ? { provider_receipt_number: input.provider_receipt_number }
          : {}),
        updated_at: new Date(input.event.processed_at),
      });
      return { intent: updated, duplicate: false };
    } catch (error) {
      this.events.delete(input.event.dedupe_key);
      throw error;
    }
  }

  private async findLocatedIntent(
    locator: ProcessCallbackInput['locator'],
  ): Promise<PaymentIntent | null> {
    if ('checkout_request_id' in locator) {
      const match = [...this.intents.values()].find(
        (intent) => intent.checkout_request_id === locator.checkout_request_id,
      );
      return match ? cloneIntent(match) : null;
    }
    return this.findIntentByAccountReference(locator.account_reference);
  }
}

export class KnexPaymentGatewayStore implements PaymentGatewayStore {
  constructor(private readonly database: Knex = knex) {}

  async findIntentByIdempotencyKey(key: string): Promise<PaymentIntent | null> {
    const row = await this.database('payment_intents')
      .where({ idempotency_key: key })
      .first<PaymentIntent>();
    return row ? this.toIntent(row) : null;
  }

  async createIntent(intent: PaymentIntent): Promise<{ intent: PaymentIntent; created: boolean }> {
    const inserted = await this.database('payment_intents')
      .insert(intent)
      .onConflict('idempotency_key')
      .ignore()
      .returning('*');
    if (inserted.length > 0) {
      return { intent: this.toIntent(inserted[0] as PaymentIntent), created: true };
    }
    const existing = await this.findIntentByIdempotencyKey(intent.idempotency_key);
    if (!existing) {
      throw new Error('[PaymentGatewayService] Idempotent intent insert did not return a record.');
    }
    return { intent: existing, created: false };
  }

  async getIntent(intentId: string): Promise<PaymentIntent | null> {
    const row = await this.database('payment_intents')
      .where({ intent_id: intentId })
      .first<PaymentIntent>();
    return row ? this.toIntent(row) : null;
  }

  async findIntentByAccountReference(reference: string): Promise<PaymentIntent | null> {
    const row = await this.database('payment_intents')
      .where({ account_reference: reference })
      .first<PaymentIntent>();
    return row ? this.toIntent(row) : null;
  }

  async updateIntent(
    intentId: string,
    patch: Partial<PaymentIntent>,
  ): Promise<PaymentIntent | null> {
    const [row] = await this.database('payment_intents')
      .where({ intent_id: intentId })
      .update(patch)
      .returning('*');
    return row ? this.toIntent(row as PaymentIntent) : null;
  }

  async recordCallbackEvent(event: PaymentCallbackEvent): Promise<boolean> {
    const inserted = await this.database('payment_callback_events')
      .insert(event)
      .onConflict('dedupe_key')
      .ignore()
      .returning('event_id');
    return inserted.length > 0;
  }

  async processCallback(input: ProcessCallbackInput): Promise<{
    intent: PaymentIntent | null;
    duplicate: boolean;
  }> {
    return this.database.transaction(async (trx) => {
      const inserted = await trx('payment_callback_events')
        .insert(input.event)
        .onConflict('dedupe_key')
        .ignore()
        .returning('event_id');
      if (inserted.length === 0) {
        const duplicateIntent = await this.findLocatedIntent(trx, input.locator);
        return { intent: duplicateIntent, duplicate: true };
      }

      const current = await this.findLocatedIntent(trx, input.locator, true);
      if (!current || TERMINAL_STATUSES.has(current.status)) {
        return { intent: current, duplicate: false };
      }
      if (input.status === 'succeeded' && input.onSuccess) {
        await input.onSuccess(current, trx);
      }
      const [updated] = await trx('payment_intents')
        .where({ intent_id: current.intent_id })
        .update({
          status: input.status,
          result_code: input.result_code,
          result_desc: input.result_desc,
          ...(input.provider_receipt_number
            ? { provider_receipt_number: input.provider_receipt_number }
            : {}),
          updated_at: input.event.processed_at,
        })
        .returning('*');
      return {
        intent: updated ? this.toIntent(updated as PaymentIntent) : null,
        duplicate: false,
      };
    });
  }

  private async findLocatedIntent(
    query: Knex | Knex.Transaction,
    locator: ProcessCallbackInput['locator'],
    forUpdate = false,
  ): Promise<PaymentIntent | null> {
    const builder = 'checkout_request_id' in locator
      ? query('payment_intents').where({
          checkout_request_id: locator.checkout_request_id,
        })
      : query('payment_intents').where({
          account_reference: locator.account_reference,
        });
    if (forUpdate) {
      builder.forUpdate();
    }
    const row = await builder.first<PaymentIntent>();
    return row ? this.toIntent(row) : null;
  }

  private toIntent(row: PaymentIntent): PaymentIntent {
    return {
      ...row,
      amount_minor: Number(row.amount_minor),
      metadata:
        typeof row.metadata === 'string'
          ? JSON.parse(row.metadata) as Record<string, unknown>
          : row.metadata,
      created_at: new Date(row.created_at),
      updated_at: new Date(row.updated_at),
    };
  }
}

export class PaymentGatewayService {
  private readonly store: PaymentGatewayStore;
  private readonly darajaClient: Pick<
    MpesaDarajaClient,
    'initiateStkPush' | 'queryStkPushStatus'
  >;
  private readonly onSuccessfulPayment?: PaymentSettlementHook;
  private readonly clock: () => Date;

  constructor(options: PaymentGatewayServiceOptions = {}) {
    this.store = options.store ?? new KnexPaymentGatewayStore();
    this.darajaClient = options.darajaClient ?? new MpesaDarajaClient();
    this.onSuccessfulPayment = options.onSuccessfulPayment;
    this.clock = options.clock ?? (() => new Date());
  }

  async createStkPaymentIntent(input: CreateStkPaymentIntentInput): Promise<PaymentIntent> {
    this.validateIntentInput(input);
    if (!/^\+[1-9]\d{1,14}$/.test(input.payer_phone_e164)) {
      throw new HttpValidationError(400, 'VALIDATION_ERROR', 'payer_phone_e164 must be valid E.164.');
    }
    const intent = newIntent({
      ...input,
      payment_method: 'mpesa_stk',
      payer_phone_e164: input.payer_phone_e164,
      status: 'initiated',
      now: this.clock(),
    });
    const created = await this.store.createIntent(intent);
    this.assertIdempotentReplay(created.intent, {
      ...input,
      order_id: input.order_id ?? null,
      payer_phone_e164: input.payer_phone_e164,
      payment_method: 'mpesa_stk',
    });
    if (!created.created) {
      return created.intent;
    }

    let stk: StkPushResult;
    try {
      stk = await this.darajaClient.initiateStkPush({
        phone_e164: input.payer_phone_e164,
        amount_minor: input.amount_minor,
        account_reference: intent.account_reference,
        transaction_desc: input.transaction_desc ?? input.purpose,
      });
    } catch {
      await this.store.updateIntent(intent.intent_id, {
        status: 'failed',
        result_code: 'GATEWAY_ERROR',
        result_desc: 'Payment provider is temporarily unavailable.',
        updated_at: this.clock(),
      });
      throw new HttpValidationError(
        502,
        'PAYMENT_PROVIDER_UNAVAILABLE',
        'Payment provider is temporarily unavailable.',
      );
    }

    const updated = await this.store.updateIntent(intent.intent_id, {
      checkout_request_id: stk.checkout_request_id,
      merchant_request_id: stk.merchant_request_id,
      status: 'pending_provider',
      metadata: {
        ...(stk.customer_message ? { customer_message: stk.customer_message } : {}),
      },
      updated_at: this.clock(),
    });
    if (!updated) {
      throw new Error('[PaymentGatewayService] Created payment intent could not be updated.');
    }
    return updated;
  }

  async createC2bPaymentIntent(
    input: CreateC2bPaymentIntentInput,
  ): Promise<PaymentIntent> {
    this.validateIntentInput(input);
    const intent = newIntent({
      ...input,
      payment_method: 'mpesa_c2b',
      payer_phone_e164: input.payer_phone_e164 ?? null,
      status: 'pending_provider',
      now: this.clock(),
    });
    const created = await this.store.createIntent(intent);
    this.assertIdempotentReplay(created.intent, {
      ...input,
      order_id: input.order_id ?? null,
      payer_phone_e164: input.payer_phone_e164 ?? null,
      payment_method: 'mpesa_c2b',
    });
    return created.intent;
  }

  async getPaymentIntent(
    intentId: string,
    actorId: string,
    actorRole: PaymentPayerRole,
  ): Promise<PaymentIntent> {
    const intent = await this.store.getIntent(intentId);
    if (
      !intent ||
      (actorId !== intent.payer_id && actorRole !== 'admin' && actorRole !== 'operator')
    ) {
      throw new HttpValidationError(404, 'PAYMENT_INTENT_NOT_FOUND', 'Payment intent not found.');
    }
    return intent;
  }

  async processStkCallback(input: StkCallbackInput): Promise<{
    intent: PaymentIntent | null;
    duplicate: boolean;
  }> {
    const resultCode = String(input.result_code);
    const receipt = input.provider_receipt_number?.trim() || null;
    const processedAt = this.clock();
    const event: PaymentCallbackEvent = {
      event_id: randomUUID(),
      dedupe_key: `stk:${input.checkout_request_id}:${receipt ?? `result-${resultCode}`}`,
      channel: 'stk_callback',
      checkout_request_id: input.checkout_request_id,
      provider_receipt_number: receipt,
      result_code: resultCode,
      raw_payload: input.raw_payload,
      processed_at: processedAt,
    };
    return this.store.processCallback({
      event,
      locator: { checkout_request_id: input.checkout_request_id },
      status: callbackStatus(resultCode),
      result_code: resultCode,
      result_desc: input.result_desc ?? null,
      ...(receipt ? { provider_receipt_number: receipt } : {}),
      ...(this.onSuccessfulPayment ? { onSuccess: this.onSuccessfulPayment } : {}),
    });
  }

  async reconcilePendingStkIntent(intentId: string): Promise<PaymentIntent> {
    const intent = await this.store.getIntent(intentId);
    if (!intent) {
      throw new HttpValidationError(404, 'PAYMENT_INTENT_NOT_FOUND', 'Payment intent not found.');
    }
    if (intent.status !== 'pending_provider' || !intent.checkout_request_id) {
      return intent;
    }

    let queryResult: Record<string, unknown>;
    try {
      queryResult = await this.darajaClient.queryStkPushStatus(intent.checkout_request_id);
    } catch {
      throw new HttpValidationError(
        502,
        'PAYMENT_PROVIDER_UNAVAILABLE',
        'Payment status is temporarily unavailable.',
      );
    }
    const code = queryResult.ResultCode;
    if (code === undefined || code === null || String(code).length === 0) {
      return intent;
    }
    const resultCode = String(code);
    const receipt = this.stringField(queryResult, 'MpesaReceiptNumber');
    const processedAt = this.clock();
    const event: PaymentCallbackEvent = {
      event_id: randomUUID(),
      dedupe_key: `stk_query:${intent.checkout_request_id}:${resultCode}:${receipt ?? ''}`,
      channel: 'stk_query',
      checkout_request_id: intent.checkout_request_id,
      provider_receipt_number: receipt,
      result_code: resultCode,
      raw_payload: queryResult,
      processed_at: processedAt,
    };
    const result = await this.store.processCallback({
      event,
      locator: { checkout_request_id: intent.checkout_request_id },
      status: callbackStatus(resultCode),
      result_code: resultCode,
      result_desc: this.stringField(queryResult, 'ResultDesc'),
      ...(receipt ? { provider_receipt_number: receipt } : {}),
      ...(this.onSuccessfulPayment ? { onSuccess: this.onSuccessfulPayment } : {}),
    });
    return result.intent ?? intent;
  }

  async validateC2bTransaction(input: C2bTransactionInput): Promise<C2bResponse> {
    const amount = wholeKshAmount(input.trans_amount);
    let response: C2bResponse;
    let intent: PaymentIntent | null = null;
    if (amount === null) {
      response = INVALID_AMOUNT;
    } else if (input.bill_ref_number?.trim()) {
      intent = await this.store.findIntentByAccountReference(input.bill_ref_number.trim());
      const completedReplay =
        intent?.status === 'succeeded' &&
        Boolean(input.trans_id?.trim()) &&
        intent.provider_receipt_number === input.trans_id?.trim();
      if (
        !intent ||
        intent.payment_method !== 'mpesa_c2b' ||
        (intent.status !== 'pending_provider' && !completedReplay)
      ) {
        response = isValidMsisdn(input.msisdn) ? INVALID_ACCOUNT : INVALID_MSISDN;
      } else if (intent.amount_minor !== amount) {
        response = INVALID_AMOUNT;
      } else {
        response = ACCEPTED_C2B;
      }
    } else {
      response = isValidMsisdn(input.msisdn) ? INVALID_ACCOUNT : INVALID_MSISDN;
    }

    if (input.trans_id?.trim()) {
      await this.store.recordCallbackEvent({
        event_id: randomUUID(),
        dedupe_key: `c2b_validation:${input.trans_id.trim()}`,
        channel: 'c2b_validation',
        checkout_request_id: null,
        provider_receipt_number: input.trans_id.trim(),
        result_code: response.ResultCode,
        raw_payload: input.raw_payload ?? {},
        processed_at: this.clock(),
      });
    }
    return response;
  }

  async confirmC2bTransaction(
    input: C2bTransactionInput,
  ): Promise<C2bResponse> {
    const validation = await this.validateC2bTransaction(input);
    if (validation.ResultCode !== '0') {
      return validation;
    }
    const reference = input.bill_ref_number!.trim();
    const transactionId = input.trans_id?.trim();
    if (!transactionId) {
      return INVALID_ACCOUNT;
    }
    const intent = await this.store.findIntentByAccountReference(reference);
    if (!intent) {
      return INVALID_ACCOUNT;
    }
    const processedAt = this.clock();
    const event: PaymentCallbackEvent = {
      event_id: randomUUID(),
      dedupe_key: `c2b_confirmation:${transactionId}`,
      channel: 'c2b_confirmation',
      checkout_request_id: null,
      provider_receipt_number: transactionId,
      result_code: '0',
      raw_payload: input.raw_payload ?? {},
      processed_at: processedAt,
    };
    await this.store.processCallback({
      event,
      locator: { account_reference: reference },
      status: 'succeeded',
      result_code: '0',
      result_desc: 'Accepted',
      provider_receipt_number: transactionId,
      ...(this.onSuccessfulPayment ? { onSuccess: this.onSuccessfulPayment } : {}),
    });
    return ACCEPTED_C2B;
  }

  private validateIntentInput(input: {
    idempotency_key: string;
    purpose: PaymentIntentPurpose;
    payer_id: string;
    payer_role: PaymentPayerRole;
    amount_minor: number;
    currency?: string;
    order_id?: string | null;
  }): void {
    if (typeof input.idempotency_key !== 'string' || !input.idempotency_key.trim()) {
      throw new HttpValidationError(400, 'VALIDATION_ERROR', 'idempotency_key is required.');
    }
    if (!PURPOSES.includes(input.purpose)) {
      throw new HttpValidationError(400, 'VALIDATION_ERROR', 'purpose is invalid.');
    }
    if (!PAYER_ROLES.includes(input.payer_role)) {
      throw new HttpValidationError(400, 'VALIDATION_ERROR', 'payer_role is invalid.');
    }
    if (!input.payer_id || !Number.isSafeInteger(input.amount_minor) || input.amount_minor <= 0) {
      throw new HttpValidationError(400, 'VALIDATION_ERROR', 'Payment intent fields are invalid.');
    }
    if (input.currency !== undefined && input.currency !== 'KES') {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'Daraja payment intents must use KES.',
      );
    }
  }

  private assertIdempotentReplay(
    existing: PaymentIntent,
    input: {
      purpose: PaymentIntentPurpose;
      payer_id: string;
      payer_role: PaymentPayerRole;
      amount_minor: number;
      order_id: string | null;
      payer_phone_e164: string | null;
      payment_method: PaymentMethod;
    },
  ): void {
    if (!isSameIntentRequest(existing, input)) {
      throw new HttpValidationError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'Idempotency-Key was already used for a different payment request.',
      );
    }
  }

  private stringField(
    value: Record<string, unknown>,
    field: string,
  ): string | null {
    const result = value[field];
    return typeof result === 'string' && result.trim() ? result.trim() : null;
  }
}
