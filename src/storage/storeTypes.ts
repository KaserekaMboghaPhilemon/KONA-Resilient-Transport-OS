export type OutboxState = 'pending' | 'retrying' | 'synced' | 'failed';

export interface OutboxRecord {
  sequence: number;
  idempotency_key: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  body?: unknown;
  state: OutboxState;
  retry_count: number;
  created_at: number;
  updated_at: number;
  next_attempt_at: number | null;
  last_error: string | null;
  /** Non-secret reconciliation metadata, if required by a future route. */
  reconciliation_payload?: Record<string, unknown>;
}

export interface CachedEntity {
  entity_type: string;
  entity_key: string;
  value: unknown;
  updated_at: number;
}

export interface OfflineStorageAdapter {
  initialize(): Promise<void>;
  close(): Promise<void>;
  addOutbox(record: OutboxRecord): Promise<void>;
  getOutbox(idempotencyKey: string): Promise<OutboxRecord | null>;
  listOutbox(states?: OutboxState[]): Promise<OutboxRecord[]>;
  updateOutbox(idempotencyKey: string, patch: Partial<OutboxRecord>): Promise<void>;
  putEntity(entityType: string, entityKey: string, value: unknown): Promise<void>;
  getEntity(entityType: string, entityKey: string): Promise<unknown | null>;
  getEntities(entityType: string): Promise<CachedEntity[]>;
  deleteEntity(entityType: string, entityKey: string): Promise<void>;
}
