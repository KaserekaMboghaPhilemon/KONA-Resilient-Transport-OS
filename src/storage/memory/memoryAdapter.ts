import type {
  CachedEntity,
  OfflineStorageAdapter,
  OutboxRecord,
  OutboxState,
} from '../storeTypes';

export class MemoryOfflineStorageAdapter implements OfflineStorageAdapter {
  private outbox = new Map<string, OutboxRecord>();
  private entities = new Map<string, CachedEntity>();

  async initialize(): Promise<void> {}
  async close(): Promise<void> {}

  async addOutbox(record: OutboxRecord): Promise<void> {
    if (this.outbox.has(record.idempotency_key)) {
      throw new Error('Outbox idempotency_key must be unique.');
    }
    this.outbox.set(record.idempotency_key, cloneOutbox(record));
  }

  async getOutbox(idempotencyKey: string): Promise<OutboxRecord | null> {
    const record = this.outbox.get(idempotencyKey);
    return record ? cloneOutbox(record) : null;
  }

  async listOutbox(states?: OutboxState[]): Promise<OutboxRecord[]> {
    const allowed = states ? new Set(states) : null;
    return [...this.outbox.values()]
      .filter((record) => !allowed || allowed.has(record.state))
      .map(cloneOutbox)
      .sort((left, right) => left.sequence - right.sequence);
  }

  async updateOutbox(
    idempotencyKey: string,
    patch: Partial<OutboxRecord>,
  ): Promise<void> {
    const current = this.outbox.get(idempotencyKey);
    if (!current) return;
    this.outbox.set(idempotencyKey, cloneOutbox({ ...current, ...patch }));
  }

  async putEntity(
    entityType: string,
    entityKey: string,
    value: unknown,
  ): Promise<void> {
    this.entities.set(entityKeyFor(entityType, entityKey), {
      entity_type: entityType,
      entity_key: entityKey,
      value,
      updated_at: Date.now(),
    });
  }

  async getEntity(
    entityType: string,
    entityKey: string,
  ): Promise<unknown | null> {
    return this.entities.get(entityKeyFor(entityType, entityKey))?.value ?? null;
  }

  async getEntities(entityType: string): Promise<CachedEntity[]> {
    return [...this.entities.values()].filter(
      (entity) => entity.entity_type === entityType,
    );
  }

  async deleteEntity(entityType: string, entityKey: string): Promise<void> {
    this.entities.delete(entityKeyFor(entityType, entityKey));
  }

  async clear(): Promise<void> {
    this.outbox.clear();
    this.entities.clear();
  }
}

function entityKeyFor(entityType: string, entityKey: string): string {
  return `${entityType}:${entityKey}`;
}

function cloneOutbox(record: OutboxRecord): OutboxRecord {
  return {
    ...record,
    body: cloneValue(record.body),
    reconciliation_payload: record.reconciliation_payload
      ? { ...record.reconciliation_payload }
      : undefined,
  };
}

function cloneValue(value: unknown): unknown {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}
