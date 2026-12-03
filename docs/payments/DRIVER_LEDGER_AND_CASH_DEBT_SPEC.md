# Driver Ledger and Cash Debt Specification

## Driver payout state

All B2C payouts use exactly these states:

1. `initiated`
2. `pending_provider`
3. `succeeded`
4. `failed`
5. `timed_out`
6. `reversed`

State transitions:

- `initiated -> pending_provider` after provider acceptance.
- `pending_provider -> succeeded` on successful result callback.
- `pending_provider -> failed` on provider failure.
- `pending_provider -> timed_out` on timeout callback.
- Terminal `failed/timed_out/reversed` must never re-credit the payout.

Failed and timed-out payouts invoke the optional hold-release/reversal hook. Successful reversal handling beyond the six-state store is `[AUDIT_DEPENDENCY]` until callback semantics and ledger reversal hooks are explicitly frozen.

## Cash commission debt

Cash trip completion records:

- `gross_fare_minor`
- `commission_minor`
- `settled_minor`

The database uniqueness is `(driver_id, order_id)`. Settlement transitions `open -> partially_settled -> settled`; zero commission may produce a settled debt as implemented.

## Ledger invariants

- A fare, debt, payout hold, and provider receipt are separate records.
- Settlement splits must remain balanced and positive for both driver/platform shares in the orchestration contract.
- Refund is valid only for a succeeded payment intent.
- Reversal is a new reconciliation event, never a silent overwrite of the original debit/credit.
