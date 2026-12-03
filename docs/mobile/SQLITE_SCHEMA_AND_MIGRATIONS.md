# SQLite Schema and Migrations

## Database mode

The current Expo SQLite implementation is `kona_local_cache.db`. Startup must:

1. Open the database once.
2. Set `PRAGMA journal_mode = WAL`.
3. Set `PRAGMA foreign_keys = ON`.
4. Set `PRAGMA wal_autocheckpoint = 100`.
5. Run explicit migrations/additive column checks.

## Prepared statements

Use parameter placeholders and injectable database handles:

- `db.runAsync(sql, ...parameters)`
- `db.getFirstAsync(sql, parameters)`
- `db.getAllAsync(sql, parameters)`

Do not interpolate user values or JSON into SQL.

## Transactions

Queue insertion, row-chain signatures, status transitions, and acknowledgement must use explicit transactions where supported. The queue insertion is append-only for immutable fields.

## Outbox table

The existing SQLite queue uses `sync_status TEXT DEFAULT 'pending'` with `pending/synced/failed`. The Prompt 2 target state machine calls for `retrying`, but this state is `[AUDIT_DEPENDENCY]` because the frozen backend/device DDL does not yet include it. Adding `retrying` requires a migration-compatible DDL CHECK update and explicit test coverage; it must not alter backend PostgreSQL migrations.

Existing outbox fields include:

- `idempotency_key`
- `order_id`
- `action_type`
- `payload_compressed`
- `attempt_count`, `last_attempt_at`, `next_attempt_at`
- `sync_status`, `synced_at`
- `previous_row_hash`, `row_signature`
- `device_id`, `device_seq`, `envelope_version`

## Secret policy

Never store bearer tokens, refresh tokens, PINs, device private secrets, or M-Pesa secrets in SQLite. Only queue signed operations or non-secret domain payload data.
