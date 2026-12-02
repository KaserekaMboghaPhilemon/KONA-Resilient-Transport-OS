import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { knex } from '../database/knex';
import { HttpValidationError } from '../middleware/errorHandler';
import {
  MpesaDarajaClient,
  type B2cPayoutResult,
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
export type DriverPayoutStatus =
  | 'initiated'
  | 'pending_provider'
  | 'succeeded'
  | 'failed'
  | 'timed_out'
  | 'reversed';
export type DriverPayoutCommand =
  | 'BusinessPayment'
  | 'SalaryPayment'
  | 'PromotionPayment';
export type CashCommissionDebtStatus =
  | 'open'
  | 'partially_settled'
  | 'settled'
  | 'waived';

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

export interface DriverPayoutRequest {
  payout_id: string;
  idempotency_key: string;
  driver_id: string;
  phone_e164: string;
  amount_minor: number;
  currency: string;
  command_id: DriverPayoutCommand;
  originator_conversation_id: string | null;
  conversation_id: string | null;
  transaction_id: string | null;
  status: DriverPayoutStatus;
  result_code: string | null;
  result_desc: string | null;
  failure_reason: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface CashCommissionDebt {
  debt_id: string;
  driver_id: string;
  order_id: string;
  gross_fare_minor: number;
  commission_minor: number;
  settled_minor: number;
  status: CashCommissionDebtStatus;
  created_at: Date;
  updated_at: Date;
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

export interface RequestDriverPayoutInput {
  idempotency_key: string;
  driver_id: string;
  phone_e164: string;
  amount_minor: number;
  command_id?: DriverPayoutCommand;
  currency?: string;
  remarks?: string;
  occasion?: string;
}

export interface ProcessB2cCallbackInput {
  originator_conversation_id?: string | null;
  conversation_id?: string | null;
  transaction_id?: string | null;
  result_code?: number | string | null;
  result_desc?: string | null;
}

export interface RecordCashTripCommissionDebtInput {
  driver_id: string;
  order_id: string;
  gross_fare_minor: number;
  commission_minor: number;
}

export interface SettleCashCommissionDebtInput {
  debt_id: string;
  amount_minor: number;
  actor_id: string;
  actor_role: PaymentPayerRole;
}

export type PaymentSettlementHook = (
  intent: PaymentIntent,
  trx?: Knex.Transaction,
) => Promise<void>;
export type PayoutHoldHook = (
  payout: DriverPayoutRequest,
  trx?: Knex.Transaction,
) => Promise<void>;
export type PayoutHoldReleaseHook = (
  payout: DriverPayoutRequest,
  reason: 'initiation_failed' | 'provider_failed' | 'provider_timeout',
  trx?: Knex.Transaction,
) => Promise<void>;
export type PaymentRefundHook = (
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
  refundIntent(intentId: string, onRefund?: PaymentRefundHook): Promise<PaymentIntent>;
  findPayoutByIdempotencyKey(key: string): Promise<DriverPayoutRequest | null>;
  createPayoutRequest(
    payout: DriverPayoutRequest,
  ): Promise<{ payout: DriverPayoutRequest; created: boolean }>;
  getPayoutRequest(payoutId: string): Promise<DriverPayoutRequest | null>;
  updatePayoutRequest(
    payoutId: string,
    patch: Partial<DriverPayoutRequest>,
  ): Promise<DriverPayoutRequest | null>;
  processPayoutCallback(input: {
    locator: {
      originator_conversation_id?: string | null;
      conversation_id?: string | null;
    };
    status: DriverPayoutStatus;
    result_code?: string | null;
    result_desc?: string | null;
    transaction_id?: string | null;
    failure_reason?: string | null;
    onFailure?: PayoutHoldReleaseHook;
    failureReason: 'provider_failed' | 'provider_timeout';
  }): Promise<DriverPayoutRequest | null>;
  findCashDebtByDriverOrder(
    driverId: string,
    orderId: string,
  ): Promise<CashCommissionDebt | null>;
  createCashDebt(
    debt: CashCommissionDebt,
  ): Promise<{ debt: CashCommissionDebt; created: boolean }>;
  getCashDebt(debtId: string): Promise<CashCommissionDebt | null>;
  settleCashDebt(debtId: string, amountMinor: number): Promise<CashCommissionDebt>;
}

export interface PaymentGatewayServiceOptions {
  store?: PaymentGatewayStore;
  darajaClient?: Pick<
    MpesaDarajaClient,
    'initiateStkPush' | 'queryStkPushStatus'
  > &
    Partial<Pick<MpesaDarajaClient, 'initiateB2cPayout'>>;
  onSuccessfulPayment?: PaymentSettlementHook;
  beforeDriverPayout?: PayoutHoldHook;
  releaseDriverPayoutHold?: PayoutHoldReleaseHook;
  onPaymentRefund?: PaymentRefundHook;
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
const TERMINAL_PAYOUT_STATUSES = new Set<DriverPayoutStatus>([
  'succeeded',
  'failed',
  'timed_out',
  'reversed',
]);
const PAYOUT_COMMANDS = [
  'BusinessPayment',
  'SalaryPayment',
  'PromotionPayment',
] as const;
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

function clonePayout(payout: DriverPayoutRequest): DriverPayoutRequest {
  return {
    ...payout,
    created_at: new Date(payout.created_at),
    updated_at: new Date(payout.updated_at),
  };
}

function cloneCashDebt(debt: CashCommissionDebt): CashCommissionDebt {
  return {
    ...debt,
    created_at: new Date(debt.created_at),
    updated_at: new Date(debt.updated_at),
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
  private readonly payouts = new Map<string, DriverPayoutRequest>();
  private readonly payoutIdempotencyKeys = new Map<string, string>();
  private readonly cashDebts = new Map<string, CashCommissionDebt>();
  private readonly cashDebtKeys = new Map<string, string>();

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

  async refundIntent(
    intentId: string,
    onRefund?: PaymentRefundHook,
  ): Promise<PaymentIntent> {
    const current = await this.getIntent(intentId);
    if (!current) {
      throw new HttpValidationError(404, 'PAYMENT_INTENT_NOT_FOUND', 'Payment intent not found.');
    }
    if (current.status === 'refunded') {
      return current;
    }
    if (current.status !== 'succeeded') {
      throw new HttpValidationError(
        409,
        'PAYMENT_NOT_REFUNDABLE',
        'Only succeeded payment intents can be refunded.',
      );
    }
    const refunded = await this.updateIntent(intentId, {
      status: 'refunded',
      updated_at: new Date(),
    });
    if (!refunded) {
      throw new Error('[PaymentGatewayService] Refunded payment intent disappeared.');
    }
    try {
      await onRefund?.(current);
    } catch (error) {
      await this.updateIntent(intentId, {
        status: 'succeeded',
        updated_at: new Date(),
      });
      throw error;
    }
    return refunded;
  }

  async findPayoutByIdempotencyKey(key: string): Promise<DriverPayoutRequest | null> {
    const id = this.payoutIdempotencyKeys.get(key);
    const payout = id ? this.payouts.get(id) : undefined;
    return payout ? clonePayout(payout) : null;
  }

  async createPayoutRequest(
    payout: DriverPayoutRequest,
  ): Promise<{ payout: DriverPayoutRequest; created: boolean }> {
    const existing = await this.findPayoutByIdempotencyKey(payout.idempotency_key);
    if (existing) {
      return { payout: existing, created: false };
    }
    this.payouts.set(payout.payout_id, clonePayout(payout));
    this.payoutIdempotencyKeys.set(payout.idempotency_key, payout.payout_id);
    return { payout: clonePayout(payout), created: true };
  }

  async getPayoutRequest(payoutId: string): Promise<DriverPayoutRequest | null> {
    const payout = this.payouts.get(payoutId);
    return payout ? clonePayout(payout) : null;
  }

  async updatePayoutRequest(
    payoutId: string,
    patch: Partial<DriverPayoutRequest>,
  ): Promise<DriverPayoutRequest | null> {
    const current = this.payouts.get(payoutId);
    if (!current) {
      return null;
    }
    const updated = clonePayout({ ...current, ...patch });
    this.payouts.set(payoutId, updated);
    return clonePayout(updated);
  }

  async processPayoutCallback(input: {
    locator: {
      originator_conversation_id?: string | null;
      conversation_id?: string | null;
    };
    status: DriverPayoutStatus;
    result_code?: string | null;
    result_desc?: string | null;
    transaction_id?: string | null;
    failure_reason?: string | null;
    onFailure?: PayoutHoldReleaseHook;
    failureReason: 'provider_failed' | 'provider_timeout';
  }): Promise<DriverPayoutRequest | null> {
    const payout = [...this.payouts.values()].find((candidate) =>
      (input.locator.originator_conversation_id
        ? candidate.originator_conversation_id === input.locator.originator_conversation_id
        : true) &&
      (input.locator.conversation_id
        ? candidate.conversation_id === input.locator.conversation_id
        : true) &&
      Boolean(input.locator.originator_conversation_id || input.locator.conversation_id),
    );
    if (!payout) {
      return null;
    }
    if (TERMINAL_PAYOUT_STATUSES.has(payout.status)) {
      return clonePayout(payout);
    }
    const before = clonePayout(payout);
    const updated = clonePayout({
      ...payout,
      status: input.status,
      result_code: input.result_code ?? null,
      result_desc: input.result_desc ?? null,
      transaction_id: input.transaction_id ?? payout.transaction_id,
      failure_reason: input.failure_reason ?? null,
      updated_at: new Date(),
    });
    this.payouts.set(updated.payout_id, updated);
    try {
      if (
        (input.status === 'failed' || input.status === 'timed_out') &&
        input.onFailure
      ) {
        await input.onFailure(clonePayout(before), input.failureReason);
      }
      return clonePayout(updated);
    } catch (error) {
      this.payouts.set(before.payout_id, before);
      throw error;
    }
  }

  async findCashDebtByDriverOrder(
    driverId: string,
    orderId: string,
  ): Promise<CashCommissionDebt | null> {
    const debtId = this.cashDebtKeys.get(`${driverId}:${orderId}`);
    const debt = debtId ? this.cashDebts.get(debtId) : undefined;
    return debt ? cloneCashDebt(debt) : null;
  }

  async createCashDebt(
    debt: CashCommissionDebt,
  ): Promise<{ debt: CashCommissionDebt; created: boolean }> {
    const existing = await this.findCashDebtByDriverOrder(debt.driver_id, debt.order_id);
    if (existing) {
      return { debt: existing, created: false };
    }
    this.cashDebts.set(debt.debt_id, cloneCashDebt(debt));
    this.cashDebtKeys.set(`${debt.driver_id}:${debt.order_id}`, debt.debt_id);
    return { debt: cloneCashDebt(debt), created: true };
  }

  async getCashDebt(debtId: string): Promise<CashCommissionDebt | null> {
    const debt = this.cashDebts.get(debtId);
    return debt ? cloneCashDebt(debt) : null;
  }

  async settleCashDebt(
    debtId: string,
    amountMinor: number,
  ): Promise<CashCommissionDebt> {
    const current = await this.getCashDebt(debtId);
    if (!current) {
      throw new HttpValidationError(404, 'CASH_DEBT_NOT_FOUND', 'Cash commission debt not found.');
    }
    const remaining = current.commission_minor - current.settled_minor;
    if (current.status === 'waived' || amountMinor > remaining) {
      throw new HttpValidationError(
        409,
        'CASH_DEBT_SETTLEMENT_INVALID',
        'Settlement exceeds the remaining cash commission debt.',
      );
    }
    const settled = current.settled_minor + amountMinor;
    const updated = cloneCashDebt({
      ...current,
      settled_minor: settled,
      status: settled === current.commission_minor ? 'settled' : 'partially_settled',
      updated_at: new Date(),
    });
    this.cashDebts.set(debtId, updated);
    return cloneCashDebt(updated);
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

  async refundIntent(
    intentId: string,
    onRefund?: PaymentRefundHook,
  ): Promise<PaymentIntent> {
    return this.database.transaction(async (trx) => {
        const currentRow = await trx('payment_intents')
          .where({ intent_id: intentId })
          .forUpdate()
          .first<PaymentIntent>();
        if (!currentRow) {
          throw new HttpValidationError(404, 'PAYMENT_INTENT_NOT_FOUND', 'Payment intent not found.');
        }
        const current = this.toIntent(currentRow);
        if (current.status === 'refunded') {
          return current;
        }
        if (current.status !== 'succeeded') {
          throw new HttpValidationError(
            409,
            'PAYMENT_NOT_REFUNDABLE',
            'Only succeeded payment intents can be refunded.',
          );
        }
        if (onRefund) {
          await onRefund(current, trx);
        }
        const [updated] = await trx('payment_intents')
          .where({ intent_id: intentId, status: 'succeeded' })
          .update({ status: 'refunded', updated_at: new Date() })
          .returning('*');
        if (!updated) {
          throw new HttpValidationError(
            409,
            'PAYMENT_NOT_REFUNDABLE',
            'Payment intent status changed before refund completed.',
          );
        }
        return this.toIntent(updated as PaymentIntent);
    });
  }

  async findPayoutByIdempotencyKey(key: string): Promise<DriverPayoutRequest | null> {
    const row = await this.database('driver_payout_requests')
        .where({ idempotency_key: key })
        .first<DriverPayoutRequest>();
    return row ? this.toPayout(row) : null;
  }

  async createPayoutRequest(
    payout: DriverPayoutRequest,
  ): Promise<{ payout: DriverPayoutRequest; created: boolean }> {
    const inserted = await this.database('driver_payout_requests')
        .insert(payout)
        .onConflict('idempotency_key')
        .ignore()
        .returning('*');
      if (inserted.length > 0) {
        return { payout: this.toPayout(inserted[0] as DriverPayoutRequest), created: true };
      }
      const existing = await this.findPayoutByIdempotencyKey(payout.idempotency_key);
      if (!existing) {
        throw new Error('[PaymentGatewayService] Idempotent payout insert did not return a record.');
      }
    return { payout: existing, created: false };
  }

  async getPayoutRequest(payoutId: string): Promise<DriverPayoutRequest | null> {
    const row = await this.database('driver_payout_requests')
        .where({ payout_id: payoutId })
        .first<DriverPayoutRequest>();
    return row ? this.toPayout(row) : null;
  }

  async updatePayoutRequest(
    payoutId: string,
    patch: Partial<DriverPayoutRequest>,
  ): Promise<DriverPayoutRequest | null> {
    const [row] = await this.database('driver_payout_requests')
        .where({ payout_id: payoutId })
        .update(patch)
        .returning('*');
    return row ? this.toPayout(row as DriverPayoutRequest) : null;
  }

    async processPayoutCallback(input: {
      locator: {
        originator_conversation_id?: string | null;
        conversation_id?: string | null;
      };
      status: DriverPayoutStatus;
      result_code?: string | null;
      result_desc?: string | null;
      transaction_id?: string | null;
      failure_reason?: string | null;
      onFailure?: PayoutHoldReleaseHook;
      failureReason: 'provider_failed' | 'provider_timeout';
    }): Promise<DriverPayoutRequest | null> {
      return this.database.transaction(async (trx) => {
        const builder = trx('driver_payout_requests');
        if (input.locator.originator_conversation_id) {
          builder.where({
            originator_conversation_id: input.locator.originator_conversation_id,
          });
        }
        if (input.locator.conversation_id) {
          builder.andWhere({ conversation_id: input.locator.conversation_id });
        }
        if (
          !input.locator.originator_conversation_id &&
          !input.locator.conversation_id
        ) {
          return null;
        }
        const row = await builder.forUpdate().first<DriverPayoutRequest>();
        if (!row) {
          return null;
        }
        const payout = this.toPayout(row);
        if (TERMINAL_PAYOUT_STATUSES.has(payout.status)) {
          return payout;
        }
        if (
          (input.status === 'failed' || input.status === 'timed_out') &&
          input.onFailure
        ) {
          await input.onFailure(payout, input.failureReason, trx);
        }
        const [updated] = await trx('driver_payout_requests')
          .where({ payout_id: payout.payout_id })
          .update({
            status: input.status,
            result_code: input.result_code ?? null,
            result_desc: input.result_desc ?? null,
            transaction_id: input.transaction_id ?? payout.transaction_id,
            failure_reason: input.failure_reason ?? null,
            updated_at: new Date(),
          })
          .returning('*');
        return updated ? this.toPayout(updated as DriverPayoutRequest) : null;
      });
    }

    async findCashDebtByDriverOrder(
      driverId: string,
      orderId: string,
    ): Promise<CashCommissionDebt | null> {
      const row = await this.database('cash_commission_debts')
        .where({ driver_id: driverId, order_id: orderId })
        .first<CashCommissionDebt>();
      return row ? this.toCashDebt(row) : null;
    }

    async createCashDebt(
      debt: CashCommissionDebt,
    ): Promise<{ debt: CashCommissionDebt; created: boolean }> {
      const inserted = await this.database('cash_commission_debts')
        .insert(debt)
        .onConflict(['driver_id', 'order_id'])
        .ignore()
        .returning('*');
      if (inserted.length > 0) {
        return { debt: this.toCashDebt(inserted[0] as CashCommissionDebt), created: true };
      }
      const existing = await this.findCashDebtByDriverOrder(debt.driver_id, debt.order_id);
      if (!existing) {
        throw new Error('[PaymentGatewayService] Cash debt insert did not return a record.');
      }
      return { debt: existing, created: false };
    }

    async getCashDebt(debtId: string): Promise<CashCommissionDebt | null> {
      const row = await this.database('cash_commission_debts')
        .where({ debt_id: debtId })
        .first<CashCommissionDebt>();
      return row ? this.toCashDebt(row) : null;
    }

    async settleCashDebt(
      debtId: string,
      amountMinor: number,
    ): Promise<CashCommissionDebt> {
      return this.database.transaction(async (trx) => {
        const row = await trx('cash_commission_debts')
          .where({ debt_id: debtId })
          .forUpdate()
          .first<CashCommissionDebt>();
        if (!row) {
          throw new HttpValidationError(404, 'CASH_DEBT_NOT_FOUND', 'Cash commission debt not found.');
        }
        const debt = this.toCashDebt(row);
        const remaining = debt.commission_minor - debt.settled_minor;
        if (debt.status === 'waived' || amountMinor > remaining) {
          throw new HttpValidationError(
            409,
            'CASH_DEBT_SETTLEMENT_INVALID',
            'Settlement exceeds the remaining cash commission debt.',
          );
        }
        const settled = debt.settled_minor + amountMinor;
        const [updated] = await trx('cash_commission_debts')
          .where({ debt_id: debtId })
          .update({
            settled_minor: settled,
            status: settled === debt.commission_minor ? 'settled' : 'partially_settled',
            updated_at: new Date(),
          })
          .returning('*');
        if (!updated) {
          throw new Error('[PaymentGatewayService] Cash debt settlement did not update a record.');
        }
        return this.toCashDebt(updated as CashCommissionDebt);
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

  private toPayout(row: DriverPayoutRequest): DriverPayoutRequest {
    return {
      ...row,
      amount_minor: Number(row.amount_minor),
      created_at: new Date(row.created_at),
      updated_at: new Date(row.updated_at),
    };
  }

  private toCashDebt(row: CashCommissionDebt): CashCommissionDebt {
    return {
      ...row,
      gross_fare_minor: Number(row.gross_fare_minor),
      commission_minor: Number(row.commission_minor),
      settled_minor: Number(row.settled_minor),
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
  > &
    Partial<Pick<MpesaDarajaClient, 'initiateB2cPayout'>>;
  private readonly onSuccessfulPayment?: PaymentSettlementHook;
  private readonly beforeDriverPayout?: PayoutHoldHook;
  private readonly releaseDriverPayoutHold?: PayoutHoldReleaseHook;
  private readonly onPaymentRefund?: PaymentRefundHook;
  private readonly clock: () => Date;

  constructor(options: PaymentGatewayServiceOptions = {}) {
    this.store = options.store ?? new KnexPaymentGatewayStore();
    this.darajaClient = options.darajaClient ?? new MpesaDarajaClient();
    this.onSuccessfulPayment = options.onSuccessfulPayment;
    this.beforeDriverPayout = options.beforeDriverPayout;
    this.releaseDriverPayoutHold = options.releaseDriverPayoutHold;
    this.onPaymentRefund = options.onPaymentRefund;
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

  async requestDriverPayout(input: RequestDriverPayoutInput): Promise<DriverPayoutRequest> {
    if (!input.idempotency_key?.trim()) {
      throw new HttpValidationError(400, 'VALIDATION_ERROR', 'idempotency_key is required.');
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.driver_id)) {
      throw new HttpValidationError(400, 'VALIDATION_ERROR', 'driver_id must be a UUID.');
    }
    if (!/^\+[1-9]\d{1,14}$/.test(input.phone_e164)) {
      throw new HttpValidationError(400, 'VALIDATION_ERROR', 'phone_e164 must be valid E.164.');
    }
    if (!Number.isSafeInteger(input.amount_minor) || input.amount_minor <= 0) {
      throw new HttpValidationError(400, 'VALIDATION_ERROR', 'amount_minor must be a positive integer.');
    }
    if (input.currency !== undefined && input.currency !== 'KES') {
      throw new HttpValidationError(400, 'VALIDATION_ERROR', 'B2C payouts must use KES.');
    }
    const commandId = input.command_id ?? 'BusinessPayment';
    if (!PAYOUT_COMMANDS.includes(commandId)) {
      throw new HttpValidationError(400, 'VALIDATION_ERROR', 'command_id is invalid.');
    }

    const now = this.clock();
    const payout: DriverPayoutRequest = {
      payout_id: randomUUID(),
      idempotency_key: input.idempotency_key.trim(),
      driver_id: input.driver_id,
      phone_e164: input.phone_e164,
      amount_minor: input.amount_minor,
      currency: input.currency ?? 'KES',
      command_id: commandId,
      originator_conversation_id: null,
      conversation_id: null,
      transaction_id: null,
      status: 'initiated',
      result_code: null,
      result_desc: null,
      failure_reason: null,
      created_at: new Date(now),
      updated_at: new Date(now),
    };
    const created = await this.store.createPayoutRequest(payout);
    if (
      created.payout.driver_id !== input.driver_id ||
      created.payout.phone_e164 !== input.phone_e164 ||
      created.payout.amount_minor !== input.amount_minor ||
      created.payout.command_id !== commandId ||
      created.payout.currency !== (input.currency ?? 'KES')
    ) {
      throw new HttpValidationError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'Idempotency-Key was already used for a different payout request.',
      );
    }
    if (!created.created) {
      return created.payout;
    }

    let holdCreated = false;
    try {
      if (this.beforeDriverPayout) {
        await this.beforeDriverPayout(created.payout);
        holdCreated = true;
      }
    } catch {
      if (this.releaseDriverPayoutHold) {
        await this.releaseDriverPayoutHold(created.payout, 'initiation_failed');
      }
      await this.store.updatePayoutRequest(payout.payout_id, {
        status: 'failed',
        result_code: 'GATEWAY_ERROR',
        result_desc: 'Payout provider is temporarily unavailable.',
        failure_reason: 'Payout hold could not be established.',
        updated_at: this.clock(),
      });
      throw new HttpValidationError(
        502,
        'PAYOUT_PROVIDER_UNAVAILABLE',
        'Payout request could not be prepared.',
      );
    }

    if (!this.darajaClient.initiateB2cPayout) {
      if (holdCreated && this.releaseDriverPayoutHold) {
        await this.releaseDriverPayoutHold(created.payout, 'initiation_failed');
      }
      await this.store.updatePayoutRequest(payout.payout_id, {
        status: 'failed',
        result_code: 'GATEWAY_ERROR',
        result_desc: 'Payout provider is temporarily unavailable.',
        failure_reason: 'B2C payout client is not configured.',
        updated_at: this.clock(),
      });
      throw new HttpValidationError(
        503,
        'PAYOUT_PROVIDER_UNAVAILABLE',
        'Payout provider is temporarily unavailable.',
      );
    }

    let response: B2cPayoutResult;
    try {
      response = await this.darajaClient.initiateB2cPayout({
        phone_e164: input.phone_e164,
        amount_minor: input.amount_minor,
        command_id: commandId,
        remarks: input.remarks?.trim() || 'KONA driver payout',
        ...(input.occasion?.trim() ? { occasion: input.occasion.trim() } : {}),
      });
    } catch {
      if (holdCreated && this.releaseDriverPayoutHold) {
        await this.releaseDriverPayoutHold(created.payout, 'initiation_failed');
      }
      await this.store.updatePayoutRequest(payout.payout_id, {
        status: 'failed',
        result_code: 'GATEWAY_ERROR',
        result_desc: 'Payout provider is temporarily unavailable.',
        failure_reason: 'Payout request could not be submitted.',
        updated_at: this.clock(),
      });
      throw new HttpValidationError(
        502,
        'PAYOUT_PROVIDER_UNAVAILABLE',
        'Payout provider is temporarily unavailable.',
      );
    }

    const updated = await this.store.updatePayoutRequest(payout.payout_id, {
      originator_conversation_id: response.originator_conversation_id,
      conversation_id: response.conversation_id,
      status: 'pending_provider',
      result_desc: response.response_description ?? null,
      updated_at: this.clock(),
    });
    if (!updated) {
      throw new Error('[PaymentGatewayService] Created payout request could not be updated.');
    }
    return updated;
  }

  async getDriverPayout(
    payoutId: string,
    actorId: string,
    actorRole: PaymentPayerRole,
  ): Promise<DriverPayoutRequest> {
    const payout = await this.store.getPayoutRequest(payoutId);
    if (
      !payout ||
      (payout.driver_id !== actorId && actorRole !== 'admin' && actorRole !== 'operator')
    ) {
      throw new HttpValidationError(404, 'PAYOUT_NOT_FOUND', 'Payout not found.');
    }
    return payout;
  }

  async processB2cResultCallback(input: ProcessB2cCallbackInput): Promise<DriverPayoutRequest | null> {
    if (input.result_code === undefined || input.result_code === null) {
      throw new HttpValidationError(400, 'VALIDATION_ERROR', 'ResultCode is required.');
    }
    const resultCode = String(input.result_code);
    const succeeded = resultCode === '0';
    return this.store.processPayoutCallback({
      locator: {
        ...(input.originator_conversation_id
          ? { originator_conversation_id: input.originator_conversation_id }
          : {}),
        ...(input.conversation_id ? { conversation_id: input.conversation_id } : {}),
      },
      status: succeeded ? 'succeeded' : 'failed',
      result_code: resultCode,
      result_desc: input.result_desc ?? null,
      ...(input.transaction_id ? { transaction_id: input.transaction_id } : {}),
      ...(!succeeded
        ? { failure_reason: 'Daraja reported a failed payout.' }
        : {}),
      ...(this.releaseDriverPayoutHold
        ? { onFailure: this.releaseDriverPayoutHold }
        : {}),
      failureReason: 'provider_failed',
    });
  }

  async processB2cTimeoutCallback(
    input: ProcessB2cCallbackInput,
  ): Promise<DriverPayoutRequest | null> {
    return this.store.processPayoutCallback({
      locator: {
        ...(input.originator_conversation_id
          ? { originator_conversation_id: input.originator_conversation_id }
          : {}),
        ...(input.conversation_id ? { conversation_id: input.conversation_id } : {}),
      },
      status: 'timed_out',
      result_code: input.result_code == null ? 'TIMEOUT' : String(input.result_code),
      result_desc: input.result_desc ?? 'Payout provider timed out.',
      failure_reason: 'Daraja payout timed out.',
      ...(this.releaseDriverPayoutHold
        ? { onFailure: this.releaseDriverPayoutHold }
        : {}),
      failureReason: 'provider_timeout',
    });
  }

  async refundPaymentIntent(intentId: string): Promise<PaymentIntent> {
    return this.store.refundIntent(intentId, this.onPaymentRefund);
  }

  async recordCashTripCommissionDebt(
    input: RecordCashTripCommissionDebtInput,
  ): Promise<CashCommissionDebt> {
    if (
      !Number.isSafeInteger(input.gross_fare_minor) ||
      input.gross_fare_minor <= 0 ||
      !Number.isSafeInteger(input.commission_minor) ||
      input.commission_minor < 0 ||
      input.commission_minor > input.gross_fare_minor
    ) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'Cash trip fare and commission amounts are invalid.',
      );
    }
    const now = this.clock();
    const debt: CashCommissionDebt = {
      debt_id: randomUUID(),
      driver_id: input.driver_id,
      order_id: input.order_id,
      gross_fare_minor: input.gross_fare_minor,
      commission_minor: input.commission_minor,
      settled_minor: 0,
      status: input.commission_minor === 0 ? 'settled' : 'open',
      created_at: new Date(now),
      updated_at: new Date(now),
    };
    const result = await this.store.createCashDebt(debt);
    if (
      result.debt.gross_fare_minor !== input.gross_fare_minor ||
      result.debt.commission_minor !== input.commission_minor
    ) {
      throw new HttpValidationError(
        409,
        'CASH_DEBT_CONFLICT',
        'Cash commission debt already exists with different amounts.',
      );
    }
    return result.debt;
  }

  async getCashCommissionDebt(debtId: string): Promise<CashCommissionDebt> {
    const debt = await this.store.getCashDebt(debtId);
    if (!debt) {
      throw new HttpValidationError(404, 'CASH_DEBT_NOT_FOUND', 'Cash commission debt not found.');
    }
    return debt;
  }

  async settleCashCommissionDebt(
    input: SettleCashCommissionDebtInput,
  ): Promise<CashCommissionDebt> {
    if (!Number.isSafeInteger(input.amount_minor) || input.amount_minor <= 0) {
      throw new HttpValidationError(400, 'VALIDATION_ERROR', 'amount_minor must be a positive integer.');
    }
    const debt = await this.getCashCommissionDebt(input.debt_id);
    if (
      input.actor_role === 'driver' &&
      input.actor_id !== debt.driver_id
    ) {
      throw new HttpValidationError(404, 'CASH_DEBT_NOT_FOUND', 'Cash commission debt not found.');
    }
    if (!['driver', 'admin', 'operator'].includes(input.actor_role)) {
      throw new HttpValidationError(403, 'FORBIDDEN', 'Insufficient role.');
    }
    return this.store.settleCashDebt(input.debt_id, input.amount_minor);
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
