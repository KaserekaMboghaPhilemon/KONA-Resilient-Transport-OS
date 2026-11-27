import { createHash, randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { knex } from '../database/knex';

const KM_SCALE = 1_000n;
const RATE_SCALE = 1_000_000n;
const MONEY_PRODUCT_SCALE = KM_SCALE * RATE_SCALE;
const DEFAULT_MAX_GPS_GAP_MS = 120_000;

type MileagePhase = 'progress' | 'complete';
type MileageReservationStatus =
  | 'reserved'
  | 'in_progress'
  | 'settled'
  | 'cancelled'
  | 'shortfall_pending';

export interface MileageTrackPoint {
  latitude?: number | null;
  longitude?: number | null;
  timestamp: number;
  h3_cell?: string | null;
}

export interface MileageDistanceResult {
  actual_km: number;
  is_complete: boolean;
  gps_segments: number;
  h3_segments: number;
  unresolved_segments: number;
}

export type H3CellDistanceAdapter = (
  fromCell: string,
  toCell: string,
) => number | null;

export interface MileagePurchaseInput {
  client_id: string;
  currency_code: string;
  payment_account_id: string;
  purchased_km: number | string;
  rate_per_km_minor: number | string;
  idempotency_key: string;
  rate_source?: string;
}

export interface MileagePurchaseResult {
  purchase_id: string;
  rate_snapshot_id: string;
  purchased_km: string;
  amount_minor: string;
  replayed: boolean;
}

export interface MileageReservationInput {
  order_id: string;
  client_id: string;
  reserved_km: number | string;
  idempotency_key: string;
}

export interface MileageTrackUsageInput extends Omit<MileageUsageInput, 'actual_km'> {
  points: readonly MileageTrackPoint[];
  h3DistanceKm?: H3CellDistanceAdapter;
  maxGpsGapMs?: number;
}

export interface MileageReservationResult {
  reservation_id: string;
  order_id: string;
  reserved_km: string;
  status: MileageReservationStatus;
  replayed: boolean;
}

export interface MileageCancellationInput {
  order_id: string;
  client_id: string;
  idempotency_key: string;
}

export interface MileageUsageInput {
  order_id: string;
  client_id: string;
  driver_id?: string;
  actual_km: number | string;
  phase: MileagePhase;
  idempotency_key: string;
}

export interface MileageUsageResult {
  deduction_id: string;
  reservation_id: string;
  actual_km: string;
  deducted_km: string;
  shortfall_km: string;
  shortfall_detected: boolean;
  payout_amount_minor: string;
  status: 'deducted' | 'settled' | 'shortfall_pending';
  replayed: boolean;
}

interface IdempotencyClaim {
  idempotency_key: string;
  operation_type: string;
  payload_sha256: string;
  result_id: string;
}

interface AccountRow {
  ledger_account_id: string;
  account_type: string;
  currency_code: string;
  client_id: string | null;
  driver_id: string | null;
  current_balance_minor: number | string;
  is_active: boolean;
}

interface OrderRow {
  order_id: string;
  client_id: string;
  active_driver_id: string | null;
  status: string;
  currency_code: string;
  driver_share_bps: number | string;
  kona_commission_bps: number | string;
}

interface MileageWalletRow {
  client_id: string;
  currency_code: string;
  balance_km: number | string;
  reserved_km: number | string;
}

interface MileagePurchaseRow {
  purchase_id: string;
  client_id: string;
  currency_code: string;
  rate_snapshot_id: string;
  purchased_km: number | string;
  available_km: number | string;
  reserved_km: number | string;
  spent_km: number | string;
  cost_recognized_minor: number | string;
  amount_minor: number | string;
  purchased_at: Date | string;
}

interface MileageReservationRow {
  reservation_id: string;
  order_id: string;
  client_id: string;
  currency_code: string;
  reserved_km: number | string;
  consumed_km: number | string;
  released_km: number | string;
  actual_km: number | string;
  shortfall_km: number | string;
  payout_amount_minor: number | string;
  status: MileageReservationStatus;
}

interface MileageReservationLotRow {
  reservation_id: string;
  purchase_id: string;
  reserved_km: number | string;
  additional_km: number | string;
  consumed_reserved_km: number | string;
  consumed_additional_km: number | string;
  released_km: number | string;
  cost_recognized_minor: number | string;
}

function scaledInteger(value: number | string, scale: bigint, decimals: number, label: string): bigint {
  const text = String(value).trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) {
    throw new TypeError(`${label} must be a non-negative decimal number.`);
  }
  const fraction = match[2] ?? '';
  if (fraction.length > decimals) {
    throw new RangeError(`${label} supports at most ${decimals} decimal places.`);
  }
  return BigInt(match[1]) * scale + BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0');
}

function kmUnits(value: number | string): bigint {
  return scaledInteger(value, KM_SCALE, 3, 'kilometers');
}

function rateUnits(value: number | string): bigint {
  return scaledInteger(value, RATE_SCALE, 6, 'rate_per_km_minor');
}

function kmText(value: bigint): string {
  return `${value / KM_SCALE}.${(value % KM_SCALE).toString().padStart(3, '0')}`;
}

function kmNumberText(value: number | string): string {
  return kmText(kmUnits(value));
}

function minorText(value: bigint): string {
  if (value < 0n) {
    throw new RangeError('Monetary values cannot be negative.');
  }
  return value.toString();
}

function integerMinor(value: number | string, label: string): bigint {
  const text = String(value);
  if (!/^\d+$/.test(text)) {
    throw new TypeError(`${label} must be a non-negative integer in minor currency units.`);
  }
  return BigInt(text);
}

function calculateRateAmountMinor(rate: bigint, kilometers: bigint): bigint {
  const product = rate * kilometers;
  return (product + MONEY_PRODUCT_SCALE / 2n) / MONEY_PRODUCT_SCALE;
}

function addHash(payload: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function assertIdempotencyKey(value: string): void {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 128) {
    throw new TypeError('idempotency_key must contain 1 to 128 characters.');
  }
}

function assertCurrencyCode(value: string): void {
  if (!/^[A-Z]{3}$/.test(value)) {
    throw new TypeError('currency_code must be a three-letter uppercase code.');
  }
}

function incrementKm(base: number | string, delta: bigint): string {
  return kmText(kmUnits(String(base)) + delta);
}

function decrementKm(base: number | string, delta: bigint, label: string): string {
  const remaining = kmUnits(String(base)) - delta;
  if (remaining < 0n) {
    throw new Error(`${label} would become negative.`);
  }
  return kmText(remaining);
}

function accountBalance(account: AccountRow): bigint {
  return integerMinor(account.current_balance_minor, 'account balance');
}

function roundedGpsDistanceKm(from: MileageTrackPoint, to: MileageTrackPoint): number | null {
  if (
    typeof from.latitude !== 'number' ||
    typeof from.longitude !== 'number' ||
    typeof to.latitude !== 'number' ||
    typeof to.longitude !== 'number' ||
    !Number.isFinite(from.latitude) ||
    !Number.isFinite(from.longitude) ||
    !Number.isFinite(to.latitude) ||
    !Number.isFinite(to.longitude) ||
    from.latitude < -90 ||
    from.latitude > 90 ||
    to.latitude < -90 ||
    to.latitude > 90 ||
    from.longitude < -180 ||
    from.longitude > 180 ||
    to.longitude < -180 ||
    to.longitude > 180
  ) {
    return null;
  }

  const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(to.latitude - from.latitude);
  const longitudeDelta = toRadians(to.longitude - from.longitude);
  const fromLatitude = toRadians(from.latitude);
  const toLatitude = toRadians(to.latitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  const bounded = Math.min(1, Math.max(0, haversine));
  return (2 * 6371 * Math.atan2(Math.sqrt(bounded), Math.sqrt(1 - bounded)));
}

export function calculateActualKilometers(
  points: readonly MileageTrackPoint[],
  h3DistanceKm?: H3CellDistanceAdapter,
  maxGpsGapMs = DEFAULT_MAX_GPS_GAP_MS,
): MileageDistanceResult {
  if (!Number.isFinite(maxGpsGapMs) || maxGpsGapMs <= 0) {
    throw new RangeError('maxGpsGapMs must be a positive finite duration.');
  }
  if (points.some((point) => !Number.isSafeInteger(point.timestamp) || point.timestamp < 0)) {
    throw new TypeError('Every telemetry point must have a non-negative integer timestamp.');
  }

  const ordered = [...points].sort((a, b) => a.timestamp - b.timestamp);
  let totalKm = 0;
  let gpsSegments = 0;
  let h3Segments = 0;
  let unresolvedSegments = 0;

  for (let index = 1; index < ordered.length; index += 1) {
    const from = ordered[index - 1];
    const to = ordered[index];
    const gap = to.timestamp - from.timestamp;
    const gpsDistance = roundedGpsDistanceKm(from, to);
    if (gpsDistance !== null && gap <= maxGpsGapMs) {
      totalKm += gpsDistance;
      gpsSegments += 1;
      continue;
    }

    const fromCell = from.h3_cell?.trim() ?? '';
    const toCell = to.h3_cell?.trim() ?? '';
    if (fromCell && toCell && h3DistanceKm) {
      const deadReckonedKm = h3DistanceKm(fromCell, toCell);
      if (deadReckonedKm !== null && Number.isFinite(deadReckonedKm) && deadReckonedKm >= 0) {
        totalKm += deadReckonedKm;
        h3Segments += 1;
        continue;
      }
    }
    unresolvedSegments += 1;
  }

  const units = BigInt(Math.round(totalKm * Number(KM_SCALE)));
  return {
    actual_km: Number(units) / Number(KM_SCALE),
    is_complete: unresolvedSegments === 0,
    gps_segments: gpsSegments,
    h3_segments: h3Segments,
    unresolved_segments: unresolvedSegments,
  };
}

async function claimIdempotency(
  trx: Knex.Transaction,
  operationType: string,
  key: string,
  payloadHash: string,
  resultId: string,
): Promise<{ replayed: boolean; resultId: string }> {
  assertIdempotencyKey(key);
  const inserted = await trx('mileage_idempotency_keys')
    .insert({
      idempotency_key: key,
      operation_type: operationType,
      payload_sha256: payloadHash,
      result_id: resultId,
    })
    .onConflict('idempotency_key')
    .ignore()
    .returning(['idempotency_key']);
  if (inserted.length > 0) {
    return { replayed: false, resultId };
  }

  const existing = await trx('mileage_idempotency_keys')
    .where({ idempotency_key: key })
    .forUpdate()
    .first<IdempotencyClaim>();
  if (
    !existing ||
    existing.operation_type !== operationType ||
    existing.payload_sha256 !== payloadHash
  ) {
    throw new Error('[MileageTokenService] Idempotency key conflicts with a different operation.');
  }
  return { replayed: true, resultId: existing.result_id };
}

async function ensureWallet(
  trx: Knex.Transaction,
  clientId: string,
  currencyCode: string,
): Promise<MileageWalletRow> {
  await trx('mileage_wallets')
    .insert({ client_id: clientId, currency_code: currencyCode, balance_km: '0.000', reserved_km: '0.000' })
    .onConflict(['client_id', 'currency_code'])
    .ignore();
  const wallet = await trx('mileage_wallets')
    .where({ client_id: clientId, currency_code: currencyCode })
    .forUpdate()
    .first<MileageWalletRow>();
  if (!wallet) {
    throw new Error('[MileageTokenService] Mileage wallet could not be created or loaded.');
  }
  return wallet;
}

async function getAccount(
  trx: Knex.Transaction,
  filters: Record<string, unknown>,
): Promise<AccountRow | undefined> {
  return trx('ledger_accounts')
    .where(filters)
    .forUpdate()
    .first<AccountRow>();
}

function validateAccount(
  account: AccountRow | undefined,
  accountType: string,
  currencyCode: string,
): asserts account is AccountRow {
  if (
    !account ||
    !account.is_active ||
    account.account_type !== accountType ||
    account.currency_code !== currencyCode
  ) {
    throw new Error(`[MileageTokenService] An active ${accountType} account in ${currencyCode} is required.`);
  }
}

async function ensureMileageLiabilityAccount(
  trx: Knex.Transaction,
  clientId: string,
  currencyCode: string,
): Promise<AccountRow> {
  await trx('ledger_accounts')
    .insert({
      account_type: 'mileage_token_liability',
      currency_code: currencyCode,
      client_id: clientId,
      driver_id: null,
      account_name: `Mileage token liability (${clientId})`,
      current_balance_minor: 0,
      is_active: true,
    })
    .onConflict()
    .ignore();
  const account = await getAccount(trx, {
    account_type: 'mileage_token_liability',
    client_id: clientId,
    currency_code: currencyCode,
    is_active: true,
  });
  validateAccount(account, 'mileage_token_liability', currencyCode);
  return account;
}

async function postMileageJournal(
  trx: Knex.Transaction,
  input: {
    order_id?: string;
    currency_code: string;
    transaction_type: 'mileage_purchase' | 'mileage_settlement';
    external_reference: string;
    description: string;
    now: Date;
    entries: Array<{
      ledger_account_id: string;
      entry_side: 'debit' | 'credit';
      amount_minor: bigint;
    }>;
  },
): Promise<string> {
  const totalDebits = input.entries
    .filter((entry) => entry.entry_side === 'debit')
    .reduce((sum, entry) => sum + entry.amount_minor, 0n);
  const totalCredits = input.entries
    .filter((entry) => entry.entry_side === 'credit')
    .reduce((sum, entry) => sum + entry.amount_minor, 0n);
  if (totalDebits <= 0n || totalDebits !== totalCredits) {
    throw new Error('[MileageTokenService] Mileage journal entries must balance to a positive amount.');
  }

  const transactionId = randomUUID();
  await trx('ledger_transactions').insert({
    ledger_transaction_id: transactionId,
    order_id: input.order_id ?? null,
    transaction_type: input.transaction_type,
    status: 'posted',
    currency_code: input.currency_code,
    external_reference: input.external_reference,
    description: input.description,
    created_at: input.now,
    posted_at: input.now,
  });
  await trx('ledger_entries').insert(
    input.entries.map((entry) => ({
      ledger_transaction_id: transactionId,
      ledger_account_id: entry.ledger_account_id,
      entry_side: entry.entry_side,
      amount_minor: minorText(entry.amount_minor),
      created_at: input.now,
    })),
  );
  return transactionId;
}

function normalizeKmInput(value: number | string, label: string): { units: bigint; text: string } {
  const units = kmUnits(value);
  if (units <= 0n) {
    throw new RangeError(`${label} must be greater than zero.`);
  }
  return { units, text: kmText(units) };
}

export class MileageTokenService {
  public static async purchaseMileage(
    input: MileagePurchaseInput,
  ): Promise<MileagePurchaseResult> {
    assertCurrencyCode(input.currency_code);
    const purchased = normalizeKmInput(input.purchased_km, 'purchased_km');
    const rate = rateUnits(input.rate_per_km_minor);
    if (rate <= 0n) {
      throw new RangeError('rate_per_km_minor must be greater than zero.');
    }
    const amount = calculateRateAmountMinor(rate, purchased.units);
    if (amount <= 0n) {
      throw new RangeError('Mileage purchase amount rounds to zero minor currency units.');
    }

    const operationPayload = {
      client_id: input.client_id,
      currency_code: input.currency_code,
      payment_account_id: input.payment_account_id,
      purchased_km: purchased.text,
      rate_per_km_minor: String(input.rate_per_km_minor),
      amount_minor: amount.toString(),
    };
    const result = await knex.transaction(async (trx) => {
      const purchaseId = randomUUID();
      const rateSnapshotId = randomUUID();
      const claim = await claimIdempotency(
        trx,
        'purchase',
        input.idempotency_key,
        addHash(operationPayload),
        purchaseId,
      );
      if (claim.replayed) {
        const existing = await trx('mileage_purchases')
          .where({ purchase_id: claim.resultId })
          .first<MileagePurchaseRow & { rate_snapshot_id: string }>();
        if (!existing) {
          throw new Error('[MileageTokenService] Purchase idempotency receipt has no purchase record.');
        }
        return {
          purchase_id: existing.purchase_id,
          rate_snapshot_id: existing.rate_snapshot_id,
          purchased_km: kmNumberText(existing.purchased_km),
          amount_minor: String(existing.amount_minor),
          replayed: true,
        };
      }

      const wallet = await ensureWallet(trx, input.client_id, input.currency_code);
      const paymentAccount = await getAccount(trx, {
        ledger_account_id: input.payment_account_id,
        client_id: input.client_id,
        account_type: 'client_payment_node',
        currency_code: input.currency_code,
        is_active: true,
      });
      validateAccount(paymentAccount, 'client_payment_node', input.currency_code);
      if (accountBalance(paymentAccount) < amount) {
        throw new Error('[MileageTokenService] Client payment account has insufficient funds.');
      }

      const liabilityAccount = await ensureMileageLiabilityAccount(
        trx,
        input.client_id,
        input.currency_code,
      );
      const now = new Date();
      await trx('mileage_rate_snapshots').insert({
        rate_snapshot_id: rateSnapshotId,
        currency_code: input.currency_code,
        rate_per_km_minor: String(input.rate_per_km_minor),
        captured_at: now,
        rate_source: input.rate_source?.trim() || 'purchase',
      });
      const ledgerTransactionId = await postMileageJournal(trx, {
        currency_code: input.currency_code,
        transaction_type: 'mileage_purchase',
        external_reference: `mileage-purchase:${input.idempotency_key}`,
        description: `Prepaid mileage purchase ${purchaseId}`,
        now,
        entries: [
          { ledger_account_id: paymentAccount.ledger_account_id, entry_side: 'debit', amount_minor: amount },
          { ledger_account_id: liabilityAccount.ledger_account_id, entry_side: 'credit', amount_minor: amount },
        ],
      });

      await trx('mileage_purchases').insert({
        purchase_id: purchaseId,
        client_id: input.client_id,
        currency_code: input.currency_code,
        rate_snapshot_id: rateSnapshotId,
        purchased_km: purchased.text,
        available_km: purchased.text,
        reserved_km: '0.000',
        spent_km: '0.000',
        cost_recognized_minor: '0',
        amount_minor: amount.toString(),
        payment_account_id: paymentAccount.ledger_account_id,
        ledger_transaction_id: ledgerTransactionId,
        idempotency_key: input.idempotency_key,
        purchased_at: now,
      });
      await trx('mileage_wallets')
        .where({ client_id: input.client_id, currency_code: input.currency_code })
        .update({
          balance_km: kmText(kmUnits(String(wallet.balance_km)) + purchased.units),
          updated_at: now,
        });

      return {
        purchase_id: purchaseId,
        rate_snapshot_id: rateSnapshotId,
        purchased_km: purchased.text,
        amount_minor: amount.toString(),
        replayed: false,
      };
    });
    return result;
  }

  public static async reserveMileage(
    input: MileageReservationInput,
  ): Promise<MileageReservationResult> {
    const requested = normalizeKmInput(input.reserved_km, 'reserved_km');
    const operationPayload = {
      order_id: input.order_id,
      client_id: input.client_id,
      reserved_km: requested.text,
    };

    return knex.transaction(async (trx) => {
      const reservationId = randomUUID();
      const claim = await claimIdempotency(
        trx,
        'reservation',
        input.idempotency_key,
        addHash(operationPayload),
        reservationId,
      );
      if (claim.replayed) {
        const existing = await trx('mileage_reservations')
          .where({ reservation_id: claim.resultId })
          .first<MileageReservationRow>();
        if (!existing) {
          throw new Error('[MileageTokenService] Reservation idempotency receipt has no reservation record.');
        }
        return {
          reservation_id: existing.reservation_id,
          order_id: existing.order_id,
          reserved_km: kmNumberText(existing.reserved_km),
          status: existing.status,
          replayed: true,
        };
      }

      const order = await trx('ride_orders')
        .where({ order_id: input.order_id })
        .forUpdate()
        .first<OrderRow>();
      if (
        !order ||
        order.client_id !== input.client_id ||
        !['assigned', 'en_route_pickup'].includes(order.status)
      ) {
        throw new Error('[MileageTokenService] Mileage can be reserved only for the owning client before trip start.');
      }

      const wallet = await trx('mileage_wallets')
        .where({ client_id: input.client_id, currency_code: order.currency_code })
        .forUpdate()
        .first<MileageWalletRow>();
      if (!wallet || kmUnits(String(wallet.balance_km)) < requested.units) {
        throw new Error('[MileageTokenService] Insufficient available mileage balance.');
      }

      const purchases = await trx('mileage_purchases')
        .where({ client_id: input.client_id, currency_code: order.currency_code })
        .orderBy('purchased_at', 'asc')
        .orderBy('purchase_id', 'asc')
        .forUpdate()
        .select<MileagePurchaseRow[]>('*');
      let remaining = requested.units;
      const allocations: Array<{ purchase: MileagePurchaseRow; units: bigint }> = [];
      for (const purchase of purchases) {
        const available = kmUnits(String(purchase.available_km));
        if (available <= 0n) {
          continue;
        }
        const allocated = available < remaining ? available : remaining;
        allocations.push({ purchase, units: allocated });
        remaining -= allocated;
        if (remaining === 0n) {
          break;
        }
      }
      if (remaining !== 0n) {
        throw new Error('[MileageTokenService] Mileage wallet and purchase lots are inconsistent.');
      }

      const now = new Date();
      await trx('mileage_reservations').insert({
        reservation_id: reservationId,
        order_id: input.order_id,
        client_id: input.client_id,
        currency_code: order.currency_code,
        reserved_km: requested.text,
        consumed_km: '0.000',
        released_km: '0.000',
        actual_km: '0.000',
        shortfall_km: '0.000',
        payout_amount_minor: '0',
        status: 'reserved',
        idempotency_key: input.idempotency_key,
        created_at: now,
      });
      for (const allocation of allocations) {
        await trx('mileage_purchases')
          .where({ purchase_id: allocation.purchase.purchase_id })
          .update({
            available_km: decrementKm(allocation.purchase.available_km, allocation.units, 'purchase.available_km'),
            reserved_km: incrementKm(allocation.purchase.reserved_km, allocation.units),
          });
        await trx('mileage_reservation_lots').insert({
          reservation_id: reservationId,
          purchase_id: allocation.purchase.purchase_id,
          reserved_km: kmText(allocation.units),
          additional_km: '0.000',
          consumed_reserved_km: '0.000',
          consumed_additional_km: '0.000',
          released_km: '0.000',
          cost_recognized_minor: '0',
        });
      }
      const nowAvailable = kmUnits(String(wallet.balance_km)) - requested.units;
      if (nowAvailable < 0n) {
        throw new Error('[MileageTokenService] Mileage balance invariant would be violated.');
      }
      await trx('mileage_wallets')
        .where({ client_id: input.client_id, currency_code: order.currency_code })
        .update({
          balance_km: kmText(nowAvailable),
          reserved_km: kmText(kmUnits(String(wallet.reserved_km)) + requested.units),
          updated_at: now,
        });
      return {
        reservation_id: reservationId,
        order_id: input.order_id,
        reserved_km: requested.text,
        status: 'reserved',
        replayed: false,
      };
    });
  }

  public static async releaseReservation(
    input: MileageCancellationInput,
  ): Promise<MileageReservationResult> {
    const operationPayload = { order_id: input.order_id, client_id: input.client_id };
    return knex.transaction(async (trx) => {
      const resultId = randomUUID();
      const claim = await claimIdempotency(
        trx,
        'release',
        input.idempotency_key,
        addHash(operationPayload),
        resultId,
      );
      const reservationId = claim.resultId;
      const order = await trx('ride_orders')
        .where({ order_id: input.order_id })
        .forUpdate()
        .first<OrderRow>();
      if (!order || order.client_id !== input.client_id) {
        throw new Error('[MileageTokenService] Mileage reservation order was not found for this client.');
      }
      if (!['cancelled', 'reversed'].includes(order.status)) {
        throw new Error('[MileageTokenService] Mileage can only be released after order cancellation.');
      }
      const reservation = await trx('mileage_reservations')
        .where({ order_id: input.order_id, client_id: input.client_id })
        .forUpdate()
        .first<MileageReservationRow>();
      if (!reservation) {
        throw new Error('[MileageTokenService] No mileage reservation exists for this order.');
      }
      if (claim.replayed) {
        return {
          reservation_id: reservation.reservation_id,
          order_id: reservation.order_id,
          reserved_km: kmNumberText(reservation.reserved_km),
          status: reservation.status,
          replayed: true,
        };
      }
      if (!['reserved', 'in_progress', 'shortfall_pending'].includes(reservation.status)) {
        throw new Error(`[MileageTokenService] Cannot release reservation in status ${reservation.status}.`);
      }

      const wallet = await trx('mileage_wallets')
        .where({ client_id: input.client_id, currency_code: reservation.currency_code })
        .forUpdate()
        .first<MileageWalletRow>();
      if (!wallet) {
        throw new Error('[MileageTokenService] Mileage wallet is missing.');
      }
      const lots = await trx('mileage_reservation_lots')
        .where({ reservation_id: reservation.reservation_id })
        .select<MileageReservationLotRow[]>('*');
      let released = 0n;
      const now = new Date();
      for (const lot of lots) {
        const unusedReserved =
          kmUnits(String(lot.reserved_km)) -
          kmUnits(String(lot.consumed_reserved_km)) -
          kmUnits(String(lot.released_km));
        if (unusedReserved <= 0n) {
          continue;
        }
        const purchase = await trx('mileage_purchases')
          .where({ purchase_id: lot.purchase_id })
          .forUpdate()
          .first<MileagePurchaseRow>();
        if (!purchase) {
          throw new Error('[MileageTokenService] Reserved mileage purchase lot is missing.');
        }
        await trx('mileage_purchases')
          .where({ purchase_id: purchase.purchase_id })
          .update({
            reserved_km: decrementKm(purchase.reserved_km, unusedReserved, 'purchase.reserved_km'),
            available_km: incrementKm(purchase.available_km, unusedReserved),
          });
        await trx('mileage_reservation_lots')
          .where({ reservation_id: reservation.reservation_id, purchase_id: lot.purchase_id })
          .update({ released_km: incrementKm(lot.released_km, unusedReserved) });
        released += unusedReserved;
      }
      const walletReserved = kmUnits(String(wallet.reserved_km));
      if (released > walletReserved) {
        throw new Error('[MileageTokenService] Reserved wallet balance invariant would be violated.');
      }
      await trx('mileage_wallets')
        .where({ client_id: input.client_id, currency_code: reservation.currency_code })
        .update({
          balance_km: kmText(kmUnits(String(wallet.balance_km)) + released),
          reserved_km: kmText(walletReserved - released),
          updated_at: now,
        });
      const newStatus: MileageReservationStatus =
        kmUnits(String(reservation.shortfall_km)) > 0n ? 'shortfall_pending' : 'cancelled';
      await trx('mileage_reservations')
        .where({ reservation_id: reservation.reservation_id })
        .update({
          released_km: incrementKm(reservation.released_km, released),
          status: newStatus,
          completed_at: now,
        });
      return {
        reservation_id: reservation.reservation_id,
        order_id: reservation.order_id,
        reserved_km: kmNumberText(reservation.reserved_km),
        status: newStatus,
        replayed: false,
      };
    });
  }

  public static async applyMileageUsage(
    input: MileageUsageInput,
  ): Promise<MileageUsageResult> {
    return knex.transaction((trx) => this.applyMileageUsageInTransaction(trx, input));
  }

  public static async applyMileageUsageInTransaction(
    trx: Knex.Transaction,
    input: MileageUsageInput,
  ): Promise<MileageUsageResult> {
    const actual = kmUnits(input.actual_km);
    if (actual < 0n) {
      throw new RangeError('actual_km cannot be negative.');
    }
    if (input.phase !== 'progress' && input.phase !== 'complete') {
      throw new TypeError("phase must be 'progress' or 'complete'.");
    }
    const operationPayload = {
      order_id: input.order_id,
      client_id: input.client_id,
      driver_id: input.driver_id ?? null,
      actual_km: kmText(actual),
      phase: input.phase,
    };

      const deductionId = randomUUID();
      const claim = await claimIdempotency(
        trx,
        'deduction',
        input.idempotency_key,
        addHash(operationPayload),
        deductionId,
      );
      if (claim.replayed) {
        const existing = await trx('mileage_deductions')
          .where({ deduction_id: claim.resultId })
          .first<Record<string, unknown>>();
        if (!existing) {
          throw new Error('[MileageTokenService] Deduction idempotency receipt has no deduction record.');
        }
        return this.toUsageResult(existing, true);
      }

      const order = await trx('ride_orders')
        .where({ order_id: input.order_id })
        .forUpdate()
        .first<OrderRow>();
      if (
        !order ||
        order.client_id !== input.client_id ||
        (input.driver_id !== undefined && order.active_driver_id !== input.driver_id) ||
        !order.active_driver_id ||
        order.currency_code.length !== 3
      ) {
        throw new Error('[MileageTokenService] Assigned trip was not found for this client.');
      }
      if (input.phase === 'progress' && order.status !== 'in_trip') {
        throw new Error('[MileageTokenService] Mid-trip mileage may only be deducted while the order is in_trip.');
      }
      if (input.phase === 'complete' && order.status !== 'completed') {
        throw new Error('[MileageTokenService] Final mileage settlement requires a completed order.');
      }

      const reservation = await trx('mileage_reservations')
        .where({ order_id: input.order_id, client_id: input.client_id })
        .forUpdate()
        .first<MileageReservationRow>();
      if (
        !reservation ||
        !['reserved', 'in_progress', 'shortfall_pending'].includes(reservation.status)
      ) {
        throw new Error('[MileageTokenService] An active mileage reservation is required.');
      }
      const previousActual = kmUnits(String(reservation.actual_km));
      if (actual < previousActual) {
        throw new Error('[MileageTokenService] Cumulative actual_km cannot move backwards.');
      }
      const incremental = actual - previousActual;
      const wallet = await trx('mileage_wallets')
        .where({ client_id: input.client_id, currency_code: reservation.currency_code })
        .forUpdate()
        .first<MileageWalletRow>();
      if (!wallet) {
        throw new Error('[MileageTokenService] Mileage wallet is missing.');
      }

      const reservationLots = await trx('mileage_reservation_lots')
        .where({ reservation_id: reservation.reservation_id })
        .select<MileageReservationLotRow[]>('*');
      let reservedRemaining = reservationLots.reduce((sum, lot) => {
        const remaining =
          kmUnits(String(lot.reserved_km)) -
          kmUnits(String(lot.consumed_reserved_km)) -
          kmUnits(String(lot.released_km));
        return sum + (remaining > 0n ? remaining : 0n);
      }, 0n);
      let toConsume = kmUnits(String(reservation.shortfall_km)) + incremental;
      let reservedConsumed = 0n;
      let availableConsumed = 0n;
      let newShortfall = 0n;
      const lotValues = new Map<string, { km: bigint; valueMinor: bigint }>();
      const now = new Date();

      const orderedReservedLots = await this.sortLotsByPurchaseDate(
        trx,
        reservationLots,
      );
      for (const { lot, purchase } of orderedReservedLots) {
        if (toConsume === 0n) {
          break;
        }
        const remainingReserved =
          kmUnits(String(lot.reserved_km)) -
          kmUnits(String(lot.consumed_reserved_km)) -
          kmUnits(String(lot.released_km));
        if (remainingReserved <= 0n) {
          continue;
        }
        const used = remainingReserved < toConsume ? remainingReserved : toConsume;
        const newSpentKm = kmUnits(String(purchase.spent_km)) + used;
        const allocationValue = await this.getIncrementalPurchaseValue(trx, purchase, newSpentKm);
        await trx('mileage_purchases')
          .where({ purchase_id: purchase.purchase_id })
          .update({
            reserved_km: decrementKm(purchase.reserved_km, used, 'purchase.reserved_km'),
            spent_km: kmText(newSpentKm),
            cost_recognized_minor: (
              integerMinor(purchase.cost_recognized_minor, 'cost_recognized_minor') +
              allocationValue
            ).toString(),
          });
        await trx('mileage_reservation_lots')
          .where({ reservation_id: reservation.reservation_id, purchase_id: purchase.purchase_id })
          .update({
            consumed_reserved_km: incrementKm(lot.consumed_reserved_km, used),
            cost_recognized_minor: (
              integerMinor(lot.cost_recognized_minor ?? 0, 'lot cost_recognized_minor') +
              allocationValue
            ).toString(),
          });
        reservedConsumed += used;
        toConsume -= used;
        lotValues.set(purchase.purchase_id, {
          km: used,
          valueMinor: allocationValue,
        });
      }
      reservedRemaining -= reservedConsumed;

      if (toConsume > 0n) {
        const purchases = await trx('mileage_purchases')
          .where({ client_id: input.client_id, currency_code: reservation.currency_code })
          .orderBy('purchased_at', 'asc')
          .orderBy('purchase_id', 'asc')
          .forUpdate()
          .select<MileagePurchaseRow[]>('*');
        for (const purchase of purchases) {
          if (toConsume === 0n) {
            break;
          }
          const available = kmUnits(String(purchase.available_km));
          if (available <= 0n) {
            continue;
          }
          const used = available < toConsume ? available : toConsume;
          const newSpentKm = kmUnits(String(purchase.spent_km)) + used;
          const allocationValue = await this.getIncrementalPurchaseValue(trx, purchase, newSpentKm);
          await trx('mileage_purchases')
            .where({ purchase_id: purchase.purchase_id })
            .update({
              available_km: decrementKm(purchase.available_km, used, 'purchase.available_km'),
              spent_km: kmText(newSpentKm),
              cost_recognized_minor: (
                integerMinor(purchase.cost_recognized_minor, 'cost_recognized_minor') +
                allocationValue
              ).toString(),
            });
          const existingLot = reservationLots.find((lot) => lot.purchase_id === purchase.purchase_id);
          if (existingLot) {
            await trx('mileage_reservation_lots')
              .where({ reservation_id: reservation.reservation_id, purchase_id: purchase.purchase_id })
              .update({
                additional_km: incrementKm(existingLot.additional_km, used),
                consumed_additional_km: incrementKm(existingLot.consumed_additional_km, used),
                cost_recognized_minor: (
                  integerMinor(existingLot.cost_recognized_minor ?? 0, 'lot cost_recognized_minor') +
                  allocationValue
                ).toString(),
              });
          } else {
            await trx('mileage_reservation_lots').insert({
              reservation_id: reservation.reservation_id,
              purchase_id: purchase.purchase_id,
              reserved_km: '0.000',
              additional_km: kmText(used),
              consumed_reserved_km: '0.000',
              consumed_additional_km: kmText(used),
              released_km: '0.000',
              cost_recognized_minor: allocationValue.toString(),
            });
          }
          availableConsumed += used;
          toConsume -= used;
          const current = lotValues.get(purchase.purchase_id);
          lotValues.set(purchase.purchase_id, {
            km: (current?.km ?? 0n) + used,
            valueMinor: (current?.valueMinor ?? 0n) + allocationValue,
          });
        }
        newShortfall = toConsume;
      }

      const totalShortfall = newShortfall;
      const totalReservedConsumed =
        kmUnits(String(reservation.consumed_km)) + reservedConsumed;
      const totalReleased = kmUnits(String(reservation.released_km));
      let releasedNow = 0n;
      if (input.phase === 'complete') {
        releasedNow = reservedRemaining;
        for (const { lot, purchase } of orderedReservedLots) {
          const remaining =
            kmUnits(String(lot.reserved_km)) -
            kmUnits(String(lot.consumed_reserved_km)) -
            kmUnits(String(lot.released_km));
          if (remaining <= 0n) {
            continue;
          }
          await trx('mileage_purchases')
            .where({ purchase_id: purchase.purchase_id })
            .update({
              reserved_km: decrementKm(purchase.reserved_km, remaining, 'purchase.reserved_km'),
              available_km: incrementKm(purchase.available_km, remaining),
            });
          await trx('mileage_reservation_lots')
            .where({ reservation_id: reservation.reservation_id, purchase_id: purchase.purchase_id })
            .update({ released_km: incrementKm(lot.released_km, remaining) });
        }
      }

      const newWalletBalance = kmUnits(String(wallet.balance_km)) - availableConsumed + releasedNow;
      const newWalletReserved = kmUnits(String(wallet.reserved_km)) - reservedConsumed - releasedNow;
      if (newWalletBalance < 0n || newWalletReserved < 0n) {
        throw new Error('[MileageTokenService] Mileage wallet invariant would be violated.');
      }
      await trx('mileage_wallets')
        .where({ client_id: input.client_id, currency_code: reservation.currency_code })
        .update({
          balance_km: kmText(newWalletBalance),
          reserved_km: kmText(newWalletReserved),
          updated_at: now,
        });

      const currentDeducted = reservedConsumed + availableConsumed;
      const currentValueMinor = [...lotValues.values()]
        .reduce((sum, value) => sum + value.valueMinor, 0n);
      const deductionStatus =
        input.phase === 'complete'
          ? totalShortfall > 0n
            ? 'shortfall_pending'
            : 'settled'
          : totalShortfall > 0n
            ? 'shortfall_pending'
            : 'deducted';
      await trx('mileage_deductions').insert({
        deduction_id: deductionId,
        reservation_id: reservation.reservation_id,
        order_id: input.order_id,
        actual_km: kmText(actual),
        incremental_km: kmText(incremental),
        deducted_km: kmText(currentDeducted),
        shortfall_km: kmText(newShortfall),
        shortfall_detected: totalShortfall > 0n,
        phase: input.phase,
        settlement_status: deductionStatus,
        payout_amount_minor: currentValueMinor.toString(),
        idempotency_key: input.idempotency_key,
        created_at: now,
      });
      for (const [purchaseId, values] of lotValues) {
        if (values.km === 0n) {
          continue;
        }
        await trx('mileage_deduction_lots').insert({
          deduction_id: deductionId,
          purchase_id: purchaseId,
          deducted_km: kmText(values.km),
          value_minor: values.valueMinor.toString(),
        });
      }

      let finalPayout = 0n;
      let ledgerTransactionId: string | null = null;
      if (input.phase === 'complete') {
        const priorDeductions = await trx('mileage_deductions')
          .where({ reservation_id: reservation.reservation_id })
          .select<{ payout_amount_minor: number | string }[]>('payout_amount_minor');
        finalPayout = priorDeductions.reduce(
          (sum, row) => sum + integerMinor(row.payout_amount_minor, 'payout_amount_minor'),
          0n,
        );
        if (totalShortfall === 0n && finalPayout > 0n) {
          ledgerTransactionId = await this.settleDriverSplit(
            trx,
            order,
            reservation,
            finalPayout,
            input.idempotency_key,
            now,
          );
          await trx('mileage_deductions')
            .where({ deduction_id: deductionId })
            .update({
              settlement_status: 'settled',
              driver_share_bps: Number(order.driver_share_bps),
              kona_commission_bps: Number(order.kona_commission_bps),
              ledger_transaction_id: ledgerTransactionId,
            });
        } else if (totalShortfall > 0n) {
          await trx('mileage_deductions')
            .where({ deduction_id: deductionId })
            .update({
              settlement_status: 'shortfall_pending',
            });
        }
        await trx('mileage_reservations')
          .where({ reservation_id: reservation.reservation_id })
          .update({
            actual_km: kmText(actual),
            consumed_km: kmText(totalReservedConsumed),
            released_km: kmText(totalReleased + releasedNow),
            shortfall_km: kmText(totalShortfall),
            payout_amount_minor: finalPayout.toString(),
            status: totalShortfall > 0n ? 'shortfall_pending' : 'settled',
            completed_at: now,
          });
      } else {
        await trx('mileage_reservations')
          .where({ reservation_id: reservation.reservation_id })
          .update({
            actual_km: kmText(actual),
            consumed_km: kmText(totalReservedConsumed),
            shortfall_km: kmText(totalShortfall),
            payout_amount_minor: (
              integerMinor(reservation.payout_amount_minor, 'reservation payout') +
              currentValueMinor
            ).toString(),
            status: totalShortfall > 0n ? 'shortfall_pending' : 'in_progress',
          });
      }

      return {
        deduction_id: deductionId,
        reservation_id: reservation.reservation_id,
        actual_km: kmText(actual),
        deducted_km: kmText(currentDeducted),
        shortfall_km: kmText(newShortfall),
        shortfall_detected: totalShortfall > 0n,
        payout_amount_minor: finalPayout.toString(),
        status: deductionStatus,
        replayed: false,
      };
  }

  public static async applyMileageTrackUsage(
    input: MileageTrackUsageInput,
  ): Promise<MileageUsageResult> {
    const distance = calculateActualKilometers(
      input.points,
      input.h3DistanceKm,
      input.maxGpsGapMs,
    );
    if (!distance.is_complete) {
      throw new Error(
        `[MileageTokenService] Cannot deduct mileage: ${distance.unresolved_segments} telemetry segment(s) could not be measured.`,
      );
    }
    return this.applyMileageUsage({
      order_id: input.order_id,
      client_id: input.client_id,
      actual_km: distance.actual_km,
      phase: input.phase,
      idempotency_key: input.idempotency_key,
    });
  }

  private static async sortLotsByPurchaseDate(
    trx: Knex.Transaction,
    lots: MileageReservationLotRow[],
  ): Promise<Array<{ lot: MileageReservationLotRow; purchase: MileagePurchaseRow }>> {
    const result: Array<{ lot: MileageReservationLotRow; purchase: MileagePurchaseRow }> = [];
    for (const lot of lots) {
      const purchase = await trx('mileage_purchases')
        .where({ purchase_id: lot.purchase_id })
        .forUpdate()
        .first<MileagePurchaseRow>();
      if (!purchase) {
        throw new Error('[MileageTokenService] Reserved mileage purchase lot is missing.');
      }
      result.push({ lot, purchase });
    }
    result.sort((left, right) => {
      const leftTime = new Date(left.purchase.purchased_at).getTime();
      const rightTime = new Date(right.purchase.purchased_at).getTime();
      return leftTime - rightTime || left.purchase.purchase_id.localeCompare(right.purchase.purchase_id);
    });
    return result;
  }

  private static async getIncrementalPurchaseValue(
    trx: Knex.Transaction,
    purchase: MileagePurchaseRow,
    newSpentKm: bigint,
  ): Promise<bigint> {
    const total = integerMinor(purchase.amount_minor, 'purchase amount');
    const previouslyAllocated = integerMinor(
      purchase.cost_recognized_minor,
      'purchase cost_recognized_minor',
    );
    const snapshot = await trx('mileage_rate_snapshots')
      .where({ rate_snapshot_id: purchase.rate_snapshot_id })
      .first<{ rate_per_km_minor: string | number }>();
    if (!snapshot) {
      throw new Error('[MileageTokenService] Purchase rate snapshot is missing.');
    }
    const cumulativeValue = calculateRateAmountMinor(
      rateUnits(String(snapshot.rate_per_km_minor)),
      newSpentKm,
    );
    if (cumulativeValue > total) {
      throw new Error('[MileageTokenService] Rate snapshot value exceeds the purchase liability.');
    }
    if (cumulativeValue < previouslyAllocated) {
      throw new Error('[MileageTokenService] Purchase cost allocation moved backwards.');
    }
    return cumulativeValue - previouslyAllocated;
  }

  private static async settleDriverSplit(
    trx: Knex.Transaction,
    order: OrderRow,
    reservation: MileageReservationRow,
    totalAmount: bigint,
    idempotencyKey: string,
    now: Date,
  ): Promise<string> {
    const driverShareBps = integerMinor(order.driver_share_bps, 'driver_share_bps');
    const konaShareBps = integerMinor(order.kona_commission_bps, 'kona_commission_bps');
    if (driverShareBps <= 0n || konaShareBps <= 0n || driverShareBps + konaShareBps !== 10_000n) {
      throw new Error('[MileageTokenService] Order split percentages are invalid.');
    }
    const driverAmount = (totalAmount * driverShareBps) / 10_000n;
    const konaAmount = totalAmount - driverAmount;
    if (driverAmount <= 0n || konaAmount <= 0n) {
      throw new Error('[MileageTokenService] Mileage settlement amount is too small for the configured split.');
    }

    const liability = await getAccount(trx, {
      account_type: 'mileage_token_liability',
      client_id: reservation.client_id,
      currency_code: reservation.currency_code,
      is_active: true,
    });
    const driverCashout = await getAccount(trx, {
      account_type: 'driver_cashout',
      driver_id: order.active_driver_id,
      currency_code: reservation.currency_code,
      is_active: true,
    });
    const treasury = await getAccount(trx, {
      account_type: 'platform_treasury',
      currency_code: reservation.currency_code,
      is_active: true,
    });
    validateAccount(liability, 'mileage_token_liability', reservation.currency_code);
    validateAccount(driverCashout, 'driver_cashout', reservation.currency_code);
    validateAccount(treasury, 'platform_treasury', reservation.currency_code);
    if (accountBalance(liability) < totalAmount) {
      throw new Error('[MileageTokenService] Mileage liability account cannot cover the deduction settlement.');
    }

    return postMileageJournal(trx, {
      order_id: order.order_id,
      currency_code: reservation.currency_code,
      transaction_type: 'mileage_settlement',
      external_reference: `mileage-settlement:${idempotencyKey}`,
      description: `Prepaid mileage split settlement for order ${order.order_id}`,
      now,
      entries: [
        { ledger_account_id: liability.ledger_account_id, entry_side: 'debit', amount_minor: totalAmount },
        { ledger_account_id: driverCashout.ledger_account_id, entry_side: 'credit', amount_minor: driverAmount },
        { ledger_account_id: treasury.ledger_account_id, entry_side: 'credit', amount_minor: konaAmount },
      ],
    });
  }

  private static toUsageResult(
    row: Record<string, unknown>,
    replayed: boolean,
  ): MileageUsageResult {
    return {
      deduction_id: String(row.deduction_id),
      reservation_id: String(row.reservation_id),
      actual_km: kmNumberText(row.actual_km as number | string),
      deducted_km: kmNumberText(row.deducted_km as number | string),
      shortfall_km: kmNumberText(row.shortfall_km as number | string),
      shortfall_detected: Boolean(row.shortfall_detected),
      payout_amount_minor: String(row.payout_amount_minor),
      status: row.settlement_status as MileageUsageResult['status'],
      replayed,
    };
  }
}
