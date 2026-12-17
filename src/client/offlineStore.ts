import type { ApiRequestOptions } from './apiClient';
import type { NormalizedError } from './errors';
import type {
  OfflineStorageAdapter,
  OutboxRecord,
  OutboxState,
} from '../storage/storeTypes';
import type { SessionManager } from './sessionManager';

export interface OfflineStoreOptions {
  storage: OfflineStorageAdapter;
  apiClient: {
    post(path: string, body?: unknown, options?: ApiRequestOptions): Promise<unknown>;
    put(path: string, body?: unknown, options?: ApiRequestOptions): Promise<unknown>;
    patch(path: string, body?: unknown, options?: ApiRequestOptions): Promise<unknown>;
    delete(path: string, options?: ApiRequestOptions): Promise<unknown>;
  };
  sessionManager?: Pick<SessionManager, 'renewSession'>;
  now?: () => number;
  baseBackoffMs?: number;
  maxRetryCount?: number;
  jitter?: (attempt: number, baseMs: number) => number;
}

export interface EnqueueOutboxInput {
  method: OutboxRecord['method'];
  url: string;
  body?: unknown;
  idempotencyKey: string;
  reconciliationPayload?: Record<string, unknown>;
}

export class OfflineStore {
  private processing: Promise<void> | null = null;
  private readonly now: () => number;
  private readonly baseBackoffMs: number;
  private readonly maxRetryCount: number;
  private readonly jitter: (attempt: number, baseMs: number) => number;

  constructor(private readonly options: OfflineStoreOptions) {
    this.now = options.now ?? (() => Date.now());
    this.baseBackoffMs = options.baseBackoffMs ?? 1_000;
    this.maxRetryCount = options.maxRetryCount ?? 5;
    this.jitter =
      options.jitter ??
      ((attempt, baseMs) =>
        Math.min(
          baseMs * (2 ** attempt),
          30_000,
        ) + Math.floor(Math.random() * 250));
  }

  async enqueue(input: EnqueueOutboxInput): Promise<OutboxRecord> {
    const existing = await this.options.storage.getOutbox(input.idempotencyKey);
    if (existing) return existing;
    const now = this.now();
    const records = await this.options.storage.listOutbox();
    const sequence =
      records.reduce((highest, record) => Math.max(highest, record.sequence), 0) + 1;
    const record: OutboxRecord = {
      sequence,
      idempotency_key: input.idempotencyKey,
      method: input.method,
      url: input.url,
      body: input.body,
      state: 'pending',
      retry_count: 0,
      created_at: now,
      updated_at: now,
      next_attempt_at: null,
      last_error: null,
      reconciliation_payload: input.reconciliationPayload,
    };
    await this.options.storage.addOutbox(record);
    return record;
  }

  async process(): Promise<void> {
    if (this.processing) return this.processing;
    this.processing = this.drain();
    try {
      await this.processing;
    } finally {
      this.processing = null;
    }
  }

  async list(state?: OutboxState): Promise<OutboxRecord[]> {
    return this.options.storage.listOutbox(
      state ? [state] : ['pending', 'retrying', 'synced', 'failed'],
    );
  }

  async manualRetry(idempotencyKey?: string): Promise<number> {
    const records = await this.options.storage.listOutbox(['pending', 'retrying', 'failed']);
    const selected = idempotencyKey
      ? records.filter((record) => record.idempotency_key === idempotencyKey)
      : records.filter((record) => record.state === 'failed' || record.state === 'retrying');
    for (const record of selected) {
      if (record.state === 'synced') continue;
      await this.options.storage.updateOutbox(record.idempotency_key, {
        state: 'pending',
        retry_count: 0,
        next_attempt_at: null,
        updated_at: this.now(),
      });
    }
    return selected.filter((record) => record.state !== 'synced').length;
  }

  async pauseForUnauthorized(idempotencyKey: string): Promise<void> {
    await this.options.storage.updateOutbox(idempotencyKey, {
      state: 'retrying',
      last_error: 'Authentication required.',
      updated_at: this.now(),
    });
  }

  private async drain(): Promise<void> {
    const records = await this.options.storage.listOutbox([
      'pending',
      'retrying',
    ]);
    for (const record of records.sort((left, right) => left.sequence - right.sequence)) {
      if (record.state === 'synced' || record.state === 'failed') continue;
      if (
        record.next_attempt_at !== null &&
        record.next_attempt_at > this.now()
      ) {
        return;
      }

      try {
        await this.dispatch(record);
        await this.options.storage.updateOutbox(record.idempotency_key, {
          state: 'synced',
          next_attempt_at: null,
          last_error: null,
          updated_at: this.now(),
        });
      } catch (error) {
        const normalized = normalizeOutboxError(error);
        if (normalized.error.status === 401) {
          await this.options.storage.updateOutbox(record.idempotency_key, {
            state: 'retrying',
            last_error: 'Authentication required.',
            updated_at: this.now(),
          });
          if (!this.options.sessionManager) return;
          try {
            await this.options.sessionManager.renewSession();
            await this.options.storage.updateOutbox(record.idempotency_key, {
              state: 'pending',
              next_attempt_at: null,
              last_error: null,
              updated_at: this.now(),
            });
            try {
              await this.dispatch(record);
              await this.options.storage.updateOutbox(record.idempotency_key, {
                state: 'synced',
                next_attempt_at: null,
                last_error: null,
                updated_at: this.now(),
              });
            } catch (retryError) {
              const retryNormalized = normalizeOutboxError(retryError);
              await this.options.storage.updateOutbox(record.idempotency_key, {
                state: 'retrying',
                last_error:
                  retryNormalized.error.status === 401
                    ? 'Authentication required.'
                    : retryNormalized.error.message,
                updated_at: this.now(),
              });
              return;
            }
          } catch {
            return;
          }
          continue;
        }
        if (
          normalized.error.status === 400 ||
          normalized.error.status === 422
        ) {
          await this.options.storage.updateOutbox(record.idempotency_key, {
            state: 'failed',
            next_attempt_at: null,
            last_error: normalized.error.message,
            updated_at: this.now(),
          });
          continue;
        }
        if (normalized.error.status === 408) {
          await this.markRetry(record, 'Request timeout; reconciliation required.', true);
          continue;
        }
        if (normalized.retryable) {
          await this.markRetry(record, normalized.error.message, false);
          continue;
        }
        await this.options.storage.updateOutbox(record.idempotency_key, {
          state: 'failed',
          next_attempt_at: null,
          last_error: normalized.error.message,
          updated_at: this.now(),
        });
      }
    }
  }

  private async dispatch(record: OutboxRecord): Promise<unknown> {
    const options = { idempotencyKey: record.idempotency_key };
    switch (record.method) {
      case 'POST':
        return this.options.apiClient.post(record.url, record.body, options);
      case 'PUT':
        return this.options.apiClient.put(record.url, record.body, options);
      case 'PATCH':
        return this.options.apiClient.patch(record.url, record.body, options);
      case 'DELETE':
        return this.options.apiClient.delete(record.url, options);
    }
  }

  private async markRetry(
    record: OutboxRecord,
    message: string,
    reconciliationRequired: boolean,
  ): Promise<void> {
    const retryCount = record.retry_count + 1;
    if (retryCount > this.maxRetryCount) {
      await this.options.storage.updateOutbox(record.idempotency_key, {
        state: 'failed',
        retry_count: retryCount,
        next_attempt_at: null,
        last_error: message,
        updated_at: this.now(),
      });
      return;
    }
    const delay = this.jitter(retryCount - 1, this.baseBackoffMs);
    await this.options.storage.updateOutbox(record.idempotency_key, {
      state: 'retrying',
      retry_count: retryCount,
      next_attempt_at: this.now() + delay,
      last_error: message,
      reconciliation_payload: reconciliationRequired
        ? {
            ...record.reconciliation_payload,
            reconciliation_required: true,
          }
        : record.reconciliation_payload,
      updated_at: this.now(),
    });
  }
}

function normalizeOutboxError(error: unknown): NormalizedError {
  if (
    typeof error === 'object' &&
    error !== null &&
    'normalized' in error
  ) {
    return (error as { normalized: NormalizedError }).normalized;
  }
  return {
    error: {
      code: 'UNEXPECTED_ERROR',
      message: error instanceof Error ? error.message : 'Unexpected outbox error.',
      status: 0,
    },
    retryable: false,
    originalError: error,
  };
}
