# Offline Capability Matrix

| Capability | Policy | Persisted locally | Reconciliation |
|---|---|---|---|
| Read language bundle/list | `cache` | UI bundle/language metadata candidate cache | Revalidate/ETag where confirmed |
| Account profile read | `cache` | Profile cache `[AUDIT_DEPENDENCY]` | Refresh after reauth |
| Account profile update | `queue` | Local mutation queue | Replay with stable key |
| Guest session creation | `online_only` | Guest identity/session after server response | Convert guest after reauth |
| Trip/sync lifecycle | `queue` | `offline_sync_queue` | `/api/v1/sync/action` or signed batch |
| Signed ledger batch | `reconcile_required` | Append-only signed queue rows | `/api/v1/sync/offline-batch` |
| STK/C2B | `online_only` | Intent cache may be retained | Intent reconciliation endpoint |
| B2C payout/refund | `online_only` | Payout/debt state cache `[AUDIT_DEPENDENCY]` | Provider callback and read/reconcile routes |
| Enterprise reserve/settle | `reconcile_required` | Reservation/settlement queue state | `Idempotency-Key` replay |
| Community/helpline | `[AUDIT_DEPENDENCY]` | `[AUDIT_DEPENDENCY]` | `[AUDIT_DEPENDENCY]` |

## Queue rules

- Queue mutations before network execution.
- Preserve queue rows on `401`, `network timeout`, and provider pending states.
- Mark `synced` only after server acknowledgement.
- Mark `failed` only after terminal or unrecoverable validation.
- Never regenerate an existing idempotency key during replay.
