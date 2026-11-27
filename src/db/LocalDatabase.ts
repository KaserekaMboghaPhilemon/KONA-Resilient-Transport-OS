/**
 * Sprint 2 - Edge-State SQLite Local Node Cache
 *
 * Embeds a WAL-journaled SQLite database on the React Native client tier.
 * Mirrors the escrow, ledger, and order-lifecycle structures from
 * SPRINT1_SCHEMA.sql into device-local storage so every transactional
 * state shift is captured during full network outages and replayed to
 * the KONA backend exactly once on reconnection.
 *
 * Peer dependencies:
 *   expo-sqlite  >= 14.0.0
 *   expo-crypto  >= 13.0.0
 *   lz-string    >= 1.5.0
 */

import * as SQLite from 'expo-sqlite';
import * as Crypto from 'expo-crypto';
import LZString from 'lz-string';
import { LocalLedgerGuard } from '../services/LocalLedgerGuard';

// ---------------------------------------------------------------------------
// Domain Types
// ---------------------------------------------------------------------------

/**
 * Values map to ledger transaction types, order lifecycle events, or
 * domain-specific reconciliation actions declared by the server.
 */
export type OfflineActionType =
  | 'booking_lock'
  | 'booking_reversal'
  | 'trip_settlement'
  | 'order_status_update'
  | 'driver_location_update'
  | 'dispatch_offer_response'
  | 'mileage_deduction';

export type QueueSyncStatus = 'pending' | 'synced' | 'failed';

// ---------------------------------------------------------------------------
// Row Interfaces
// ---------------------------------------------------------------------------

export interface QueueEntry {
  id: number;
  idempotency_key: string;
  order_id: string;
  action_type: OfflineActionType;
  /** lz-string base64-compressed JSON blob of the operation payload. */
  payload_compressed: string;
  created_at: number;
  attempt_count: number;
  last_attempt_at: number | null;
  next_attempt_at?: number | null;
  awaiting_server_ack?: number;
  synced_at: number | null;
  sync_status: QueueSyncStatus;
  /** Hash of the row immediately preceding this one in the ledger chain. */
  previous_row_hash: string;
  /** HMAC-SHA256 computed over this row's payload bound to previous_row_hash. */
  row_signature: string;
  /** Optional versioned envelope metadata; absent on legacy outbox rows. */
  device_id?: string;
  device_seq?: number;
  envelope_version?: 'ledger-envelope-v1';
}

/** QueueEntry with payload_compressed replaced by the fully decoded object. */
export interface DecompressedQueueEntry extends Omit<QueueEntry, 'payload_compressed'> {
  payload: Record<string, unknown>;
}

export interface QueueResult {
  idempotency_key: string;
  /** true when a new row was written; false when INSERT OR IGNORE suppressed a duplicate. */
  inserted: boolean;
}

// ---------------------------------------------------------------------------
// Module-Level Singleton
// ---------------------------------------------------------------------------

let _db: SQLite.SQLiteDatabase | null = null;
const DB_FILENAME = 'kona_local_cache.db';

// ---------------------------------------------------------------------------
// DDL
// ---------------------------------------------------------------------------

/**
 * Append-only queue that captures every transactional state shift while the
 * device has no network access. Once inserted, a row's immutable columns
 * (idempotency_key through created_at) are never written again; only the
 * sync bookkeeping columns (sync_status, attempt_count, retry timing, and
 * acknowledgement state) change after initial insertion.
 */
const SQL_CREATE_OFFLINE_SYNC_QUEUE = `
  CREATE TABLE IF NOT EXISTS offline_sync_queue (
    id                  INTEGER  PRIMARY KEY AUTOINCREMENT,
    idempotency_key     TEXT     NOT NULL UNIQUE,
    order_id            TEXT     NOT NULL,
    action_type         TEXT     NOT NULL,
    payload_compressed  TEXT     NOT NULL,
    created_at          INTEGER  NOT NULL,
    attempt_count       INTEGER  NOT NULL DEFAULT 0,
    last_attempt_at     INTEGER  NULL,
    next_attempt_at     INTEGER  NULL,
    awaiting_server_ack INTEGER  NOT NULL DEFAULT 0,
    synced_at           INTEGER  NULL,
    sync_status         TEXT     NOT NULL DEFAULT 'pending',
    previous_row_hash   TEXT     NOT NULL DEFAULT 'GENESIS_BLOCK_ANCHOR_00000000',
    row_signature       TEXT     NOT NULL DEFAULT '',
    device_id           TEXT     NULL,
    device_seq          INTEGER  NULL,
    envelope_version    TEXT     NULL,
    CHECK (sync_status IN ('pending', 'synced', 'failed'))
  )`.trim();

const SQL_CREATE_SYNC_INDEX = `
  CREATE INDEX IF NOT EXISTS ix_offline_sync_queue_status_created
    ON offline_sync_queue (sync_status, created_at ASC)`.trim();

const SQL_CREATE_RUNTIME_STATE = `
  CREATE TABLE IF NOT EXISTS local_runtime_state (
    state_key   TEXT PRIMARY KEY,
    state_value TEXT NOT NULL,
    updated_at  INTEGER NOT NULL
  )`.trim();

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------

/**
 * Opens the SQLite database, activates WAL journaling, enforces foreign keys,
 * and creates all required tables. Returns the cached connection on repeated
 * calls. Must be awaited once at application startup before any other function
 * in this module is invoked.
 */
export async function initDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (_db !== null) {
    return _db;
  }

  const db = await SQLite.openDatabaseAsync(DB_FILENAME);

  // WAL mode: concurrent readers never block writers and each commit avoids a
  // full fsync, reducing write latency on flash storage.
  await db.execAsync('PRAGMA journal_mode = WAL;');

  // Enforce declarative foreign-key constraints for this connection handle.
  await db.execAsync('PRAGMA foreign_keys = ON;');

  // Prevent unbounded WAL growth during sustained offline burst writes.
  // Auto-checkpoint triggers after every 100 pages (~400 KB of WAL data).
  await db.execAsync('PRAGMA wal_autocheckpoint = 100;');

  await db.execAsync(SQL_CREATE_OFFLINE_SYNC_QUEUE);
  await db.execAsync(SQL_CREATE_SYNC_INDEX);
  await db.execAsync(SQL_CREATE_RUNTIME_STATE);

  const queueColumns = await db.getAllAsync<{ name: string }>(
    'PRAGMA table_info(offline_sync_queue)',
  );
  if (!queueColumns.some((column) => column.name === 'next_attempt_at')) {
    await db.execAsync(
      'ALTER TABLE offline_sync_queue ADD COLUMN next_attempt_at INTEGER NULL',
    );
  }
  if (!queueColumns.some((column) => column.name === 'awaiting_server_ack')) {
    await db.execAsync(
      'ALTER TABLE offline_sync_queue ADD COLUMN awaiting_server_ack INTEGER NOT NULL DEFAULT 0',
    );
  }
  if (!queueColumns.some((column) => column.name === 'device_id')) {
    await db.execAsync(
      'ALTER TABLE offline_sync_queue ADD COLUMN device_id TEXT NULL',
    );
  }
  if (!queueColumns.some((column) => column.name === 'device_seq')) {
    await db.execAsync(
      'ALTER TABLE offline_sync_queue ADD COLUMN device_seq INTEGER NULL',
    );
  }
  if (!queueColumns.some((column) => column.name === 'envelope_version')) {
    await db.execAsync(
      'ALTER TABLE offline_sync_queue ADD COLUMN envelope_version TEXT NULL',
    );
  }

  await db.execAsync(`
    CREATE INDEX IF NOT EXISTS ix_offline_sync_queue_due
    ON offline_sync_queue (sync_status, next_attempt_at, created_at)
  `);

  _db = db;
  return _db;
}

function requireDatabase(): SQLite.SQLiteDatabase {
  if (_db === null) {
    throw new Error(
      '[LocalDatabase] initDatabase() must be called before any database operation.',
    );
  }
  return _db;
}

// ---------------------------------------------------------------------------
// Idempotency Key Derivation
// ---------------------------------------------------------------------------

/**
 * Produces a 64-character lowercase hex SHA-256 digest over a canonical string
 * built from orderId, actionType, and the payload with keys sorted alphabetically.
 *
 * Sorting payload keys before serialisation guarantees the digest is identical
 * for the same logical operation regardless of property insertion order in the
 * caller's payload object. This key is forwarded verbatim to the KONA backend
 * on sync so the server can reject duplicate executions at its own boundary.
 */
async function deriveIdempotencyKey(
  orderId: string,
  actionType: OfflineActionType,
  payload: Record<string, unknown>,
): Promise<string> {
  const sortedPayload = Object.keys(payload)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      acc[key] = payload[key];
      return acc;
    }, {});

  const canonical = `${orderId}:${actionType}:${JSON.stringify(sortedPayload)}`;
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, canonical);
}

// ---------------------------------------------------------------------------
// Core Queue Operation
// ---------------------------------------------------------------------------

/**
 * Derives a stable idempotency key, compresses the payload with lz-string, and
 * appends the entry to the offline_sync_queue table.
 *
 * If a row with the same idempotency key already exists locally, the SQLite
 * INSERT OR IGNORE clause discards the operation without error, ensuring the
 * queue never holds two records for the same logical event. This prevents
 * double-execution records from reaching the KONA backend when the sync service
 * replays the queue after reconnection.
 *
 * @param orderId     UUID of the ride_order this action is associated with.
 * @param actionType  Lifecycle or ledger event type (mirrors SPRINT1_SCHEMA.sql enums).
 * @param payload     JSON-serialisable operation data to persist on-device.
 */
export async function queueOfflineTransaction(
  orderId: string,
  actionType: OfflineActionType,
  payload: Record<string, unknown>,
  deviceSecret: string,
  deviceId?: string,
): Promise<QueueResult> {
  if (typeof orderId !== 'string' || orderId.trim().length === 0) {
    throw new TypeError(
      '[queueOfflineTransaction] orderId must be a non-empty string.',
    );
  }
  if (!actionType) {
    throw new TypeError(
      '[queueOfflineTransaction] actionType must be a valid OfflineActionType.',
    );
  }
  if (actionType === 'mileage_deduction') {
    const actualKm =
      typeof payload.actual_km === 'number' || typeof payload.actual_km === 'string'
        ? String(payload.actual_km)
        : '';
    if (!/^\d+(?:\.\d{1,3})?$/.test(actualKm)) {
      throw new TypeError(
        '[queueOfflineTransaction] mileage_deduction requires a non-negative actual_km with at most 3 decimal places.',
      );
    }
    if (payload.phase !== 'progress' && payload.phase !== 'complete') {
      throw new TypeError(
        '[queueOfflineTransaction] mileage_deduction phase must be progress or complete.',
      );
    }
  }
  if (typeof deviceSecret !== 'string' || deviceSecret.trim().length === 0) {
    throw new TypeError(
      '[queueOfflineTransaction] deviceSecret must be a non-empty string.',
    );
  }

  const db = requireDatabase();
  const idempotencyKey = await deriveIdempotencyKey(orderId, actionType, payload);

  // compressToBase64 produces ASCII-safe output suitable for TEXT column storage.
  // Typical KONA fare/ledger JSON payloads compress to 45-60% of original size.
  const payloadCompressed = LZString.compressToBase64(JSON.stringify(payload));

  // Build the cryptographic ledger chain: bind this row's payload to the
  // signature of the row immediately preceding it so any retroactive
  // modification of an older record breaks the chain at audit time.
  const previousHash = await LocalLedgerGuard.getLastRowSignature(db);
  const rowSignature = await LocalLedgerGuard.computeChainHash(payloadCompressed, previousHash, deviceSecret);
  const normalizedDeviceId = typeof deviceId === 'string' ? deviceId.trim() : '';
  let deviceSeq: number | null = null;
  let envelopeVersion: string | null = null;

  if (normalizedDeviceId) {
    const lastSequence = await db.getFirstAsync<{ device_seq: number }>(
      `SELECT device_seq FROM offline_sync_queue
       WHERE device_id = ? AND envelope_version = 'ledger-envelope-v1'
       ORDER BY device_seq DESC LIMIT 1`,
      [normalizedDeviceId],
    );
    deviceSeq = (lastSequence?.device_seq ?? 0) + 1;
    envelopeVersion = 'ledger-envelope-v1';
  }

  const result = await db.runAsync(
    `INSERT OR IGNORE INTO offline_sync_queue
       (idempotency_key, order_id, action_type, payload_compressed, created_at, sync_status,
        previous_row_hash, row_signature, device_id, device_seq, envelope_version)
     VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)`,
    idempotencyKey,
    orderId,
    actionType,
    payloadCompressed,
    Date.now(),
    previousHash,
    rowSignature,
    normalizedDeviceId || null,
    deviceSeq,
    envelopeVersion,
  );

  return {
    idempotency_key: idempotencyKey,
    inserted: result.changes === 1,
  };
}

// ---------------------------------------------------------------------------
// Sync Service Helpers
// ---------------------------------------------------------------------------

/**
 * Returns up to `limit` pending queue entries ordered oldest-first (FIFO).
 * Use getReadyQueueEntries() when dispatching so retry timestamps are honored.
 */
export async function getPendingQueueEntries(limit = 50): Promise<QueueEntry[]> {
  const db = requireDatabase();
  return db.getAllAsync<QueueEntry>(
    `SELECT * FROM offline_sync_queue
     WHERE sync_status = 'pending'
     ORDER BY created_at ASC
     LIMIT ?`,
    limit,
  );
}

/**
 * Returns due pending actions, retaining FIFO order per order_id. A delayed
 * earlier action blocks later actions for that order but not other orders.
 */
export async function getReadyQueueEntries(limit = 50): Promise<QueueEntry[]> {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError('[getReadyQueueEntries] limit must be a positive integer.');
  }

  const db = requireDatabase();
  return db.getAllAsync<QueueEntry>(
    `SELECT current.*
     FROM offline_sync_queue AS current
     WHERE current.sync_status = 'pending'
       AND (current.next_attempt_at IS NULL OR current.next_attempt_at <= ?)
       AND NOT EXISTS (
         SELECT 1
         FROM offline_sync_queue AS earlier
         WHERE earlier.order_id = current.order_id
           AND earlier.sync_status = 'pending'
           AND earlier.id < current.id
       )
     ORDER BY current.created_at ASC, current.id ASC
     LIMIT ?`,
    Date.now(),
    limit,
  );
}

export async function persistActiveTripId(tripId: string): Promise<void> {
  const normalizedTripId = tripId.trim();
  if (!normalizedTripId) {
    throw new TypeError('[persistActiveTripId] tripId must be a non-empty string.');
  }

  const db = requireDatabase();
  await db.runAsync(
    `INSERT INTO local_runtime_state (state_key, state_value, updated_at)
     VALUES ('active_trip_id', ?, ?)
     ON CONFLICT(state_key) DO UPDATE SET
       state_value = excluded.state_value,
       updated_at = excluded.updated_at`,
    normalizedTripId,
    Date.now(),
  );
}

export async function getPersistedActiveTripId(): Promise<string | null> {
  const db = requireDatabase();
  const row = await db.getFirstAsync<{ state_value: string }>(
    `SELECT state_value
     FROM local_runtime_state
     WHERE state_key = 'active_trip_id'`,
  );
  return row?.state_value ?? null;
}

export async function clearPersistedActiveTripId(
  expectedTripId?: string,
): Promise<void> {
  const db = requireDatabase();
  if (expectedTripId === undefined) {
    await db.runAsync(
      `DELETE FROM local_runtime_state WHERE state_key = 'active_trip_id'`,
    );
    return;
  }

  await db.runAsync(
    `DELETE FROM local_runtime_state
     WHERE state_key = 'active_trip_id' AND state_value = ?`,
    expectedTripId,
  );
}

/** Records a successful backend acknowledgement for a single queue entry. */
export async function markQueueEntryAsSynced(idempotencyKey: string): Promise<void> {
  const db = requireDatabase();
  await db.runAsync(
    `UPDATE offline_sync_queue
     SET sync_status = 'synced',
         synced_at   = ?,
         next_attempt_at = NULL,
         awaiting_server_ack = 0
     WHERE idempotency_key = ?`,
    Date.now(),
    idempotencyKey,
  );
}

/** Increments the retry counter and records the timestamp of the most recent attempt. */
export async function incrementQueueEntryAttemptCount(
  idempotencyKey: string,
  nextAttemptAt: number | null = null,
  awaitingServerAck = false,
): Promise<void> {
  const db = requireDatabase();
  await db.runAsync(
    `UPDATE offline_sync_queue
     SET attempt_count   = attempt_count + 1,
         last_attempt_at = ?,
         next_attempt_at = ?,
         awaiting_server_ack =
           CASE WHEN ? = 1 THEN 1 ELSE awaiting_server_ack END
     WHERE idempotency_key = ?`,
    Date.now(),
    nextAttemptAt,
    awaitingServerAck ? 1 : 0,
    idempotencyKey,
  );
}

/** Permanently marks an entry that has exceeded its retry ceiling as failed. */
export async function markQueueEntryAsFailed(idempotencyKey: string): Promise<void> {
  const db = requireDatabase();
  await db.runAsync(
    `UPDATE offline_sync_queue
     SET sync_status     = 'failed',
         last_attempt_at = ?,
         next_attempt_at = NULL,
         awaiting_server_ack = 0
     WHERE idempotency_key = ?`,
    Date.now(),
    idempotencyKey,
  );
}

/**
 * Decompresses the lz-string base64 payload column back to its original
 * JSON structure and returns a fully typed DecompressedQueueEntry.
 */
export async function decompressQueueEntry(
  entry: QueueEntry,
): Promise<DecompressedQueueEntry> {
  const rawJson = LZString.decompressFromBase64(entry.payload_compressed);
  if (rawJson === null) {
    throw new Error(
      `[decompressQueueEntry] Decompression returned null for idempotency_key: ` +
        `${entry.idempotency_key}. The stored payload may be corrupt.`,
    );
  }
  const { payload_compressed: _dropped, ...rest } = entry;
  return { ...rest, payload: JSON.parse(rawJson) as Record<string, unknown> };
}

// ---------------------------------------------------------------------------
// Test Utility
// ---------------------------------------------------------------------------

/**
 * Closes the database connection and nullifies the module-level singleton so
 * Jest can reinitialise a clean database between test suites.
 * Must not be called from production application code.
 */
export async function _resetDatabaseForTesting(): Promise<void> {
  if (_db !== null) {
    await _db.closeAsync();
    _db = null;
  }
}
