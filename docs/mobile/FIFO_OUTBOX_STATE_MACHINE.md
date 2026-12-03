# FIFO Outbox State Machine

## Canonical states

The target mobile state set is:

- `pending`
- `retrying`
- `synced`
- `failed`

Existing implementation currently persists `pending/synced/failed`; `retrying` is `[AUDIT_DEPENDENCY]` and requires a backward-compatible SQLite migration before UI or sync code treats it as canonical.

## State transitions

- `pending -> retrying`: network or transient provider failure; preserve key and payload.
- `retrying -> pending`: replay can return to due-queue state under the existing retry scheduler.
- `retrying -> synced`: server acknowledgement confirms processing.
- `retrying -> failed`: retry ceiling or terminal validation conflict.
- `pending -> synced`: acknowledgement on immediate replay.
- `pending -> failed`: terminal rejection only.

## FIFO and acknowledgement

- Queue entries are oldest-first.
- FIFO is enforced within an order or existing queue ordering as implemented.
- A `synced` state is set only after server acknowledgement.
- `401` is not terminal; retain mutation and trigger reauthentication.
- Network timeout or provider pending is retriable, not failed.
- Stable idempotency keys never change across retries or reconciliation.
