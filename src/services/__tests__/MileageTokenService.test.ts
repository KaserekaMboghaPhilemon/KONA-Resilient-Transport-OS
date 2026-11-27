import type { Knex } from 'knex';

const mockKnex: { transaction: jest.Mock } = {
  transaction: jest.fn(),
};

jest.mock('../../database/knex', () => ({ knex: mockKnex }));

import {
  calculateActualKilometers,
  MileageTokenService,
  type MileageTrackPoint,
} from '../MileageTokenService';

type Row = Record<string, any>;

class FakeQueryBuilder implements PromiseLike<any> {
  private operation: 'select' | 'insert' | 'update' = 'select';
  private conditions: Row = {};
  private values: Row[] = [];
  private updateValues: Row = {};
  private conflictTarget: string[] = [];
  private ignoreConflict = false;
  private order: Array<{ column: string; direction: 'asc' | 'desc' }> = [];
  private returningEnabled = false;

  public constructor(
    private readonly state: Record<string, Row[]>,
    private readonly table: string,
  ) {}

  public where(conditions: Row): this {
    this.conditions = { ...this.conditions, ...conditions };
    return this;
  }

  public forUpdate(): this {
    return this;
  }

  public orderBy(column: string, direction: 'asc' | 'desc' = 'asc'): this {
    this.order.push({ column, direction });
    return this;
  }

  public select(): this {
    this.operation = 'select';
    return this;
  }

  public first<T>(): Promise<T | undefined> {
    return Promise.resolve(this.selectRows()[0] as T | undefined);
  }

  public insert(values: Row | Row[]): this {
    this.operation = 'insert';
    this.values = Array.isArray(values) ? values : [values];
    return this;
  }

  public onConflict(target?: string | string[]): this {
    this.conflictTarget = target
      ? Array.isArray(target)
        ? target
        : [target]
      : [];
    return this;
  }

  public ignore(): this {
    this.ignoreConflict = true;
    return this;
  }

  public returning(): this {
    this.returningEnabled = true;
    return this;
  }

  public update(values: Row): this {
    this.operation = 'update';
    this.updateValues = values;
    return this;
  }

  public then<TResult1 = any, TResult2 = never>(
    onfulfilled?: ((value: any) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve()
      .then(() => this.execute())
      .then(onfulfilled, onrejected);
  }

  private selectRows(): Row[] {
    let rows = (this.state[this.table] ?? []).filter((row) =>
      Object.entries(this.conditions).every(([key, value]) => row[key] === value),
    );
    for (const ordering of [...this.order].reverse()) {
      rows = [...rows].sort((a, b) => {
        const left = a[ordering.column];
        const right = b[ordering.column];
        const comparison =
          left instanceof Date && right instanceof Date
            ? left.getTime() - right.getTime()
            : String(left ?? '').localeCompare(String(right ?? ''));
        return ordering.direction === 'asc' ? comparison : -comparison;
      });
    }
    return rows;
  }

  private execute(): any {
    const tableRows = (this.state[this.table] ??= []);
    if (this.operation === 'select') {
      return this.selectRows();
    }
    if (this.operation === 'update') {
      const selected = this.selectRows();
      for (const row of selected) {
        Object.assign(row, this.updateValues);
      }
      return selected.length;
    }

    const inserted: Row[] = [];
    for (const value of this.values) {
      const conflictKeys = this.conflictTarget.length
        ? this.conflictTarget
        : this.defaultConflictKeys();
      const existing = conflictKeys.length
        ? tableRows.find((row) => conflictKeys.every((key) => row[key] === value[key]))
        : undefined;
      if (existing) {
        if (this.ignoreConflict) {
          continue;
        }
        throw new Error(`Unique constraint failed for ${this.table}.`);
      }
      const row = { ...value };
      tableRows.push(row);
      inserted.push(row);
      if (this.table === 'ledger_entries') {
        const transaction = this.state.ledger_transactions.find(
          (candidate) => candidate.ledger_transaction_id === row.ledger_transaction_id,
        );
        if (transaction?.status === 'posted') {
          const account = this.state.ledger_accounts.find(
            (candidate) => candidate.ledger_account_id === row.ledger_account_id,
          );
          if (account) {
            const balance = BigInt(account.current_balance_minor);
            const amount = BigInt(row.amount_minor);
            account.current_balance_minor = String(
              row.entry_side === 'credit' ? balance + amount : balance - amount,
            );
          }
        }
      }
    }
    return this.returningEnabled ? inserted : inserted.length;
  }

  private defaultConflictKeys(): string[] {
    const uniqueKeys: Record<string, string[][]> = {
      mileage_idempotency_keys: [['idempotency_key']],
      mileage_wallets: [['client_id', 'currency_code']],
      mileage_purchases: [['purchase_id'], ['idempotency_key'], ['ledger_transaction_id']],
      mileage_reservations: [['reservation_id'], ['order_id'], ['idempotency_key']],
      mileage_reservation_lots: [['reservation_id', 'purchase_id']],
      mileage_deductions: [['deduction_id'], ['idempotency_key']],
      mileage_deduction_lots: [['deduction_id', 'purchase_id']],
      ledger_accounts: [
        ['ledger_account_id'],
        ['account_type', 'client_id', 'currency_code'],
        ['account_type', 'driver_id', 'currency_code'],
        ['account_type', 'currency_code'],
      ],
      ledger_transactions: [['ledger_transaction_id'], ['external_reference']],
      ledger_entries: [['ledger_entry_id']],
      mileage_rate_snapshots: [['rate_snapshot_id']],
    };
    const keys = uniqueKeys[this.table] ?? [];
    return keys.find((candidate) =>
      candidate.every((key) => Object.prototype.hasOwnProperty.call(this.values[0], key)),
    ) ?? [];
  }
}

function createDatabase(initialState: Record<string, Row[]> = {}): Record<string, Row[]> {
  return {
    mileage_idempotency_keys: [],
    mileage_wallets: [],
    mileage_rate_snapshots: [],
    mileage_purchases: [],
    mileage_reservations: [],
    mileage_reservation_lots: [],
    mileage_deductions: [],
    mileage_deduction_lots: [],
    ledger_accounts: [],
    ledger_transactions: [],
    ledger_entries: [],
    ride_orders: [],
    ...initialState,
  };
}

function connectDatabase(state: Record<string, Row[]>): void {
  let transactionTail: Promise<void> = Promise.resolve();
  mockKnex.transaction.mockImplementation(async (callback: (trx: (table: string) => FakeQueryBuilder) => unknown) => {
    const previousTransaction = transactionTail;
    let releaseTransaction: () => void = () => undefined;
    transactionTail = new Promise<void>((resolve) => {
      releaseTransaction = resolve;
    });
    await previousTransaction;
    const before = JSON.parse(JSON.stringify(state)) as Record<string, Row[]>;
    const trx = (table: string): FakeQueryBuilder => new FakeQueryBuilder(state, table);
    try {
      return await callback(trx);
    } catch (error) {
      for (const key of Object.keys(state)) {
        delete state[key];
      }
      Object.assign(state, before);
      throw error;
    } finally {
      releaseTransaction();
    }
  });
}

function baseState(orderStatus = 'assigned'): Record<string, Row[]> {
  return createDatabase({
    ledger_accounts: [
      {
        ledger_account_id: 'payment-account',
        account_type: 'client_payment_node',
        currency_code: 'USD',
        client_id: 'client-1',
        driver_id: null,
        current_balance_minor: '10000',
        is_active: true,
      },
      {
        ledger_account_id: 'driver-cashout',
        account_type: 'driver_cashout',
        currency_code: 'USD',
        client_id: null,
        driver_id: 'driver-1',
        current_balance_minor: '0',
        is_active: true,
      },
      {
        ledger_account_id: 'treasury',
        account_type: 'platform_treasury',
        currency_code: 'USD',
        client_id: null,
        driver_id: null,
        current_balance_minor: '0',
        is_active: true,
      },
    ],
    ride_orders: [
      {
        order_id: 'order-1',
        client_id: 'client-1',
        active_driver_id: 'driver-1',
        status: orderStatus,
        currency_code: 'USD',
        driver_share_bps: 8000,
        kona_commission_bps: 2000,
      },
    ],
  });
}

async function purchase(state: Record<string, Row[]>, idempotencyKey = 'purchase-1') {
  connectDatabase(state);
  return MileageTokenService.purchaseMileage({
    client_id: 'client-1',
    currency_code: 'USD',
    payment_account_id: 'payment-account',
    purchased_km: '10.000',
    rate_per_km_minor: '100',
    idempotency_key: idempotencyKey,
  });
}

describe('MileageTokenService', () => {
  beforeEach(() => mockKnex.transaction.mockReset());

  describe('calculateActualKilometers', () => {
    it('sorts GPS samples by time and calculates their total distance', () => {
      const points: MileageTrackPoint[] = [
        { latitude: 0, longitude: 0.02, timestamp: 2000 },
        { latitude: 0, longitude: 0, timestamp: 1000 },
      ];

      const result = calculateActualKilometers(points);

      expect(result.actual_km).toBeCloseTo(2.224, 2);
      expect(result.gps_segments).toBe(1);
      expect(result.is_complete).toBe(true);
    });

    it('uses the injected H3 adapter for missing or stale GPS samples', () => {
      const points: MileageTrackPoint[] = [
        { h3_cell: 'cell-a', timestamp: 1000 },
        { h3_cell: 'cell-b', timestamp: 300000 },
      ];

      const result = calculateActualKilometers(points, (from, to) => {
        expect([from, to]).toEqual(['cell-a', 'cell-b']);
        return 1.25;
      });

      expect(result).toMatchObject({
        actual_km: 1.25,
        h3_segments: 1,
        unresolved_segments: 0,
        is_complete: true,
      });
    });

    it('marks an unmeasurable gap incomplete instead of treating it as zero distance', () => {
      const result = calculateActualKilometers([
        { latitude: 1, longitude: 1, timestamp: 1000 },
        { latitude: 2, longitude: 2, timestamp: 300000 },
      ]);

      expect(result).toMatchObject({
        actual_km: 0,
        is_complete: false,
        unresolved_segments: 1,
      });
    });
  });

  describe('purchase and reservation transactions', () => {
    it('creates an immutable rate snapshot and atomically credits the mileage wallet', async () => {
      const state = baseState();

      const result = await purchase(state);

      expect(result).toMatchObject({
        purchased_km: '10.000',
        amount_minor: '1000',
        replayed: false,
      });
      expect(state.mileage_rate_snapshots).toHaveLength(1);
      expect(state.mileage_rate_snapshots[0].rate_per_km_minor).toBe('100');
      expect(state.mileage_purchases[0]).toMatchObject({
        purchased_km: '10.000',
        available_km: '10.000',
        rate_snapshot_id: result.rate_snapshot_id,
      });
      expect(state.mileage_wallets[0]).toMatchObject({
        balance_km: '10.000',
        reserved_km: '0.000',
      });
      expect(state.ledger_accounts.find((row) => row.account_type === 'mileage_token_liability'))
        .toMatchObject({ current_balance_minor: '1000' });
    });

    it('replays a purchase idempotently without creating a second journal or snapshot', async () => {
      const state = baseState();
      const first = await purchase(state);
      const replay = await purchase(state);

      expect(replay).toEqual({ ...first, replayed: true });
      expect(state.mileage_purchases).toHaveLength(1);
      expect(state.mileage_rate_snapshots).toHaveLength(1);
      expect(state.ledger_transactions).toHaveLength(1);
    });

    it('reserves mileage and releases it after cancellation', async () => {
      const state = baseState();
      await purchase(state);
      const reservation = await MileageTokenService.reserveMileage({
        order_id: 'order-1',
        client_id: 'client-1',
        reserved_km: '8',
        idempotency_key: 'reserve-1',
      });

      expect(state.mileage_wallets[0]).toMatchObject({
        balance_km: '2.000',
        reserved_km: '8.000',
      });
      expect(reservation.status).toBe('reserved');

      state.ride_orders[0].status = 'cancelled';
      const released = await MileageTokenService.releaseReservation({
        order_id: 'order-1',
        client_id: 'client-1',
        idempotency_key: 'release-1',
      });

      expect(released.status).toBe('cancelled');
      expect(state.mileage_wallets[0]).toMatchObject({
        balance_km: '10.000',
        reserved_km: '0.000',
      });
    });

    it('rejects insufficient balance without changing wallet or purchase lots', async () => {
      const state = baseState();
      connectDatabase(state);
      await MileageTokenService.purchaseMileage({
        client_id: 'client-1',
        currency_code: 'USD',
        payment_account_id: 'payment-account',
        purchased_km: '1',
        rate_per_km_minor: '100',
        idempotency_key: 'purchase-small',
      });

      await expect(
        MileageTokenService.reserveMileage({
          order_id: 'order-1',
          client_id: 'client-1',
          reserved_km: '2',
          idempotency_key: 'reserve-too-much',
        }),
      ).rejects.toThrow('Insufficient available mileage balance');
      expect(state.mileage_wallets[0]).toMatchObject({ balance_km: '1.000', reserved_km: '0.000' });
      expect(state.mileage_purchases[0]).toMatchObject({ available_km: '1.000', reserved_km: '0.000' });
    });

    it('serializes competing reservations so only the affordable request commits', async () => {
      const state = baseState();
      state.ride_orders.push({ ...state.ride_orders[0], order_id: 'order-2' });
      connectDatabase(state);
      await MileageTokenService.purchaseMileage({
        client_id: 'client-1',
        currency_code: 'USD',
        payment_account_id: 'payment-account',
        purchased_km: '5',
        rate_per_km_minor: '100',
        idempotency_key: 'purchase-concurrent',
      });

      const results = await Promise.allSettled([
        MileageTokenService.reserveMileage({
          order_id: 'order-1',
          client_id: 'client-1',
          reserved_km: '4',
          idempotency_key: 'reserve-concurrent-1',
        }),
        MileageTokenService.reserveMileage({
          order_id: 'order-2',
          client_id: 'client-1',
          reserved_km: '4',
          idempotency_key: 'reserve-concurrent-2',
        }),
      ]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
      expect(state.mileage_wallets[0]).toMatchObject({ balance_km: '1.000', reserved_km: '4.000' });
      expect(state.mileage_reservations).toHaveLength(1);
    });

    it('rejects reuse of an idempotency key with a different payload', async () => {
      const state = baseState();
      await purchase(state);

      await expect(
        MileageTokenService.purchaseMileage({
          client_id: 'client-1',
          currency_code: 'USD',
          payment_account_id: 'payment-account',
          purchased_km: '9',
          rate_per_km_minor: '100',
          idempotency_key: 'purchase-1',
        }),
      ).rejects.toThrow('Idempotency key conflicts');
    });
  });

  describe('trip deduction and settlement', () => {
    it('can apply a deduction on the caller transaction without opening a nested transaction', async () => {
      const state = baseState();
      await purchase(state);
      await MileageTokenService.reserveMileage({
        order_id: 'order-1',
        client_id: 'client-1',
        reserved_km: '4',
        idempotency_key: 'reserve-transaction',
      });
      state.ride_orders[0].status = 'in_trip';
      const transactionCount = mockKnex.transaction.mock.calls.length;
      const trx = ((table: string) => new FakeQueryBuilder(state, table)) as unknown as Knex.Transaction;

      const result = await MileageTokenService.applyMileageUsageInTransaction(trx, {
        order_id: 'order-1',
        client_id: 'client-1',
        driver_id: 'driver-1',
        actual_km: '2.5',
        phase: 'progress',
        idempotency_key: 'deduct-in-caller-transaction',
      });

      expect(mockKnex.transaction).toHaveBeenCalledTimes(transactionCount);
      expect(result.deducted_km).toBe('2.500');
      expect(state.mileage_deductions).toHaveLength(1);
    });

    it('deducts mileage and posts the configured driver/platform split at trip completion', async () => {
      const state = baseState();
      await purchase(state);
      await MileageTokenService.reserveMileage({
        order_id: 'order-1',
        client_id: 'client-1',
        reserved_km: '5',
        idempotency_key: 'reserve-1',
      });
      state.ride_orders[0].status = 'in_trip';

      const progress = await MileageTokenService.applyMileageUsage({
        order_id: 'order-1',
        client_id: 'client-1',
        actual_km: '3',
        phase: 'progress',
        idempotency_key: 'deduct-progress',
      });

      expect(progress.deducted_km).toBe('3.000');
      state.ride_orders[0].status = 'completed';
      const completed = await MileageTokenService.applyMileageUsage({
        order_id: 'order-1',
        client_id: 'client-1',
        actual_km: '4',
        phase: 'complete',
        idempotency_key: 'deduct-complete',
      });

      expect(completed).toMatchObject({
        deducted_km: '1.000',
        shortfall_detected: false,
        payout_amount_minor: '400',
        status: 'settled',
      });
      expect(state.ledger_transactions.map((row) => row.transaction_type)).toEqual([
        'mileage_purchase',
        'mileage_settlement',
      ]);
      expect(state.ledger_accounts.find((row) => row.account_type === 'driver_cashout'))
        .toMatchObject({ current_balance_minor: '320' });
      expect(state.ledger_accounts.find((row) => row.account_type === 'platform_treasury'))
        .toMatchObject({ current_balance_minor: '80' });
      expect(state.mileage_wallets[0]).toMatchObject({
        balance_km: '6.000',
        reserved_km: '0.000',
      });
    });

    it('records an unfunded shortfall and holds split payout without making balances negative', async () => {
      const state = baseState();
      connectDatabase(state);
      await MileageTokenService.purchaseMileage({
        client_id: 'client-1',
        currency_code: 'USD',
        payment_account_id: 'payment-account',
        purchased_km: '5',
        rate_per_km_minor: '100',
        idempotency_key: 'purchase-shortfall',
      });
      await MileageTokenService.reserveMileage({
        order_id: 'order-1',
        client_id: 'client-1',
        reserved_km: '3',
        idempotency_key: 'reserve-shortfall',
      });
      state.ride_orders[0].status = 'in_trip';
      const progress = await MileageTokenService.applyMileageUsage({
        order_id: 'order-1',
        client_id: 'client-1',
        actual_km: '7',
        phase: 'progress',
        idempotency_key: 'deduct-shortfall',
      });

      expect(progress).toMatchObject({
        deducted_km: '5.000',
        shortfall_km: '2.000',
        shortfall_detected: true,
        status: 'shortfall_pending',
      });
      state.ride_orders[0].status = 'completed';
      const completed = await MileageTokenService.applyMileageUsage({
        order_id: 'order-1',
        client_id: 'client-1',
        actual_km: '7',
        phase: 'complete',
        idempotency_key: 'complete-shortfall',
      });

      expect(completed.status).toBe('shortfall_pending');
      expect(completed.payout_amount_minor).toBe('500');
      expect(state.ledger_transactions).toHaveLength(1);
      expect(state.ledger_accounts.find((row) => row.account_type === 'driver_cashout'))
        .toMatchObject({ current_balance_minor: '0' });
      expect(state.mileage_wallets[0]).toMatchObject({ balance_km: '0.000', reserved_km: '0.000' });
      expect(state.mileage_reservations[0]).toMatchObject({
        shortfall_km: '2.000',
        status: 'shortfall_pending',
      });
    });

    it('retries an earlier shortfall when a later mileage purchase funds it', async () => {
      const state = baseState();
      connectDatabase(state);
      await MileageTokenService.purchaseMileage({
        client_id: 'client-1',
        currency_code: 'USD',
        payment_account_id: 'payment-account',
        purchased_km: '3',
        rate_per_km_minor: '100',
        idempotency_key: 'purchase-initial',
      });
      await MileageTokenService.reserveMileage({
        order_id: 'order-1',
        client_id: 'client-1',
        reserved_km: '2',
        idempotency_key: 'reserve-initial',
      });
      state.ride_orders[0].status = 'in_trip';
      await MileageTokenService.applyMileageUsage({
        order_id: 'order-1',
        client_id: 'client-1',
        actual_km: '4',
        phase: 'progress',
        idempotency_key: 'deduct-initial',
      });
      await MileageTokenService.purchaseMileage({
        client_id: 'client-1',
        currency_code: 'USD',
        payment_account_id: 'payment-account',
        purchased_km: '1',
        rate_per_km_minor: '100',
        idempotency_key: 'purchase-topup',
      });
      state.ride_orders[0].status = 'completed';

      const result = await MileageTokenService.applyMileageUsage({
        order_id: 'order-1',
        client_id: 'client-1',
        actual_km: '4',
        phase: 'complete',
        idempotency_key: 'deduct-retry',
      });

      expect(result).toMatchObject({
        deducted_km: '1.000',
        shortfall_km: '0.000',
        shortfall_detected: false,
        status: 'settled',
        payout_amount_minor: '400',
      });
      expect(state.ledger_transactions.filter((row) => row.transaction_type === 'mileage_settlement'))
        .toHaveLength(1);
    });
  });
});
