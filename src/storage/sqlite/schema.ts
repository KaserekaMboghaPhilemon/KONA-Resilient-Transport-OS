export const SQLITE_SCHEMA_VERSION = 1;

export const SQLITE_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS cache_metadata (
    schema_version INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS profiles (
    entity_key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS language_bundles (
    entity_key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS cached_entities (
    entity_type TEXT NOT NULL,
    entity_key TEXT NOT NULL,
    value_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (entity_type, entity_key)
  )`,
  `CREATE TABLE IF NOT EXISTS trips (
    entity_key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS payments (
    entity_key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS outbox_queue (
    sequence INTEGER NOT NULL,
    idempotency_key TEXT PRIMARY KEY,
    method TEXT NOT NULL CHECK (method IN ('POST','PUT','PATCH','DELETE')),
    url TEXT NOT NULL,
    body_json TEXT,
    state TEXT NOT NULL CHECK (state IN ('pending','retrying','synced','failed')),
    retry_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    next_attempt_at INTEGER,
    last_error TEXT,
    reconciliation_payload_json TEXT
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ux_outbox_idempotency
    ON outbox_queue(idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS ix_outbox_state_sequence
    ON outbox_queue(state, sequence)`,
] as const;
