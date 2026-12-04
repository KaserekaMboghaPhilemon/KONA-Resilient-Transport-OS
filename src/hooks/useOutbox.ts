import { useCallback, useEffect, useRef, useState } from 'react';
import type { OfflineStore } from '../client/offlineStore';
import type { OutboxRecord, OutboxState } from '../storage/storeTypes';

export interface OutboxCounts {
  pending: number;
  retrying: number;
  synced: number;
  failed: number;
}

export interface UseOutboxOptions {
  store: OfflineStore;
  networkOnline?: boolean;
  pollIntervalMs?: number;
  onUnauthorized?: () => void | Promise<void>;
}

export interface UseOutboxResult {
  counts: OutboxCounts;
  records: OutboxRecord[];
  active: boolean;
  lastSyncAt: number | null;
  reauthenticationRequired: boolean;
  flush: () => Promise<void>;
  manualRetry: (idempotencyKey?: string) => Promise<void>;
  refresh: () => Promise<void>;
}

export function useOutbox(options: UseOutboxOptions): UseOutboxResult {
  const [counts, setCounts] = useState<OutboxCounts>({
    pending: 0,
    retrying: 0,
    synced: 0,
    failed: 0,
  });
  const [records, setRecords] = useState<OutboxRecord[]>([]);
  const [active, setActive] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [reauthenticationRequired, setReauthenticationRequired] = useState(false);
  const storeRef = useRef(options.store);
  storeRef.current = options.store;

  const refresh = useCallback(async () => {
    const all = await storeRef.current.list();
    const next = {
      pending: all.filter((item) => item.state === 'pending').length,
      retrying: all.filter((item) => item.state === 'retrying').length,
      synced: all.filter((item) => item.state === 'synced').length,
      failed: all.filter((item) => item.state === 'failed').length,
    };
    setCounts(next);
    setRecords(all);
    setReauthenticationRequired(
      all.some(
        (item) =>
          item.state === 'retrying' &&
          item.last_error?.toLowerCase().includes('authentication'),
      ),
    );
    const syncedTimes = all
      .filter((item) => item.state === 'synced')
      .map((item) => item.updated_at);
    setLastSyncAt(
      syncedTimes.length > 0 ? Math.max(...syncedTimes) : null,
    );
  }, []);

  const flush = useCallback(async () => {
    if (options.networkOnline === false || active) return;
    setActive(true);
    try {
      await storeRef.current.process();
      await refresh();
    } finally {
      setActive(false);
      if (
        reauthenticationRequired &&
        options.onUnauthorized
      ) {
        await options.onUnauthorized();
      }
    }
  }, [options.networkOnline, active, refresh, reauthenticationRequired, options.onUnauthorized]);

  const manualRetry = useCallback(
    async (idempotencyKey?: string) => {
      if (options.networkOnline === false) return;
      await storeRef.current.manualRetry(idempotencyKey);
      await refresh();
      await flush();
    },
    [options.networkOnline, refresh, flush],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!options.pollIntervalMs) return;
    const interval = setInterval(() => {
      void refresh();
    }, options.pollIntervalMs);
    return () => clearInterval(interval);
  }, [options.pollIntervalMs, refresh]);

  return {
    counts,
    records,
    active,
    lastSyncAt,
    reauthenticationRequired,
    flush,
    manualRetry,
    refresh,
  };
}
