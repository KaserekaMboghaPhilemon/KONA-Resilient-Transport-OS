import type { SQLiteDatabase } from 'expo-sqlite';
import type {
  CachedEntity,
  OfflineStorageAdapter,
  OutboxRecord,
  OutboxState,
} from '../storeTypes';
import { runSqliteMigrations } from './migrations';
import { createSqliteDatabase, type SqliteDatabaseHandle } from './database';

interface OutboxRow {
  sequence: number;
  idempotency_key: string;
  method: OutboxRecord['method'];
  url: string;
  body_json: string | null;
  state: OutboxState;
  retry_count: number;
  created_at: number;
  updated_at: number;
  next_attempt_at: number | null;
  last_error: string | null;
  reconciliation_payload_json: string | null;
}

export class SqliteOfflineStorageAdapter implements OfflineStorageAdapter {
  private database: SQLiteDatabase | null = null;

  constructor(private readonly handle: SqliteDatabaseHandle = createSqliteDatabase()) {}

  async initialize(): Promise<void> {
    this.database = await this.handle.open();
    await runSqliteMigrations(this.database);
  }

  async close(): Promise<void> {
    await this.handle.close();
    this.database = null;
  }

  private requireDatabase(): SQLiteDatabase {
    if (!this.database) throw new Error('SQLite storage is not initialized.');
    return this.database;
  }

  async addOutbox(record: OutboxRecord): Promise<void> {
    const db = this.requireDatabase();
    await db.runAsync(
      `INSERT OR IGNORE INTO outbox_queue
       (sequence,idempotency_key,method,url,body_json,state,retry_count,created_at,updated_at,next_attempt_at,last_error,reconciliation_payload_json)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      record.sequence,
      record.idempotency_key,
      record.method,
      record.url,
      record.body === undefined ? null : JSON.stringify(record.body),
      record.state,
      record.retry_count,
      record.created_at,
      record.updated_at,
      record.next_attempt_at,
      record.last_error,
      record.reconciliation_payload === undefined
        ? null
        : JSON.stringify(record.reconciliation_payload),
    );
  }

  async getOutbox(idempotencyKey: string): Promise<OutboxRecord | null> {
    const row = await this.requireDatabase().getFirstAsync<OutboxRow>(
      'SELECT * FROM outbox_queue WHERE idempotency_key = ?',
      idempotencyKey,
    );
    return row ? this.toOutbox(row) : null;
  }

  async listOutbox(states?: OutboxState[]): Promise<OutboxRecord[]> {
    const db = this.requireDatabase();
    if (!states || states.length === 0) {
      const rows = await db.getAllAsync<OutboxRow>(
        'SELECT * FROM outbox_queue ORDER BY sequence ASC',
      );
      return rows.map((row) => this.toOutbox(row));
    }
    const placeholders = states.map(() => '?').join(',');
    const rows = await db.getAllAsync<OutboxRow>(
      `SELECT * FROM outbox_queue WHERE state IN (${placeholders})
       ORDER BY sequence ASC`,
      ...states,
    );
    return rows.map((row) => this.toOutbox(row));
  }

  async updateOutbox(
    idempotencyKey: string,
    patch: Partial<OutboxRecord>,
  ): Promise<void> {
    const db = this.requireDatabase();
    await db.withTransactionAsync(async () => {
      const current = await this.getOutbox(idempotencyKey);
      if (!current) return;
      const merged = { ...current, ...patch, updated_at: Date.now() };
      await db.runAsync(
        `UPDATE outbox_queue SET
          sequence = ?, method = ?, url = ?, body_json = ?, state = ?,
          retry_count = ?, updated_at = ?, next_attempt_at = ?, last_error = ?,
          reconciliation_payload_json = ?
         WHERE idempotency_key = ?`,
        merged.sequence,
        merged.method,
        merged.url,
        merged.body === undefined ? null : JSON.stringify(merged.body),
        merged.state,
        merged.retry_count,
        merged.updated_at,
        merged.next_attempt_at,
        merged.last_error,
        merged.reconciliation_payload === undefined
          ? null
          : JSON.stringify(merged.reconciliation_payload),
        idempotencyKey,
      );
    });
  }

  async putEntity(
    entityType: string,
    entityKey: string,
    value: unknown,
  ): Promise<void> {
    const table =
      entityType === 'profile'
        ? 'profiles'
        : entityType === 'language_bundle'
          ? 'language_bundles'
          : entityType === 'trip'
            ? 'trips'
            : entityType === 'payment'
              ? 'payments'
              : 'cached_entities';
    const db = this.requireDatabase();
    await db.withTransactionAsync(async () => {
      if (table === 'cached_entities') {
        await db.runAsync(
          `INSERT INTO cached_entities(entity_type,entity_key,value_json,updated_at)
           VALUES(?,?,?,?)
           ON CONFLICT(entity_type,entity_key) DO UPDATE SET
             value_json=excluded.value_json,updated_at=excluded.updated_at`,
          entityType,
          entityKey,
          JSON.stringify(value),
          Date.now(),
        );
      } else {
        await db.runAsync(
          `INSERT INTO ${table}(entity_key,value_json,updated_at)
           VALUES(?,?,?)
           ON CONFLICT(entity_key) DO UPDATE SET
             value_json=excluded.value_json,updated_at=excluded.updated_at`,
          entityKey,
          JSON.stringify(value),
          Date.now(),
        );
      }
    });
  }

  async getEntity(
    entityType: string,
    entityKey: string,
  ): Promise<unknown | null> {
    const db = this.requireDatabase();
    if (entityType === 'profile') {
      const row = await db.getFirstAsync<{ value_json: string }>(
        'SELECT value_json FROM profiles WHERE entity_key = ?',
        entityKey,
      );
      return row ? JSON.parse(row.value_json) : null;
    }
    if (entityType === 'language_bundle') {
      const row = await db.getFirstAsync<{ value_json: string }>(
        'SELECT value_json FROM language_bundles WHERE entity_key = ?',
        entityKey,
      );
      return row ? JSON.parse(row.value_json) : null;
    }
    if (entityType === 'trip') {
      const row = await db.getFirstAsync<{ value_json: string }>(
        'SELECT value_json FROM trips WHERE entity_key = ?',
        entityKey,
      );
      return row ? JSON.parse(row.value_json) : null;
    }
    if (entityType === 'payment') {
      const row = await db.getFirstAsync<{ value_json: string }>(
        'SELECT value_json FROM payments WHERE entity_key = ?',
        entityKey,
      );
      return row ? JSON.parse(row.value_json) : null;
    }
    const row = await db.getFirstAsync<{ value_json: string }>(
      'SELECT value_json FROM cached_entities WHERE entity_type = ? AND entity_key = ?',
      entityType,
      entityKey,
    );
    return row ? JSON.parse(row.value_json) : null;
  }

  async getEntities(entityType: string): Promise<CachedEntity[]> {
    const db = this.requireDatabase();
    if (entityType === 'profile') {
      const rows = await db.getAllAsync<{ entity_key: string; value_json: string; updated_at: number }>(
        'SELECT entity_key,value_json,updated_at FROM profiles',
      );
      return rows.map((row) => ({
        entity_type: 'profile',
        entity_key: row.entity_key,
        value: JSON.parse(row.value_json),
        updated_at: row.updated_at,
      }));
    }
    const rows = await db.getAllAsync<{ entity_key: string; value_json: string; updated_at: number }>(
      'SELECT entity_key,value_json,updated_at FROM cached_entities WHERE entity_type = ?',
      entityType,
    );
    return rows.map((row) => ({
      entity_type: entityType,
      entity_key: row.entity_key,
      value: JSON.parse(row.value_json),
      updated_at: row.updated_at,
    }));
  }

  async deleteEntity(entityType: string, entityKey: string): Promise<void> {
    const table =
      entityType === 'profile'
        ? 'profiles'
        : entityType === 'language_bundle'
          ? 'language_bundles'
          : entityType === 'trip'
            ? 'trips'
            : entityType === 'payment'
              ? 'payments'
              : null;
    const db = this.requireDatabase();
    await db.withTransactionAsync(async () => {
      if (table) {
        await db.runAsync(`DELETE FROM ${table} WHERE entity_key = ?`, entityKey);
      } else {
        await db.runAsync(
          'DELETE FROM cached_entities WHERE entity_type = ? AND entity_key = ?',
          entityType,
          entityKey,
        );
      }
    });
  }

  private toOutbox(row: OutboxRow): OutboxRecord {
    return {
      sequence: row.sequence,
      idempotency_key: row.idempotency_key,
      method: row.method,
      url: row.url,
      body: row.body_json ? JSON.parse(row.body_json) : undefined,
      state: row.state,
      retry_count: row.retry_count,
      created_at: row.created_at,
      updated_at: row.updated_at,
      next_attempt_at: row.next_attempt_at,
      last_error: row.last_error,
      reconciliation_payload: row.reconciliation_payload_json
        ? JSON.parse(row.reconciliation_payload_json)
        : undefined,
    };
  }
}
