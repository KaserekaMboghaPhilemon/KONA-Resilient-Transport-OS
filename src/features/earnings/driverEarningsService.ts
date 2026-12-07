import { ApiClient, ApiClientError } from '../../client/apiClient';
import { derivePayloadIdempotencyKey, validateIdempotencyKey } from '../../client/idempotency';
import { endpoints } from '../../client/endpoints';
import type {
  CashCommissionDebt,
  DriverEarningsSummary,
  DriverPayoutRequest,
} from '../../client/types';
import type { OfflineStorageAdapter } from '../../storage/storeTypes';

export interface DriverEarningsServiceOptions {
  apiClient: ApiClient;
  storage?: OfflineStorageAdapter;
}

export class AuditDependencyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuditDependencyError';
  }
}

export class DriverEarningsService {
  constructor(private readonly options: DriverEarningsServiceOptions) {}

  async loadSummary(
    snapshot: DriverEarningsSummary,
  ): Promise<DriverEarningsSummary> {
    await this.options.storage?.initialize();
    await this.options.storage?.putEntity(
      'driver_earnings',
      'summary',
      snapshot,
    );
    return snapshot;
  }

  async loadCachedSummary(): Promise<DriverEarningsSummary | null> {
    await this.options.storage?.initialize();
    const value = await this.options.storage?.getEntity(
      'driver_earnings',
      'summary',
    );
    if (!isDriverEarningsSummary(value)) return null;
    return value;
  }

  async loadPayoutHistory(
    // [AUDIT_DEPENDENCY] No payout-history route is frozen.
  ): Promise<DriverPayoutRequest[]> {
    throw new AuditDependencyError(
      'Driver payout history route is [AUDIT_DEPENDENCY]; no unverified list endpoint was called.',
    );
  }

  async getPayout(payoutId: string): Promise<DriverPayoutRequest> {
    const response = await this.options.apiClient.get<{
      status: 'ok';
      payout: DriverPayoutRequest;
    }>(endpoints.payments.payout(payoutId));
    return response.payout;
  }

  async createPayout(input: {
    driverId: string;
    phoneE164: string;
    amountMinor: number;
    idempotencyKey?: string;
  }): Promise<DriverPayoutRequest> {
    if (!/^\+[1-9]\d{7,14}$/.test(input.phoneE164)) {
      throw new Error('Phone number must be in E.164 format.');
    }
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new Error('Payout amount must be a positive minor-unit integer.');
    }
    const payload = {
      driver_id: input.driverId,
      phone_e164: input.phoneE164,
      amount_minor: input.amountMinor,
      currency: 'KES',
      command_id: 'BusinessPayment',
    };
    const derived = await derivePayloadIdempotencyKey(
      'kona:driver-payout',
      'POST:payout',
      payload,
    );
    const idempotencyKey = validateIdempotencyKey(
      input.idempotencyKey ?? derived,
    );
    try {
      const response = await this.options.apiClient.post<{
        status: 'ok';
        payout: DriverPayoutRequest;
      }>(
        endpoints.payments.createB2cPayout,
        payload,
        { idempotencyKey },
      );
      return response.payout;
    } catch (caught) {
      if (caught instanceof ApiClientError) {
        throw new Error(caught.normalized.error.message);
      }
      throw caught;
    }
  }

  async getCashDebt(debtId: string): Promise<CashCommissionDebt | null> {
    // [AUDIT_DEPENDENCY] There is no verified cash-debt read route.
    void debtId;
    throw new AuditDependencyError(
      'Cash commission debt read route is [AUDIT_DEPENDENCY]; no unverified list/get endpoint was called.',
    );
  }

  async settleCashDebt(
    debtId: string,
    amountMinor: number,
  ): Promise<CashCommissionDebt> {
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      throw new Error('Settlement amount must be a positive minor-unit integer.');
    }
    const response = await this.options.apiClient.post<{
      status: 'ok';
      debt: CashCommissionDebt;
    }>(
      endpoints.payments.settleCashDebt(debtId),
      { amount_minor: amountMinor },
      // Settlement mutation must be idempotent as well.
      {
        idempotencyKey: validateIdempotencyKey(
          await derivePayloadIdempotencyKey(
            'kona:cash-debt-settlement',
            debtId,
            { amount_minor: amountMinor },
          ),
        ),
      },
    );
    return response.debt;
  }
}

function isDriverEarningsSummary(
  value: unknown,
): value is DriverEarningsSummary {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.gross_fare_minor === 'number' &&
    typeof record.platform_commission_minor === 'number' &&
    typeof record.net_payable_minor === 'number' &&
    typeof record.open_cash_commission_debt_minor === 'number' &&
    typeof record.currency === 'string'
  );
}
