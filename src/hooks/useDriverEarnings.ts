import { useCallback, useState } from 'react';
import type {
  DriverEarningsSummary,
  DriverPayoutRequest,
} from '../client/types';
import { AuditDependencyError, DriverEarningsService } from '../features/earnings/driverEarningsService';

export type DriverEarningsState =
  | 'loading'
  | 'empty'
  | 'offline'
  | 'error'
  | 'success';

export interface UseDriverEarningsOptions {
  service: DriverEarningsService;
  initialSummary?: DriverEarningsSummary | null;
  offline?: boolean;
  refreshSummary?: () => Promise<DriverEarningsSummary | null>;
}

export interface UseDriverEarningsResult {
  state: DriverEarningsState;
  summary: DriverEarningsSummary | null;
  payoutHistory: DriverPayoutRequest[];
  error: string | null;
  refresh: () => Promise<void>;
  createPayout: (input: {
    driverId: string;
    phoneE164: string;
    amountMinor: number;
  }) => Promise<DriverPayoutRequest | null>;
}

export function useDriverEarnings(
  options: UseDriverEarningsOptions,
): UseDriverEarningsResult {
  const [state, setState] = useState<DriverEarningsState>(
    options.initialSummary ? 'success' : 'loading',
  );
  const [summary, setSummary] = useState<DriverEarningsSummary | null>(
    options.initialSummary ?? null,
  );
  const [payoutHistory, setPayoutHistory] = useState<DriverPayoutRequest[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setState('loading');
    setError(null);
    try {
      if (options.offline) {
        const cached =
          (await options.service.loadCachedSummary()) ??
          options.initialSummary ??
          null;
        setSummary(cached);
        setState(cached ? 'offline' : 'empty');
        return;
      }
      const next = options.refreshSummary
        ? await options.refreshSummary()
        : await options.service.loadCachedSummary();
      setSummary(next);
      setState(next ? 'success' : 'empty');
    } catch (caught) {
      setState('error');
      setError(caught instanceof Error ? caught.message : 'Unable to load earnings.');
    }
  }, [options.service, options.offline, options.initialSummary, options.refreshSummary]);

  const createPayout = useCallback(async (input: {
    driverId: string;
    phoneE164: string;
    amountMinor: number;
  }): Promise<DriverPayoutRequest | null> => {
    if (options.offline) {
      setState('offline');
      setError('Payout initiation paused while offline.');
      return null;
    }
    try {
      const payout = await options.service.createPayout(input);
      setPayoutHistory((history) => [payout, ...history]);
      setState('success');
      setError(null);
      return payout;
    } catch (caught) {
      setState('error');
      setError(
        caught instanceof AuditDependencyError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'Payout could not be initiated.',
      );
      return null;
    }
  }, [options.offline, options.service]);

  return { state, summary, payoutHistory, error, refresh, createPayout };
}
